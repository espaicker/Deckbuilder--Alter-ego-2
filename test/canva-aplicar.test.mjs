// tools/canva/aplicar.js: leva as cartas aprovadas ao banco e as imagens, com backup e desfazer.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { aplicar, aplicarNoBanco, criarCarta, desfazer, escolher, fazerBackup, gravar, listaParaSimulador, mudarCarta, palavrasChave, planejar, proximoId, testarSite, ultimoBackup } from "../tools/canva/aplicar.js";
import { comparar } from "../tools/canva/comparar.js";

const foto = JSON.parse(readFileSync(new URL("./fixtures/canva/comparacao.json", import.meta.url), "utf8"));
const { colors, types, known_keywords } = JSON.parse(readFileSync(new URL("../src/data/modelo_cartas.json", import.meta.url), "utf8"));
const bancoDaFoto = () => ({ colors, types, known_keywords, cards: structuredClone(foto.banco) });
const corDoBanco = new Map(foto.banco.map((c) => [c.name.toLowerCase(), c.colors]));
const canva = foto.canva.map((c) => ({ avisos: [], ...c, colors: c.colors ?? corDoBanco.get((c.nome ?? "").toLowerCase()) ?? null }));
const comparadas = () => comparar({ canva: structuredClone(canva), banco: foto.banco }).cartas;
const aprovar = (cartas) => cartas.filter((c) => c.situacao !== "igual").map((c) => ({ pagina: c.pagina, id: c.banco?.id ?? null, nome: c.canva.nome, situacao: c.situacao }));

async function comPasta(fn) {
  const raiz = mkdtempSync(join(tmpdir(), "canva-aplicar-"));
  try { return await fn(raiz); } finally { rmSync(raiz, { recursive: true, force: true }); }
}

test("depois de aplicar tudo, uma nova comparação não acha mais nada", () => {
  const cartas = comparadas(), dados = bancoDaFoto();
  const escolhas = escolher({ aprovadas: aprovar(cartas), cartas, ids: dados.cards.map((c) => c.id) });
  const { dados: novo, faltando, diferentes } = aplicarNoBanco(dados, escolhas);
  assert.deepEqual([faltando, diferentes], [[], []]);
  assert.deepEqual(novo.cards.map((c) => c.id), dados.cards.map((c) => c.id), "IDs e ordem não mudam");
  assert.deepEqual(comparar({ canva, banco: novo.cards }).cartas.filter((c) => c.situacao !== "igual").map((c) => c.canva.nome), []);
  assert.equal(novo.cards.find((c) => c.id === "ACO-0023").name, "Iniciar Heresias");
  assert.deepEqual(dados, bancoDaFoto(), "o banco recebido não é alterado");
});

test("só as cartas aprovadas mudam", () => {
  const cartas = comparadas(), dados = bancoDaFoto();
  const uma = aprovar(cartas).filter((a) => a.id === "ACE-0001");
  const { dados: novo } = aplicarNoBanco(dados, escolher({ aprovadas: uma, cartas, ids: [] }));
  assert.deepEqual(novo.cards.filter((c, i) => JSON.stringify(c) !== JSON.stringify(dados.cards[i])).map((c) => c.id), ["ACE-0001"]);
});

test("recusa seleção que não corresponde mais à página", () => {
  const cartas = comparadas(), [a] = aprovar(cartas);
  assert.throws(() => escolher({ aprovadas: [{ ...a, id: "ACO-9999" }], cartas, ids: [] }), /não é mais a que você aprovou/);
  assert.throws(() => escolher({ aprovadas: [{ ...a, situacao: "imagem" }], cartas, ids: [] }), /não é mais a que você aprovou/);
});

test("mudar carta: atributo que entra e que sai, palavras-chave e estado oculto", () => {
  const c = { id: "X", name: "X", cost: 1, attributes: { ataque: 2 }, effect: "a", keywords: ["Exumar"], hidden: true };
  const m = mudarCarta(c, [{ campo: "attributes.ataque", novo: null }, { campo: "attributes.defesa", novo: 3 }, { campo: "effect", novo: "Transpor (O custo.)\n\nReativar." }], known_keywords);
  assert.deepEqual(m, { ...c, attributes: { defesa: 3 }, effect: "Transpor (O custo.)\n\nReativar.", keywords: ["Reativar", "Transpor"] });
  assert.deepEqual(mudarCarta(c, [{ campo: "cost", novo: 2 }], known_keywords).keywords, ["Exumar"], "sem mudança no efeito, ficam como estão");
  assert.deepEqual(palavrasChave("Ativar e Transporte", known_keywords), []);
});

test("carta nova: próximo ID do prefixo; Alter Ego novo entra oculto; leitura incompleta é recusada", () => {
  const nova = { pagina: 7, nome: "GOLPE DE TESTE", type: "Ação", subtype: "ofensiva", cost: 2, colors: ["Azul"], attributes: { ataque: 1 }, effect: "Exumar.", avisos: [] };
  assert.equal(proximoId(nova, ["ACO-0001", "ACO-0024", "ACD-0090"]), "ACO-0025");
  assert.equal(proximoId({ type: "Tática", subtype: "básico" }, []), "TAB-0001");
  assert.throws(() => proximoId({ nome: "X", type: "Tática", subtype: "básica" }, []), /qual ID/);
  assert.deepEqual(criarCarta(nova, "ACO-0025", bancoDaFoto()), { id: "ACO-0025", name: "Golpe de Teste", type: "Ação", subtype: "ofensiva", colors: ["Azul"], cost: 2, attributes: { ataque: 1 }, effect: "Exumar.", keywords: ["Exumar"] });
  const ae = criarCarta({ ...nova, type: "Alter Ego", subtype: null, cost: null, attributes: { vida: 30, ataque: 3, defesa: 1 } }, "AE-0006", bancoDaFoto());
  assert.deepEqual([ae.hidden, ae.cost], [true, null]);
  assert.throws(() => criarCarta({ ...nova, cost: null, colors: null }, "ACO-0025", bancoDaFoto()), /falta cor, custo/);
  // Duas novas do mesmo tipo nao recebem o mesmo ID.
  const duas = [1, 2].map((pagina) => ({ pagina, canva: nova, banco: null, mudancas: [], situacao: "nova" }));
  assert.deepEqual(escolher({ aprovadas: duas.map((c) => ({ pagina: c.pagina, id: null, nome: "x", situacao: "nova" })), cartas: duas, ids: ["ACO-0024"] }).map((e) => e.id), ["ACO-0025", "ACO-0026"]);
});

/** Site de mentira com as duas copias do banco e das imagens. */
function montarSite(raiz) {
  const paths = {
    SEED_CARDS_JSON_PATH: join(raiz, "src", "modelo_cartas.json"), CARDS_JSON_PATH: join(raiz, "server", "modelo_cartas.json"),
    PUBLIC_CARDS_IMG_DIR: join(raiz, "public"), CARDS_IMG_DIR: join(raiz, "assets"), BACKUPS_DIR: join(raiz, "backups"),
  };
  for (const d of ["src", "server", "public", "assets"]) mkdirSync(join(raiz, d));
  const texto = JSON.stringify(bancoDaFoto(), null, 2);
  writeFileSync(paths.SEED_CARDS_JSON_PATH, texto + "\n");
  writeFileSync(paths.CARDS_JSON_PATH, texto);
  for (const d of [paths.PUBLIC_CARDS_IMG_DIR, paths.CARDS_IMG_DIR]) writeFileSync(join(d, "ACE-0001.jpg"), "imagem antiga");
  return paths;
}
const retrato = (raiz) => Object.fromEntries(["src", "server", "public", "assets"].flatMap((d) => readdirSync(join(raiz, d)).sort().map((n) => [`${d}/${n}`, readFileSync(join(raiz, d, n)).toString("base64")])));

async function planoDeTeste(paths) {
  const cartas = comparadas().filter((c) => ["ACE-0001", "ACO-0023"].includes(c.banco?.id));
  for (const c of cartas) c.imagem = { mudou: true };
  const png = await sharp({ create: { width: 815, height: 1110, channels: 3, background: "#aa3311" } }).png().toBuffer();
  const imagens = []; for (const c of cartas) imagens[c.pagina - 1] = { dados: png };
  return planejar({ aprovadas: aprovar(cartas), cartas, imagens, paths });
}

test("planejar: as duas cópias do banco e das imagens, sem gravar nada", () => comPasta(async (raiz) => {
  const paths = montarSite(raiz), antes = retrato(raiz);
  const plano = await planoDeTeste(paths);
  assert.deepEqual(retrato(raiz), antes);
  assert.equal(plano.arquivos.length, 6);
  assert.deepEqual(plano.avisos, []);
  gravar(plano.arquivos);
  const [a, b] = [paths.SEED_CARDS_JSON_PATH, paths.CARDS_JSON_PATH].map((p) => readFileSync(p, "utf8"));
  assert.equal(a, b + "\n", "cada arquivo mantém o seu final");
  const m = await sharp(join(paths.PUBLIC_CARDS_IMG_DIR, "ACO-0023.jpg")).metadata();
  assert.deepEqual([m.format, m.width, m.height], ["jpeg", 815, 1110]);
}));

test("avisa quando o admin local tinha outro valor ou não tem a carta", () => comPasta(async (raiz) => {
  const paths = montarSite(raiz), dados = bancoDaFoto();
  dados.cards = dados.cards.filter((c) => c.id !== "ACO-0023");
  dados.cards.find((c) => c.id === "ACE-0001").effect = "Editado no painel.";
  writeFileSync(paths.CARDS_JSON_PATH, JSON.stringify(dados));
  const { avisos } = await planoDeTeste(paths);
  assert.equal(avisos.length, 2);
  assert.match(avisos[0], /ficam de fora dele: ACO-0023/);
  assert.match(avisos[1], /admin local.*ACE-0001/);
}));

test("aplicar: com os testes passando, fica; o --desfazer volta byte a byte", () => comPasta(async (raiz) => {
  const paths = montarSite(raiz), antes = retrato(raiz), { arquivos } = await planoDeTeste(paths);
  const r = await aplicar({ arquivos, pastaBackups: paths.BACKUPS_DIR, testar: async () => ({ total: 3, falhas: [] }) });
  assert.notDeepEqual(retrato(raiz), antes);
  assert.equal(ultimoBackup(paths.BACKUPS_DIR), r.pasta);
  desfazer(r.pasta);
  assert.deepEqual(retrato(raiz), antes, "imagem criada some, o resto volta");
  assert.equal(ultimoBackup(paths.BACKUPS_DIR), null, "não desfaz duas vezes");
}));

test("aplicar: teste que falha ou gravação que quebra no meio desfaz tudo", () => comPasta(async (raiz) => {
  const paths = montarSite(raiz), antes = retrato(raiz), { arquivos } = await planoDeTeste(paths);
  await assert.rejects(aplicar({ arquivos, pastaBackups: paths.BACKUPS_DIR, testar: async () => ({ total: 3, falhas: [{ arquivo: "x.test.mjs", saida: "" }] }) }), /x\.test\.mjs[\s\S]*Desfiz tudo/);
  assert.deepEqual(retrato(raiz), antes);
  const quebrado = [...arquivos, { destino: join(raiz, "nao-existe", "a.jpg"), conteudo: Buffer.from("x") }];
  await assert.rejects(aplicar({ arquivos: quebrado, pastaBackups: paths.BACKUPS_DIR, testar: async () => assert.fail("não devia testar") }), /Desfiz tudo/);
  assert.deepEqual(retrato(raiz), antes);
}));

test("desfazer: se um arquivo foi editado depois, não toca em nenhum", () => comPasta(async (raiz) => {
  const paths = montarSite(raiz), { arquivos } = await planoDeTeste(paths);
  const pasta = fazerBackup(arquivos, paths.BACKUPS_DIR);
  gravar(arquivos);
  writeFileSync(paths.CARDS_JSON_PATH, "edição mais nova");
  const depois = retrato(raiz);
  assert.throws(() => desfazer(pasta), /não desfiz nada/);
  assert.deepEqual(retrato(raiz), depois);
}));

test("testarSite: o que falha roda de novo sozinho; só a falha repetida conta", () => comPasta(async (raiz) => {
  mkdirSync(join(raiz, "test"));
  const escrever = (nome, corpo) => writeFileSync(join(raiz, "test", nome), corpo);
  escrever("bom.test.mjs", "import test from 'node:test'; test('ok', () => {});");
  escrever("ruim.test.mjs", "import test from 'node:test'; test('nao', () => { throw new Error('quebrou'); });");
  escrever("porta.test.mjs", "import test from 'node:test'; import { existsSync, writeFileSync } from 'node:fs'; test('segunda', () => { if (!existsSync('ja')) { writeFileSync('ja', ''); throw new Error('porta'); } });");
  const r = await testarSite(raiz);
  assert.equal(r.total, 3);
  assert.deepEqual(r.falhas.map((f) => f.arquivo), ["ruim.test.mjs"]);
  assert.match(r.falhas[0].saida, /quebrou/);
  assert.ok(existsSync(join(raiz, "ja")));
}));

test("lista para o simulador: mudança de jogo com antes e depois; redação só pelo nome", () => {
  const cartas = comparadas();
  const texto = listaParaSimulador(escolher({ aprovadas: aprovar(cartas), cartas, ids: [] }), "teste");
  assert.match(texto, /## ACO-0023 · Iniciar Heresias/);
  assert.match(texto, /## ACE-0001 · Bola de Fogo[\s\S]*?> O Alter Ego alvo perderá[\s\S]*?> O Alter Ego de um oponente perderá/);
  assert.match(texto, /## Só redação[\s\S]*- TAS-0010 · Descarte de Amostras/);
});
