/**
 * Compara as cartas exportadas do Canva com o banco do site e mostra um relatorio.
 * NAO altera o banco nem as imagens: so escreve em canva-export/.
 *
 * Uso:  node tools/canva/conferir.js [--pasta <pasta>] [--sem-abrir]
 *   --pasta      onde estao o PDF e o ZIP (padrao: canva-export/)
 *   --sem-abrir  so gera canva-export/relatorio.html, sem abrir o navegador
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PROJECT_ROOT, PUBLIC_CARDS_IMG_DIR, SEED_CARDS_JSON_PATH } from "../../server/lib/paths.js";
import { lerPdf, montarCarta } from "./lerPdf.js";
import { lerCores } from "./cores.js";
import { compararImagens, lerZip, miniatura } from "./imagens.js";
import { comparar, resumir } from "./comparar.js";
import { montarRelatorio } from "./relatorio.js";

export const SAIDA = join(PROJECT_ROOT, "canva-export");

export const lerIgnoradas = () => JSON.parse(readFileSync(new URL("./ignorar.json", import.meta.url), "utf8")).cartas;

/** Impressao digital dos arquivos: o "aplicar" so aceita a selecao feita sobre estes mesmos arquivos. */
export function assinar(caminhos) {
  const h = createHash("sha256");
  for (const p of caminhos) h.update(createHash("sha256").update(readFileSync(p)).digest());
  return h.digest("hex");
}

function maisRecente(pasta, extensao) {
  const [achado] = existsSync(pasta)
    ? readdirSync(pasta).filter((n) => n.toLowerCase().endsWith(extensao)).map((n) => join(pasta, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    : [];
  if (!achado) throw new Error(`Não encontrei nenhum arquivo ${extensao} em ${pasta}. Baixe o PDF padrão e o PNG do Canva e coloque os dois ali.`);
  return achado;
}

/** Le os dois arquivos do Canva, compara com o banco e devolve tudo o que o relatorio usa. */
export async function conferir({ pdf, zip, banco, pastaImagens, ignorar = [] }) {
  const paginas = await lerPdf(pdf);
  const imagens = lerZip(zip);
  if (paginas.length !== imagens.length) {
    throw new Error(`O PDF tem ${paginas.length} páginas e o ZIP tem ${imagens.length} imagens. Baixe os dois de novo, com todas as páginas.`);
  }
  const avisos = [];
  const imagemAtual = (id) => { const p = join(pastaImagens, `${id}.jpg`); return existsSync(p) ? p : null; };

  const lidas = await Promise.all(paginas.map(async (pagina, i) => {
    const carta = montarCarta(pagina), dados = imagens[i].dados;
    if (carta) {
      const cor = await lerCores(dados, carta.type === "Alter Ego" ? "alterEgo" : "deck");
      if (cor.aviso) carta.avisos.push(cor.aviso);
      return { ...carta, colors: cor.colors };
    }
    // Pagina sem texto: as DROPs sao so imagem, com a cor na pagina inteira.
    const { colors } = await lerCores(dados, "drop");
    const drop = colors && banco.find((c) => c.type === "Drop" && c.colors[0] === colors[0]);
    if (!drop) { avisos.push(`Página ${pagina.numero}: sem texto, pulada.`); return null; }
    return { drop, pagina: pagina.numero };
  }));

  const { cartas, sumiram } = comparar({ canva: lidas.filter((c) => c && !c.drop), banco, ignorar });
  for (const { drop, pagina } of lidas.filter((c) => c?.drop)) {
    cartas.push({ pagina, banco: drop, canva: { nome: drop.name, type: "Drop", colors: drop.colors }, avisos: [], mudancas: [], renomeada: false, situacao: "igual", marcada: false });
  }
  await Promise.all(cartas.filter((c) => c.situacao !== "ignorada").map(async (c) => {
    const nova = imagens[c.pagina - 1].dados, atual = c.banco && imagemAtual(c.banco.id);
    if (atual) c.imagem = await compararImagens(nova, atual);
    else if (c.banco) { c.avisos.push("O site não tem imagem desta carta."); c.imagem = { mudou: true, arteNova: true }; }
    if (c.situacao === "igual" && c.imagem?.mudou) { c.situacao = "imagem"; c.marcada = true; }
    if (c.situacao !== "igual") c.miniaturas = { nova: await miniatura(nova), antiga: atual ? await miniatura(atual) : null };
  }));
  return { cartas, sumiram, avisos, resumo: resumir({ cartas, sumiram }) };
}

/** Pagina local (so nesta maquina) que mostra o relatorio e grava a selecao. */
export function criarServidor({ html, cartas, salvar }) {
  const servidor = createServer((req, res) => {
    const porta = servidor.address()?.port;
    const responder = (codigo, texto, tipo = "text/plain") => res.writeHead(codigo, { "Content-Type": `${tipo}; charset=utf-8`, "Cache-Control": "no-store" }).end(texto);
    // So aceita pedidos feitos pela propria pagina, nunca por outro site aberto no navegador.
    const enderecos = [`127.0.0.1:${porta}`, `localhost:${porta}`];
    if (!enderecos.includes(req.headers.host)) return responder(403, "Pedido recusado.");
    if (req.method === "GET" && req.url === "/") return responder(200, html, "text/html");
    if (req.method !== "POST" || req.url !== "/aprovadas") return responder(404, "Não encontrado.");
    if (req.headers.origin && !enderecos.includes(req.headers.origin.replace("http://", ""))) return responder(403, "Pedido recusado.");
    let corpo = "";
    req.on("data", (d) => { corpo += d; if (corpo.length > 1e5) req.destroy(); });
    req.on("end", () => {
      try {
        const marcadas = new Set(JSON.parse(corpo).paginas);
        salvar(cartas.filter((c) => marcadas.has(c.pagina) && !["igual", "ignorada"].includes(c.situacao))
          .map((c) => ({ pagina: c.pagina, id: c.banco?.id ?? null, nome: c.banco?.name ?? c.canva.nome, situacao: c.situacao })));
        responder(200, "ok");
      } catch { responder(400, "Seleção inválida."); }
    });
  });
  return servidor;
}

async function main() {
  const args = process.argv.slice(2);
  const pasta = args.includes("--pasta") ? resolve(args[args.indexOf("--pasta") + 1] ?? "") : SAIDA;
  const pdf = maisRecente(pasta, ".pdf"), zip = maisRecente(pasta, ".zip");
  console.log(`PDF: ${pdf}\nZIP: ${zip}\nLendo as cartas...`);
  const banco = JSON.parse(readFileSync(SEED_CARDS_JSON_PATH, "utf8")).cards;
  const assinatura = assinar([pdf, zip, SEED_CARDS_JSON_PATH]);
  const r = await conferir({ pdf, zip, banco, pastaImagens: PUBLIC_CARDS_IMG_DIR, ignorar: lerIgnoradas() });
  const html = montarRelatorio({ ...r, origem: `${basename(pdf)} e ${basename(zip)}, conferidos em ${new Date().toLocaleString("pt-BR")}` });
  mkdirSync(SAIDA, { recursive: true });
  writeFileSync(join(SAIDA, "relatorio.html"), html);

  const n = r.resumo;
  console.log(`\nMudança de jogo: ${n.jogo} (${n.soAlvo} só pela palavra "alvo")\nSó redação:      ${n.redacao}\nSó imagem:       ${n.soImagem}\nIguais:          ${n.iguais}\nImagens novas, no total: ${n.imagem}\nNovas: ${n.novas}  Renomeadas: ${n.renomeadas}  Ignoradas: ${n.ignoradas}  Sumiram: ${n.sumiram}`);
  console.log(`\nRelatório: ${join(SAIDA, "relatorio.html")}`);
  if (args.includes("--sem-abrir")) return;

  const salvar = (cartas) => {
    writeFileSync(join(SAIDA, "aprovadas.json"), JSON.stringify({ salvoEm: new Date().toISOString(), pdf, zip, assinatura, cartas }, null, 2) + "\n");
    console.log(`Seleção salva: ${cartas.length} cartas em canva-export/aprovadas.json\nPara levar ao site, feche esta janela e rode aplicar-cartas.bat.`);
  };
  const servidor = criarServidor({ html, cartas: r.cartas, salvar });
  servidor.listen(0, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${servidor.address().port}/`;
    console.log(`\nAbrindo ${url}\nDeixe esta janela aberta até salvar a seleção. Para sair, feche a janela ou aperte Ctrl+C.`);
    if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((erro) => { console.error(`\n${erro.message}`); process.exitCode = 1; });
}
