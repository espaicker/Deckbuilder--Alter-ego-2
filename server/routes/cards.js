import { Router } from "express";
import { existsSync, mkdirSync, unlinkSync } from "fs";
import multer from "multer";
import sharp from "sharp";
import { join } from "path";
import jwt from "jsonwebtoken";
import { JWT_SECRET, optionalAuth } from "../middleware/auth.js";
import { CARDS_IMG_DIR } from "../lib/paths.js";
import { readCardData, writeCardData } from "../lib/cardStore.js";
import { writeFileAtomicSync } from "../lib/atomicWrite.js";
import { computeCardStats } from "../lib/cardStats.js";
import { loadParticipations, clearMetaCache } from "./meta.js";
import { isHiddenCard, withoutHidden, setCardHidden } from "../../src/lib/cardVisibility.js";

const router = Router();
const uploadImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/**
 * Router publico montado em /api/cards: entrega os dados atuais das cartas
 * (DATA_DIR) para o frontend, sem exigir novo build apos edicoes do admin.
 * Sem autenticacao: os mesmos dados ja vao embutidos no bundle.
 */
export const publicCardsRouter = Router();

// Cartas ocultas (hidden: true) so aparecem para o administrador autenticado.
const isAdminReq = (req) => req.user?.role === "admin";

publicCardsRouter.get("/", optionalAuth, (req, res) => {
  try {
    // A resposta muda conforme quem pede: nunca cachear de forma compartilhada.
    res.set("Cache-Control", "no-cache");
    res.vary("Authorization");
    const data = readCardData();
    res.json(isAdminReq(req) ? data : withoutHidden(data));
  } catch (err) {
    console.error("[cards] public list error:", err);
    res.status(500).json({ error: "Erro ao buscar cartas." });
  }
});

// Estatisticas por carta: em memoria por um minuto (desligado nos testes).
const STATS_CACHE_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 60 * 1000;
const statsCache = new Map(); // id da carta -> { at, value }
const STATS_ID_RE = /^[A-Za-z0-9_-]{1,30}$/;

// Esconder/mostrar uma carta muda estatisticas e metagame publicos: limpa os caches.
function invalidateCardCaches() {
  statsCache.clear();
  clearMetaCache();
}

/**
 * GET /api/cards/:id/stats — estatisticas publicas da carta (sem login).
 * Nao expoe ids de usuario nem e-mails: so o nome de usuario do autor.
 */
publicCardsRouter.get("/:id/stats", optionalAuth, (req, res) => {
  try {
    const cardId = req.params.id;
    if (!STATS_ID_RE.test(cardId)) {
      return res.status(400).json({ error: "ID de carta inválido." });
    }
    const cards = readCardData().cards;
    const card = cards.find((c) => c.id === cardId);
    // Carta oculta responde como se nao existisse (nao revela que existe).
    if (!card || (isHiddenCard(card) && !isAdminReq(req))) {
      return res.status(404).json({ error: "Carta não encontrada." });
    }

    let value;
    const cached = statsCache.get(cardId);
    if (cached && Date.now() - cached.at < STATS_CACHE_TTL_MS) {
      value = cached.value;
    } else {
      const communityDecks = req.db.prepare(`
        SELECT d.id, d.name, u.username AS author, d.alter_ego_id, d.main_deck, d.sideboard, d.created_at
        FROM community_decks d JOIN users u ON u.id = d.user_id
        ORDER BY d.created_at DESC, d.id DESC
      `).all();
      value = computeCardStats({
        cardId,
        card,
        communityDecks,
        deckParticipations: loadParticipations(req.db, false),
        cardIndex: new Map(cards.map((c) => [c.id, c])),
      });
      statsCache.set(cardId, { at: Date.now(), value });
    }

    // Usuario comum nao ve Alter Egos ocultos na lista "quem mais usa".
    let body = value;
    if (!isAdminReq(req)) {
      const hidden = new Set(cards.filter(isHiddenCard).map((c) => c.id));
      if (hidden.size > 0) {
        body = { ...value, top_alter_egos: value.top_alter_egos.filter((a) => !hidden.has(a.alter_ego_id)) };
      }
    }
    // A resposta varia com o token (admin x comum): caches compartilhados separam por ele.
    res.vary("Authorization");
    res.set("Cache-Control", isHiddenCard(card) ? "private, no-store" : "public, max-age=60");
    res.json(body);
  } catch (err) {
    console.error("[cards] stats error:", err);
    res.status(500).json({ error: "Erro ao calcular as estatísticas da carta." });
  }
});

function requireAdmin(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token não fornecido." });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    if (payload.role !== "admin") {
      return res.status(403).json({ error: "Acesso restrito a administradores." });
    }
    req.admin = { username: payload.username };
    next();
  } catch {
    return res.status(401).json({ error: "Token inválido ou expirado." });
  }
}


/**
 * GET /api/admin/cards — Lista todas as cartas + metadados do JSON
 */
router.get("/", requireAdmin, (req, res) => {
  try {
    const data = readCardData();
    res.json({
      cards: data.cards,
      meta: {
        colors: data.colors,
        types: data.types,
        known_keywords: data.known_keywords,
      },
    });
  } catch (err) {
    console.error("[admin/cards] list error:", err);
    res.status(500).json({ error: "Erro ao buscar cartas." });
  }
});

/**
 * POST /api/admin/cards — Adiciona uma nova carta ao JSON
 */
router.post("/", requireAdmin, (req, res) => {
  try {
    const { id, name, type, subtype, colors, cost, attributes, effect, keywords, hidden } = req.body || {};

    // Validações
    if (hidden !== undefined && typeof hidden !== "boolean") {
      return res.status(400).json({ error: "O campo \"hidden\" deve ser verdadeiro ou falso." });
    }
    if (!id || typeof id !== "string" || id.trim().length === 0) {
      return res.status(400).json({ error: "ID da carta é obrigatório." });
    }
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return res.status(400).json({ error: "Nome da carta é obrigatório." });
    }
    if (!type || typeof type !== "string") {
      return res.status(400).json({ error: "Tipo é obrigatório." });
    }
    if (!Array.isArray(colors) || colors.length === 0) {
      return res.status(400).json({ error: "Pelo menos uma cor é obrigatória." });
    }

    const data = readCardData();

    // Verifica se ID já existe
    if (data.cards.some((c) => c.id === id.trim())) {
      return res.status(409).json({ error: `Já existe uma carta com o ID "${id}".` });
    }

    // Valida tipo
    if (!data.types[type]) {
      return res.status(400).json({ error: `Tipo "${type}" não é válido.` });
    }

    // Monta o objeto da carta
    const card = {
      id: id.trim(),
      name: name.trim(),
      type,
      subtype: subtype || null,
      colors,
      cost: data.types[type].has_cost ? (typeof cost === "number" ? cost : parseInt(cost, 10) || 0) : null,
      attributes: attributes || {},
      effect: effect && effect.trim() ? effect.trim() : null,
      keywords: Array.isArray(keywords) ? keywords : [],
    };
    setCardHidden(card, hidden);

    data.cards.push(card);
    writeCardData(data);
    if (card.hidden) invalidateCardCaches();

    res.status(201).json({ message: `Carta "${card.name}" adicionada com sucesso!`, card });
  } catch (err) {
    console.error("[admin/cards] create error:", err);
    res.status(500).json({ error: "Erro ao adicionar carta." });
  }
});

/**
 * PUT /api/admin/cards/:id — Edita uma carta existente
 */
router.put("/:id", requireAdmin, (req, res) => {
  try {
    const cardId = req.params.id;
    const { name, type, subtype, colors, cost, attributes, effect, keywords, hidden } = req.body || {};

    if (hidden !== undefined && typeof hidden !== "boolean") {
      return res.status(400).json({ error: "O campo \"hidden\" deve ser verdadeiro ou falso." });
    }
    const data = readCardData();
    const index = data.cards.findIndex((c) => c.id === cardId);
    if (index === -1) {
      return res.status(404).json({ error: "Carta não encontrada." });
    }

    // Atualiza campos fornecidos
    if (name) data.cards[index].name = name.trim();
    if (type) data.cards[index].type = type;
    if (subtype !== undefined) data.cards[index].subtype = subtype || null;
    if (Array.isArray(colors)) data.cards[index].colors = colors;
    if (cost !== undefined) {
      const typeInfo = data.types[data.cards[index].type];
      data.cards[index].cost = typeInfo?.has_cost ? (typeof cost === "number" ? cost : parseInt(cost, 10) || 0) : null;
    }
    if (attributes !== undefined) data.cards[index].attributes = attributes;
    if (effect !== undefined) data.cards[index].effect = effect && effect.trim() ? effect.trim() : null;
    if (keywords !== undefined) data.cards[index].keywords = Array.isArray(keywords) ? keywords : [];
    const visibilityChanged = hidden !== undefined && isHiddenCard(data.cards[index]) !== hidden;
    if (hidden !== undefined) setCardHidden(data.cards[index], hidden);

    writeCardData(data);
    if (visibilityChanged) invalidateCardCaches();

    res.json({ message: `Carta "${data.cards[index].name}" atualizada.`, card: data.cards[index] });
  } catch (err) {
    console.error("[admin/cards] update error:", err);
    res.status(500).json({ error: "Erro ao atualizar carta." });
  }
});

/**
 * PATCH /api/admin/cards/:id/visibility — oculta ou mostra uma carta.
 * Body: { hidden: true | false }. A carta NAO e excluida: continua no JSON e
 * no painel do admin; so deixa de aparecer para usuarios comuns.
 */
router.patch("/:id/visibility", requireAdmin, (req, res) => {
  try {
    const cardId = req.params.id;
    const { hidden } = req.body || {};
    if (typeof hidden !== "boolean") {
      return res.status(400).json({ error: "Informe \"hidden\" como verdadeiro ou falso." });
    }
    const data = readCardData();
    const card = data.cards.find((c) => c.id === cardId);
    if (!card) {
      return res.status(404).json({ error: "Carta não encontrada." });
    }
    if (isHiddenCard(card) !== hidden) {
      setCardHidden(card, hidden);
      writeCardData(data);
      invalidateCardCaches();
    }
    res.json({
      message: hidden
        ? `Carta "${card.name}" oculta para os usuários.`
        : `Carta "${card.name}" visível para todos.`,
      card,
    });
  } catch (err) {
    console.error("[admin/cards] visibility error:", err);
    res.status(500).json({ error: "Erro ao alterar a visibilidade da carta." });
  }
});

/**
 * DELETE /api/admin/cards/:id — Remove uma carta do JSON
 */
router.delete("/:id", requireAdmin, (req, res) => {
  try {
    const cardId = req.params.id;
    const data = readCardData();
    const index = data.cards.findIndex((c) => c.id === cardId);
    if (index === -1) {
      return res.status(404).json({ error: "Carta não encontrada." });
    }
    const removed = data.cards.splice(index, 1)[0];
    writeCardData(data);
    res.json({ message: `Carta "${removed.name}" removida.` });
  } catch (err) {
    console.error("[admin/cards] delete error:", err);
    res.status(500).json({ error: "Erro ao remover carta." });
  }
});

/**
 * POST /api/admin/cards/:id/image - upload de imagem da carta.
 * multer (memory) + sharp: valida imagem real, reprocessa e salva
 * SEMPRE como <ID>.jpg. Substitui o parser multipart manual antigo.
 */
router.post("/:id/image", requireAdmin, uploadImage.single("image"), async (req, res) => {
  try {
    const cardId = req.params.id;
    const data = readCardData();
    if (!data.cards.some((c) => c.id === cardId)) {
      return res.status(404).json({ error: "Carta nao encontrada." });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Nenhuma imagem enviada." });
    }
    let processed;
    try {
      processed = await sharp(req.file.buffer).jpeg({ quality: 90 }).toBuffer();
    } catch (imgErr) {
      return res.status(400).json({ error: "Arquivo invalido. Envie uma imagem real (JPG, PNG ou WebP)." });
    }
    if (!existsSync(CARDS_IMG_DIR)) {
      mkdirSync(CARDS_IMG_DIR, { recursive: true });
    }
    [".png", ".webp"].forEach((ext) => {
      const old = join(CARDS_IMG_DIR, cardId + ext);
      if (existsSync(old)) { try { unlinkSync(old); } catch {} }
    });
    const filename = cardId + ".jpg";
    writeFileAtomicSync(join(CARDS_IMG_DIR, filename), processed);
    res.json({ message: "Imagem salva!", filename });
  } catch (err) {
    console.error("[admin/cards] image upload error:", err);
    res.status(500).json({ error: "Erro ao processar upload." });
  }
});

export default router;
