/**
 * Leva ao site PUBLICADO as cartas que o aplicar.js ja gravou no projeto, pelas mesmas
 * rotas do painel admin. Mostra o que vai mudar, pede confirmacao, guarda uma copia do
 * que esta publicado, envia e confere. Nao guarda a senha.
 *
 * Uso:  node tools/canva/publicar.js [--site <endereco>] [--simular | --desfazer]
 *   --simular   so mostra o que mudaria no site publicado
 *   --desfazer  volta o site publicado ao que era antes do ultimo envio
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import sitePaths, { PROJECT_ROOT } from "../../server/lib/paths.js";
import { criarPasta, MANIFESTO } from "./aplicar.js";
import { compararImagens } from "./imagens.js";

/** Campos que o painel edita. "hidden" fica de fora: quem decide o que aparece e o painel. */
const CAMPOS = ["name", "type", "subtype", "colors", "cost", "attributes", "effect", "keywords"];
const REGISTRO = "publicacao.json";

const lerJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const gravarJson = (p, dados) => writeFileSync(p, JSON.stringify(dados, null, 2) + "\n");
const limpo = (v) => (typeof v === "string" ? v.trim() || null : v ?? null);
const igual = (a, b) => isDeepStrictEqual(limpo(a), limpo(b));

/** So a origem do endereco. Exige https, para a senha nunca passar aberta pela internet. */
export function lerEndereco(texto) {
  const t = String(texto ?? "").trim();
  let url;
  try { url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new Error(`"${t}" não é um endereço de site.`); }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) throw new Error("O endereço precisa começar com https://, para a sua senha não passar aberta pela internet.");
  return url.origin;
}

/** Conversa com o site. Queda de rede e erro do servidor sao tentados de novo; recusa (4xx), nao. */
export function criarCliente(site, { tentativas = 3, espera = 2000, limite = 60000 } = {}) {
  let token = null;
  async function pedir(caminho, { method = "GET", corpo, arquivo, tentar = tentativas } = {}) {
    for (let n = 1; ; n++) {
      let falha;
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        let body;
        if (arquivo) { body = new FormData(); body.append("image", new Blob([arquivo], { type: "image/jpeg" }), "carta.jpg"); }
        else if (corpo) { body = JSON.stringify(corpo); headers["Content-Type"] = "application/json"; }
        // Sem seguir redirecionamento: a senha e o token so vao para o endereco digitado.
        const res = await fetch(site + caminho, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(limite) });
        if (res.status >= 300 && res.status < 400 && res.status !== 304) {
          throw Object.assign(new Error(`O endereço ${site} manda para outro (${res.headers.get("location")}). Use o endereço final do site.`), { definitivo: true });
        }
        const dados = Buffer.from(await res.arrayBuffer());
        if (res.status < 500) return { status: res.status, tipo: res.headers.get("content-type") ?? "", dados };
        falha = `o site respondeu com erro ${res.status}`;
      } catch (erro) {
        if (erro.definitivo) throw erro;
        falha = erro.name === "TimeoutError" ? `o site não respondeu em ${limite / 1000} segundos` : `sem conexão com o site (${erro.cause?.code ?? erro.message})`;
      }
      if (n >= tentar) throw new Error(`${method} ${caminho}: ${falha}.`);
      await new Promise((ok) => setTimeout(ok, espera * n));
    }
  }
  async function json(caminho, opcoes) {
    const r = await pedir(caminho, opcoes);
    let corpo = null;
    try { corpo = JSON.parse(r.dados.toString("utf8")); } catch { /* nao e JSON: tratado abaixo */ }
    if (r.status >= 400) throw Object.assign(new Error(corpo?.error ?? `${caminho}: o site respondeu ${r.status}.`), { status: r.status });
    if (!corpo) throw new Error(`${site} não parece ser o site do Alter Ego: a resposta não é a esperada.`);
    return corpo;
  }
  const carta = (id) => `/api/admin/cards/${encodeURIComponent(id)}`;
  return {
    site,
    // Uma tentativa so: o site bloqueia o login depois de 5.
    async entrar(username, password) { token = (await json("/api/admin/login", { method: "POST", corpo: { username, password }, tentar: 1 })).token; },
    async cartas() {
      const { cards } = await json("/api/admin/cards");
      if (!Array.isArray(cards)) throw new Error(`${site} não devolveu a lista de cartas.`);
      return cards;
    },
    /** JPG publicado, ou null se a carta nao tem imagem. */
    async imagem(id) {
      const r = await pedir(`/assets/cards/${encodeURIComponent(id)}.jpg?v=${Date.now()}`);
      if (r.status === 404) return null;
      if (r.status !== 200 || !r.tipo.startsWith("image/")) throw new Error(`Não consegui baixar a imagem publicada de ${id} (resposta ${r.status}).`);
      return r.dados;
    },
    mudar: (id, campos) => json(carta(id), { method: "PUT", corpo: campos }),
    async criar(nova) {
      try { await json("/api/admin/cards", { method: "POST", corpo: nova }); }
      catch (erro) {
        // 409 depois de uma queda: a primeira tentativa pode ter chegado. So aceita se for a mesma carta.
        const la = erro.status === 409 && (await this.cartas()).find((c) => c.id === nova.id);
        if (!la || CAMPOS.some((k) => !igual(la[k], nova[k]))) throw erro;
      }
    },
    esconder: (id) => json(`${carta(id)}/visibility`, { method: "PATCH", corpo: { hidden: true } }),
    enviarImagem: (id, arquivo) => json(`${carta(id)}/image`, { method: "POST", arquivo }),
  };
}

async function emLotes(itens, fn, juntos = 6) {
  const saida = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: juntos }, async () => { while (i < itens.length) { const n = i++; saida[n] = await fn(itens[n]); } }));
  return saida;
}

/**
 * Aplicacoes ainda nao publicadas (nem desfeitas): { pastas, cartas: Map id -> { imagem, antes } }.
 * `antes` e a carta do projeto antes da primeira delas (null = carta nova).
 */
export function lerPendentes(paths) {
  const nomes = existsSync(paths.BACKUPS_DIR) ? readdirSync(paths.BACKUPS_DIR).filter((n) => /^canva-\d{8}-\d{4}/.test(n)).sort() : [];
  const pastas = [], cartas = new Map();
  for (const pasta of nomes.map((n) => join(paths.BACKUPS_DIR, n))) {
    if (!existsSync(join(pasta, MANIFESTO))) continue;
    const m = lerJson(join(pasta, MANIFESTO));
    if (m.desfeitoEm || m.publicadoEm || !m.cartas?.length) continue;
    pastas.push(pasta);
    const copia = m.arquivos.find((a) => a.destino === paths.SEED_CARDS_JSON_PATH)?.copia;
    // Sem copia do banco, a aplicacao so trocou imagens: o banco de antes e o de agora.
    const banco = new Map(lerJson(copia ? join(pasta, copia) : paths.SEED_CARDS_JSON_PATH).cards.map((c) => [c.id, c]));
    for (const { id, imagem } of m.cartas) {
      const ja = cartas.get(id);
      cartas.set(id, { imagem: imagem || Boolean(ja?.imagem), antes: ja ? ja.antes : banco.get(id) ?? null });
    }
  }
  return { pastas, cartas };
}

/** So o que o Canva mudou. O que foi editado no painel em outros campos continua como esta la. */
function mudancasDaCarta(antes, agora, publicada) {
  const campos = {}, trocados = [], mantidos = [];
  for (const k of CAMPOS) {
    if (igual(antes[k], agora[k])) { if (!igual(publicada[k], agora[k])) mantidos.push(k); continue; }
    let valor = agora[k] ?? null;
    if (k === "attributes") {
      valor = { ...publicada.attributes };
      for (const a of new Set([...Object.keys(antes.attributes ?? {}), ...Object.keys(agora.attributes ?? {})])) {
        const novo = agora.attributes?.[a];
        if (igual(antes.attributes?.[a], novo)) continue;
        if (novo === undefined) delete valor[a]; else valor[a] = novo;
      }
    }
    if (igual(publicada[k], valor)) continue;
    if (!igual(publicada[k], antes[k])) trocados.push(k);
    campos[k] = valor;
  }
  return { campos, trocados, mantidos };
}

/** Compara com o que esta publicado. Nao envia nada. */
export async function planejarEnvio({ pendentes, banco, pastaImagens, cliente }) {
  const publicadas = await cliente.cartas();
  const la = new Map(publicadas.map((c) => [c.id, c])), aqui = new Map(banco.map((c) => [c.id, c]));
  const avisos = [], itens = [];
  if (!publicadas.some((c) => aqui.has(c.id))) throw new Error(`Nenhuma carta de ${cliente.site} existe no projeto. Confira o endereço.`);
  for (const [id, { imagem, antes }] of pendentes) {
    const agora = aqui.get(id), publicada = la.get(id);
    if (!agora) throw new Error(`${id} não existe mais no banco do projeto. Rode conferir-cartas.bat de novo.`);
    if (!publicada) {
      if (antes) { avisos.push(`${id} · ${agora.name} não existe no site publicado e fica de fora. Crie-a pelo painel se quiser que apareça.`); continue; }
      itens.push({ id, nome: agora.name, criar: true, antes: null, depois: { ...Object.fromEntries(CAMPOS.map((k) => [k, agora[k] ?? null])), hidden: agora.hidden === true }, imagem: true });
      continue;
    }
    if (!antes && !igual(publicada.name, agora.name)) throw new Error(`O ID ${id} é da carta nova "${agora.name}", mas no site publicado já é de "${publicada.name}". Não enviei nada.`);
    const { campos, trocados, mantidos } = mudancasDaCarta(antes ?? publicada, agora, publicada);
    if (trocados.length) avisos.push(`${id} · ${publicada.name} tinha sido editada no painel (${trocados.join(", ")}): vale o texto do Canva.`);
    if (mantidos.length) avisos.push(`${id} · ${publicada.name} está diferente do projeto em ${mantidos.join(", ")}: fica como está no painel.`);
    itens.push({ id, nome: agora.name, criar: false, antes: Object.fromEntries(Object.keys(campos).map((k) => [k, publicada[k] ?? null])), depois: campos, imagem });
  }
  await emLotes(itens.filter((i) => i.imagem), async (item) => {
    const nova = readFileSync(join(pastaImagens, `${item.id}.jpg`));
    const atual = item.criar ? null : await cliente.imagem(item.id);
    item.imagem = atual && !(await compararImagens(nova, atual)).mudou ? null : { nova, atual };
  });
  return { itens: itens.filter((i) => i.criar || i.imagem || Object.keys(i.depois).length), avisos, publicadas };
}

/** Copia do que esta publicado (todas as cartas e as imagens que vao mudar), para o --desfazer. */
export function guardarPublicado({ plano, site, pastaBackups, aplicacoes }) {
  const pasta = criarPasta(pastaBackups, "publicado");
  gravarJson(join(pasta, "cartas-publicadas.json"), plano.publicadas);
  const cartas = plano.itens.map(({ id, nome, criar, antes, depois, imagem }) => {
    if (imagem?.atual) writeFileSync(join(pasta, `${id}-antes.jpg`), imagem.atual);
    if (imagem) writeFileSync(join(pasta, `${id}-depois.jpg`), imagem.nova);
    return { id, nome, criar, antes, depois, imagem: imagem ? { antes: Boolean(imagem.atual) } : null };
  });
  gravarJson(join(pasta, REGISTRO), { site, criadoEm: new Date().toISOString(), aplicacoes: aplicacoes.map((p) => basename(p)), cartas });
  return pasta;
}

/** O que no site ainda nao esta como no plano: ["ID (motivo)"]. */
export async function conferirEnvio({ itens, cliente }) {
  const la = new Map((await cliente.cartas()).map((c) => [c.id, c])), erros = [];
  await emLotes(itens, async ({ id, depois, imagem }) => {
    const carta = la.get(id);
    if (!carta) { erros.push(`${id} (não existe)`); return; }
    const errados = Object.keys(depois).filter((k) => k !== "hidden" && !igual(carta[k], depois[k]));
    if (errados.length) erros.push(`${id} (${errados.join(", ")})`);
    if (imagem) {
      const atual = await cliente.imagem(id);
      if (!atual || (await compararImagens(imagem.nova, atual)).mudou) erros.push(`${id} (imagem)`);
    }
  });
  return erros.sort();
}

/** Envia uma carta por vez, como o painel, e confere no fim. */
export async function enviar({ itens, cliente, aoAndar = () => {} }) {
  let feitas = 0;
  try {
    for (const { id, criar, depois, imagem } of itens) {
      if (criar) await cliente.criar({ id, ...depois });
      else if (Object.keys(depois).length) await cliente.mudar(id, depois);
      if (imagem) await cliente.enviarImagem(id, imagem.nova);
      aoAndar(++feitas, itens.length);
    }
    const erros = await conferirEnvio({ itens, cliente });
    if (erros.length) throw new Error(`Não ficaram como o esperado: ${erros.join(", ")}.`);
  } catch (erro) {
    erro.message += `\nEnviadas até aqui: ${feitas} de ${itens.length} cartas. Rode de novo para mandar só o que falta, ou use --desfazer para voltar atrás.`;
    throw erro;
  }
}

/** Marca (ou desmarca) as aplicacoes como publicadas. */
export function marcarPublicadas(pastas, quando) {
  for (const p of pastas.map((p) => join(p, MANIFESTO)).filter((p) => existsSync(p))) {
    const { publicadoEm, ...m } = lerJson(p);
    gravarJson(p, quando ? { ...m, publicadoEm: quando } : m);
  }
}

/** Ultimo envio que ainda nao foi desfeito. */
export function ultimoEnvio(pastaBackups) {
  const nomes = existsSync(pastaBackups) ? readdirSync(pastaBackups).filter((n) => /^publicado-\d{8}-\d{4}/.test(n)).sort().reverse() : [];
  return nomes.map((n) => join(pastaBackups, n)).find((p) => existsSync(join(p, REGISTRO)) && !lerJson(join(p, REGISTRO)).desfeitoEm) ?? null;
}

/**
 * Volta o site ao que era antes do envio. Se alguma carta foi editada no painel depois,
 * nao toca em nenhuma. Carta criada pelo envio fica oculta, nao e apagada: algum
 * deck pode ja usar.
 */
export async function desfazerEnvio({ pasta, cliente }) {
  const registro = lerJson(join(pasta, REGISTRO));
  const la = new Map((await cliente.cartas()).map((c) => [c.id, c])), mexidas = [], fazer = [];
  await emLotes(registro.cartas, async (item) => {
    const { id, nome, criar, antes, depois, imagem } = item, carta = la.get(id);
    if (!carta) { if (!criar) mexidas.push(`${id} · ${nome} (não existe mais)`); return; }
    const campos = Object.keys(depois).filter((k) => k !== "hidden");
    if (campos.some((k) => !igual(carta[k], depois[k]) && (criar || !igual(carta[k], antes[k])))) { mexidas.push(`${id} · ${nome} (texto)`); return; }
    let voltar = null;
    if (imagem?.antes) {
      const [atual, velha, nova] = [await cliente.imagem(id), readFileSync(join(pasta, `${id}-antes.jpg`)), readFileSync(join(pasta, `${id}-depois.jpg`))];
      const ehVelha = atual && !(await compararImagens(velha, atual)).mudou;
      if (!ehVelha && !(atual && !(await compararImagens(nova, atual)).mudou)) { mexidas.push(`${id} · ${nome} (imagem)`); return; }
      if (!ehVelha) voltar = velha;
    }
    fazer.push({ id, criar, oculta: carta.hidden === true, voltar, antes: campos.some((k) => !criar && !igual(carta[k], antes[k])) ? antes : null });
  });
  if (mexidas.length) throw new Error(`Estas cartas mudaram no site depois do envio, então não desfiz nada:\n${mexidas.sort().map((m) => `  ${m}`).join("\n")}\nAs versões antigas estão em ${pasta}`);
  let feitas = 0;
  for (const { id, criar, oculta, voltar, antes } of fazer) {
    if (criar && !oculta) await cliente.esconder(id);
    if (antes) await cliente.mudar(id, antes);
    if (voltar) await cliente.enviarImagem(id, voltar);
    if ((criar && !oculta) || antes || voltar) feitas++;
  }
  gravarJson(join(pasta, REGISTRO), { ...registro, desfeitoEm: new Date().toISOString() });
  return { feitas, criadas: registro.cartas.filter((c) => c.criar).map((c) => c.id), aplicacoes: registro.aplicacoes };
}

/** Perguntas na janela. A senha nao aparece enquanto e digitada. */
export function criarLeitor({ input = process.stdin, tela = process.stdout, terminal = Boolean(input.isTTY) } = {}) {
  let mudo = false, acabou = false;
  const output = new Writable({ write(parte, _, ok) { if (!mudo) tela.write(parte); ok(); } });
  const leitor = createInterface({ input, output, terminal });
  leitor.once("close", () => { acabou = true; }); // a entrada pode acabar antes das respostas serem lidas
  const linhas = leitor[Symbol.asyncIterator]();
  const perguntar = async (texto) => {
    // Pela propria interface, para a pergunta nao sumir ao apagar uma letra.
    if (mudo || acabou) tela.write(texto); else { leitor.setPrompt(texto); leitor.prompt(); }
    const { value, done } = await linhas.next();
    if (done) throw new Error("\nCancelado. Nada foi enviado.");
    return value;
  };
  return {
    texto: async (t) => (await perguntar(t)).trim(),
    confirma: async (t) => /^s(im)?$/i.test((await perguntar(t)).trim()),
    async senha(t) { mudo = true; try { return await perguntar(t); } finally { mudo = false; tela.write("\n"); } },
    fechar: () => leitor.close(),
  };
}

async function conectar(leitor, site) {
  const cliente = criarCliente(site);
  console.log(`\nSite: ${site}\nUse o mesmo usuário e senha do painel admin. A senha não aparece ao digitar e não fica guardada.`);
  const usuario = (await leitor.texto("Usuário (Enter = admin): ")) || "admin";
  await cliente.entrar(usuario, await leitor.senha("Senha: "));
  return cliente;
}

async function main(leitor) {
  const args = process.argv.slice(2);
  const opcaoSite = args.includes("--site") ? args.splice(args.indexOf("--site"), 2)[1] ?? "" : null;
  const desconhecido = args.find((a) => !["--simular", "--desfazer"].includes(a));
  if (desconhecido) throw new Error(`Não conheço a opção ${desconhecido}. Use --site, --simular ou --desfazer.`);
  const ultimo = ultimoEnvio(sitePaths.BACKUPS_DIR);

  if (args.includes("--desfazer")) {
    if (!ultimo) { console.log("Não há envio para desfazer."); return; }
    const { site, cartas } = lerJson(join(ultimo, REGISTRO));
    const cliente = await conectar(leitor, site);
    if (!(await leitor.confirma(`Voltar ${cartas.length} cartas de ${site} ao que eram antes de ${basename(ultimo)}? (S/N): `))) { console.log("Cancelado. Nada mudou."); return; }
    leitor.fechar();
    const r = await desfazerEnvio({ pasta: ultimo, cliente });
    marcarPublicadas(r.aplicacoes.map((n) => join(sitePaths.BACKUPS_DIR, n)), null);
    console.log(`Pronto: ${r.feitas} cartas voltaram ao que eram.`);
    if (r.criadas.length) console.log(`As cartas novas ficaram ocultas, não foram apagadas: ${r.criadas.join(", ")}.`);
    return;
  }

  const { pastas, cartas } = lerPendentes(sitePaths);
  if (!cartas.size) throw new Error("Não há cartas para publicar. Rode antes conferir-cartas.bat e aplicar-cartas.bat.");
  console.log(`Cartas aplicadas no projeto e ainda não publicadas: ${cartas.size}`);
  const anterior = ultimo && lerJson(join(ultimo, REGISTRO)).site;
  const digitado = opcaoSite ?? (await leitor.texto(`Endereço do site publicado${anterior ? ` (Enter = ${anterior})` : ""}: `));
  const cliente = await conectar(leitor, lerEndereco(digitado || anterior || ""));

  console.log("Comparando com o que está publicado...");
  const banco = lerJson(sitePaths.SEED_CARDS_JSON_PATH).cards;
  const plano = await planejarEnvio({ pendentes: cartas, banco, pastaImagens: sitePaths.PUBLIC_CARDS_IMG_DIR, cliente });
  const conta = (f) => plano.itens.filter(f).length;
  console.log(`\nVai mudar em ${cliente.site}: ${plano.itens.length} cartas\n  texto ou números: ${conta((i) => !i.criar && Object.keys(i.depois).length)}\n  imagens:          ${conta((i) => i.imagem)}\n  novas:            ${conta((i) => i.criar)}`);
  for (const i of plano.itens) console.log(`  ${i.id} · ${i.nome}: ${[i.criar ? "carta nova" : Object.keys(i.depois).join(", "), i.imagem && "imagem"].filter(Boolean).join(" + ")}`);
  for (const aviso of plano.avisos) console.log(`AVISO: ${aviso}`);
  if (args.includes("--simular")) { console.log("\nSIMULAÇÃO: nada foi enviado."); return; }
  if (!plano.itens.length) { marcarPublicadas(pastas, new Date().toISOString()); console.log("\nNada para enviar: o site publicado já está assim."); return; }
  if (!(await leitor.confirma(`\nEnviar agora para ${cliente.site}? Os jogadores verão na hora. (S/N): `))) { console.log("Cancelado. Nada mudou."); return; }

  leitor.fechar(); // daqui em diante o Ctrl+C para o envio
  const pasta = guardarPublicado({ plano, site: cliente.site, pastaBackups: sitePaths.BACKUPS_DIR, aplicacoes: pastas });
  console.log(`Cópia do que estava publicado: ${relative(PROJECT_ROOT, pasta)}\nEnviando. Não feche esta janela.`);
  await enviar({ itens: plano.itens, cliente, aoAndar: (n, total) => { if (n % 10 === 0 || n === total) console.log(`  ${n} de ${total}`); } });
  marcarPublicadas(pastas, new Date().toISOString());
  console.log(`\nPronto: ${plano.itens.length} cartas publicadas e conferidas em ${cliente.site}.\nPara voltar atrás: publicar-cartas.bat --desfazer`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const leitor = criarLeitor();
  main(leitor).catch((erro) => { console.error(`\n${erro.message}`); process.exitCode = 1; }).finally(() => leitor.fechar());
}
