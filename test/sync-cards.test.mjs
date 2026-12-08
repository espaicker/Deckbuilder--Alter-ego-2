// tools/sincronizarCartas.js: copia as edicoes do admin local para o repositorio.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planSync, diffImages } from "../tools/sincronizarCartas.js";

const card = (id, extra = {}) => ({ id, name: `Carta ${id}`, type: "Ação", colors: ["Vermelho"], ...extra });
const repo = { colors: ["Vermelho"], types: {}, known_keywords: [], cards: [card("A"), card("B"), card("C")] };

test("planSync: separa cartas novas das alteradas e nao mexe no resto", () => {
  const edited = { ...repo, cards: [card("A"), card("B", { effect: "novo" }), card("C"), card("D")] };
  const plan = planSync({ edited, repo });
  assert.deepEqual(plan.added, ["D"]);
  assert.deepEqual(plan.changed, ["B"]);
  assert.equal(plan.hasChanges, true);
  assert.deepEqual(plan.data.cards.map((c) => c.id), ["A", "B", "C", "D"]);
});

test("planSync: sem diferencas nao ha nada para sincronizar", () => {
  const plan = planSync({ edited: { ...repo, cards: repo.cards.map((c) => ({ ...c })) }, repo });
  assert.equal(plan.hasChanges, false);
  assert.deepEqual([plan.added, plan.changed], [[], []]);
});

test("planSync: estado oculto nao vai para o repositorio por padrao", () => {
  const edited = { ...repo, cards: [card("A", { hidden: true }), card("B"), card("C")] };
  const plan = planSync({ edited, repo });
  assert.deepEqual(plan.hiddenStripped, ["A"]);
  assert.equal("hidden" in plan.data.cards[0], false);
  assert.equal(plan.hasChanges, false, "ocultar sozinho nao gera mudanca");

  const keep = planSync({ edited, repo, keepHidden: true });
  assert.equal(keep.data.cards[0].hidden, true);
  assert.deepEqual(keep.changed, ["A"]);
});

test("planSync: carta que so existe no repositorio e mantida, salvo pedido", () => {
  const edited = { ...repo, cards: [card("A"), card("B")] }; // sem C
  const keep = planSync({ edited, repo });
  assert.deepEqual(keep.onlyRepo, ["C"]);
  assert.deepEqual(keep.data.cards.map((c) => c.id), ["A", "B", "C"]);
  assert.equal(keep.hasChanges, false);

  const drop = planSync({ edited, repo, applyRemovals: true });
  assert.deepEqual(drop.data.cards.map((c) => c.id), ["A", "B"]);
  assert.equal(drop.hasChanges, true);
});

test("planSync nao altera os objetos recebidos", () => {
  const edited = { ...repo, cards: [card("A", { hidden: true })] };
  planSync({ edited, repo });
  assert.equal(edited.cards[0].hidden, true);
});

test("diffImages: acha imagens novas e com arte diferente", () => {
  const base = mkdtempSync(join(tmpdir(), "sync-cards-"));
  try {
    const local = join(base, "local");
    const repoDir = join(base, "repo");
    mkdirSync(local);
    mkdirSync(repoDir);
    writeFileSync(join(local, "igual.jpg"), "aaa");
    writeFileSync(join(repoDir, "igual.jpg"), "aaa");
    writeFileSync(join(local, "nova-arte.jpg"), "novo");
    writeFileSync(join(repoDir, "nova-arte.jpg"), "antigo");
    writeFileSync(join(local, "carta-nova.jpg"), "x");
    writeFileSync(join(local, "leia-me.txt"), "ignorado");
    assert.deepEqual(diffImages(local, repoDir), { added: ["carta-nova.jpg"], changed: ["nova-arte.jpg"] });
    assert.deepEqual(diffImages(join(base, "nao-existe"), repoDir), { added: [], changed: [] });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
