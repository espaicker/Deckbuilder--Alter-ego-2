/**
 * Design tokens e constantes compartilhadas do app.
 */

// Cores do jogo (redesenho "Papel & Tinta", mais vivas). Devem casar com os
// tokens --c-* de src/App.css. Usadas inline em JS (bolinhas, medidores).
export const COLOR_HEX = Object.freeze({
  Vermelho: "#FF3B24",
  Verde: "#22D45A",
  Azul: "#1E90FF",
  Amarelo: "#FFD400",
  Roxo: "#A25BFF",
});

export const COLOR_HEX_SOFT = Object.freeze({
  Vermelho: "#FF3B2433",
  Verde: "#22D45A33",
  Azul: "#1E90FF33",
  Amarelo: "#FFD40033",
  Roxo: "#A25BFF33",
});

export const SUBTYPE_COLORS = Object.freeze({
  ofensiva: "#FF3B24",
  defensiva: "#1E90FF",
  auxiliar: "#22D45A",
  especial: "#A25BFF",
  "básico": "#8B8F99",
  superior: "#FFD400",
});

export const TYPE_LABEL = Object.freeze({
  "Ação": "Ação",
  "Reação": "Reação",
  "Tática": "Tática",
});

/** Tamanho máximo permitido para o nome de um deck salvo */
export const MAX_DECK_NAME_LENGTH = 80;

/** Mapeamento de cores para IDs de imagem de Drop */
export const DROP_IMAGE_ID = Object.freeze({
  Vermelho: "82",
  Azul: "83",
  Verde: "84",
  Amarelo: "85",
  Roxo: "86",
});
