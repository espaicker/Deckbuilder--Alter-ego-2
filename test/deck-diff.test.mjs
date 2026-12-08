import test from "node:test";
import assert from "node:assert/strict";
import { diffDecks, applyDiff, normalizeQuantities } from "../src/lib/deckDiff.js";
import { forAll, gen } from "./helpers/prop.mjs";

test("diffDecks: exemplo com adicionadas, removidas e alteradas", () => {
  const from = { main_deck: { B: 2, A: 4, C: 1 }, sideboard: { S1: 1 } };
  const to = { main_deck: { A: 3, C: 1, D: 2 }, sideboard: { S2: 2 } };
  const d = diffDecks(from, to);
  assert.deepEqual(d.main.added, [{ card_id: "D", qty: 2 }]);
  assert.deepEqual(d.main.removed, [{ card_id: "B", qty: 2 }]);
  assert.deepEqual(d.main.changed, [{ card_id: "A", from: 4, to: 3 }]);
  assert.deepEqual(d.sideboard.added, [{ card_id: "S2", qty: 2 }]);
  assert.deepEqual(d.sideboard.removed, [{ card_id: "S1", qty: 1 }]);
  assert.equal(d.hasChanges, true);
});

test("diffDecks: tolera nulos e ignora quantidades não positivas", () => {
  const d = diffDecks(null, { main_deck: { A: 0, B: -1, C: 2, D: 1.5 }, sideboard: "x" });
  assert.deepEqual(d.main.added, [{ card_id: "C", qty: 2 }]);
  assert.equal(d.sideboard.added.length, 0);
  assert.equal(diffDecks(undefined, undefined).hasChanges, false);
  assert.deepEqual(normalizeQuantities([1, 2]), {});
});

const IDS = ["A", "B", "C", "D", "E", "F"];
const genMap = (rng) => {
  const out = {};
  for (const id of gen.subset(IDS)(rng)) out[id] = gen.int(0, 4)(rng);
  return out;
};
const genDeck = gen.record({ main_deck: genMap, sideboard: genMap });

test("propriedade: applyDiff(from, diff(from, to)) == to", async () => {
  await forAll(gen.record({ from: genDeck, to: genDeck }), ({ from, to }) => {
    const result = applyDiff(from, diffDecks(from, to));
    assert.deepEqual(result, {
      main_deck: normalizeQuantities(to.main_deck),
      sideboard: normalizeQuantities(to.sideboard),
    });
  }, { runs: 200 });
});

test("propriedade: diff(x, x) vazio e adicionadas/removidas simétricas", async () => {
  await forAll(gen.record({ a: genDeck, b: genDeck }), ({ a, b }) => {
    assert.equal(diffDecks(a, a).hasChanges, false);
    const ab = diffDecks(a, b);
    const ba = diffDecks(b, a);
    assert.deepEqual(ab.main.added, ba.main.removed);
    assert.deepEqual(ab.main.removed, ba.main.added);
    assert.deepEqual(ab.sideboard.added, ba.sideboard.removed);
    assert.deepEqual(ab.main.changed.map((c) => [c.card_id, c.from, c.to]), ba.main.changed.map((c) => [c.card_id, c.to, c.from]));
  }, { runs: 200 });
});
