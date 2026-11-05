/**
 * URLs da pagina de cada carta.
 *
 *   /catalogo        -> busca no catalogo
 *   /catalogo/<id>   -> pagina da carta
 *
 * Funcoes puras (sem React) para poderem ser testadas com node:test.
 */
import { isSafeCardId } from "./sanitize.js";

export const cardPath = (id) => `/catalogo/${encodeURIComponent(id)}`;

/** Le o caminho e devolve o id da carta, ou null se nao for uma pagina de carta valida. */
export function parseCardPath(pathname) {
  const parts = String(pathname || "").split("/");
  // "", "catalogo", "<id>" (uma barra final gera um 4o item vazio, que e aceito)
  if (parts[0] !== "" || parts[1] !== "catalogo" || !parts[2]) return null;
  if (parts.length > 4 || (parts.length === 4 && parts[3] !== "")) return null;
  let id;
  try {
    id = decodeURIComponent(parts[2]);
  } catch {
    return null;
  }
  return isSafeCardId(id) ? id : null;
}
