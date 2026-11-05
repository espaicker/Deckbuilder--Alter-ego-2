// Fase B (e2e): edicao de deck publicado e historico de versoes.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync, mkdirSync } from "node:fs";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(PROJECT_ROOT, "server", ".test-data-deckversions");
const PORT = 3086;
const BASE_URL = `http://localhost:${PORT}`;
const PASSWORD = "senha123456";
const ADMIN_PASSWORD = "test-admin-deckversions";

const MAIN = {
  "ACO-0001": 4, "ACO-0002": 4, "ACO-0006": 4, "ACO-0007": 4,
  "ACO-0008": 4, "ACO-0009": 4, "ACO-0017": 4, "ACO-0019": 4,
  "ACA-0001": 4, "ACA-0002": 4, "ACE-0001": 4, "ACE-0002": 4,
  "REA-0001": 2,
};
const BASE_DECK = { name: "Deck Original", alter_ego_id: "AE-0001", main_deck: MAIN, description: "Descrição inicial" };
// Edicao 1: ACO-0001 4 -> 3 e REA-0001 2 -> 3.
const MAIN_V2 = { ...MAIN, "ACO-0001": 3, "REA-0001": 3 };

let serverProcess;

function startServer() {
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
  return new Promise((resolve, reject) => {
    serverProcess = spawn(process.execPath, ["server/index.js"], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env, PORT: String(PORT), NODE_ENV: "test", DATA_DIR,
        JWT_SECRET: "test-jwt-deckversions", ADMIN_USERNAME: "admin", ADMIN_PASSWORD,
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

async function publish(token, overrides = {}) {
  const { status, data } = await req("POST", "/api/decks", { ...BASE_DECK, ...overrides }, token);
  assert.equal(status, 201, JSON.stringify(data));
  return data.id;
}

function edit(id, token, overrides = {}) {
  return req("PUT", `/api/decks/${id}`, { ...BASE_DECK, main_deck: MAIN_V2, ...overrides }, token);
}

async function startAndFinish(tournamentId, token) {
  const start = await req("POST", `/api/tournaments/${tournamentId}/start`, {}, token);
  assert.equal(start.status, 200, JSON.stringify(start.data));
  for (let guard = 0; guard < 6; guard++) {
    const { data } = await req("GET", `/api/tournaments/${tournamentId}`);
    for (const m of data.matches.filter((x) => x.roundNumber === data.current_round)) {
      await req("POST", `/api/tournaments/${tournamentId}/matches/${m.id}/report`, { result: "player1" }, token);
    }
    const next = await req("POST", `/api/tournaments/${tournamentId}/next-round`, {}, token);
    assert.equal(next.status, 200, JSON.stringify(next.data));
    if (next.data.finished) return;
  }
  assert.fail("torneio nao finalizou");
}

test("E2E Edicao de deck e historico de versoes", async (t) => {
  await startServer();
  try {
    const owner = await register("dono_versoes");
    const other = await register("outro_versoes");
    const rival = await register("rival_versoes");
    const adminLogin = await req("POST", "/api/admin/login", { username: "admin", password: ADMIN_PASSWORD });
    assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.data));
    const admin = adminLogin.data.token;

    const deckId = await publish(owner);

    await t.test("deck nunca editado: versao 1 virtual igual ao conteudo atual", async () => {
      const list = await req("GET", `/api/decks/${deckId}/versions`);
      assert.equal(list.status, 200);
      assert.equal(list.data.length, 1);
      assert.equal(list.data[0].version_number, 1);
      assert.equal(list.data[0].is_current, true);
      assert.equal(list.data[0].main_count, 50);
      const v1 = await req("GET", `/api/decks/${deckId}/versions/1`);
      assert.equal(v1.status, 200);
      assert.deepEqual(v1.data.main_deck, MAIN);
      assert.equal(v1.data.name, "Deck Original");
      assert.equal(v1.data.is_current, true);
    });

    await t.test("anonimo 401, outro usuario 403, admin 403, deck inexistente 404, id invalido 400", async () => {
      assert.equal((await edit(deckId, undefined)).status, 401);
      const o = await edit(deckId, other);
      assert.equal(o.status, 403);
      assert.match(o.data.error, /próprios decks/);
      assert.equal((await edit(deckId, admin)).status, 403);
      assert.equal((await edit(99999, owner)).status, 404);
      assert.equal((await edit("abc", owner)).status, 400);
    });

    await t.test("validacoes: deck invalido, Alter Ego, nota longa, sem mudanca", async () => {
      const invalid = await edit(deckId, owner, { main_deck: { ...MAIN, "REA-0001": 1 } });
      assert.equal(invalid.status, 400);
      assert.equal(invalid.data.error, "Deck inválido.");
      assert.ok(Array.isArray(invalid.data.issues) && invalid.data.issues.length > 0);

      const ae = await edit(deckId, owner, { alter_ego_id: "AE-0002" });
      assert.equal(ae.status, 400);
      assert.match(ae.data.error, /Alter Ego/);

      const longNote = await edit(deckId, owner, { change_note: "x".repeat(201) });
      assert.equal(longNote.status, 400);
      assert.match(longNote.data.error, /200/);

      const same = await edit(deckId, owner, { main_deck: MAIN });
      assert.equal(same.status, 409);
      assert.equal(same.data.error, "Nenhuma alteração para salvar.");
      const noteOnly = await edit(deckId, owner, { main_deck: MAIN, change_note: "so a nota" });
      assert.equal(noteOnly.status, 409);

      const list = await req("GET", `/api/decks/${deckId}/versions`);
      assert.equal(list.data.length, 1, "falhas nao criam versao");
    });

    await t.test("edicao do dono: id preservado, v1 + v2, drop_pile do cliente ignorado", async () => {
      const res = await edit(deckId, owner, {
        name: "Deck Editado", description: "Nova descrição", change_note: "  mais REA  ",
        drop_pile: { Vermelho: 99 },
      });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      assert.equal(res.data.id, deckId);
      assert.equal(res.data.version_number, 2);

      const deck = await req("GET", `/api/decks/${deckId}`, undefined, owner);
      assert.equal(deck.data.id, deckId);
      assert.equal(deck.data.name, "Deck Editado");
      assert.deepEqual(deck.data.main_deck, MAIN_V2);
      assert.ok(Object.values(deck.data.drop_pile).every((q) => q === 10), JSON.stringify(deck.data.drop_pile));

      const list = await req("GET", `/api/decks/${deckId}/versions`);
      assert.deepEqual(list.data.map((v) => v.version_number), [2, 1]);
      assert.deepEqual(list.data.map((v) => v.is_current), [true, false]);
      assert.equal(list.data[0].change_note, "mais REA");
      assert.equal(list.data[0].name, "Deck Editado");
      assert.equal(list.data[1].name, "Deck Original");

      const v1 = await req("GET", `/api/decks/${deckId}/versions/1`);
      assert.deepEqual(v1.data.main_deck, MAIN, "v1 = conteudo anterior a edicao");
      assert.equal(v1.data.description, "Descrição inicial");
      assert.equal(v1.data.is_current, false);
      const v2 = await req("GET", `/api/decks/${deckId}/versions/2`);
      assert.deepEqual(v2.data.main_deck, MAIN_V2);
      assert.equal(v2.data.is_current, true);
    });

    await t.test("segunda edicao vira v3 (sideboard)", async () => {
      const res = await edit(deckId, owner, { name: "Deck Editado", sideboard: { "ACO-0001": 1 } });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      assert.equal(res.data.version_number, 3);
      const list = await req("GET", `/api/decks/${deckId}/versions`);
      assert.deepEqual(list.data.map((v) => v.version_number), [3, 2, 1]);
      assert.equal(list.data[0].side_count, 1);
    });

    await t.test("comunidade e meta mostram o conteudo editado", async () => {
      const community = await req("GET", "/api/decks/community");
      const found = community.data.find((d) => d.id === deckId);
      assert.equal(found.name, "Deck Editado");
      assert.equal(found.main_deck["ACO-0001"], 3);
      assert.deepEqual(found.sideboard, { "ACO-0001": 1 });
      const meta = await req("GET", "/api/meta");
      const ae = meta.data.archetypes.find((a) => a.alter_ego_id === "AE-0001");
      assert.ok(ae.typical_list.some((c) => c.card_id === "ACO-0001" && c.avg_qty === 3), JSON.stringify(ae.typical_list));
    });

    await t.test("versao inexistente 404, invalida 400, diff correto", async () => {
      assert.equal((await req("GET", `/api/decks/${deckId}/versions/9`)).status, 404);
      assert.equal((await req("GET", `/api/decks/${deckId}/versions/abc`)).status, 400);
      assert.equal((await req("GET", `/api/decks/99999/versions`)).status, 404);

      const diff = await req("GET", `/api/decks/${deckId}/diff?from=1&to=2`);
      assert.equal(diff.status, 200);
      assert.deepEqual(diff.data.diff.main.changed, [
        { card_id: "ACO-0001", from: 4, to: 3 },
        { card_id: "REA-0001", from: 2, to: 3 },
      ]);
      assert.deepEqual(diff.data.diff.main.added, []);
      assert.deepEqual(diff.data.diff.main.removed, []);
      const side = await req("GET", `/api/decks/${deckId}/diff?from=2&to=3`);
      assert.deepEqual(side.data.diff.sideboard.added, [{ card_id: "ACO-0001", qty: 1 }]);
      assert.equal((await req("GET", `/api/decks/${deckId}/diff?from=1`)).status, 400);
      assert.equal((await req("GET", `/api/decks/${deckId}/diff?from=1&to=9`)).status, 404);
    });

    await t.test("payloads nao expõem user_id nem e-mail", async () => {
      const bodies = [
        await req("GET", `/api/decks/${deckId}/versions`),
        await req("GET", `/api/decks/${deckId}/versions/2`),
        await req("GET", `/api/decks/${deckId}/diff?from=1&to=2`),
      ].map((r) => JSON.stringify(r.data));
      for (const body of bodies) {
        assert.ok(!/user_id|@teste\.com/.test(body), body);
      }
    });

    await t.test("deck em torneio nao terminado: 409; liberado apos cancelar", async () => {
      const deck = await publish(owner, { name: "Deck Torneio" });
      const created = await req("POST", "/api/tournaments", { name: "Copa Aberta", format: "swiss" }, owner);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const reg = await req("POST", `/api/tournaments/${created.data.id}/register`, { deck_id: deck }, owner);
      assert.equal(reg.status, 201, JSON.stringify(reg.data));

      const blocked = await edit(deck, owner, { name: "Deck Torneio" });
      assert.equal(blocked.status, 409);
      assert.match(blocked.data.error, /torneio/);
      assert.equal((await req("GET", `/api/decks/${deck}/versions`)).data.length, 1);

      const cancel = await req("POST", `/api/tournaments/${created.data.id}/cancel`, {}, owner);
      assert.equal(cancel.status, 200);
      const ok = await edit(deck, owner, { name: "Deck Torneio" });
      assert.equal(ok.status, 200, JSON.stringify(ok.data));
    });

    await t.test("deck em torneio finalizado pode ser editado", async () => {
      const deckA = await publish(owner, { name: "Deck Final A" });
      const deckB = await publish(rival, { name: "Deck Final B" });
      const created = await req("POST", "/api/tournaments", { name: "Copa Curta", format: "swiss" }, owner);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const id = created.data.id;
      assert.equal((await req("POST", `/api/tournaments/${id}/register`, { deck_id: deckA }, owner)).status, 201);
      assert.equal((await req("POST", `/api/tournaments/${id}/register`, { deck_id: deckB }, rival)).status, 201);
      await startAndFinish(id, owner);
      const ok = await edit(deckA, owner, { name: "Deck Final A" });
      assert.equal(ok.status, 200, JSON.stringify(ok.data));
    });

    await t.test("remover o deck remove o historico (404 depois)", async () => {
      const del = await req("DELETE", `/api/decks/${deckId}`, undefined, owner);
      assert.equal(del.status, 200);
      assert.equal((await req("GET", `/api/decks/${deckId}/versions`)).status, 404);
      assert.equal((await req("GET", `/api/decks/${deckId}/versions/1`)).status, 404);
    });
  } finally {
    stopServer();
  }
});
