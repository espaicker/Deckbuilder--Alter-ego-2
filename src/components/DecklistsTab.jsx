import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { cardPath } from "../lib/cardRoutes.js";
import { api } from "../lib/api.js";
import { COLOR_HEX } from "../lib/constants.js";
import { DECK_RULES, countEntries, createCardIndex, colorBreakdown, costCurve, attackDefenseAverages, standardDropPile, colorsSubset, validateDeck } from "../lib/deckRules.js";
import { diffDecks } from "../lib/deckDiff.js";
import { useCardData } from "../hooks/useCardData.jsx";
import { deckPath } from "../lib/communityRoutes.js";
import { shareLink } from "../lib/share.js";

// Índice das cartas atuais (GET /api/cards, com o JSON do build como
// fallback). Calculado uma vez por versão dos dados e compartilhado entre os
// componentes desta aba.
let cachedIndex = { data: null, index: null };
function indexFor(cardData) {
  if (cachedIndex.data !== cardData) {
    cachedIndex = { data: cardData, index: createCardIndex(cardData.cards) };
  }
  return cachedIndex.index;
}

function useCardIndex() {
  const { cardData } = useCardData();
  return useMemo(() => indexFor(cardData), [cardData]);
}

function DeckColorDots({ alterEgoId }) {
  const cardIndex = useCardIndex();
  const ae = cardIndex.get(alterEgoId);
  if (!ae) return null;
  return (
    <span className="ab-dots">
      {ae.colors.map((c) => (
        <span key={c} className="ab-dot" style={{ background: COLOR_HEX[c] }} title={c} />
      ))}
    </span>
  );
}

function DeckCard({ deck, onSelect, isSelected, onCompare, user }) {
  const cardIndex = useCardIndex();
  const ae = cardIndex.get(deck.alter_ego_id);
  const mainCount = countEntries(deck.main_deck || {});
  const sideCount = countEntries(deck.sideboard || {});

  return (
    <div className={`ab-community-card ${isSelected ? "is-selected" : ""}`}>
      <div className="ab-community-card-top">
        <DeckColorDots alterEgoId={deck.alter_ego_id} />
        <span className="ab-community-card-author">por {deck.author}</span>
      </div>
      <div className="ab-community-card-name">{deck.name}</div>
      <div className="ab-community-card-meta">
        <span>{ae?.name || deck.alter_ego_id}</span>
        <span>{mainCount} cartas · side {sideCount}</span>
      </div>
      {deck.description && (
        <p className="ab-community-card-desc">{deck.description}</p>
      )}
      <div className="ab-community-card-actions">
        <button className="ab-btn ab-btn-ghost" onClick={() => onSelect(deck)}>
          Ver detalhes
        </button>
        <button className="ab-btn ab-btn-ghost" onClick={() => onCompare(deck)}>
          Comparar
        </button>
      </div>
    </div>
  );
}

function groupByType(entries, cardIndex) {
  const groups = {};
  Object.entries(entries).forEach(([id, qty]) => {
    const card = cardIndex.get(id);
    if (!card) return;
    if (!groups[card.type]) groups[card.type] = [];
    groups[card.type].push({ card, qty });
  });
  Object.values(groups).forEach((arr) => arr.sort((a, b) => a.card.name.localeCompare(b.card.name)));
  return groups;
}

function CardGroups({ groups }) {
  return ["Ação", "Reação", "Tática"].map((type) =>
    groups[type] ? (
      <div key={type} className="ab-sidebar-group">
        <div className="ab-sidebar-group-title">{type}</div>
        {groups[type].map(({ card, qty }) => (
          <div key={card.id} className="ab-sidebar-row">
            <span className="ab-sidebar-dot" style={{ background: COLOR_HEX[card.colors[0]] }} />
            <Link className="ab-sidebar-name ab-card-namelink" to={cardPath(card.id)}>{card.name}</Link>
            <span className="ab-sidebar-qty">×{qty}</span>
          </div>
        ))}
      </div>
    ) : null
  );
}

function DeckDetails({ deck, onClose, onCompare, onViewProfile, flashToast }) {
  const cardIndex = useCardIndex();
  const ae = cardIndex.get(deck.alter_ego_id);
  const mainDeck = deck.main_deck || {};
  const sideboard = deck.sideboard || {};
  // Drops são sempre o padrão do Alter Ego (10 de cada cor).
  const dropPile = ae ? standardDropPile(ae) : deck.drop_pile || {};
  const mainCount = countEntries(mainDeck);
  const sideCount = countEntries(sideboard);
  const dropCount = countEntries(dropPile);
  const cost = costCurve(mainDeck, cardIndex);
  const combat = attackDefenseAverages(mainDeck, cardIndex);

  const groups = groupByType(mainDeck, cardIndex);
  const sideGroups = groupByType(sideboard, cardIndex);

  return (
    <div className="ab-community-detail">
      <div className="ab-detail-toolbar">
        <button className="ab-btn ab-btn-ghost" onClick={onClose}>← Voltar</button>
        <button
          className="ab-btn ab-btn-ghost"
          onClick={() => shareLink(deckPath(deck.id), `${deck.name} — Forja de Alter Egos`, flashToast)}
        >
          Compartilhar link
        </button>
      </div>
      <div className="ab-community-detail-header">
        <DeckColorDots alterEgoId={deck.alter_ego_id} />
        <h2>{deck.name}</h2>
        <span className="ab-community-card-author">
          por{" "}
          {onViewProfile ? (
            <button className="ab-link-btn" onClick={() => onViewProfile(deck.author)}>{deck.author}</button>
          ) : deck.author}
        </span>
      </div>
      <div className="ab-community-detail-meta">
        <span>Alter Ego: <strong>{ae?.name || deck.alter_ego_id}</strong></span>
        <span>Deck: {mainCount}/{DECK_RULES.mainDeckSize}</span>
        <span>Sideboard: {sideCount}/{DECK_RULES.sideboardMaxSize}</span>
        <span>Drops: {dropCount} (fixo)</span>
      </div>
      {deck.description && <p className="ab-community-card-desc">{deck.description}</p>}

      <div className="ab-community-stats">
        <div className="ab-community-stat">
          <span className="ab-meter-label">ATQ médio</span>
          <span className="ab-combat-value">{combat.avgAttack?.toFixed(1) || "—"}</span>
        </div>
        <div className="ab-community-stat">
          <span className="ab-meter-label">DEF médio</span>
          <span className="ab-combat-value">{combat.avgDefense?.toFixed(1) || "—"}</span>
        </div>
        <div className="ab-community-stat">
          <span className="ab-meter-label">Custo máx</span>
          <span className="ab-combat-value">{cost.maxCost || "—"}</span>
        </div>
      </div>

      <CardGroups groups={groups} />

      {sideCount > 0 && (
        <div className="ab-community-detail-side">
          <div className="ab-sidebar-title ab-sidebar-title-spaced">Sideboard ({sideCount})</div>
          <CardGroups groups={sideGroups} />
        </div>
      )}

      <div className="ab-community-detail-drops">
        <div className="ab-sidebar-group-title">Drops</div>
        {Object.entries(dropPile).map(([color, qty]) => (
          <div key={color} className="ab-sidebar-row">
            <span className="ab-sidebar-dot" style={{ background: COLOR_HEX[color] }} />
            <span className="ab-sidebar-name">Drop {color}</span>
            <span className="ab-sidebar-qty">×{qty}</span>
          </div>
        ))}
      </div>

      <button className="ab-btn ab-btn-primary" onClick={() => onCompare(deck)}>
        Comparar com outro deck
      </button>
    </div>
  );
}

function CompareView({ deckA, deckB, onClose, allDecks }) {
  const cardIndex = useCardIndex();
  const [selectedB, setSelectedB] = useState(deckB);

  const statsA = useMemo(() => {
    if (!deckA) return null;
    const md = deckA.main_deck || {};
    const dp = deckA.drop_pile || {};
    return {
      mainCount: countEntries(md),
      sideCount: countEntries(deckA.sideboard || {}),
      colors: colorBreakdown(md, dp, cardIndex),
      cost: costCurve(md, cardIndex),
      combat: attackDefenseAverages(md, cardIndex),
      ae: cardIndex.get(deckA.alter_ego_id),
    };
  }, [deckA, cardIndex]);

  const statsB = useMemo(() => {
    if (!selectedB) return null;
    const md = selectedB.main_deck || {};
    const dp = selectedB.drop_pile || {};
    return {
      mainCount: countEntries(md),
      sideCount: countEntries(selectedB.sideboard || {}),
      colors: colorBreakdown(md, dp, cardIndex),
      cost: costCurve(md, cardIndex),
      combat: attackDefenseAverages(md, cardIndex),
      ae: cardIndex.get(selectedB.alter_ego_id),
    };
  }, [selectedB, cardIndex]);

  const otherDecks = allDecks.filter((d) => d.id !== deckA?.id);

  return (
    <div className="ab-compare">
      <button className="ab-btn ab-btn-ghost" onClick={onClose}>← Voltar</button>
      <h2 className="ab-section-title">Comparação de Decks</h2>

      {!selectedB && (
        <div className="ab-compare-picker">
          <p className="ab-section-sub">Escolha um deck para comparar com "{deckA.name}":</p>
          <div className="ab-community-grid">
            {otherDecks.map((d) => (
              <button
                key={d.id}
                className="ab-community-card ab-compare-pick-card"
                onClick={() => setSelectedB(d)}
              >
                <DeckColorDots alterEgoId={d.alter_ego_id} />
                <div className="ab-community-card-name">{d.name}</div>
                <span className="ab-community-card-author">por {d.author}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {selectedB && statsA && statsB && (
        <div className="ab-compare-table">
          <div className="ab-compare-header">
            <div className="ab-compare-col">
              <DeckColorDots alterEgoId={deckA.alter_ego_id} />
              <strong>{deckA.name}</strong>
              <span className="ab-community-card-author">{deckA.author}</span>
            </div>
            <div className="ab-compare-vs">VS</div>
            <div className="ab-compare-col">
              <DeckColorDots alterEgoId={selectedB.alter_ego_id} />
              <strong>{selectedB.name}</strong>
              <span className="ab-community-card-author">{selectedB.author}</span>
            </div>
          </div>

          <CompareRow label="Alter Ego" a={statsA.ae?.name || "?"} b={statsB.ae?.name || "?"} />
          <CompareRow label="Cartas" a={statsA.mainCount} b={statsB.mainCount} />
          <CompareRow label="Sideboard" a={statsA.sideCount} b={statsB.sideCount} />
          <CompareRow
            label="ATQ médio"
            a={statsA.combat.avgAttack?.toFixed(1) || "—"}
            b={statsB.combat.avgAttack?.toFixed(1) || "—"}
            highlight
          />
          <CompareRow
            label="DEF médio"
            a={statsA.combat.avgDefense?.toFixed(1) || "—"}
            b={statsB.combat.avgDefense?.toFixed(1) || "—"}
            highlight
          />
          <CompareRow
            label="Custo máximo"
            a={statsA.cost.maxCost || 0}
            b={statsB.cost.maxCost || 0}
          />
          <CompareRow
            label="Cartas ATQ"
            a={statsA.combat.attackCount}
            b={statsB.combat.attackCount}
          />
          <CompareRow
            label="Cartas DEF"
            a={statsA.combat.defenseCount}
            b={statsB.combat.defenseCount}
          />

          <button
            className="ab-btn ab-btn-ghost"
            onClick={() => setSelectedB(null)}
            style={{ marginTop: 16 }}
          >
            Trocar deck para comparar
          </button>
        </div>
      )}
    </div>
  );
}

function CompareRow({ label, a, b, highlight }) {
  const numA = parseFloat(a);
  const numB = parseFloat(b);
  const aWins = !isNaN(numA) && !isNaN(numB) && numA > numB;
  const bWins = !isNaN(numA) && !isNaN(numB) && numB > numA;

  return (
    <div className="ab-compare-row">
      <span className={`ab-compare-val ${highlight && aWins ? "is-better" : ""}`}>{a}</span>
      <span className="ab-compare-label">{label}</span>
      <span className={`ab-compare-val ${highlight && bWins ? "is-better" : ""}`}>{b}</span>
    </div>
  );
}

function PublishForm({ alterEgo, mainDeck, sideboard, onPublish, onCancel }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [issues, setIssues] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!alterEgo) return;
    setError(null);
    setIssues(null);
    setSubmitting(true);
    try {
      await onPublish({
        name: name.trim() || `${alterEgo.name} — ${new Date().toLocaleDateString("pt-BR")}`,
        alter_ego_id: alterEgo.id,
        main_deck: mainDeck,
        sideboard: sideboard || {},
        description: description.trim(),
      });
    } catch (err) {
      setError(err.message);
      setIssues(Array.isArray(err.issues) ? err.issues : null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="ab-publish-form" onSubmit={handleSubmit}>
      <h3 className="ab-sidebar-group-title">Publicar deck na comunidade</h3>
      <input
        className="ab-input"
        placeholder="Nome do deck"
        value={name}
        onChange={(e) => setName(e.target.value.slice(0, 80))}
        maxLength={80}
      />
      <textarea
        className="ab-input ab-publish-desc"
        placeholder="Descrição (estratégia, combos, dicas…)"
        value={description}
        onChange={(e) => setDescription(e.target.value.slice(0, 500))}
        maxLength={500}
        rows={3}
      />
      {error && (
        <div className="ab-auth-error">
          {error}
          {issues && issues.length > 0 && (
            <ul className="ab-publish-issues">
              {issues.map((issue, index) => (
                <li key={index}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="ab-publish-actions">
        <button className="ab-btn ab-btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Publicando…" : "Publicar"}
        </button>
        <button className="ab-btn ab-btn-ghost" type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function EditRows({ entries, cardIndex, onChange, label }) {
  const rows = Object.entries(entries)
    .map(([id, qty]) => ({ id, qty, card: cardIndex.get(id) }))
    .sort((a, b) => (a.card?.name || a.id).localeCompare(b.card?.name || b.id));
  if (rows.length === 0) return <p className="ab-deckedit-empty">Nenhuma carta.</p>;
  return (
    <ul className="ab-deckedit-rows">
      {rows.map(({ id, qty, card }) => (
        <li key={id} className="ab-deckedit-row">
          {card ? (
            <Link className="ab-deckedit-name ab-card-namelink" to={cardPath(id)}>{card.name}</Link>
          ) : (
            <span className="ab-deckedit-name">{id}</span>
          )}
          <span className="ab-deckedit-qty">
            <button
              type="button"
              className="ab-btn ab-btn-ghost ab-deckedit-step"
              aria-label={`Diminuir ${card?.name || id} (${label})`}
              onClick={() => onChange(id, qty - 1)}
            >−</button>
            <input
              className="ab-input ab-deckedit-num"
              type="number"
              inputMode="numeric"
              min={0}
              max={DECK_RULES.maxCopies}
              value={qty}
              aria-label={`Quantidade de ${card?.name || id} (${label})`}
              onChange={(e) => onChange(id, Number.parseInt(e.target.value, 10) || 0)}
            />
            <button
              type="button"
              className="ab-btn ab-btn-ghost ab-deckedit-step"
              aria-label={`Aumentar ${card?.name || id} (${label})`}
              onClick={() => onChange(id, qty + 1)}
            >+</button>
          </span>
        </li>
      ))}
    </ul>
  );
}

function DeckEditForm({ deck, onSaved, onCancel }) {
  const cardIndex = useCardIndex();
  const alterEgo = cardIndex.get(deck.alter_ego_id);
  const [name, setName] = useState(deck.name);
  const [description, setDescription] = useState(deck.description || "");
  const [note, setNote] = useState("");
  const [mainDeck, setMainDeck] = useState(deck.main_deck || {});
  const [sideboard, setSideboard] = useState(deck.sideboard || {});
  const [pickId, setPickId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [serverIssues, setServerIssues] = useState(null);

  const candidates = useMemo(() => {
    if (!alterEgo) return [];
    return [...cardIndex.values()]
      .filter((card) => card.type !== "Alter Ego" && card.type !== "Drop" && colorsSubset(card.colors, alterEgo.colors))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [cardIndex, alterEgo]);

  const issues = validateDeck({ alterEgo, mainDeck, sideboard, cardIndex });
  const changed = diffDecks(deck, { main_deck: mainDeck, sideboard }).hasChanges
    || name.trim() !== deck.name
    || description.trim() !== (deck.description || "").trim();

  function setQty(setter) {
    return (id, qty) => setter((prev) => {
      const next = { ...prev };
      const clamped = Math.max(0, Math.min(DECK_RULES.maxCopies, qty));
      if (clamped === 0) delete next[id];
      else next[id] = clamped;
      return next;
    });
  }

  function addPicked(setter) {
    if (!pickId) return;
    setter((prev) => ({ ...prev, [pickId]: Math.min(DECK_RULES.maxCopies, (prev[pickId] || 0) + 1) }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setServerIssues(null);
    setSubmitting(true);
    try {
      await onSaved({
        name: name.trim(),
        alter_ego_id: deck.alter_ego_id,
        main_deck: mainDeck,
        sideboard,
        description: description.trim(),
        change_note: note.trim(),
      });
    } catch (err) {
      setError(err.message);
      setServerIssues(Array.isArray(err.issues) ? err.issues : null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="ab-publish-form ab-deckedit" onSubmit={handleSubmit}>
      <h3 className="ab-sidebar-group-title">Editar deck — {alterEgo?.name || deck.alter_ego_id}</h3>
      <label className="ab-deckedit-label" htmlFor="deckedit-name">Nome do deck</label>
      <input
        id="deckedit-name"
        className="ab-input"
        value={name}
        onChange={(e) => setName(e.target.value.slice(0, 80))}
        maxLength={80}
      />
      <label className="ab-deckedit-label" htmlFor="deckedit-desc">Descrição</label>
      <textarea
        id="deckedit-desc"
        className="ab-input ab-publish-desc"
        value={description}
        onChange={(e) => setDescription(e.target.value.slice(0, 500))}
        maxLength={500}
        rows={3}
      />
      <label className="ab-deckedit-label" htmlFor="deckedit-note">O que mudou? (opcional)</label>
      <input
        id="deckedit-note"
        className="ab-input"
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, 200))}
        maxLength={200}
        placeholder="Ex.: troquei 2 cartas de custo alto"
      />

      <div className="ab-sidebar-title ab-sidebar-title-spaced">
        Deck principal ({countEntries(mainDeck)}/{DECK_RULES.mainDeckSize})
      </div>
      <EditRows entries={mainDeck} cardIndex={cardIndex} onChange={setQty(setMainDeck)} label="deck principal" />

      <div className="ab-sidebar-title ab-sidebar-title-spaced">
        Sideboard ({countEntries(sideboard)}/{DECK_RULES.sideboardMaxSize})
      </div>
      <EditRows entries={sideboard} cardIndex={cardIndex} onChange={setQty(setSideboard)} label="sideboard" />

      <div className="ab-deckedit-picker">
        <label className="ab-deckedit-label" htmlFor="deckedit-pick">Adicionar carta</label>
        <select id="deckedit-pick" className="ab-input" value={pickId} onChange={(e) => setPickId(e.target.value)}>
          <option value="">Escolha uma carta…</option>
          {candidates.map((card) => (
            <option key={card.id} value={card.id}>{card.name} ({card.type})</option>
          ))}
        </select>
        <div className="ab-publish-actions">
          <button type="button" className="ab-btn ab-btn-ghost" disabled={!pickId} onClick={() => addPicked(setMainDeck)}>
            Adicionar ao deck
          </button>
          <button type="button" className="ab-btn ab-btn-ghost" disabled={!pickId} onClick={() => addPicked(setSideboard)}>
            Adicionar ao sideboard
          </button>
        </div>
      </div>

      {issues.length > 0 && (
        <div className="ab-auth-error" role="status">
          O deck ainda não está válido:
          <ul className="ab-publish-issues">
            {issues.map((issue, index) => <li key={index}>{issue}</li>)}
          </ul>
        </div>
      )}
      {error && (
        <div className="ab-auth-error" role="alert">
          {error}
          {serverIssues && serverIssues.length > 0 && (
            <ul className="ab-publish-issues">
              {serverIssues.map((issue, index) => <li key={index}>{issue}</li>)}
            </ul>
          )}
        </div>
      )}
      <div className="ab-publish-actions">
        <button className="ab-btn ab-btn-primary" type="submit" disabled={submitting || issues.length > 0 || !changed || !name.trim()}>
          {submitting ? "Salvando…" : "Salvar nova versão"}
        </button>
        <button className="ab-btn ab-btn-ghost" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function DiffSection({ title, section, cardIndex }) {
  const nameOf = (id) => {
    const card = cardIndex.get(id);
    return card ? <Link className="ab-card-namelink" to={cardPath(id)}>{card.name}</Link> : id;
  };
  const empty = section.added.length + section.removed.length + section.changed.length === 0;
  return (
    <div className="ab-diff-section">
      <h4 className="ab-sidebar-group-title">{title}</h4>
      {empty && <p className="ab-diff-none">Nenhuma diferença.</p>}
      {section.added.length > 0 && (
        <ul className="ab-diff-list ab-diff-added" aria-label={`${title}: adicionadas`}>
          {section.added.map((c) => <li key={c.card_id}><span className="ab-diff-tag">+ Adicionada</span> {nameOf(c.card_id)} ×{c.qty}</li>)}
        </ul>
      )}
      {section.removed.length > 0 && (
        <ul className="ab-diff-list ab-diff-removed" aria-label={`${title}: removidas`}>
          {section.removed.map((c) => <li key={c.card_id}><span className="ab-diff-tag">− Removida</span> {nameOf(c.card_id)} ×{c.qty}</li>)}
        </ul>
      )}
      {section.changed.length > 0 && (
        <ul className="ab-diff-list ab-diff-changed" aria-label={`${title}: quantidade alterada`}>
          {section.changed.map((c) => <li key={c.card_id}><span className="ab-diff-tag">↔ {c.from} → {c.to}</span> {nameOf(c.card_id)}</li>)}
        </ul>
      )}
    </div>
  );
}

function DiffView({ diff, cardIndex }) {
  if (!diff.hasChanges) return <p className="ab-diff-none">Nenhuma diferença entre as versões.</p>;
  return (
    <div className="ab-diff">
      <DiffSection title="Deck principal" section={diff.main} cardIndex={cardIndex} />
      <DiffSection title="Sideboard" section={diff.sideboard} cardIndex={cardIndex} />
    </div>
  );
}

function VersionHistory({ deckId, reloadKey }) {
  const cardIndex = useCardIndex();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState(null);
  const [fromV, setFromV] = useState(null);
  const [toV, setToV] = useState(null);
  const [diff, setDiff] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);
    api.getDeckVersions(deckId)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        const latest = list[0]?.version_number ?? 1;
        setToV(latest);
        setFromV(list[1]?.version_number ?? latest);
      })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [open, deckId, reloadKey]);

  useEffect(() => {
    if (!open || !fromV || !toV) { setDiff(null); return undefined; }
    let cancelled = false;
    Promise.all([api.getDeckVersion(deckId, fromV), api.getDeckVersion(deckId, toV)])
      .then(([a, b]) => { if (!cancelled) setDiff(diffDecks(a, b)); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [open, deckId, fromV, toV]);

  return (
    <div className="ab-versions">
      <button
        type="button"
        className="ab-btn ab-btn-ghost"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Histórico de versões
      </button>
      {open && (
        <div className="ab-versions-body">
          {error && <div className="ab-auth-error" role="alert">{error}</div>}
          {!versions && !error && <p>Carregando versões…</p>}
          {versions && (
            <>
              <ul className="ab-versions-list">
                {versions.map((v) => (
                  <li key={v.version_number} className="ab-versions-item">
                    <strong>Versão {v.version_number}</strong>
                    {v.is_current && <span className="ab-versions-badge">Atual</span>}
                    <span className="ab-versions-date">{new Date(`${v.created_at.replace(" ", "T")}Z`).toLocaleString("pt-BR")}</span>
                    <span className="ab-versions-note">{v.change_note || "Sem nota"}</span>
                    <span className="ab-versions-counts">Deck {v.main_count} · Sideboard {v.side_count}</span>
                  </li>
                ))}
              </ul>
              {versions.length > 1 ? (
                <div className="ab-versions-compare">
                  <label htmlFor="ver-from">Comparar</label>
                  <select id="ver-from" className="ab-input" value={fromV ?? ""} onChange={(e) => setFromV(Number(e.target.value))}>
                    {versions.map((v) => <option key={v.version_number} value={v.version_number}>Versão {v.version_number}</option>)}
                  </select>
                  <label htmlFor="ver-to">com</label>
                  <select id="ver-to" className="ab-input" value={toV ?? ""} onChange={(e) => setToV(Number(e.target.value))}>
                    {versions.map((v) => <option key={v.version_number} value={v.version_number}>Versão {v.version_number}</option>)}
                  </select>
                </div>
              ) : (
                <p className="ab-diff-none">Este deck ainda não foi editado.</p>
              )}
              {versions.length > 1 && diff && <DiffView diff={diff} cardIndex={cardIndex} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const noop = () => {};

export default function CommunityTab({
  user, alterEgo, mainDeck, sideboard, flashToast, onRequestLogin,
  deckId = null, onOpenDeck = noop, onCloseDeck = noop, onViewProfile,
}) {
  const cardIndex = useCardIndex();
  const [decks, setDecks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("list"); // list | compare | publish (o detalhe vem da URL)
  const [compareDeckA, setCompareDeckA] = useState(null);
  // Deck aberto pelo link (/comunidade/decks/:id) que ainda nao esta na lista.
  const [fetchedDeck, setFetchedDeck] = useState(null);
  const [deckStatus, setDeckStatus] = useState("idle"); // idle | loading | missing
  const [editing, setEditing] = useState(false);
  const [versionsKey, setVersionsKey] = useState(0);

  useEffect(() => {
    loadDecks();
  }, []);

  const listedDeck = deckId ? decks.find((d) => d.id === deckId) || null : null;
  const selectedDeck = listedDeck || (fetchedDeck && fetchedDeck.id === deckId ? fetchedDeck : null);

  // Link direto para um deck: busca na API se ele nao veio na lista
  // (a lista mostra so os 100 mais recentes).
  useEffect(() => {
    if (!deckId || listedDeck || loading) {
      setDeckStatus("idle");
      return;
    }
    let cancelled = false;
    setDeckStatus("loading");
    api.getDeck(deckId)
      .then((deck) => {
        if (cancelled) return;
        setFetchedDeck(deck);
        setDeckStatus("idle");
      })
      .catch(() => {
        if (!cancelled) setDeckStatus("missing");
      });
    return () => { cancelled = true; };
  }, [deckId, listedDeck, loading]);

  // Ao abrir outro deck pelo link, sai da comparacao/publicacao.
  useEffect(() => {
    if (deckId) setView("list");
    setEditing(false);
  }, [deckId]);

  async function loadDecks() {
    setLoading(true);
    try {
      const data = await api.getCommunityDecks();
      setDecks(data);
    } catch (err) {
      console.warn("[community] Erro ao carregar decks:", err.message);
      flashToast("Erro ao carregar decks da comunidade.");
    } finally {
      setLoading(false);
    }
  }

  function handleSelect(deck) {
    onOpenDeck(deck.id);
  }

  function handleCompare(deck) {
    setCompareDeckA(deck);
    setView("compare");
  }

  async function handlePublish(deckData) {
    await api.publishDeck(deckData);
    flashToast("Deck publicado na comunidade!");
    setView("list");
    loadDecks();
  }

  async function handleEditSave(id, deckData) {
    await api.updateDeck(id, deckData);
    flashToast("Nova versão salva!");
    setEditing(false);
    setFetchedDeck(null);
    setVersionsKey((k) => k + 1);
    loadDecks();
  }

  async function handleDelete(id) {
    try {
      await api.deleteDeck(id);
      flashToast("Deck removido.");
      loadDecks();
      setView("list");
      onCloseDeck();
    } catch (err) {
      flashToast(err.message);
    }
  }

  if (view === "compare" && compareDeckA) {
    return (
      <section className="ab-section">
        <CompareView
          deckA={compareDeckA}
          deckB={null}
          onClose={() => setView("list")}
          allDecks={decks}
        />
      </section>
    );
  }

  if (deckId && !selectedDeck) {
    return (
      <section className="ab-section">
        <button className="ab-btn ab-btn-ghost" onClick={onCloseDeck}>← Voltar</button>
        <div className="ab-empty">
          {deckStatus === "missing" ? "Deck não encontrado. Ele pode ter sido removido pelo autor." : "Carregando deck…"}
        </div>
      </section>
    );
  }

  if (deckId && selectedDeck && editing && user && selectedDeck.is_mine) {
    return (
      <section className="ab-section">
        <DeckEditForm
          deck={selectedDeck}
          onSaved={(data) => handleEditSave(selectedDeck.id, data)}
          onCancel={() => setEditing(false)}
        />
      </section>
    );
  }

  if (deckId && selectedDeck) {
    return (
      <section className="ab-section">
        <DeckDetails
          deck={selectedDeck}
          onClose={onCloseDeck}
          onCompare={handleCompare}
          onViewProfile={onViewProfile}
          flashToast={flashToast}
        />
        <VersionHistory deckId={selectedDeck.id} reloadKey={versionsKey} />
        {user && selectedDeck.is_mine && (
          <div className="ab-deckedit-actions">
            <button className="ab-btn ab-btn-primary" onClick={() => setEditing(true)}>
              Editar deck
            </button>
            <button
              className="ab-btn ab-btn-ghost ab-delete-btn"
              onClick={() => handleDelete(selectedDeck.id)}
            >
              Remover meu deck
            </button>
          </div>
        )}
      </section>
    );
  }

  if (view === "publish") {
    return (
      <section className="ab-section">
        <PublishForm
          alterEgo={alterEgo ? cardIndex.get(alterEgo.id || alterEgo) : null}
          mainDeck={mainDeck}
          sideboard={sideboard}
          onPublish={handlePublish}
          onCancel={() => setView("list")}
        />
      </section>
    );
  }

  return (
    <section className="ab-section">
      <h1 className="ab-section-title">Comunidade</h1>
      <p className="ab-section-sub">
        Decks publicados por jogadores. Compare estratégias e inspire-se!
      </p>

      <div className="ab-community-actions">
        {user && user.role !== "admin" && alterEgo && (
          <button className="ab-btn ab-btn-primary" onClick={() => setView("publish")}>
            Publicar meu deck
          </button>
        )}
        {!user && (
          <button className="ab-btn ab-btn-primary" onClick={onRequestLogin}>
            Faça login para publicar
          </button>
        )}
        <button className="ab-btn ab-btn-ghost" onClick={loadDecks} disabled={loading}>
          {loading ? "Carregando…" : "Atualizar"}
        </button>
      </div>

      {loading && <div className="ab-empty">Carregando decks…</div>}

      {!loading && decks.length === 0 && (
        <div className="ab-empty">
          Nenhum deck publicado ainda. Seja o primeiro!
        </div>
      )}

      {!loading && decks.length > 0 && (
        <div className="ab-community-grid">
          {decks.map((deck) => (
            <DeckCard
              key={deck.id}
              deck={deck}
              onSelect={handleSelect}
              onCompare={handleCompare}
              isSelected={false}
              user={user}
            />
          ))}
        </div>
      )}
    </section>
  );
}
