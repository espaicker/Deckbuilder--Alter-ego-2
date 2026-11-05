import test from "node:test";
import assert from "node:assert/strict";
import { cardPath, parseCardPath } from "../src/lib/cardRoutes.js";

test("cardPath monta o caminho da carta", () => {
  assert.equal(cardPath("ACO-0001"), "/catalogo/ACO-0001");
  assert.equal(cardPath("AE-0001"), "/catalogo/AE-0001");
  assert.equal(cardPath("82"), "/catalogo/82");
  assert.equal(cardPath("a b"), "/catalogo/a%20b");
});

test("parseCardPath reconhece ids validos", () => {
  assert.equal(parseCardPath("/catalogo/ACO-0001"), "ACO-0001");
  assert.equal(parseCardPath("/catalogo/AE-0001"), "AE-0001");
  assert.equal(parseCardPath("/catalogo/82"), "82");
  assert.equal(parseCardPath("/catalogo/ACO%2D0001"), "ACO-0001");
  assert.equal(parseCardPath("/catalogo/ACO-0001/"), "ACO-0001");
});

test("parseCardPath ida e volta com cardPath", () => {
  for (const id of ["ACO-0001", "AE-0001", "82"]) assert.equal(parseCardPath(cardPath(id)), id);
});

test("parseCardPath rejeita o que nao e carta", () => {
  assert.equal(parseCardPath("/catalogo"), null);
  assert.equal(parseCardPath("/catalogo/"), null);
  assert.equal(parseCardPath(""), null);
  assert.equal(parseCardPath(undefined), null);
  assert.equal(parseCardPath("/"), null);
  assert.equal(parseCardPath("/comunidade/ACO-0001"), null);
  assert.equal(parseCardPath("/catalogo/ACO-0001/extra"), null);
  assert.equal(parseCardPath("/catalogo/%E0%A4%A"), null);
  assert.equal(parseCardPath("/catalogo/../x"), null);
  assert.equal(parseCardPath("/catalogo/..%2Fx"), null);
  assert.equal(parseCardPath("/catalogo/a%20b"), null);
  assert.equal(parseCardPath(`/catalogo/${"A".repeat(31)}`), null);
});
