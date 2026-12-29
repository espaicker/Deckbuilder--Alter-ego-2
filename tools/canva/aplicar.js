/**
 * Leva para o site as cartas aprovadas no relatorio (canva-export/aprovadas.json).
 * Mostra o que vai mudar, pede confirmacao, faz backup, grava, roda os testes do
 * site e desfaz tudo sozinho se algum teste falhar.
 *
 * Uso:  node tools/canva/aplicar.js [--simular | --desfazer]
 *   --simular   so mostra o que mudaria, sem gravar nada
 *   --desfazer  volta ao estado de antes da ultima aplicacao
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import sitePaths, { PROJECT_ROOT } from "../../server/lib/paths.js";
import { writeFileAtomicSync } from "../../server/lib/atomicWrite.js";
import { setCardHidden } from "../../src/lib/cardVisibility.js";
import { nomeDoBanco } from "./comparar.js";
import { assinar, conferir, lerIgnoradas, SAIDA } from "./conferir.js";
import { lerZip } from "./imagens.js";

const sha = (dados) => createHash("sha256").update(dados).digest("hex");
const shaDoArquivo = (p) => (existsSync(p) ? sha(readFileSync(p)) : null);

const PREFIXOS = {
  "Alter Ego": "AE",
  "Ação ofensiva": "ACO", "Ação defensiva": "ACD", "Ação auxiliar": "ACA", "Ação especial": "ACE",
  "Reação ofensiva": "REO", "Reação defensiva": "RED", "Reação auxiliar": "REA", "Reação especial": "REE",
  "Tática básico": "TAB", "Tática superior": "TAS",
};

/** Proximo ID livre do prefixo da carta (Ação - Ofensiva -> ACO-00NN). */
export function proximoId(carta, ids) {
  const prefixo = PREFIXOS[[carta.type, carta.subtype].filter(Boolean).join(" ")];
  if (!prefixo) throw new Error(`Não sei qual ID dar a "${carta.nome}" (${carta.type} - ${carta.subtype}).`);
  const usados = [...ids].filter((id) => id.startsWith(`${prefixo}-`)).map((id) => Number(id.slice(prefixo.length + 1)) || 0);
  return `${prefixo}-${String(Math.max(0, ...usados) + 1).padStart(4, "0")}`;
}

/** Palavras-chave que aparecem no efeito, na ordem de known_keywords. */
export function palavrasChave(efeito, conhecidas) {
  return conhecidas.filter((k) => new RegExp(`(?<!\\p{L})${k}(?!\\p{L})`, "u").test(efeito ?? ""));
}

/** Carta do banco com as mudancas aprovadas. ID, estado oculto e campos que nao mudaram ficam como estao. */
export function mudarCarta(carta, mudancas, conhecidas) {
  const nova = structuredClone(carta);
  for (const { campo, novo } of mudancas) {
    if (!campo.startsWith("attributes.")) { nova[campo] = novo; continue; }
    nova.attributes ??= {};
    const atributo = campo.slice("attributes.".length);
    if (novo === null) delete nova.attributes[atributo];
    else nova.attributes[atributo] = novo;
  }
  if (mudancas.some((m) => m.campo === "effect")) {
    const achadas = palavrasChave(nova.effect, conhecidas);
    if (JSON.stringify([...achadas].sort()) !== JSON.stringify([...(nova.keywords ?? [])].sort())) nova.keywords = achadas;
  }
  return nova;
}

/** Carta nova, no formato do banco. Alter Ego novo entra oculto. */
export function criarCarta(c, id, dados) {
  const temCusto = dados.types[c.type]?.has_cost;
  const falta = [
    !c.nome && "nome", !dados.types[c.type] && "tipo", dados.types[c.type]?.subtypes && !c.subtype && "subtipo",
    !c.colors?.length && "cor", temCusto && c.cost === null && "custo",
    ...Object.entries(c.attributes).filter(([, v]) => v === null).map(([k]) => k),
  ].filter(Boolean);
  if (falta.length) throw new Error(`A carta nova da página ${c.pagina} (${c.nome ?? "sem nome"}) não foi lida por inteiro: falta ${falta.join(", ")}. Desmarque-a no relatório ou corrija no Canva.`);
  const carta = {
    id, name: nomeDoBanco(c.nome), type: c.type, subtype: c.subtype ?? null, colors: c.colors,
    cost: temCusto ? c.cost : null, attributes: c.attributes, effect: c.effect ?? null, keywords: palavrasChave(c.effect, dados.known_keywords),
  };
  if (c.type === "Alter Ego") setCardHidden(carta, true);
  return carta;
}

/** Junta as escolhas salvas com a comparacao refeita agora e da ID as cartas novas. */
export function escolher({ aprovadas, cartas, ids }) {
  const porPagina = new Map(cartas.map((c) => [c.pagina, c]));
  const usados = new Set(ids);
  return aprovadas.map((a) => {
    const c = porPagina.get(a.pagina);
    if (!c || (c.banco?.id ?? null) !== a.id || c.situacao !== a.situacao) {
      throw new Error(`A página ${a.pagina} (${a.nome}) não é mais a que você aprovou. Rode conferir-cartas.bat de novo.`);
    }
    const id = a.id ?? proximoId({ ...c.canva }, usados);
    usados.add(id);
    return { id, carta: c };
  });
}

/** Aplica as escolhas numa copia do banco. Devolve { dados, faltando, diferentes }. */
export function aplicarNoBanco(dados, escolhas) {
  const novo = structuredClone(dados), faltando = [], diferentes = [];
  for (const { id, carta } of escolhas) {
    if (!carta.banco) { novo.cards.push(criarCarta(carta.canva, id, dados)); continue; }
    if (!carta.mudancas.length) continue;
    const i = novo.cards.findIndex((c) => c.id === id);
    if (i < 0) { faltando.push(id); continue; }
    const valor = (campo) => campo.split(".").reduce((o, k) => o?.[k], novo.cards[i]) ?? null;
    if (carta.mudancas.some((m) => JSON.stringify(valor(m.campo)) !== JSON.stringify(m.antigo ?? null))) diferentes.push(id);
    novo.cards[i] = mudarCarta(novo.cards[i], carta.mudancas, dados.known_keywords);
  }
  return { dados: novo, faltando, diferentes };
}

/** Todos os arquivos a gravar: [{ destino, conteudo }]. Nao grava nada. */
export async function planejar({ aprovadas, cartas, imagens, paths }) {
  const bancos = [paths.SEED_CARDS_JSON_PATH, paths.CARDS_JSON_PATH].filter((p) => existsSync(p))
    .map((destino) => { const texto = readFileSync(destino, "utf8"); return { destino, texto, dados: JSON.parse(texto) }; });
  const escolhas = escolher({ aprovadas, cartas, ids: bancos.flatMap((b) => b.dados.cards.map((c) => c.id)) });
  const arquivos = [], avisos = [];
  for (const { destino, texto, dados } of bancos) {
    const r = aplicarNoBanco(dados, escolhas), nome = destino === paths.SEED_CARDS_JSON_PATH ? "projeto" : "admin local";
    if (r.faltando.length) avisos.push(`Não existem no banco do ${nome} e ficam de fora dele: ${r.faltando.join(", ")}.`);
    if (r.diferentes.length) avisos.push(`Tinham outro texto ou valor no ${nome}, que será trocado pelo do Canva: ${r.diferentes.join(", ")}.`);
    // Cada arquivo guarda o seu final (com ou sem quebra de linha).
    const conteudo = Buffer.from(JSON.stringify(r.dados, null, 2) + (texto.endsWith("\n") ? "\n" : ""));
    if (!conteudo.equals(Buffer.from(texto))) arquivos.push({ destino, conteudo });
  }
  // A pasta do admin so recebe imagens se ja existir: senao, o servidor a cria no primeiro uso.
  const pastas = [paths.PUBLIC_CARDS_IMG_DIR, paths.CARDS_IMG_DIR].filter((p) => existsSync(p));
  const trocar = escolhas.filter(({ carta }) => !carta.banco || carta.imagem?.mudou);
  const jpgs = await Promise.all(trocar.map(async ({ id, carta }) => ({
    // Mesmo tratamento do envio de imagem pelo painel (server/routes/cards.js).
    id, conteudo: await sharp(imagens[carta.pagina - 1].dados).jpeg({ quality: 90 }).toBuffer(),
  })));
  for (const { id, conteudo } of jpgs) for (const pasta of pastas) arquivos.push({ destino: join(pasta, `${id}.jpg`), conteudo });
  return { escolhas, arquivos, avisos, imagens: trocar.length };
}

export const MANIFESTO = "manifesto.json";

/** Cria uma pasta de backup com a data e a hora no nome (canva-20261228-1430). */
export function criarPasta(pastaBackups, prefixo, agora = new Date()) {
  const d2 = (n) => String(n).padStart(2, "0");
  const base = `${prefixo}-${agora.getFullYear()}${d2(agora.getMonth() + 1)}${d2(agora.getDate())}-${d2(agora.getHours())}${d2(agora.getMinutes())}`;
  let pasta = join(pastaBackups, base);
  for (let n = 2; existsSync(pasta); n++) pasta = join(pastaBackups, `${base}-${d2(n)}`);
  mkdirSync(pasta, { recursive: true });
  return pasta;
}

/**
 * Guarda a versao atual de cada arquivo que vai mudar. Devolve a pasta do backup.
 * `cartas` ([{ id, imagem }]) diz ao publicar.js o que ainda falta mandar ao site publicado.
 */
export function fazerBackup(arquivos, pastaBackups, agora = new Date(), cartas = []) {
  const pasta = criarPasta(pastaBackups, "canva", agora);
  const itens = arquivos.map(({ destino, conteudo }, i) => {
    if (!existsSync(destino)) return { destino, copia: null, antes: null, depois: sha(conteudo) };
    const atual = readFileSync(destino), copia = `${String(i).padStart(3, "0")}-${basename(destino)}`;
    writeFileSync(join(pasta, copia), atual);
    return { destino, copia, antes: sha(atual), depois: sha(conteudo) };
  });
  writeFileSync(join(pasta, MANIFESTO), JSON.stringify({ criadoEm: agora.toISOString(), cartas, arquivos: itens }, null, 2) + "\n");
  return pasta;
}

export function gravar(arquivos) {
  for (const { destino, conteudo } of arquivos) writeFileAtomicSync(destino, conteudo);
}

/**
 * Volta cada arquivo ao que era. Se algum foi mexido depois da aplicacao, nao toca
 * em nenhum: a edicao mais nova se perderia.
 */
export function desfazer(pasta) {
  const manifesto = JSON.parse(readFileSync(join(pasta, MANIFESTO), "utf8"));
  const mexidos = manifesto.arquivos.filter((a) => ![a.antes, a.depois].includes(shaDoArquivo(a.destino)));
  if (mexidos.length) throw new Error(`Estes arquivos mudaram depois da aplicação, então não desfiz nada:\n${mexidos.map((a) => `  ${a.destino}`).join("\n")}\nAs versões antigas estão em ${pasta}`);
  for (const a of manifesto.arquivos) {
    if (shaDoArquivo(a.destino) === a.antes) continue;
    if (a.copia) writeFileAtomicSync(a.destino, readFileSync(join(pasta, a.copia)));
    else rmSync(a.destino);
  }
  writeFileSync(join(pasta, MANIFESTO), JSON.stringify({ ...manifesto, desfeitoEm: new Date().toISOString() }, null, 2) + "\n");
  return manifesto.arquivos.length;
}

/** Backup da ultima aplicacao que ainda nao foi desfeita. */
export function ultimoBackup(pastaBackups) {
  const pastas = existsSync(pastaBackups) ? readdirSync(pastaBackups).filter((n) => /^canva-\d{8}-\d{4}/.test(n)).sort().reverse() : [];
  return pastas.map((n) => join(pastaBackups, n))
    .find((p) => existsSync(join(p, MANIFESTO)) && !JSON.parse(readFileSync(join(p, MANIFESTO), "utf8")).desfeitoEm) ?? null;
}

function rodarTeste(raiz, arquivo) {
  // Sem as variaveis do node --test de fora, para o teste rodar igual em qualquer lugar.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  return new Promise((ok) => {
    let saida = "";
    const p = spawn(process.execPath, ["--test", join("test", arquivo)], { cwd: raiz, env });
    p.stdout.on("data", (d) => { saida += d; });
    p.stderr.on("data", (d) => { saida += d; });
    p.on("error", (erro) => ok({ arquivo, passou: false, saida: String(erro) }));
    p.on("close", (codigo) => ok({ arquivo, passou: codigo === 0, saida }));
  });
}

/**
 * Roda todos os testes do site, alguns arquivos por vez. O que falhar roda de novo
 * sozinho: alguns testes antigos usam a mesma porta e se atrapalham quando juntos.
 */
export async function testarSite(raiz, { juntos = 4 } = {}) {
  const fila = readdirSync(join(raiz, "test")).filter((n) => /\.test\.m?js$/.test(n));
  if (!fila.length) throw new Error("Não encontrei os testes do site.");
  const total = fila.length, falhas = [];
  await Promise.all(Array.from({ length: juntos }, async () => {
    while (fila.length) { const r = await rodarTeste(raiz, fila.shift()); if (!r.passou) falhas.push(r.arquivo); }
  }));
  const reais = [];
  for (const arquivo of falhas) { const r = await rodarTeste(raiz, arquivo); if (!r.passou) reais.push(r); }
  return { total, falhas: reais };
}

/** Backup, gravacao e testes; se a gravacao ou um teste falhar, volta tudo. */
export async function aplicar({ arquivos, pastaBackups, testar, cartas }) {
  const pasta = fazerBackup(arquivos, pastaBackups, new Date(), cartas);
  const aoInterromper = () => { try { desfazer(pasta); console.error("\nInterrompido: tudo voltou ao que era."); } catch (e) { console.error(e.message); } process.exit(1); };
  process.once("SIGINT", aoInterromper);
  try {
    gravar(arquivos);
    const r = await testar();
    if (r.falhas.length) {
      const nomes = r.falhas.map((f) => f.arquivo).join(", ");
      throw Object.assign(new Error(`Testes que falharam: ${nomes}`), { falhas: r.falhas });
    }
    return { pasta, testes: r.total };
  } catch (erro) {
    desfazer(pasta);
    erro.message += "\nDesfiz tudo: o banco e as imagens estão como antes.";
    throw erro;
  } finally {
    process.removeListener("SIGINT", aoInterromper);
  }
}

const mostrar = (v) => (v === null || v === undefined ? "(vazio)" : Array.isArray(v) ? v.join(" e ") : String(v));
const citar = (v) => mostrar(v).split("\n").map((l) => `> ${l}`.trimEnd()).join("\n");

/** Lista das cartas cujo comportamento muda, para ajustar o motor do simulador. */
export function listaParaSimulador(escolhas, origem) {
  const titulo = ({ id, carta }) => `${id} · ${carta.mudancas.find((m) => m.campo === "name")?.novo ?? carta.banco?.name ?? nomeDoBanco(carta.canva.nome)}`;
  const doJogo = escolhas.filter(({ carta }) => carta.situacao === "jogo" || carta.situacao === "nova" || carta.renomeada);
  const partes = [`# Mudanças para o simulador\n\nOrigem: ${origem}\n\nCartas cujo efeito, tipo, números ou nome mudaram: ${doJogo.length}.`];
  for (const e of doJogo) {
    const { carta } = e;
    const linhas = [`## ${titulo(e)}`];
    if (!carta.banco) linhas.push("**Carta nova.**", citar(carta.canva.effect));
    if (carta.soAlvo) linhas.push('Só saiu a palavra "alvo": confira quem pode ser escolhido.');
    for (const m of carta.mudancas) {
      if (m.campo === "effect") linhas.push(`**Efeito, antes:**\n\n${citar(m.antigo)}\n\n**Efeito, agora:**\n\n${citar(m.novo)}`);
      else linhas.push(`**${m.rotulo}:** ${mostrar(m.antigo)} → ${mostrar(m.novo)}`);
    }
    partes.push(linhas.join("\n\n"));
  }
  const redacao = escolhas.filter(({ carta }) => carta.situacao === "redacao" && !carta.renomeada);
  if (redacao.length) partes.push(`## Só redação (o motor não muda)\n\n${redacao.map((e) => `- ${titulo(e)}`).join("\n")}`);
  return partes.join("\n\n") + "\n";
}

async function perguntar(texto) {
  const leitor = createInterface({ input: process.stdin, output: process.stdout });
  try { return /^s(im)?$/i.test((await leitor.question(texto)).trim()); } finally { leitor.close(); }
}

async function main() {
  const args = process.argv.slice(2);
  const desconhecido = args.find((a) => !["--simular", "--desfazer"].includes(a));
  if (desconhecido) throw new Error(`Não conheço a opção ${desconhecido}. Use --simular ou --desfazer.`);

  if (args.includes("--desfazer")) {
    const pasta = ultimoBackup(sitePaths.BACKUPS_DIR);
    if (!pasta) { console.log("Não há aplicação para desfazer."); return; }
    if (!(await perguntar(`Voltar ao estado de antes de ${basename(pasta)}? (S/N): `))) { console.log("Cancelado. Nada mudou."); return; }
    console.log(`Pronto: ${desfazer(pasta)} arquivos voltaram ao que eram.`);
    return;
  }

  const caminho = join(SAIDA, "aprovadas.json");
  if (!existsSync(caminho)) throw new Error("Você ainda não salvou a seleção. Rode conferir-cartas.bat e clique em \"Salvar seleção\".");
  const selecao = JSON.parse(readFileSync(caminho, "utf8"));
  if (!selecao.cartas.length) throw new Error("A seleção salva está vazia.");
  const arquivosDoCanva = [selecao.pdf, selecao.zip];
  if (!selecao.assinatura || !arquivosDoCanva.every((p) => existsSync(p)) || assinar([...arquivosDoCanva, sitePaths.SEED_CARDS_JSON_PATH]) !== selecao.assinatura) {
    throw new Error("O PDF, o ZIP ou o banco mudou depois que você salvou a seleção. Rode conferir-cartas.bat e salve de novo.");
  }

  console.log("Lendo as cartas...");
  const { cards: banco } = JSON.parse(readFileSync(sitePaths.SEED_CARDS_JSON_PATH, "utf8"));
  const r = await conferir({ pdf: selecao.pdf, zip: selecao.zip, banco, pastaImagens: sitePaths.PUBLIC_CARDS_IMG_DIR, ignorar: lerIgnoradas() });
  const plano = await planejar({ aprovadas: selecao.cartas, cartas: r.cartas, imagens: lerZip(selecao.zip), paths: sitePaths });

  const conta = (f) => plano.escolhas.filter(({ carta }) => f(carta)).length;
  console.log(`\nCartas aprovadas: ${plano.escolhas.length}\n  mudança de jogo: ${conta((c) => c.situacao === "jogo")}\n  só redação:      ${conta((c) => c.situacao === "redacao")}\n  só imagem:       ${conta((c) => c.situacao === "imagem")}\n  novas:           ${conta((c) => c.situacao === "nova")}\nImagens a trocar: ${plano.imagens}\nArquivos a gravar: ${plano.arquivos.length}`);
  for (const aviso of plano.avisos) console.log(`AVISO: ${aviso}`);
  if (!plano.arquivos.length) { console.log("\nNada para aplicar: o site já está assim."); return; }
  if (args.includes("--simular")) { console.log("\nSIMULAÇÃO: nada foi gravado."); return; }
  if (!(await perguntar("\nAplicar agora? (S/N): "))) { console.log("Cancelado. Nada mudou."); return; }

  console.log("\nGravando e rodando os testes do site. Leva alguns minutos; não feche esta janela.");
  let feito;
  try {
    const cartas = plano.escolhas.map(({ id, carta }) => ({ id, imagem: !carta.banco || Boolean(carta.imagem?.mudou) }));
    feito = await aplicar({ arquivos: plano.arquivos, cartas, pastaBackups: sitePaths.BACKUPS_DIR, testar: () => testarSite(PROJECT_ROOT) });
  } catch (erro) {
    if (erro.falhas) {
      const registro = join(SAIDA, "falha-testes.txt");
      writeFileSync(registro, erro.falhas.map((f) => `===== ${f.arquivo} =====\n${f.saida}`).join("\n"));
      erro.message += `\nDetalhes: ${registro}`;
    }
    throw erro;
  }
  const lista = join(SAIDA, "mudancas-simulador.md");
  writeFileSync(lista, listaParaSimulador(plano.escolhas, `${basename(selecao.pdf)} e ${basename(selecao.zip)}, aplicados em ${new Date().toLocaleString("pt-BR")}`));

  console.log(`\nPronto: ${plano.escolhas.length} cartas e ${plano.imagens} imagens atualizadas. Os ${feito.testes} arquivos de teste passaram.`);
  console.log(`Backup: ${relative(PROJECT_ROOT, feito.pasta)} (para voltar atrás: aplicar-cartas.bat --desfazer)`);
  console.log(`Lista para o simulador: ${relative(PROJECT_ROOT, lista)}`);
  console.log("\nPróximo passo: rode publicar-cartas.bat para levar estas cartas ao site publicado.");
  console.log("O subir.bat só envia o projeto ao GitHub: o site publicado guarda as próprias cartas e imagens (ver DEPLOY.md).");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((erro) => { console.error(`\n${erro.message}`); process.exitCode = 1; });
}
