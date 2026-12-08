/**
 * Plugin do Vite: tira as cartas ocultas (`hidden: true`) do JSON de cartas
 * embutido no bundle. Assim, uma carta oculta que esteja no JSON do
 * repositorio nao vai dentro do JavaScript baixado por usuarios comuns.
 *
 * Fica fora do vite.config.js para poder ser testado em Node sem o Vite.
 */
import { withoutHidden } from "../src/lib/cardVisibility.js";

const CARDS_JSON_SUFFIX = "/src/data/modelo_cartas.json";

export function stripHiddenCardsFromJson(jsonText) {
  const data = JSON.parse(jsonText);
  const visible = withoutHidden(data);
  return visible === data ? jsonText : JSON.stringify(visible);
}

export function stripHiddenCards() {
  return {
    name: "forja-strip-hidden-cards",
    enforce: "pre",
    transform(code, id) {
      const clean = String(id).split("?")[0].replace(/\\/g, "/");
      if (!clean.endsWith(CARDS_JSON_SUFFIX)) return null;
      try {
        return { code: stripHiddenCardsFromJson(code), map: null };
      } catch {
        return null; // JSON invalido: deixa o Vite reportar o erro normal
      }
    },
  };
}
