/**
 * Visibilidade das cartas: uma carta com `hidden: true` no JSON continua no
 * banco de cartas (nao e excluida), mas so o administrador a enxerga.
 *
 * Funcoes puras, usadas pelo servidor, pelo build do Vite e pelo frontend.
 * O campo so existe quando a carta esta oculta (visivel = sem o campo).
 */

/** @returns {boolean} true se a carta esta oculta para usuarios comuns. */
export function isHiddenCard(card) {
  return !!card && card.hidden === true;
}

/** Copia dos dados das cartas sem as cartas ocultas (o resto fica igual). */
export function withoutHidden(data) {
  if (!data || !Array.isArray(data.cards)) return data;
  if (!data.cards.some(isHiddenCard)) return data;
  return { ...data, cards: data.cards.filter((card) => !isHiddenCard(card)) };
}

/** Conjunto com os ids das cartas ocultas. */
export function hiddenCardIds(data) {
  const ids = new Set();
  if (data && Array.isArray(data.cards)) {
    for (const card of data.cards) if (isHiddenCard(card)) ids.add(card.id);
  }
  return ids;
}

/**
 * Aplica a visibilidade numa carta: oculta grava `hidden: true`; visivel
 * remove o campo (o JSON nao fica cheio de `hidden: false`).
 */
export function setCardHidden(card, hidden) {
  if (hidden === true) card.hidden = true;
  else delete card.hidden;
  return card;
}
