/**
 * Estatisticas publicas de uma carta (pagina /catalogo/<id>).
 * Funcao pura: recebe os decks e as participacoes ja carregados.
 * Nunca recebe nem devolve ids de usuario ou e-mails.
 */
import { computeMetaStats } from "./metaAnalytics.js";

const TOP_ALTER_EGOS = 5;
const RECENT_DECKS = 10;

function parseEntries(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" && !Array.isArray(value) ? value : {};
}

function qtyOf(map, cardId) {
  const n = Number(map[cardId]);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * @param {Object} params
 * @param {string} params.cardId
 * @param {Object} params.card - carta do JSON
 * @param {Array} params.communityDecks - [{ id, name, author, alter_ego_id, main_deck, sideboard, created_at }] (mais novos primeiro)
 * @param {Array} params.deckParticipations - mesmo formato de computeMetaStats (so le o deck principal)
 * @param {Map} params.cardIndex
 */
export function computeCardStats({ cardId, card, communityDecks = [], deckParticipations = [], cardIndex }) {
  const isAlterEgo = card && card.type === "Alter Ego";
  const totalDecks = communityDecks.length;

  const including = []; // decks que usam a carta
  let totalQty = 0;
  for (const deck of communityDecks) {
    if (isAlterEgo) {
      if (deck.alter_ego_id === cardId) including.push(deck);
      continue;
    }
    const qty = qtyOf(parseEntries(deck.main_deck), cardId) + qtyOf(parseEntries(deck.sideboard), cardId);
    if (qty > 0) {
      including.push(deck);
      totalQty += qty;
    }
  }

  const tournament = computeMetaStats({ deckParticipations, cardIndex });
  const t = isAlterEgo
    ? tournament.archetypeStats.find((a) => a.alterEgoId === cardId)
    : tournament.cardStats.find((c) => c.cardId === cardId);

  const topMap = new Map(); // alter ego -> decks
  if (!isAlterEgo) {
    for (const deck of including) {
      topMap.set(deck.alter_ego_id, (topMap.get(deck.alter_ego_id) || 0) + 1);
    }
  }
  const topAlterEgos = [...topMap.entries()]
    .map(([aeId, decks]) => {
      const ae = cardIndex ? cardIndex.get(aeId) : null;
      return {
        alter_ego_id: aeId,
        name: ae ? ae.name : aeId,
        decks,
        percent: Math.round((decks / including.length) * 100),
      };
    })
    .sort((a, b) => b.decks - a.decks || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, TOP_ALTER_EGOS);

  return {
    card,
    decks_count: including.length,
    decks_percent: totalDecks > 0 ? Math.round((including.length / totalDecks) * 100) : 0,
    avg_qty: !isAlterEgo && including.length > 0 ? Math.round((totalQty / including.length) * 10) / 10 : null,
    win_rate: t && t.totalGames > 0 ? t.winRate : null,
    games: t ? t.totalGames : 0,
    low_sample: t ? t.lowSampleSize : true,
    top_alter_egos: topAlterEgos,
    recent_decks: including.slice(0, RECENT_DECKS).map((d) => ({
      id: d.id,
      name: d.name,
      author: d.author,
      alter_ego_id: d.alter_ego_id,
      created_at: d.created_at,
    })),
  };
}
