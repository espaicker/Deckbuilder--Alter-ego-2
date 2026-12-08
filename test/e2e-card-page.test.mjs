// Fase B (e2e): GET /api/cards/:id/stats publico e Open Graph de /catalogo/<id>.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync, mkdirSync, existsSync } from "node:fs";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(PROJECT_ROOT, "server", ".test-data-cardpage");
const PORT = 3085;
const BASE_URL = `http://localhost:${PORT}`;
const SITE_URL = "https://forja.example";
const PASSWORD = "senha123456";
const ADMIN_PASSWORD = "test-admin-cardpage";
const HAS_DIST = existsSync(join(PROJECT_ROOT, "dist", "index.html"));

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
        ...process.env, PORT: String(PORT), NODE_ENV: "test", DATA_DIR, SITE_URL,
        JWT_SECRET: "test-jwt-cardpage", ADMIN_USERNAME: "admin", ADMIN_PASSWORD,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    serverProcess.stdout.on("data", (d) => { output += d.toString(); if (output.includes("Rodando em")) resolve(); });
    serverProcess.stderr.on("data", (d) => { output += d.toString(); });
    serverProcess.on("error", reject);
    setTimeout(() => { if (!output.includes("Rodando em")) reject(new Error(`Timeout: ${output}`)); }, 15000);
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
  return { status: res.status, data };
}

async function register(username) {
  const { status, data } = await req("POST", "/api/auth/register", {
    username, password: PASSWORD, email: `${username}@teste.com`, accepted_terms: true,
  });
  assert.equal(status, 201, JSON.stringify(data));
  return data.token;
}

async function html(path) {
  const res = await fetch(`${BASE_URL}${path}`);
  return { status: res.status, body: await res.text() };
}

test("E2E Pagina de cada carta", async (t) => {
  await startServer();
  try {
    let deckId;

    await t.test("sem decks: carta sem uso, sem dados privados", async () => {
      const { status, data } = await req("GET", "/api/cards/ACO-0001/stats");
      assert.equal(status, 200);
      assert.equal(data.card.id, "ACO-0001");
      assert.equal(data.decks_count, 0);
      assert.equal(data.decks_percent, 0);
      assert.equal(data.avg_qty, null);
    });

    await t.test("setup: um deck publicado", async () => {
      const token = await register("ana_carta");
      const pub = await req("POST", "/api/decks", { ...VALID_DECK, name: "Deck da Ana" }, token);
      assert.equal(pub.status, 201, JSON.stringify(pub.data));
      deckId = pub.data.id;
    });

    await t.test("carta usada: contagem, media e decks recentes", async () => {
      const { status, data } = await req("GET", "/api/cards/ACO-0001/stats");
      assert.equal(status, 200);
      assert.equal(data.decks_count, 1);
      assert.equal(data.decks_percent, 100);
      assert.equal(data.avg_qty, 4);
      assert.equal(data.win_rate, null);
      assert.equal(data.games, 0);
      assert.equal(data.low_sample, true);
      assert.equal(data.top_alter_egos.length, 1);
      assert.equal(data.top_alter_egos[0].alter_ego_id, "AE-0001");
      assert.equal(data.top_alter_egos[0].percent, 100);
      assert.equal(data.recent_decks.length, 1);
      assert.equal(data.recent_decks[0].id, deckId);
      assert.equal(data.recent_decks[0].author, "ana_carta");
    });

    await t.test("carta fora dos decks: zerada e listas vazias", async () => {
      const { status, data } = await req("GET", "/api/cards/ACO-0003/stats");
      assert.equal(status, 200);
      assert.equal(data.decks_count, 0);
      assert.equal(data.avg_qty, null);
      assert.equal(data.win_rate, null);
      assert.equal(data.games, 0);
      assert.equal(data.low_sample, true);
      assert.deepEqual(data.top_alter_egos, []);
      assert.deepEqual(data.recent_decks, []);
    });

    await t.test("Alter Ego: conta decks construidos com ele", async () => {
      const { status, data } = await req("GET", "/api/cards/AE-0001/stats");
      assert.equal(status, 200);
      assert.equal(data.card.type, "Alter Ego");
      assert.equal(data.decks_count, 1);
      assert.equal(data.avg_qty, null);
      assert.equal(data.recent_decks[0].id, deckId);
    });

    await t.test("carta Drop (id numerico) responde", async () => {
      const { status, data } = await req("GET", "/api/cards/82/stats");
      assert.equal(status, 200);
      assert.equal(data.card.id, "82");
      assert.equal(data.card.type, "Drop");
    });

    await t.test("id desconhecido: 404 em pt-BR", async () => {
      const { status, data } = await req("GET", "/api/cards/ZZZ-9999/stats");
      assert.equal(status, 404);
      assert.equal(data.error, "Carta não encontrada.");
    });

    await t.test("id invalido: 400", async () => {
      for (const id of ["a%20b", "A".repeat(31), "..%2f..", "a.b"]) {
        const { status, data } = await req("GET", `/api/cards/${id}/stats`);
        assert.equal(status, 400, id);
        assert.equal(data.error, "ID de carta inválido.", id);
      }
    });

    await t.test("GET /api/cards continua devolvendo a lista", async () => {
      const { status, data } = await req("GET", "/api/cards");
      assert.equal(status, 200);
      assert.ok(Array.isArray(data.cards) && data.cards.length > 0);
    });

    await t.test("payload nao vaza e-mail nem user_id", async () => {
      for (const id of ["ACO-0001", "AE-0001"]) {
        const res = await fetch(`${BASE_URL}/api/cards/${id}/stats`);
        const text = await res.text();
        assert.ok(!text.includes("@teste.com"), "e-mail vazou");
        assert.ok(!text.includes("user_id"), "user_id vazou");
        assert.ok(!text.includes("email"), "campo email vazou");
      }
    });

    await t.test("HTML de /catalogo/<id> tem Open Graph da carta", { skip: !HAS_DIST && "dist/ nao existe (rode npm run build)" }, async () => {
      const page = await html("/catalogo/ACO-0001");
      assert.equal(page.status, 200);
      assert.match(page.body, /og:title" content="Parasita Voraz — carta"/);
      assert.match(page.body, /<title>Parasita Voraz — carta \| Forja de Alter Egos<\/title>/);
      assert.ok(page.body.includes(`<meta property="og:image" content="${SITE_URL}/assets/cards/ACO-0001.jpg" />`));
      assert.ok(page.body.includes(`<meta property="og:url" content="${SITE_URL}/catalogo/ACO-0001" />`));
      assert.equal((page.body.match(/property="og:title"/g) || []).length, 1);
    });

    await t.test("HTML de carta inexistente ou /catalogo cai no padrao", { skip: !HAS_DIST && "dist/ nao existe (rode npm run build)" }, async () => {
      for (const path of ["/catalogo/NAOEXISTE", "/catalogo/a%20b", "/catalogo"]) {
        const page = await html(path);
        assert.equal(page.status, 200, path);
        assert.match(page.body, /<title>Forja de Alter Egos — Deck Builder<\/title>/, path);
        assert.equal((page.body.match(/property="og:title"/g) || []).length, 1, `${path}: og:title duplicado`);
      }
    });

    await t.test("nome de carta com HTML e escapado no Open Graph", { skip: !HAS_DIST && "dist/ nao existe (rode npm run build)" }, async () => {
      const login = await req("POST", "/api/admin/login", { username: "admin", password: ADMIN_PASSWORD });
      assert.equal(login.status, 200, JSON.stringify(login.data));
      const edit = await req("PUT", "/api/admin/cards/ACO-0002", { name: `<b>"x"</b>` }, login.data.token);
      assert.equal(edit.status, 200, JSON.stringify(edit.data));

      const page = await html("/catalogo/ACO-0002");
      assert.ok(!page.body.includes(`<b>"x"</b>`), "nome da carta nao pode virar HTML");
      assert.match(page.body, /og:title" content="&lt;b&gt;&quot;x&quot;&lt;\/b&gt; — carta"/);
    });
  } finally {
    stopServer();
  }
});
