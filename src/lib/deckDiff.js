/**
 * Diferença entre duas versões de um deck (deck principal e sideboard).
 * Funções puras, usadas pelo servidor e pela interface.
 */

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

/** Normaliza um mapa id → quantidade: ignora não-objetos e quantidades não positivas. */
export function normalizeQuantities(entries) {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return {};
  const out = {};
  for (const id of Object.keys(entries).sort()) {
    if (isPositiveInteger(entries[id])) out[id] = entries[id];
  }
  return out;
}

function diffMaps(fromMap, toMap) {
  const from = normalizeQuantities(fromMap);
  const to = normalizeQuantities(toMap);
  const added = [];
  const removed = [];
  const changed = [];
  const ids = [...new Set([...Object.keys(from), ...Object.keys(to)])].sort();
  for (const id of ids) {
    const a = from[id];
    const b = to[id];
    if (a === undefined) added.push({ card_id: id, qty: b });
    else if (b === undefined) removed.push({ card_id: id, qty: a });
    else if (a !== b) changed.push({ card_id: id, from: a, to: b });
  }
  return { added, removed, changed };
}

function sectionHasChanges(section) {
  return section.added.length + section.removed.length + section.changed.length > 0;
}

/**
 * @param {{main_deck?: object, sideboard?: object}} from
 * @param {{main_deck?: object, sideboard?: object}} to
 */
export function diffDecks(from, to) {
  const main = diffMaps(from?.main_deck, to?.main_deck);
  const sideboard = diffMaps(from?.sideboard, to?.sideboard);
  return { main, sideboard, hasChanges: sectionHasChanges(main) || sectionHasChanges(sideboard) };
}

function applySection(baseMap, section) {
  const out = { ...normalizeQuantities(baseMap) };
  for (const { card_id } of section.removed) delete out[card_id];
  for (const { card_id, qty } of section.added) out[card_id] = qty;
  for (const { card_id, to } of section.changed) out[card_id] = to;
  return normalizeQuantities(out);
}

/** Aplica um diff sobre `base` e devolve `{ main_deck, sideboard }` normalizados. */
export function applyDiff(base, diff) {
  return {
    main_deck: applySection(base?.main_deck, diff.main),
    sideboard: applySection(base?.sideboard, diff.sideboard),
  };
}
