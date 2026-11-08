// Etapa 1 do redesenho: acento por Alter Ego (src/lib/colorAccent.js).
import test from "node:test";
import assert from "node:assert/strict";
import { accentFor, accentStyle } from "../src/lib/colorAccent.js";

test("accentFor mapeia as duas cores do Alter Ego para os tokens --c-*", () => {
  assert.deepEqual(accentFor({ colors: ["Vermelho", "Verde"] }), {
    ac: "var(--c-vermelho)",
    ac2: "var(--c-verde)",
  });
  assert.deepEqual(accentFor({ colors: ["Roxo", "Amarelo"] }), {
    ac: "var(--c-roxo)",
    ac2: "var(--c-amarelo)",
  });
});

test("accentFor repete a cor 1 quando falta a cor 2", () => {
  assert.deepEqual(accentFor({ colors: ["Azul"] }), {
    ac: "var(--c-azul)",
    ac2: "var(--c-azul)",
  });
});

test("accentFor usa Azul/Vermelho quando nao ha Alter Ego ou cor desconhecida", () => {
  const padrao = { ac: "var(--c-azul)", ac2: "var(--c-vermelho)" };
  assert.deepEqual(accentFor(null), padrao);
  assert.deepEqual(accentFor(undefined), padrao);
  assert.deepEqual(accentFor({}), padrao);
  assert.deepEqual(accentFor({ colors: [] }), padrao);
  // Cor fora do mapa cai no padrao para aquela posicao.
  assert.deepEqual(accentFor({ colors: ["Laranja"] }), padrao);
});

test("accentStyle devolve as variaveis CSS prontas para o style inline", () => {
  assert.deepEqual(accentStyle({ colors: ["Verde", "Roxo"] }), {
    "--ac": "var(--c-verde)",
    "--ac2": "var(--c-roxo)",
  });
});
