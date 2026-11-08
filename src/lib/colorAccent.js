/**
 * Acento visual por Alter Ego (redesenho "Papel & Tinta").
 *
 * Devolve as variáveis CSS `--ac` (cor 1) e `--ac2` (cor 2) a partir das cores
 * do Alter Ego escolhido. Usa os tokens `--c-*` definidos em src/App.css, então
 * funciona para qualquer Alter Ego novo sem tabela por personagem.
 *
 * - Se faltar a segunda cor, repete a primeira.
 * - Sem Alter Ego (ou cor desconhecida), usa Azul/Vermelho como padrão.
 */

// Nome da cor do jogo (pt-BR) -> variável CSS do token de acento.
const COLOR_VAR = Object.freeze({
  Vermelho: "var(--c-vermelho)",
  Verde: "var(--c-verde)",
  Azul: "var(--c-azul)",
  Amarelo: "var(--c-amarelo)",
  Roxo: "var(--c-roxo)",
});

const DEFAULT_AC = "var(--c-azul)";
const DEFAULT_AC2 = "var(--c-vermelho)";

function colorVar(name) {
  return COLOR_VAR[name] || null;
}

/**
 * @param {{colors?: string[]} | null | undefined} alterEgo
 * @returns {{ ac: string, ac2: string }}
 */
export function accentFor(alterEgo) {
  const colors = alterEgo && Array.isArray(alterEgo.colors) ? alterEgo.colors : [];
  const ac = colorVar(colors[0]) || DEFAULT_AC;
  const ac2 = colorVar(colors[1]) || colorVar(colors[0]) || DEFAULT_AC2;
  return { ac, ac2 };
}

/** Estilo pronto para aplicar no elemento raiz `.ab-app`. */
export function accentStyle(alterEgo) {
  const { ac, ac2 } = accentFor(alterEgo);
  return { "--ac": ac, "--ac2": ac2 };
}
