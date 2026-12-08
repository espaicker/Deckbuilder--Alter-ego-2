// Cartas ocultas (e2e): o admin oculta/mostra uma carta sem exclui-la; usuario
// comum e visitante nao a veem (lista, estatisticas, decks, metagame, previa).
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync, mkdirSync, existsSync, readFileSync } from "node:fs";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(PROJECT_ROOT, "server", ".test-data-hiddencards");
const PORT = 3087;
const BASE_URL = `http://localhost:${PORT}`;
const ADMIN_PASSWORD = "test-admin-hidden";
const PASSWORD = "senha123456";
const SECRET_ID = "TST-0900";
const SECRET_NAME = "Carta Secretissima";
const HAS_DIST = existsSync(join(PROJECT_ROOT, "dist", "index.html"));

// Deck valido para o Alter Ego AE-0001 (mesmo usado nos outros e2e).
const VALID_DECK = {
  alter_ego_id: "AE-0001",
  main_deck: {
    "ACO-0001": 4, "ACO-0002": 4, "ACO-0006": 4, "ACO-0007": 4,
    "ACO-0008": 4, "ACO-0009": 4, "ACO-0017": 4, "ACO-0019": 4,
    "ACA-0001": 4, "ACA-0002": 4, "ACE-0001": 4, "ACE-0002": 4,
    "REA-0001": 2,
  },
  description: "",
};

let serverProcess;

function startServer() {
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
  return new Promise((resolve, reject) => {
    serverProcess = spawn(process.execPath, ["server/index.js"], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env, PORT: String(PORT), NODE_ENV: "test", DATA_DIR,
        SITE_URL: "https://forja.example",
        JWT_SECRET: "test-jwt-hidden", ADMIN_USERNAME: "admin", ADMIN_PASSWORD,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    serverProcess.stdout.on("data", (d) => { output += d.toString(); if (output.includes("Rodando em")) resolve(); });
    serverProcess.stderr.on("data", (d) => { output += d.toString(); });
    serverProcess.on("error", reject);
    setTimeout(() => { if (!output.includes("Rodando em")) reject(new Error(`Timeout: ${output}`)); }, 30000);
  });
}

function stopServer() {
  if (serverProcess) { serverProcess.kill(); serverProcess = null; }
  rmSync(DATA_DIR, { recursive: true, force: true });
}

async function req(method, path, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

async function register(username) {
  const { status, data } = await req("POST", "/api/auth/register", {
    username, password: PASSWORD, email: `${username}@teste.com`, accepted_terms: true,
  });
  assert.equal(status, 201, JSON.stringify(data));
  return data.token;
}

const ids = (list) => list.cards.map((c) => c.id);
const publicCards = (token) => req("GET", "/api/cards", undefined, token);
const setHidden = (id, hidden, token) => req("PATCH", `/api/admin/cards/${id}/visibility`, { hidden }, token);
const readJson = () => JSON.parse(readFileSync(join(DATA_DIR, "cards", "modelo_cartas.json"), "utf-8"));

test("E2E Cartas ocultas", async (t) => {
  await startServer();
  try {
    let adminToken;
    let playerToken;

    await t.test("setup: admin e jogador autenticados", async () => {
      const admin = await req("POST", "/api/admin/login", { username: "admin", password: ADMIN_PASSWORD });
      assert.equal(admin.status, 200, JSON.stringify(admin.data));
      adminToken = admin.data.token;
      playerToken = await register("jogadora_oculta");
    });

    await t.test("admin cria uma carta ja oculta: fica guardada, mas fora da lista publica", async () => {
      const created = await req("POST", "/api/admin/cards", {
        id: SECRET_ID, name: SECRET_NAME, type: "Ação", subtype: "ofensiva",
        colors: ["Vermelho"], cost: 1, attributes: {}, effect: "Efeito secreto.", keywords: [], hidden: true,
      }, adminToken);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(created.data.card.hidden, true);

      const anon = await publicCards();
      assert.equal(anon.status, 200);
      assert.ok(!ids(anon.data).includes(SECRET_ID), "visitante nao pode ver a carta oculta");
      assert.ok(!JSON.stringify(anon.data).includes(SECRET_NAME), "nome da carta oculta vazou");
      assert.match(anon.headers.get("vary") || "", /authorization/i, "resposta varia por token");

      const player = await publicCards(playerToken);
      assert.ok(!ids(player.data).includes(SECRET_ID), "jogador comum nao pode ver a carta oculta");

      const admin = await publicCards(adminToken);
      const card = admin.data.cards.find((c) => c.id === SECRET_ID);
      assert.ok(card, "admin deve ver a carta oculta");
      assert.equal(card.hidden, true);

      const saved = readJson().cards.find((c) => c.id === SECRET_ID);
      assert.ok(saved, "a carta nao pode ser excluida do banco de cartas");
      assert.equal(saved.hidden, true);
    });

    await t.test("estatisticas da carta oculta: 404 para visitante e jogador, 200 para o admin", async () => {
      assert.equal((await req("GET", `/api/cards/${SECRET_ID}/stats`)).status, 404);
      const asPlayer = await req("GET", `/api/cards/${SECRET_ID}/stats`, undefined, playerToken);
      assert.equal(asPlayer.status, 404);
      assert.equal(asPlayer.data.error, "Carta não encontrada.");
      const asAdmin = await req("GET", `/api/cards/${SECRET_ID}/stats`, undefined, adminToken);
      assert.equal(asAdmin.status, 200);
      assert.equal(asAdmin.data.card.id, SECRET_ID);
    });

    await t.test("mostrar e ocultar de novo: aparece, some e nunca e excluida", async () => {
      const show = await setHidden(SECRET_ID, false, adminToken);
      assert.equal(show.status, 200, JSON.stringify(show.data));
      assert.match(show.data.message, /visível/);
      assert.ok(ids((await publicCards()).data).includes(SECRET_ID), "visivel para todos depois de mostrar");
      assert.equal((await req("GET", `/api/cards/${SECRET_ID}/stats`)).status, 200);
      assert.equal("hidden" in readJson().cards.find((c) => c.id === SECRET_ID), false, "mostrar remove o campo hidden");

      const hide = await setHidden(SECRET_ID, true, adminToken);
      assert.equal(hide.status, 200);
      assert.match(hide.data.message, /oculta/);
      assert.ok(!ids((await publicCards()).data).includes(SECRET_ID));
      assert.ok(ids((await publicCards(adminToken)).data).includes(SECRET_ID));

      const adminList = await req("GET", "/api/admin/cards", undefined, adminToken);
      const inAdminList = adminList.data.cards.find((c) => c.id === SECRET_ID);
      assert.ok(inAdminList && inAdminList.hidden === true, "o painel do admin continua listando a carta");
    });

    await t.test("so o admin altera a visibilidade; entradas invalidas sao recusadas", async () => {
      assert.equal((await setHidden(SECRET_ID, false)).status, 401);
      assert.equal((await setHidden(SECRET_ID, false, playerToken)).status, 403);
      assert.ok(!ids((await publicCards()).data).includes(SECRET_ID), "tentativa recusada nao pode mostrar a carta");

      for (const bad of ["sim", 1, null, undefined]) {
        const r = await req("PATCH", `/api/admin/cards/${SECRET_ID}/visibility`, bad === undefined ? {} : { hidden: bad }, adminToken);
        assert.equal(r.status, 400, `hidden=${JSON.stringify(bad)}`);
        assert.equal(typeof r.data.error, "string");
      }
      assert.equal((await setHidden("NAO-EXISTE-1", true, adminToken)).status, 404);
    });

    await t.test("editar a carta (PUT) tambem alterna a visibilidade e valida o campo", async () => {
      const bad = await req("PUT", `/api/admin/cards/${SECRET_ID}`, { hidden: "sim" }, adminToken);
      assert.equal(bad.status, 400);

      const show = await req("PUT", `/api/admin/cards/${SECRET_ID}`, { name: SECRET_NAME, hidden: false }, adminToken);
      assert.equal(show.status, 200, JSON.stringify(show.data));
      assert.ok(ids((await publicCards()).data).includes(SECRET_ID));

      const hide = await req("PUT", `/api/admin/cards/${SECRET_ID}`, { hidden: true }, adminToken);
      assert.equal(hide.status, 200);
      assert.ok(!ids((await publicCards()).data).includes(SECRET_ID));

      const badCreate = await req("POST", "/api/admin/cards", {
        id: "TST-0901", name: "X", type: "Ação", colors: ["Vermelho"], hidden: "sim",
      }, adminToken);
      assert.equal(badCreate.status, 400);
    });

    await t.test("deck: carta oculta nao pode entrar em deck publicado; ao mostrar de novo volta a valer", async () => {
      const first = await req("POST", "/api/decks", { ...VALID_DECK, name: "Antes de ocultar" }, playerToken);
      assert.equal(first.status, 201, JSON.stringify(first.data));

      assert.equal((await setHidden("ACO-0001", true, adminToken)).status, 200);
      const blocked = await req("POST", "/api/decks", { ...VALID_DECK, name: "Com carta oculta" }, playerToken);
      assert.equal(blocked.status, 400, "deck com carta oculta deve ser recusado");

      // O deck que ja estava publicado continua acessivel (nada quebra).
      const community = await req("GET", "/api/decks/community", undefined, playerToken);
      assert.equal(community.status, 200);
      assert.ok(community.data.some((d) => d.name === "Antes de ocultar"));

      assert.equal((await setHidden("ACO-0001", false, adminToken)).status, 200);
      const again = await req("POST", "/api/decks", { ...VALID_DECK, name: "Depois de mostrar" }, playerToken);
      assert.equal(again.status, 201, JSON.stringify(again.data));
    });

    await t.test("metagame publico: carta oculta e Alter Ego oculto somem (nome, id e numeros)", async () => {
      const before = await req("GET", "/api/meta");
      const ae = before.data.archetypes.find((a) => a.alter_ego_id === "AE-0001");
      assert.ok(ae, "AE-0001 aparece no meta antes de ocultar");
      assert.ok(ae.typical_list.some((c) => c.card_id === "ACO-0001"), "sanidade: ACO-0001 na lista tipica");
      assert.ok(before.data.top_cards.some((c) => c.card_id === "ACO-0001"));

      assert.equal((await setHidden("ACO-0001", true, adminToken)).status, 200);
      const hiddenCard = await req("GET", "/api/meta");
      assert.ok(!JSON.stringify(hiddenCard.data).includes("ACO-0001"), "id da carta oculta vazou no meta");
      assert.ok(hiddenCard.data.archetypes.find((a) => a.alter_ego_id === "AE-0001"), "o arquetipo continua");

      assert.equal((await setHidden("AE-0001", true, adminToken)).status, 200);
      const hiddenAe = await req("GET", "/api/meta");
      assert.ok(!hiddenAe.data.archetypes.some((a) => a.alter_ego_id === "AE-0001"), "Alter Ego oculto saiu do meta");

      // O Alter Ego oculto tambem nao aparece em "quem mais usa" de uma carta visivel.
      const stats = await req("GET", "/api/cards/ACO-0002/stats", undefined, playerToken);
      assert.equal(stats.status, 200);
      assert.ok(!stats.data.top_alter_egos.some((a) => a.alter_ego_id === "AE-0001"));
      const statsAdmin = await req("GET", "/api/cards/ACO-0002/stats", undefined, adminToken);
      assert.ok(statsAdmin.data.top_alter_egos.some((a) => a.alter_ego_id === "AE-0001"), "admin ve tudo");

      assert.equal((await setHidden("ACO-0001", false, adminToken)).status, 200);
      assert.equal((await setHidden("AE-0001", false, adminToken)).status, 200);
      const restored = await req("GET", "/api/meta");
      assert.ok(restored.data.archetypes.some((a) => a.alter_ego_id === "AE-0001"), "voltou ao mostrar");
    });

    await t.test("previa de link: carta oculta cai no padrao e nao vaza o nome", { skip: !HAS_DIST && "dist/ nao existe (rode npm run build)" }, async () => {
      const hiddenPage = await (await fetch(`${BASE_URL}/catalogo/${SECRET_ID}`)).text();
      assert.ok(!hiddenPage.includes(SECRET_NAME), "nome da carta oculta vazou na previa");
      assert.match(hiddenPage, /<title>Forja de Alter Egos — Deck Builder<\/title>/);

      assert.equal((await setHidden(SECRET_ID, false, adminToken)).status, 200);
      const visiblePage = await (await fetch(`${BASE_URL}/catalogo/${SECRET_ID}`)).text();
      assert.ok(visiblePage.includes(SECRET_NAME), "carta visivel deve ter previa propria");
    });
  } finally {
    stopServer();
  }
});
