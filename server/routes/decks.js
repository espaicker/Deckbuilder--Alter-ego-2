import { Router } from "express";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validateDeck, createCardIndex, standardDropPile } from "../../src/lib/deckRules.js";
import { readCardData } from "../lib/cardStore.js";
import { withoutHidden } from "../../src/lib/cardVisibility.js";
import { deckEditLimiter } from "../middleware/rateLimit.js";
import { diffDecks } from "../../src/lib/deckDiff.js";
import {
  canonicalContent, getDeckRow, listVersionSummaries, loadVersion, saveNewVersion,
} from "../lib/deckVersions.js";

const router = Router();

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_CHANGE_NOTE_LENGTH = 200;

/**
 * Carrega o banco de cartas do disco a cada chamada (a mesma fonte em
 * DATA_DIR usada pela administração de cartas) e monta o índice + a lista de
 * cores válidas do jogo, usados para validar decks publicados com as MESMAS
 * regras do front-end.
 */
function loadCardData() {
  // Cartas ocultas nao existem para quem monta/publica decks (o admin nao publica).
  const data = withoutHidden(readCardData());
  return { cardIndex: createCardIndex(data.cards), colors: data.colors };
}

/** Mensagem de erro do nome do deck (publicar e editar usam a mesma regra) ou null. */
function validateName(name) {
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return "Nome do deck é obrigatório.";
  }
  if (name.length > MAX_NAME_LENGTH) {
    return `Nome deve ter no máximo ${MAX_NAME_LENGTH} caracteres.`;
  }
  return null;
}

function sliceDescription(description) {
  return typeof description === "string" ? description.slice(0, MAX_DESCRIPTION_LENGTH) : "";
}

function safeParse(json, fallback) {
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Converte uma linha do banco no formato da API. O monte de Drops é sempre
 * o padrão do Alter Ego (10 de cada cor) — inclusive para decks publicados
 * antes dessa regra, que tinham quantidades escolhidas pelo jogador.
 */
function serializeDeck(row, cardIndex) {
  const alterEgo = cardIndex.get(row.alter_ego_id);
  return {
    ...row,
    main_deck: safeParse(row.main_deck, {}),
    sideboard: safeParse(row.sideboard, {}),
    drop_pile: alterEgo ? standardDropPile(alterEgo) : safeParse(row.drop_pile, {}),
  };
}

/**
 * GET /api/decks/community — Lista todos os decks publicados (público)
 */
router.get("/community", optionalAuth, (req, res) => {
  try {
    const decks = req.db.prepare(`
      SELECT
        d.id, d.user_id, d.name, d.alter_ego_id, d.main_deck, d.sideboard, d.drop_pile,
        d.description, d.created_at,
        u.username AS author
      FROM community_decks d
      JOIN users u ON u.id = d.user_id
      ORDER BY d.id DESC
      LIMIT 100
    `).all();

    const { cardIndex } = loadCardData();
    const parsed = decks.map((d) => ({
      ...serializeDeck(d, cardIndex),
      is_mine: req.user ? d.user_id === req.user.id : false,
    }));

    // Remove user_id do response
    const safe = parsed.map(({ user_id, ...rest }) => rest);

    res.json(safe);
  } catch (err) {
    console.error("[decks] community error:", err);
    res.status(500).json({ error: "Erro ao buscar decks." });
  }
});

/**
 * GET /api/decks/me — Lista os decks do usuário autenticado
 */
router.get("/me", requireAuth, (req, res) => {
  try {
    const decks = req.db.prepare(`
      SELECT id, name, alter_ego_id, main_deck, sideboard, drop_pile, description, created_at
      FROM community_decks
      WHERE user_id = ?
      ORDER BY id DESC
    `).all(req.user.id);

    const { cardIndex } = loadCardData();
    const parsed = decks.map((d) => serializeDeck(d, cardIndex));

    res.json(parsed);
  } catch (err) {
    console.error("[decks] me error:", err);
    res.status(500).json({ error: "Erro ao buscar seus decks." });
  }
});

/**
 * POST /api/decks — Publica um deck na comunidade
 */
router.post("/", requireAuth, (req, res) => {
  try {
    // A conta de admin (id 0) nao existe em users: o deck ficaria invisivel.
    if (!req.user.id) {
      return res.status(403).json({ error: "A conta de administrador não publica decks. Entre com uma conta de jogador." });
    }
    // drop_pile do cliente é ignorado: os Drops são sempre o padrão do Alter Ego.
    const { name, alter_ego_id, main_deck, sideboard, description } = req.body || {};

    const nameError = validateName(name);
    if (nameError) {
      return res.status(400).json({ error: nameError });
    }
    if (!alter_ego_id || typeof alter_ego_id !== "string") {
      return res.status(400).json({ error: "Alter Ego é obrigatório." });
    }
    if (!main_deck || typeof main_deck !== "object") {
      return res.status(400).json({ error: "Deck principal é obrigatório." });
    }
    if (sideboard !== undefined && sideboard !== null && (typeof sideboard !== "object" || Array.isArray(sideboard))) {
      return res.status(400).json({ error: "Sideboard inválido." });
    }
    const safeSideboard = sideboard || {};

    // Valida o deck com as MESMAS regras do front-end (src/lib/deckRules.js):
    // cartas existem de verdade, cores batem com o Alter Ego, máximo de
    // cópias, tamanho exato do deck e do monte de Drops. Isso impede que um
    // deck incompleto ou adulterado (bug no cliente, ou alguém chamando a
    // API direto) polua a comunidade e as estatísticas do admin.
    const { cardIndex, colors: gameColors } = loadCardData();
    const alterEgo = cardIndex.get(alter_ego_id);
    if (!alterEgo || alterEgo.type !== "Alter Ego") {
      return res.status(400).json({ error: "Alter Ego inválido." });
    }
    if (!Array.isArray(gameColors) || gameColors.length === 0) {
      return res.status(500).json({ error: "Erro ao validar deck (dados de cores indisponíveis)." });
    }

    const issues = validateDeck({ alterEgo, mainDeck: main_deck, sideboard: safeSideboard, cardIndex });
    if (issues.length > 0) {
      return res.status(400).json({ error: "Deck inválido.", issues });
    }

    const safeDescription = sliceDescription(description);

    const result = req.db.prepare(`
      INSERT INTO community_decks (user_id, name, alter_ego_id, main_deck, sideboard, drop_pile, description)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      name.trim().slice(0, MAX_NAME_LENGTH),
      alter_ego_id,
      JSON.stringify(main_deck),
      JSON.stringify(safeSideboard),
      JSON.stringify(standardDropPile(alterEgo)),
      safeDescription
    );

    res.status(201).json({
      id: result.lastInsertRowid,
      message: "Deck publicado com sucesso!",
    });
  } catch (err) {
    console.error("[decks] create error:", err);
    res.status(500).json({ error: "Erro ao publicar deck." });
  }
});

/**
 * DELETE /api/decks/:id — Remove um deck (só o dono pode)
 */
router.delete("/:id", requireAuth, (req, res) => {
  try {
    const deckId = parseInt(req.params.id, 10);
    if (!Number.isFinite(deckId)) {
      return res.status(400).json({ error: "ID inválido." });
    }

    const deck = req.db.prepare("SELECT user_id FROM community_decks WHERE id = ?").get(deckId);
    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }
    if (deck.user_id !== req.user.id) {
      return res.status(403).json({ error: "Você só pode remover seus próprios decks." });
    }

    // FKs ficam desligadas em runtime: apaga o histórico de versões explicitamente.
    req.db.prepare("DELETE FROM deck_versions WHERE deck_id = ?").run(deckId);
    req.db.prepare("DELETE FROM community_decks WHERE id = ?").run(deckId);
    res.json({ message: "Deck removido." });
  } catch (err) {
    console.error("[decks] delete error:", err);
    res.status(500).json({ error: "Erro ao remover deck." });
  }
});

/**
 * GET /api/decks/:id — Pega um deck específico (para comparação)
 */
router.get("/:id", optionalAuth, (req, res) => {
  try {
    const deckId = parseInt(req.params.id, 10);
    if (!Number.isFinite(deckId)) {
      return res.status(400).json({ error: "ID inválido." });
    }

    const deck = req.db.prepare(`
      SELECT
        d.id, d.user_id, d.name, d.alter_ego_id, d.main_deck, d.sideboard, d.drop_pile,
        d.description, d.created_at,
        u.username AS author
      FROM community_decks d
      JOIN users u ON u.id = d.user_id
      WHERE d.id = ?
    `).get(deckId);

    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }

    const { cardIndex } = loadCardData();
    // is_mine permite mostrar "Remover meu deck" ao abrir o link direto do deck.
    const { user_id, ...rest } = serializeDeck(deck, cardIndex);
    res.json({ ...rest, is_mine: req.user ? user_id === req.user.id : false });
  } catch (err) {
    console.error("[decks] get error:", err);
    res.status(500).json({ error: "Erro ao buscar deck." });
  }
});

function parsePositiveInt(value) {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return null;
  const n = parseInt(value, 10);
  return n > 0 ? n : null;
}

/**
 * PUT /api/decks/:id — Edita um deck publicado (só o dono) e grava uma nova
 * versão. O id do deck não muda; o Alter Ego é imutável.
 */
router.put("/:id", requireAuth, deckEditLimiter, (req, res) => {
  try {
    const deckId = parsePositiveInt(req.params.id);
    if (!deckId) {
      return res.status(400).json({ error: "ID inválido." });
    }
    if (!req.user.id) {
      return res.status(403).json({ error: "A conta de administrador não edita decks." });
    }
    const deck = getDeckRow(req.db, deckId);
    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }
    if (deck.user_id !== req.user.id) {
      return res.status(403).json({ error: "Você só pode editar seus próprios decks." });
    }

    // drop_pile do cliente é ignorado: os Drops são sempre o padrão do Alter Ego.
    const { name, alter_ego_id, main_deck, sideboard, description, change_note } = req.body || {};

    if (alter_ego_id !== undefined && alter_ego_id !== null && alter_ego_id !== deck.alter_ego_id) {
      return res.status(400).json({ error: "O Alter Ego de um deck publicado não pode ser alterado." });
    }
    const nameError = validateName(name);
    if (nameError) {
      return res.status(400).json({ error: nameError });
    }
    if (!main_deck || typeof main_deck !== "object" || Array.isArray(main_deck)) {
      return res.status(400).json({ error: "Deck principal é obrigatório." });
    }
    if (sideboard !== undefined && sideboard !== null && (typeof sideboard !== "object" || Array.isArray(sideboard))) {
      return res.status(400).json({ error: "Sideboard inválido." });
    }
    if (change_note !== undefined && change_note !== null && typeof change_note !== "string") {
      return res.status(400).json({ error: "Nota da alteração inválida." });
    }
    const safeNote = (change_note || "").trim();
    if (safeNote.length > MAX_CHANGE_NOTE_LENGTH) {
      return res.status(400).json({ error: `Nota da alteração deve ter no máximo ${MAX_CHANGE_NOTE_LENGTH} caracteres.` });
    }
    const safeSideboard = sideboard || {};

    const { cardIndex, colors: gameColors } = loadCardData();
    const alterEgo = cardIndex.get(deck.alter_ego_id);
    if (!alterEgo || alterEgo.type !== "Alter Ego") {
      return res.status(400).json({ error: "Alter Ego inválido." });
    }
    if (!Array.isArray(gameColors) || gameColors.length === 0) {
      return res.status(500).json({ error: "Erro ao validar deck (dados de cores indisponíveis)." });
    }
    const issues = validateDeck({ alterEgo, mainDeck: main_deck, sideboard: safeSideboard, cardIndex });
    if (issues.length > 0) {
      return res.status(400).json({ error: "Deck inválido.", issues });
    }

    // Regra de integridade: deck inscrito em torneio em andamento é imutável.
    const inOpenTournament = req.db.prepare(`
      SELECT 1 AS found FROM tournament_players tp
      JOIN tournaments t ON t.id = tp.tournament_id
      WHERE tp.deck_id = ? AND t.status NOT IN ('finalizado', 'cancelado')
      LIMIT 1
    `).get(deckId);
    if (inOpenTournament) {
      return res.status(409).json({
        error: "Este deck está inscrito em um torneio que ainda não terminou e não pode ser editado até o torneio ser finalizado ou cancelado.",
      });
    }

    const content = {
      name: name.trim().slice(0, MAX_NAME_LENGTH),
      description: sliceDescription(description),
      main_deck,
      sideboard: safeSideboard,
      change_note: safeNote,
    };
    if (canonicalContent(content) === canonicalContent({ ...deck, main_deck: safeParse(deck.main_deck, {}), sideboard: safeParse(deck.sideboard, {}) })) {
      return res.status(409).json({ error: "Nenhuma alteração para salvar." });
    }

    const versionNumber = saveNewVersion(req.db, deck, content, standardDropPile(alterEgo));
    res.json({ id: deckId, version_number: versionNumber, message: "Nova versão salva!" });
  } catch (err) {
    console.error("[decks] update error:", err);
    res.status(500).json({ error: "Erro ao salvar nova versão do deck." });
  }
});

/**
 * GET /api/decks/:id/versions — Histórico de versões (público), da mais nova à mais antiga.
 */
router.get("/:id/versions", optionalAuth, (req, res) => {
  try {
    const deckId = parsePositiveInt(req.params.id);
    if (!deckId) {
      return res.status(400).json({ error: "ID inválido." });
    }
    const deck = getDeckRow(req.db, deckId);
    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }
    res.json(listVersionSummaries(req.db, deck));
  } catch (err) {
    console.error("[decks] versions error:", err);
    res.status(500).json({ error: "Erro ao buscar versões do deck." });
  }
});

/**
 * GET /api/decks/:id/versions/:n — Uma versão completa (público).
 */
router.get("/:id/versions/:n", optionalAuth, (req, res) => {
  try {
    const deckId = parsePositiveInt(req.params.id);
    const n = parsePositiveInt(req.params.n);
    if (!deckId || !n) {
      return res.status(400).json({ error: "ID inválido." });
    }
    const deck = getDeckRow(req.db, deckId);
    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }
    const version = loadVersion(req.db, deck, n);
    if (!version) {
      return res.status(404).json({ error: "Versão não encontrada." });
    }
    res.json(version);
  } catch (err) {
    console.error("[decks] version error:", err);
    res.status(500).json({ error: "Erro ao buscar versão do deck." });
  }
});

/**
 * GET /api/decks/:id/diff?from=&to= — Diferença entre duas versões (público).
 */
router.get("/:id/diff", optionalAuth, (req, res) => {
  try {
    const deckId = parsePositiveInt(req.params.id);
    const from = parsePositiveInt(req.query.from);
    const to = parsePositiveInt(req.query.to);
    if (!deckId || !from || !to) {
      return res.status(400).json({ error: "Parâmetros from e to inválidos." });
    }
    const deck = getDeckRow(req.db, deckId);
    if (!deck) {
      return res.status(404).json({ error: "Deck não encontrado." });
    }
    const a = loadVersion(req.db, deck, from);
    const b = loadVersion(req.db, deck, to);
    if (!a || !b) {
      return res.status(404).json({ error: "Versão não encontrada." });
    }
    res.json({ from, to, diff: diffDecks(a, b) });
  } catch (err) {
    console.error("[decks] diff error:", err);
    res.status(500).json({ error: "Erro ao comparar versões do deck." });
  }
});

export default router;
