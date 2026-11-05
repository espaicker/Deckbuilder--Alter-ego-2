import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.js";
import { COLOR_HEX } from "../lib/constants.js";
import { safeCardImagePath } from "../lib/sanitize.js";
import { cardPath } from "../lib/cardRoutes.js";
import { deckPath } from "../lib/communityRoutes.js";
import { shareLink } from "../lib/share.js";

function attributeLine(card) {
  const a = card.attributes || {};
  if (card.type === "Alter Ego") return `VIDA ${a.vida ?? 0} · ATQ ${a.ataque ?? 0} · DEF ${a.defesa ?? 0}`;
  if (typeof a.ataque === "number") return `ATQ ${a.ataque}`;
  if (typeof a.defesa === "number") return `DEF ${a.defesa}`;
  return null;
}

function WinRate({ value, lowSample }) {
  if (value === null || value === undefined) return <span className="ab-meta-muted">—</span>;
  return (
    <span>
      {value}%
      {lowSample && <span className="ab-meta-low" title="Menos de 10 partidas: número ainda pouco confiável"> amostra pequena</span>}
    </span>
  );
}

function CardImage({ id }) {
  const [broken, setBroken] = useState(false);
  const src = safeCardImagePath(id);
  if (broken || !src) return <div className="ab-cardpage-img ab-art-fallback" aria-hidden="true" />;
  return <img className="ab-cardpage-img" src={src} alt="" onError={() => setBroken(true)} />;
}

export default function CardPage({ cardId, flashToast, onBack, onOpenDeck }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setStats(null);
    api.getCardStats(cardId)
      .then((data) => { if (!cancelled) setStats(data); })
      .catch((err) => { if (!cancelled) setError(err.message || "Erro ao carregar a carta."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [cardId]);

  const backButton = (
    <button className="ab-btn ab-btn-ghost" onClick={onBack}>← Voltar ao catálogo</button>
  );

  if (loading) return <section className="ab-section ab-cardpage"><div className="ab-empty">Carregando carta…</div></section>;
  if (error || !stats) {
    return (
      <section className="ab-section ab-cardpage">
        <div className="ab-empty">{error || "Carta não encontrada."}</div>
        {backButton}
      </section>
    );
  }

  const card = stats.card;
  const attrs = attributeLine(card);
  const isAlterEgo = card.type === "Alter Ego";
  // O JSON das cartas hoje não tem edição, raridade nem artista: só mostra se existirem.
  const extras = [
    ["Edição", card.set],
    ["Raridade", card.rarity],
    ["Artista", card.artist],
  ].filter(([, value]) => typeof value === "string" && value.trim());

  return (
    <section className="ab-section ab-cardpage">
      <div className="ab-detail-toolbar">
        {backButton}
        <button
          className="ab-btn ab-btn-ghost"
          onClick={() => shareLink(cardPath(card.id), `${card.name} — carta | Forja de Alter Egos`, flashToast)}
        >
          Compartilhar link
        </button>
      </div>

      <div className="ab-cardpage-main">
        <CardImage id={card.id} />
        <div className="ab-cardpage-info">
          <h1 className="ab-section-title ab-cardpage-title">{card.name}</h1>
          <div className="ab-card-type">
            {card.type}{card.subtype ? ` · ${card.subtype}` : ""} · {card.id}
          </div>
          <div className="ab-cardpage-colors">
            {(card.colors || []).map((c) => (
              <span key={c} className="ab-cardpage-color">
                <span className="ab-dot" style={{ background: COLOR_HEX[c] }} aria-hidden="true" /> {c}
              </span>
            ))}
          </div>
          {card.cost !== null && card.cost !== undefined && <div className="ab-card-stat">CUSTO {card.cost}</div>}
          {attrs && <div className="ab-card-stat">{attrs}</div>}
          {card.effect && <p className="ab-cardpage-effect">{card.effect}</p>}
          {Array.isArray(card.keywords) && card.keywords.length > 0 && (
            <p className="ab-meta-muted">
              Palavras-chave: {card.keywords.map((k) => <b key={k} className="ab-keyword">{k} </b>)}
            </p>
          )}
          {extras.map(([label, value]) => (
            <p key={label} className="ab-meta-muted">{label}: {value}</p>
          ))}
        </div>
      </div>

      <h2 className="ab-sidebar-title ab-sidebar-title-spaced">Uso na comunidade</h2>
      <div className="ab-cardpage-stats">
        <div className="ab-sidebar-row">
          <span className="ab-sidebar-name">{isAlterEgo ? "Decks com este Alter Ego" : "Decks que usam a carta"}</span>
          <span className="ab-sidebar-qty">{stats.decks_count} ({stats.decks_percent}%)</span>
        </div>
        {!isAlterEgo && (
          <div className="ab-sidebar-row">
            <span className="ab-sidebar-name">Cópias por deck (média)</span>
            <span className="ab-sidebar-qty">{stats.avg_qty === null ? "—" : `×${String(stats.avg_qty).replace(".", ",")}`}</span>
          </div>
        )}
        <div className="ab-sidebar-row">
          <span className="ab-sidebar-name">Taxa de vitória em torneios</span>
          <span className="ab-sidebar-qty"><WinRate value={stats.win_rate} lowSample={stats.low_sample} /></span>
        </div>
        <div className="ab-sidebar-row">
          <span className="ab-sidebar-name">Partidas em torneios finalizados</span>
          <span className="ab-sidebar-qty">{stats.games}</span>
        </div>
      </div>

      {stats.top_alter_egos.length > 0 && (
        <>
          <h2 className="ab-sidebar-title ab-sidebar-title-spaced">Alter Egos que mais usam</h2>
          <ul className="ab-cardpage-list">
            {stats.top_alter_egos.map((ae) => (
              <li key={ae.alter_ego_id} className="ab-sidebar-row">
                <Link className="ab-cardpage-link ab-sidebar-name" to={cardPath(ae.alter_ego_id)}>{ae.name}</Link>
                <span className="ab-meta-muted">{ae.decks} deck{ae.decks === 1 ? "" : "s"} ({ae.percent}%)</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="ab-sidebar-title ab-sidebar-title-spaced">Decks recentes</h2>
      {stats.recent_decks.length === 0 ? (
        <p className="ab-meta-muted">Nenhum deck publicado usa esta carta ainda.</p>
      ) : (
        <ul className="ab-cardpage-list">
          {stats.recent_decks.map((d) => (
            <li key={d.id} className="ab-sidebar-row">
              <button className="ab-link-btn ab-sidebar-name" onClick={() => onOpenDeck(deckPath(d.id))}>{d.name}</button>
              <span className="ab-meta-muted">por {d.author}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
