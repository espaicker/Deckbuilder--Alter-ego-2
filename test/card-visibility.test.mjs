// Cartas ocultas (hidden: true): funcoes puras, filtro do metagame, plugin do
// build e envio do token de admin ao buscar as cartas.
import test from "node:test";
import assert from "node:assert/strict";
import { isHiddenCard, withoutHidden, hiddenCardIds, setCardHidden } from "../src/lib/cardVisibility.js";
import { stripHiddenFromMeta } from "../server/lib/metaAnalytics.js";
import { stripHiddenCards, stripHiddenCardsFromJson } from "../tools/stripHiddenCards.js";
import { fetchCardData } from "../src/lib/cardDataSource.js";

const DATA = Object.freeze({
  colors: ["Vermelho"],
  types: { "Ação": { has_cost: true } },
  known_keywords: [],
  cards: [
    { id: "A-1", name: "Visivel", type: "Ação", colors: ["Vermelho"] },
    { id: "A-2", name: "Oculta", type: "Ação", colors: ["Vermelho"], hidden: true },
    { id: "A-3", name: "Falso", type: "Ação", colors: ["Vermelho"], hidden: false },
  ],
});

test("isHiddenCard: so true de verdade oculta a carta", () => {
  assert.equal(isHiddenCard({ hidden: true }), true);
  for (const value of [false, undefined, null, "true", 1, 0, "", {}]) {
    assert.equal(isHiddenCard({ hidden: value }), false, `hidden=${JSON.stringify(value)}`);
  }
  assert.equal(isHiddenCard({}), false);
  assert.equal(isHiddenCard(null), false);
  assert.equal(isHiddenCard(undefined), false);
});

test("withoutHidden: tira as ocultas, nao altera o original e mantem o resto", () => {
  const out = withoutHidden(DATA);
  assert.deepEqual(out.cards.map((c) => c.id), ["A-1", "A-3"]);
  assert.deepEqual(out.colors, DATA.colors);
  assert.deepEqual(out.types, DATA.types);
  assert.equal(DATA.cards.length, 3, "o objeto original nao pode mudar");
});

test("withoutHidden: sem cartas ocultas devolve o mesmo objeto; entradas invalidas passam direto", () => {
  const clean = { colors: [], types: {}, cards: [{ id: "X" }] };
  assert.equal(withoutHidden(clean), clean);
  assert.equal(withoutHidden(null), null);
  assert.equal(withoutHidden(undefined), undefined);
  assert.deepEqual(withoutHidden({ cards: "nao-e-lista" }), { cards: "nao-e-lista" });
});

test("hiddenCardIds lista so os ids das ocultas", () => {
  assert.deepEqual([...hiddenCardIds(DATA)], ["A-2"]);
  assert.equal(hiddenCardIds(null).size, 0);
  assert.equal(hiddenCardIds({}).size, 0);
});

test("setCardHidden: oculta grava hidden:true e mostrar remove o campo", () => {
  const card = { id: "Z" };
  setCardHidden(card, true);
  assert.equal(card.hidden, true);
  setCardHidden(card, false);
  assert.equal("hidden" in card, false, "visivel nao deve deixar hidden:false no JSON");
  setCardHidden(card, "talvez");
  assert.equal("hidden" in card, false, "so true oculta");
});

test("stripHiddenFromMeta: Alter Ego oculto sai dos arquetipos; carta oculta sai das listas", () => {
  const meta = {
    total_decks: 4,
    archetypes: [
      { alter_ego_id: "AE-1", name: "Heroi", decks: 3, typical_list: [{ card_id: "C-1" }, { card_id: "C-2" }] },
      { alter_ego_id: "AE-2", name: "Vila", decks: 1, typical_list: [{ card_id: "C-1" }] },
    ],
    top_cards: [{ card_id: "C-1" }, { card_id: "C-2" }, { card_id: "C-3" }],
  };
  const out = stripHiddenFromMeta(meta, new Set(["C-2", "AE-2"]));
  assert.deepEqual(out.archetypes.map((a) => a.alter_ego_id), ["AE-1"]);
  assert.deepEqual(out.archetypes[0].typical_list.map((c) => c.card_id), ["C-1"]);
  assert.deepEqual(out.top_cards.map((c) => c.card_id), ["C-1", "C-3"]);
  assert.equal(out.total_decks, 4, "os totais nao mudam");
  assert.equal(meta.archetypes.length, 2, "o original nao pode mudar");

  assert.equal(stripHiddenFromMeta(meta, new Set()), meta, "sem ocultas devolve o mesmo objeto");
  assert.equal(stripHiddenFromMeta(null, new Set(["C-2"])), null);
});

test("stripHiddenCardsFromJson: tira so as ocultas; sem ocultas devolve o texto igual", () => {
  const withHidden = stripHiddenCardsFromJson(JSON.stringify(DATA));
  assert.deepEqual(JSON.parse(withHidden).cards.map((c) => c.id), ["A-1", "A-3"]);
  assert.ok(!withHidden.includes("Oculta"), "o nome da carta oculta nao pode ficar no bundle");

  const clean = JSON.stringify({ cards: [{ id: "X" }], colors: [], types: {} }, null, 2);
  assert.equal(stripHiddenCardsFromJson(clean), clean);
  assert.throws(() => stripHiddenCardsFromJson("{ json quebrado"));
});

test("plugin do Vite: so transforma o JSON de cartas e ignora JSON invalido", () => {
  const plugin = stripHiddenCards();
  assert.equal(plugin.enforce, "pre");
  const raw = JSON.stringify(DATA);

  for (const id of [
    "C:\\proj\\src\\data\\modelo_cartas.json",
    "/proj/src/data/modelo_cartas.json",
    "/proj/src/data/modelo_cartas.json?import",
  ]) {
    const result = plugin.transform(raw, id);
    assert.ok(result, `deveria transformar ${id}`);
    assert.ok(!result.code.includes("A-2"), `carta oculta no bundle (${id})`);
  }
  assert.equal(plugin.transform(raw, "/proj/package.json"), null);
  assert.equal(plugin.transform(raw, "/proj/src/data/outro.json"), null);
  assert.equal(plugin.transform("{ quebrado", "/proj/src/data/modelo_cartas.json"), null);
});

function recordingFetch() {
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve(new Response(JSON.stringify({ ...DATA }), { status: 200, headers: { "Content-Type": "application/json" } }));
  };
  return { calls, fetchImpl };
}

test("fetchCardData envia o token de login (admin recebe as ocultas) e nao envia sem token", async () => {
  const withToken = recordingFetch();
  const a = await fetchCardData({ fallback: DATA, fetchImpl: withToken.fetchImpl, getToken: () => "abc.def.ghi" });
  assert.equal(a.source, "api");
  assert.equal(withToken.calls[0].options.headers.Authorization, "Bearer abc.def.ghi");

  const anonymous = recordingFetch();
  await fetchCardData({ fallback: DATA, fetchImpl: anonymous.fetchImpl, getToken: () => null });
  assert.equal("Authorization" in anonymous.calls[0].options.headers, false);
});
