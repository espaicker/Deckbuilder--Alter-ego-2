// tools/canva/publicar.js: leva ao site publicado o que ja foi aplicado no projeto.
// Conversa com um servidor de verdade, com dados numa pasta temporaria.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import sharp from "sharp";
import { fazerBackup, gravar } from "../tools/canva/aplicar.js";
import { criarCliente, criarLeitor, desfazerEnvio, enviar, guardarPublicado, lerEndereco, lerPendentes, marcarPublicadas, planejarEnvio, ultimoEnvio } from "../tools/canva/publicar.js";
import { compararImagens } from "../tools/canva/imagens.js";
import { PROJECT_ROOT, SEED_CARDS_JSON_PATH } from "../server/lib/paths.js";

const SENHA = "senha-so-do-teste";
const raiz = mkdtempSync(join(tmpdir(), "canva-publicar-"));
const semEspera = { espera: 1, limite: 15000 };
let servidor, cliente, site;

const escutar = async (s) => { s.listen(0, "127.0.0.1"); await once(s, "listening"); return s.address().port; };
const figura = (cor) => sharp({ create: { width: 815, height: 1110, channels: 3, background: cor } }).jpeg({ quality: 90 }).toBuffer();
const mesma = async (a, b) => !(await compararImagens(a, b)).mudou;

before(async () => {
  const livre = createServer(); const porta = await escutar(livre); livre.close();
  site = `http://127.0.0.1:${porta}`;
  servidor = spawn(process.execPath, ["server/index.js"], {
    cwd: PROJECT_ROOT, stdio: "ignore",
    env: { ...process.env, PORT: String(porta), NODE_ENV: "test", DATA_DIR: join(raiz, "publicado"), JWT_SECRET: "jwt-do-teste", ADMIN_USERNAME: "admin", ADMIN_PASSWORD: SENHA, BACKUP_ENABLED: "false" },
  });
  for (let i = 0; i < 150; i++) {
    if (await fetch(`${site}/api/health`).then((r) => r.ok, () => false)) break;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  cliente = criarCliente(site, semEspera);
  await cliente.entrar("admin", SENHA);
});
after(async () => {
  if (servidor.exitCode === null) { servidor.kill(); await once(servidor, "exit"); }
  rmSync(raiz, { recursive: true, force: true });
});

/** Projeto de mentira onde ja se aplicou: `mudar(cards)` altera o banco e `cartas` diz o que foi aprovado. */
function projeto(nome, { mudar, cartas, imagens = {} }) {
  const base = join(raiz, nome);
  const paths = { SEED_CARDS_JSON_PATH: join(base, "modelo_cartas.json"), PUBLIC_CARDS_IMG_DIR: join(base, "img"), BACKUPS_DIR: join(base, "backups") };
  mkdirSync(paths.PUBLIC_CARDS_IMG_DIR, { recursive: true });
  const dados = JSON.parse(readFileSync(SEED_CARDS_JSON_PATH, "utf8"));
  writeFileSync(paths.SEED_CARDS_JSON_PATH, JSON.stringify(dados));
  mudar(dados.cards);
  const arquivos = [{ destino: paths.SEED_CARDS_JSON_PATH, conteudo: Buffer.from(JSON.stringify(dados)) },
    ...Object.entries(imagens).map(([id, conteudo]) => ({ destino: join(paths.PUBLIC_CARDS_IMG_DIR, `${id}.jpg`), conteudo }))];
  fazerBackup(arquivos, paths.BACKUPS_DIR, new Date(), cartas);
  gravar(arquivos);
  const planejar = () => planejarEnvio({ pendentes: lerPendentes(paths).cartas, banco: dados.cards, pastaImagens: paths.PUBLIC_CARDS_IMG_DIR, cliente });
  const guardar = (plano) => guardarPublicado({ plano, site, pastaBackups: paths.BACKUPS_DIR, aplicacoes: lerPendentes(paths).pastas });
  return { paths, planejar, guardar };
}
const acha = (cards, id) => cards.find((c) => c.id === id);
const publicada = async (id) => acha(await cliente.cartas(), id);

test("endereço: só a origem, e só https fora desta máquina", () => {
  assert.equal(lerEndereco(" meusite.com.br/admin "), "https://meusite.com.br");
  assert.equal(lerEndereco("http://localhost:3001/"), "http://localhost:3001");
  assert.throws(() => lerEndereco("http://meusite.com.br"), /https/);
  assert.throws(() => lerEndereco(""), /não é um endereço/);
});

test("publica, confere e desfaz: carta mudada, imagem nova e carta nova", async () => {
  const antes = await cliente.cartas(), imagemAntes = await cliente.imagem("ACE-0001"), vermelha = await figura("#aa2211");
  const p = projeto("completo", {
    mudar: (cards) => {
      Object.assign(acha(cards, "ACE-0001"), { effect: "Efeito novo.", cost: 7 });
      cards.push({ ...structuredClone(acha(cards, "ACO-0001")), id: "ACO-0999", name: "Carta de Teste" });
    },
    cartas: [{ id: "ACE-0001", imagem: true }, { id: "ACO-0999", imagem: true }],
    imagens: { "ACE-0001": vermelha, "ACO-0999": vermelha },
  });
  const plano = await p.planejar();
  assert.deepEqual(plano.itens.map((i) => [i.id, i.criar, Boolean(i.imagem)]), [["ACE-0001", false, true], ["ACO-0999", true, true]]);
  assert.deepEqual(plano.itens[0].depois, { cost: 7, effect: "Efeito novo." }, "só os campos que mudaram");
  assert.deepEqual(plano.avisos, []);
  assert.deepEqual(await cliente.cartas(), antes, "planejar não envia nada");

  const pasta = p.guardar(plano);
  assert.ok(!readFileSync(join(pasta, "publicacao.json"), "utf8").includes(SENHA));
  await enviar({ itens: plano.itens, cliente });
  assert.deepEqual([(await publicada("ACE-0001")).cost, (await publicada("ACO-0999")).name], [7, "Carta de Teste"]);
  assert.ok(await mesma(vermelha, await cliente.imagem("ACE-0001")));
  assert.deepEqual((await p.planejar()).itens, [], "rodar de novo não acha mais nada");

  marcarPublicadas(lerPendentes(p.paths).pastas, "agora");
  assert.equal(lerPendentes(p.paths).cartas.size, 0);

  assert.equal(ultimoEnvio(p.paths.BACKUPS_DIR), pasta);
  const r = await desfazerEnvio({ pasta, cliente });
  assert.deepEqual([r.feitas, r.criadas], [2, ["ACO-0999"]]);
  marcarPublicadas(r.aplicacoes.map((n) => join(p.paths.BACKUPS_DIR, n)), null);
  assert.equal(lerPendentes(p.paths).cartas.size, 2, "volta a ficar pendente");
  assert.equal(ultimoEnvio(p.paths.BACKUPS_DIR), null);
  const depois = await cliente.cartas();
  assert.deepEqual(depois.filter((c) => c.id !== "ACO-0999"), antes);
  assert.equal(acha(depois, "ACO-0999").hidden, true, "a carta nova fica oculta, não some");
  assert.ok(await mesma(imagemAntes, await cliente.imagem("ACE-0001")));
});

test("respeita o que foi editado no painel em outros campos e o estado oculto", async () => {
  const original = await publicada("ACD-0001");
  await cliente.mudar("ACD-0001", { name: "Nome do Painel", effect: "Efeito do painel.", attributes: { ...original.attributes, extra: 9 } });
  await cliente.esconder("ACD-0001");
  const p = projeto("painel", {
    mudar: (cards) => { const c = acha(cards, "ACD-0001"); c.effect = "Efeito do Canva."; c.attributes = { ...c.attributes, defesa: 8 }; },
    cartas: [{ id: "ACD-0001", imagem: false }],
  });
  const plano = await p.planejar();
  assert.equal(plano.avisos.length, 2);
  assert.match(plano.avisos.join(" "), /editada no painel \(attributes, effect\).*diferente do projeto em name/);
  await enviar({ itens: plano.itens, cliente });
  const c = await publicada("ACD-0001");
  assert.deepEqual([c.name, c.effect, c.hidden, c.attributes], ["Nome do Painel", "Efeito do Canva.", true, { ...original.attributes, defesa: 8, extra: 9 }]);
});

test("desfazer recusa se a carta foi editada no painel depois do envio", async () => {
  const p = projeto("editada", { mudar: (cards) => { acha(cards, "ACD-0002").effect = "Do Canva."; }, cartas: [{ id: "ACD-0002", imagem: false }] });
  const plano = await p.planejar(), pasta = p.guardar(plano);
  await enviar({ itens: plano.itens, cliente });
  await cliente.mudar("ACD-0002", { effect: "Editado depois." });
  await assert.rejects(desfazerEnvio({ pasta, cliente }), /não desfiz nada[\s\S]*ACD-0002/);
  assert.equal((await publicada("ACD-0002")).effect, "Editado depois.");
  assert.equal(ultimoEnvio(p.paths.BACKUPS_DIR), pasta, "o envio continua disponível para desfazer");
});

test("envio interrompido: rodar de novo manda só o que falta, e o desfazer aceita o envio parcial", async () => {
  const ids = ["ACD-0003", "ACD-0004", "ACD-0005"], antes = await cliente.cartas();
  const p = projeto("parcial", { mudar: (cards) => ids.forEach((id) => { acha(cards, id).effect = `Novo ${id}`; }), cartas: ids.map((id) => ({ id, imagem: false })) });
  const plano = await p.planejar(), pasta = p.guardar(plano);
  const caiu = { ...cliente, mudar: (id, c) => (id === ids[1] ? Promise.reject(new Error("caiu")) : cliente.mudar(id, c)) };
  await assert.rejects(enviar({ itens: plano.itens, cliente: caiu }), /caiu\nEnviadas até aqui: 1 de 3/);
  assert.deepEqual((await p.planejar()).itens.map((i) => i.id), ids.slice(1));
  await desfazerEnvio({ pasta, cliente });
  assert.deepEqual(await cliente.cartas(), antes);
});

test("carta que não existe no site publicado fica de fora; ID já usado por outra carta é recusado", async () => {
  const p = projeto("ids", { mudar: () => {}, cartas: [] });
  const banco = JSON.parse(readFileSync(p.paths.SEED_CARDS_JSON_PATH, "utf8")).cards;
  const base = { banco: [...banco, { ...banco[0], id: "XXX-0001", name: "Só Aqui" }], pastaImagens: p.paths.PUBLIC_CARDS_IMG_DIR, cliente };
  const plano = await planejarEnvio({ ...base, pendentes: new Map([["XXX-0001", { imagem: false, antes: banco[0] }]]) });
  assert.deepEqual([plano.itens, plano.avisos.length], [[], 1]);
  const trocada = banco.map((c) => (c.id === "ACO-0002" ? { ...c, name: "Outra Carta" } : c));
  await assert.rejects(planejarEnvio({ ...base, banco: trocada, pendentes: new Map([["ACO-0002", { imagem: true, antes: null }]]) }), /já é de/);
});

test("senha errada, site que não é o jogo, redirecionamento e queda", async () => {
  await assert.rejects(criarCliente(site, semEspera).entrar("admin", "errada"), /Credenciais inválidas/);
  let pedidos = 0;
  const falso = createServer((req, res) => {
    pedidos++;
    if (req.url === "/api/admin/login") return res.writeHead(307, { Location: "https://outro.example/" }).end();
    if (req.url === "/api/admin/cards" && pedidos < 4) return res.writeHead(502).end();
    res.writeHead(200, { "Content-Type": "text/html" }).end("<p>oi</p>");
  });
  const outro = criarCliente(`http://127.0.0.1:${await escutar(falso)}`, semEspera);
  try {
    await assert.rejects(outro.entrar("admin", "x"), /manda para outro/);
    assert.equal(pedidos, 1, "login não é repetido");
    await assert.rejects(outro.cartas(), /não parece ser o site/);
    assert.equal(pedidos, 4, "erro do servidor é tentado de novo");
  } finally { falso.closeAllConnections(); falso.close(); }
});

test("a senha não aparece na janela enquanto é digitada", async () => {
  const input = new PassThrough(), tela = new PassThrough();
  let visto = "";
  tela.on("data", (d) => { visto += d; });
  const leitor = criarLeitor({ input, tela, terminal: true });
  const digitar = async (pergunta, texto) => { const r = pergunta(); for (const letra of texto) input.write(letra); input.write("\r"); return r; };
  assert.equal(await digitar(() => leitor.texto("Usuário: "), "admin"), "admin");
  assert.equal(await digitar(() => leitor.senha("Senha: "), "Segr3do"), "Segr3do");
  assert.equal(await digitar(() => leitor.confirma("Enviar? "), "S"), true);
  leitor.fechar();
  assert.match(visto, /Usuário: [\s\S]*admin[\s\S]*Senha: [\s\S]*Enviar\? /);
  assert.ok(!/Segr3do|S.*e.*g.*r.*3.*d/.test(visto));
});

test("respostas que chegam todas juntas são lidas uma a uma; entrada vazia cancela", async () => {
  const input = new PassThrough(), leitor = criarLeitor({ input, tela: new PassThrough(), terminal: false });
  input.end("admin\nsegredo\nS\n");
  await new Promise((ok) => setTimeout(ok, 20));
  assert.deepEqual([await leitor.texto("a"), await leitor.senha("b"), await leitor.confirma("c")], ["admin", "segredo", true]);
  await assert.rejects(leitor.confirma("d"), /Cancelado/);
});
