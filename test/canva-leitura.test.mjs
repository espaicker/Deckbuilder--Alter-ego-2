// tools/canva: leitura do PDF do Canva (texto por posicao) e cor pela imagem.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { lerPdf, montarCarta, montarLinhas, semRepetidos } from "../tools/canva/lerPdf.js";
import { CORES, corMaisProxima, lerCores } from "../tools/canva/cores.js";

// Paginas reais do Canva, com as copias de contorno que ele exporta.
const paginas = new Map(
  JSON.parse(readFileSync(new URL("./fixtures/canva/paginas.json", import.meta.url), "utf8")).map((p) => [p.numero, p]),
);
const carta = (n) => montarCarta(paginas.get(n));
const campos = ({ nome, type, subtype, cost, attributes, avisos }) => ({ nome, type, subtype, cost, attributes, avisos });

test("Alter Ego: Vida em cima, Dano à esquerda e Resistência à direita", () => {
  assert.deepEqual(campos(carta(1)), {
    nome: "BURNOUT", type: "Alter Ego", subtype: null, cost: null,
    attributes: { vida: 40, ataque: 5, defesa: 0 }, avisos: [],
  });
  assert.equal(carta(1).effect.split("\n\n").length, 2, "duas habilidades, dois parágrafos");
  assert.ok(carta(1).effect.endsWith("pagando o seu custo até o final do turno."));
});

test("cartas do deck: custo, atributo, tipo e subtipo", () => {
  assert.deepEqual(campos(carta(8)), { nome: "ROMPE DEFESA", type: "Ação", subtype: "defensiva", cost: 2, attributes: { defesa: 1 }, avisos: [] });
  assert.deepEqual(campos(carta(32)), { nome: "SOBRECARGA", type: "Ação", subtype: "ofensiva", cost: 3, attributes: { ataque: 0 }, avisos: [] });
  assert.deepEqual(campos(carta(96)), { nome: "TROCA EQUIVALENTE", type: "Reação", subtype: "ofensiva", cost: 3, attributes: { ataque: 2 }, avisos: [] });
  assert.deepEqual(campos(carta(105)), { nome: "DESCARTE DE AMOSTRAS", type: "Tática", subtype: "superior", cost: 2, attributes: {}, avisos: [] });
});

test("efeito: ordem visual, mesmo com os blocos fora de ordem no PDF", () => {
  assert.equal(carta(20).effect, "Anexe esta carta ao seu Alter Ego.\n\nAo anexar, o Alter Ego de um jogador perderá 1 Ponto de Vida.");
  assert.ok(carta(14).effect.startsWith("Improvisar (Se esta carta"));
});

test("efeito: palavra partida em pedaços volta inteira e nada gruda na quebra de linha", () => {
  const { effect } = carta(70);
  assert.ok(effect.includes("Revela as quatro cartas"));
  assert.ok(effect.includes("com o seu custo de DROP reduzido em 2."));
  assert.ok(carta(32).effect.includes("se você tiver cinco ou mais cartas na sua mão, Sobrecarga ganhará"));
});

test("página sem texto é pulada", () => assert.equal(carta(106), null));

test("número que falta vira aviso, não palpite", () => {
  const p = paginas.get(8);
  const semCusto = montarCarta({ ...p, itens: p.itens.filter((i) => i.texto !== "02") });
  assert.equal(semCusto.cost, null);
  assert.deepEqual(semCusto.avisos, ["Custo não foi lido."]);
  const semNome = montarCarta({ ...p, itens: p.itens.filter((i) => i.texto !== "ROMPE DEFESA") });
  assert.equal(semNome.nome, null);
  assert.deepEqual(semNome.avisos, ["Nome não foi lido."]);
});

test("semRepetidos tira só a cópia no mesmo lugar", () => {
  const i = (texto, x, y) => ({ texto, x, y, largura: 0.1, altura: 0.02 });
  assert.equal(semRepetidos([i("a", 0.1, 0.1), i("a", 0.1, 0.1), i("a", 0.1, 0.5)]).length, 2);
  assert.deepEqual(montarLinhas([i("b", 0.3, 0.1), i("a", 0.1, 0.1)]).map((l) => l.texto), ["a b"]);
});

/** PDF minimo com uma lista de textos por pagina: prova a leitura do arquivo de verdade. */
function pdfMinimo(paginasTexto) {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", null, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  const kids = [];
  for (const textos of paginasTexto) {
    const fluxo = textos.map(([t, x, y, h]) => `BT /F1 ${h} Tf ${x} ${y} Td (${t}) Tj ET`).join("\n");
    objetos.push(`<< /Length ${Buffer.byteLength(fluxo, "latin1")} >>\nstream\n${fluxo}\nendstream`);
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 195.75 266.25] /Contents ${objetos.length} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    kids.push(`${objetos.length} 0 R`);
  }
  objetos[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let pdf = "%PDF-1.4\n";
  const pos = objetos.map((o, n) => { const p = pdf.length; pdf += `${n + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "latin1");
}

test("lerPdf: abre um PDF e separa o texto por página", async () => {
  const dir = mkdtempSync(join(tmpdir(), "canva-"));
  try {
    const arquivo = join(dir, "cartas.pdf");
    writeFileSync(arquivo, pdfMinimo([
      [["01", 28, 223, 9], ["O Alter Ego de um oponente", 40, 80, 6], ["perderá 2 Pontos de Vida.", 45, 72, 6], ["BOLA DE FOGO", 70, 50, 8], ["AÇÃO", 67, 31, 6], ["ESPECIAL", 121, 31, 6]],
      [],
    ]));
    const [p1, p2] = (await lerPdf(arquivo)).map(montarCarta);
    assert.deepEqual(p1, {
      pagina: 1, nome: "BOLA DE FOGO", type: "Ação", subtype: "especial", cost: 1, attributes: {},
      effect: "O Alter Ego de um oponente perderá 2 Pontos de Vida.", avisos: [],
    });
    assert.equal(p2, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const W = 815, H = 1110;
const imagem = (camadas) => sharp({ create: { width: W, height: H, channels: 3, background: "#101010" } })
  .composite(camadas.map(([rgb, left, top, width, height]) => ({
    input: { create: { width, height, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }, left, top,
  }))).png().toBuffer();

test("cor: anel do custo nas cartas do deck, pontas da barra nos Alter Egos, fundo nas DROPs", async () => {
  assert.deepEqual(await lerCores(await imagem([[CORES.Roxo, 60, 60, 145, 145]]), "deck"), { colors: ["Roxo"], aviso: null });
  const barra = await imagem([[[247, 53, 51], 221, 903, 180, 52], [[8, 187, 97], 401, 903, 195, 52]]);
  assert.deepEqual(await lerCores(barra, "alterEgo"), { colors: ["Vermelho", "Verde"], aviso: null });
  assert.deepEqual(await lerCores(await imagem([[CORES.Azul, 0, 0, W, H]]), "drop"), { colors: ["Azul"], aviso: null });
});

test("cor incerta vira aviso", async () => {
  assert.equal(corMaisProxima([128, 128, 128]), null);
  const sem = await lerCores(await imagem([]), "deck");
  assert.equal(sem.colors, null);
  assert.match(sem.aviso, /incerta/);
  const duas = await lerCores(await imagem([[CORES.Roxo, 60, 60, 40, 145], [CORES.Azul, 180, 60, 40, 145]]), "deck");
  assert.match(duas.aviso, /Roxo ou Azul/);
});
