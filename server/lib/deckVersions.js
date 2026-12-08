import { countEntries } from "../../src/lib/deckRules.js";
import { normalizeQuantities } from "../../src/lib/deckDiff.js";

/**
 * Versões de decks publicados. A versão 1 só existe no banco depois da
 * primeira edição; antes disso, as leituras devolvem uma versão 1 "virtual"
 * montada a partir da linha atual do deck.
 */

function parseMap(json) {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Forma canônica (chaves ordenadas, só quantidades positivas) para comparar conteúdo. */
export function canonicalContent({ name, description, main_deck, sideboard }) {
  return JSON.stringify({
    name: String(name ?? "").trim(),
    description: String(description ?? ""),
    main_deck: normalizeQuantities(main_deck),
    sideboard: normalizeQuantities(sideboard),
  });
}

export function getDeckRow(db, deckId) {
  return db.prepare(
    "SELECT id, user_id, name, alter_ego_id, main_deck, sideboard, description, created_at FROM community_decks WHERE id = ?"
  ).get(deckId);
}

function maxVersionNumber(db, deckId) {
  const row = db.prepare("SELECT MAX(version_number) AS n FROM deck_versions WHERE deck_id = ?").get(deckId);
  return row && row.n ? row.n : 0;
}

function serializeVersion(row, deckId, isCurrent) {
  return {
    deck_id: deckId,
    version_number: row.version_number,
    name: row.name,
    alter_ego_id: row.alter_ego_id,
    main_deck: parseMap(row.main_deck),
    sideboard: parseMap(row.sideboard),
    description: row.description || "",
    change_note: row.change_note || "",
    created_at: row.created_at,
    is_current: isCurrent,
  };
}

function virtualVersion(deck) {
  return serializeVersion({ ...deck, version_number: 1, change_note: "" }, deck.id, true);
}

/** Todas as versões completas, da mais nova para a mais antiga. */
export function listVersions(db, deck) {
  const rows = db.prepare(
    "SELECT * FROM deck_versions WHERE deck_id = ? ORDER BY version_number DESC"
  ).all(deck.id);
  if (rows.length === 0) return [virtualVersion(deck)];
  return rows.map((row, index) => serializeVersion(row, deck.id, index === 0));
}

/** Resumo para a lista de histórico (sem cartas completas). */
export function listVersionSummaries(db, deck) {
  return listVersions(db, deck).map((v) => ({
    version_number: v.version_number,
    name: v.name,
    change_note: v.change_note,
    created_at: v.created_at,
    main_count: countEntries(v.main_deck),
    side_count: countEntries(v.sideboard),
    is_current: v.is_current,
  }));
}

/** Versão `n` completa ou null. */
export function loadVersion(db, deck, n) {
  return listVersions(db, deck).find((v) => v.version_number === n) || null;
}

/**
 * Grava uma nova versão e atualiza o deck, em transação. Cria a versão 1
 * (conteúdo anterior à edição) se ainda não existir nenhuma.
 */
export function saveNewVersion(db, deck, content, dropPile) {
  db.exec("BEGIN");
  try {
    let current = maxVersionNumber(db, deck.id);
    const insert = db.prepare(`
      INSERT INTO deck_versions
        (deck_id, version_number, name, alter_ego_id, main_deck, sideboard, description, change_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    if (current === 0) {
      insert.run(deck.id, 1, deck.name, deck.alter_ego_id, deck.main_deck, deck.sideboard || "{}", deck.description || "", "", deck.created_at);
      current = 1;
    }
    const next = current + 1;
    insert.run(
      deck.id, next, content.name, deck.alter_ego_id,
      JSON.stringify(content.main_deck), JSON.stringify(content.sideboard),
      content.description, content.change_note,
      new Date().toISOString().slice(0, 19).replace("T", " ")
    );
    db.prepare(
      "UPDATE community_decks SET name = ?, main_deck = ?, sideboard = ?, drop_pile = ?, description = ? WHERE id = ?"
    ).run(
      content.name, JSON.stringify(content.main_deck), JSON.stringify(content.sideboard),
      JSON.stringify(dropPile), content.description, deck.id
    );
    db.exec("COMMIT");
    return next;
  } catch (err) {
    try { db.exec("ROLLBACK"); } catch { /* ignore */ }
    throw err;
  }
}
