// tools/canva: comparacao com o banco, imagens, relatorio e gravacao da selecao.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import sharp from "sharp";
import { comparar, nomeDoBanco, resumir } from "../tools/canva/comparar.js";
import { compararEfeito, diferenca } from "../tools/canva/redacao.js";
import { compararImagens, lerZip } from "../tools/canva/imagens.js";
import { montarRelatorio } from "../tools/canva/relatorio.js";
import { criarServidor } from "../tools/canva/conferir.js";

const foto = JSON.parse(readFileSync(new URL("./fixtures/canva/comparacao.json", import.meta.url), "utf8"));
const canva = foto.canva.map((c) => ({ ...c, colors: null }));

// As 34 mudancas de jogo achadas na comparacao manual (secao 2 do documento).
const MUDANCAS_DE_JOGO = [
  "Burnout", "Fenrir", "Spark", "Kimera",
  "Conversão Automática", "Investida Feroz", "Persistência da Carpa", "Enfermidade Pulsante", "Medida Restritiva",
  "Troca Equivalente", "Manifestar o Mistério", "Compra Abissal", "Cerimônia Fúnebre", "Veneno Carmesim",
  "Resetar ao Padrão", "Troca Instantânea", "Naturalizar Terreno", "Otimizar Recursos", "Ordem do Caçador",
  "Planejar Emboscada", "Tensão Alternada", "Desenvolvimento Inesperado", "Reforço perene", "Neutralizar o Alvo",
  "Crematório", "Retroalimentar", "Iniciais Heresias",
  "Segundo Sol", "Hostilidade Superior", "Sétima Lua Cheia", "Reerguer", "Expansão Voltaica", "Sentido Rapina", "Liberdade Condicional",
];

test("acha as mesmas 34 mudanças de jogo da comparação manual, nem mais nem menos", () => {
  const r = comparar({ canva, banco: foto.banco });
  const achadas = r.cartas.filter((c) => c.situacao === "jogo" && !c.soAlvo).map((c) => c.banco.name);
  assert.equal(MUDANCAS_DE_JOGO.length, 34);
  assert.deepEqual(achadas.sort(), [...MUDANCAS_DE_JOGO].sort());
  assert.deepEqual(r.sumiram, [], "DROPs não contam como sumidas");
  const { novas, renomeadas, redacao, iguais } = resumir(r);
  assert.deepEqual({ novas, renomeadas, redacao, iguais }, { novas: 0, renomeadas: 1, redacao: 32, iguais: 15 });
  assert.equal(resumir(r).soAlvo + redacao, 56, "a retirada de \"alvo\" saiu do grupo de redação");
  assert.equal(resumir(r).jogo, 34 + resumir(r).soAlvo);
});

test("valores antigo → novo dos campos", () => {
  const r = comparar({ canva, banco: foto.banco });
  const campos = (id) => r.cartas.find((c) => c.banco.id === id).mudancas.filter((m) => m.campo !== "effect").map((m) => [m.rotulo, m.antigo, m.novo]);
  assert.deepEqual(campos("AE-0001"), [["Vida", 38, 40]]);
  assert.deepEqual(campos("REA-0004"), [["Custo", 1, 2]]);
  assert.deepEqual(campos("ACO-0014"), [["Tipo", "Ação", "Reação"], ["Subtipo", "ofensiva", "especial"], ["Custo", 4, 1], ["Dano", 3, null]]);
  assert.deepEqual(campos("ACO-0023"), [["Nome", "Iniciais Heresias", "Iniciar Heresias"]]);
});

test("avisos: nome antigo no efeito, erro de digitação e espaço que falta", () => {
  const avisos = comparar({ canva, banco: foto.banco }).cartas.flatMap((c) => c.avisos).filter((a) => !a.includes('palavra "alvo"'));
  assert.equal(avisos.length, 3);
  assert.ok(avisos.some((a) => a.includes("Iniciais Heresias")));
  assert.ok(avisos.some((a) => a.includes("respecitvo → respectivo")));
  assert.ok(avisos.some((a) => a.includes('"aoAlter"')));
});

const banco = [
  { id: "ACE-0001", name: "Bola de Fogo", type: "Ação", subtype: "especial", colors: ["Vermelho"], cost: 1, attributes: {}, effect: "O Alter Ego alvo perderá 2 Pontos de Vida." },
  { id: "TAS-0010", name: "Descarte de Amostras", type: "Tática", subtype: "superior", colors: ["Roxo"], cost: 2, attributes: {}, effect: null },
  { id: "82", name: "Drop Vermelho", type: "Drop", subtype: null, colors: ["Vermelho"], cost: null, attributes: {}, effect: null },
];
const bola = { pagina: 1, nome: "BOLA DE FOGO", type: "Ação", subtype: "especial", cost: 1, attributes: {}, colors: ["Vermelho"], effect: banco[0].effect, avisos: [] };

test("nova, ignorada, repetida e sumida", () => {
  const nova = { ...bola, pagina: 2, nome: "ARABELLA", type: "Alter Ego", subtype: null, cost: null, attributes: { vida: 36, ataque: 4, defesa: 1 } };
  const r = comparar({ canva: [bola, nova, { ...bola, pagina: 3, nome: "PEQUENA CRISE" }, { ...bola, pagina: 4 }], banco, ignorar: ["Pequena Crise"] });
  assert.deepEqual(r.cartas.map((c) => c.situacao), ["igual", "nova", "ignorada", "nova"]);
  assert.equal(r.cartas[1].marcada, false, "Alter Ego novo não vem marcado");
  assert.ok(r.cartas[0].avisos.includes("Nome repetido em mais de uma página."));
  assert.deepEqual(r.sumiram.map((c) => c.id), ["TAS-0010"]);
});

test("cor diferente é mudança de jogo; campo não lido não é mudança", () => {
  const muda = (extra) => comparar({ canva: [{ ...bola, ...extra }], banco }).cartas[0];
  assert.deepEqual(muda({ colors: ["Azul"] }).mudancas.map((m) => [m.rotulo, m.classe]), [["Cor", "jogo"]]);
  assert.equal(muda({ cost: null, colors: null }).situacao, "igual");
});

test("efeito: redação, alcance e jogo", () => {
  const c = { name: "Teste", cost: 3 };
  const ver = (a, b) => compararEfeito(a, b, c, c);
  assert.deepEqual(ver("Destrua a Tática alvo em campo.", "Destrua uma Tática em campo."), { classe: "jogo", alcance: false, soAlvo: true });
  assert.deepEqual(ver("O Alter Ego alvo perderá 2 Pontos de Vida.", "O Alter Ego de um oponente perderá 2 Pontos de Vida."), { classe: "jogo", alcance: true, soAlvo: true });
  assert.equal(ver("Compre uma carta.", "Compre duas cartas.").classe, "jogo");
  assert.equal(ver("Desative esta carta: Compre uma carta.", "Em qualquer turno, desative esta carta: Compre uma carta.").classe, "jogo");
  assert.equal(ver("Compre uma carta, em seguida, descarte uma carta.", "Compre uma carta. Se fizer isso, descarte uma carta.").classe, "jogo");
  assert.equal(ver("O Alter Ego de cada oponente perderá 1 Ponto de Vida.", "O Alter Ego de um oponente perderá 1 Ponto de Vida.").classe, "jogo");
  assert.equal(ver("Compre uma carta.", "Transpor (O custo.)\n\nCompre uma carta.").classe, "jogo", "ganhou palavra-chave");
  // "exceto por ela mesma" so e redacao quando o custo dela ja a deixa de fora.
  const a = "Pegue uma carta de custo 2 ou menor, exceto por Teste.", b = "Pegue uma carta de custo 2 ou menor.";
  assert.equal(ver(a, b).classe, "redacao");
  assert.equal(compararEfeito(a, b, { ...c, cost: 2 }, { ...c, cost: 2 }).classe, "jogo");
});

test("aviso nas cartas que ainda usam a palavra \"alvo\", sem contar o nome da carta", () => {
  const com = comparar({ canva, banco: foto.banco }).cartas.filter((c) => c.avisos.some((a) => a.includes('palavra "alvo"'))).map((c) => c.banco.name);
  assert.deepEqual(com.sort(), ["A qualquer custo", "Extorção", "Segunda Chance", "Sifão de Vida", "Silêncio", "Sinal de Alerta", "Trilha de Expedição", "Veneno Carmesim", "Vitalidade Feroz"]);
});

test("diferença palavra a palavra e nome em maiúsculas", () => {
  assert.deepEqual(diferenca("Compre uma carta.", "Compre duas cartas."), [
    { tipo: "igual", texto: "Compre" }, { tipo: "saiu", texto: "uma carta." }, { tipo: "entrou", texto: "duas cartas." },
  ]);
  assert.equal(nomeDoBanco("RETAGUARDA DA MATILHA"), "Retaguarda da Matilha");
});

/** Carta de mentira: arte + faixa clara + um "numero" pequeno. */
const imagem = (arte, numeroX, largura = 815, altura = 1110) => sharp({ create: { width: 815, height: 1110, channels: 3, background: arte } })
  .composite([
    { input: { create: { width: 650, height: 50, channels: 3, background: "#eeeeee" } }, left: 80, top: 900 },
    { input: { create: { width: 8, height: 26, channels: 3, background: "#ffffff" } }, left: numeroX, top: 188 },
  ]).png().toBuffer().then((b) => sharp(b).resize(largura, altura, { fit: "fill" }).jpeg({ quality: 85 }).toBuffer());

test("imagem: tamanho e JPEG não contam; um número trocado conta; arte trocada é arte nova", async () => {
  const nova = await imagem("#203040", 120);
  const igual = await compararImagens(nova, await imagem("#203040", 120, 660, 900));
  assert.deepEqual([igual.mudou, igual.arteNova], [false, false]);
  const numero = await compararImagens(nova, await imagem("#203040", 150, 660, 900));
  assert.deepEqual([numero.mudou, numero.arteNova], [true, false]);
  assert.equal((await compararImagens(nova, await imagem("#c04020", 120))).arteNova, true);
});

test("ZIP: ordem pelo número da página, não pela ordem alfabética", () => {
  const dir = mkdtempSync(join(tmpdir(), "canva-"));
  try {
    const zip = new AdmZip();
    for (const n of [11, 1, 9, 3]) zip.addFile(`${n}.png`, Buffer.from(String(n)));
    zip.addFile("leia.txt", Buffer.from("x"));
    writeFileSync(join(dir, "a.zip"), zip.toBuffer());
    assert.deepEqual(lerZip(join(dir, "a.zip")).map((i) => i.dados.toString()), ["1", "3", "9", "11"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("relatório: escapa o texto das cartas e marca o que saiu e o que entrou", () => {
  const r = comparar({ canva: [{ ...bola, effect: "Compre <b>uma</b> carta." }], banco });
  const html = montarRelatorio({ ...r, avisos: [], resumo: resumir(r), origem: "teste" });
  assert.ok(!html.includes("<b>uma"));
  assert.ok(html.includes("<ins>Compre &lt;b&gt;uma"));
});

test("salvar seleção: grava só as cartas marcadas e recusa pedido de outro site", async () => {
  const r = comparar({ canva: [{ ...bola, cost: 2 }, { ...bola, pagina: 2, nome: "DESCARTE DE AMOSTRAS", type: "Tática", subtype: "superior", cost: 2, colors: ["Roxo"], effect: null }], banco });
  let salvas = null;
  const servidor = criarServidor({ html: "ok", cartas: r.cartas, salvar: (c) => { salvas = c; } });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  const { port } = servidor.address();
  const enviar = (headers) => new Promise((ok, falha) => {
    const pedido = request({ host: "127.0.0.1", port, path: "/aprovadas", method: "POST", headers }, (res) => { res.resume(); ok(res.statusCode); });
    pedido.on("error", falha);
    pedido.end(JSON.stringify({ paginas: [1, 2, 99] }));
  });
  try {
    assert.equal(await enviar({ Origin: "http://exemplo.test" }), 403);
    assert.equal(await enviar({ Host: "exemplo.test" }), 403);
    assert.equal(salvas, null);
    assert.equal(await enviar({ Origin: `http://127.0.0.1:${port}` }), 200);
    assert.deepEqual(salvas, [{ pagina: 1, id: "ACE-0001", nome: "Bola de Fogo", situacao: "jogo" }], "carta igual não entra");
  } finally {
    servidor.close();
  }
});
