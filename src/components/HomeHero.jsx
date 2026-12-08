import { useEffect, useRef, useState } from "react";
import { accentFor } from "../lib/colorAccent.js";

/**
 * Página Início (hero "Papel & Tinta"): título gigante, a busca existente e o
 * leque com os 5 Alter Egos reais. Só visual; usa os handlers recebidos.
 *
 * Props:
 * - alterEgos: lista de cartas type === "Alter Ego" (do JSON)
 * - selectedId: id do Alter Ego escolhido (ou null)
 * - onChoose(id): escolhe um Alter Ego (mesmo handler da tela de escolha)
 * - onMontarDeck(): vai para a aba de escolha/montagem
 * - CardArt: componente de imagem da carta (fallback embutido)
 * - search / onSearchChange / onSearchSubmit: a busca de cartas atual
 */
const FAN_POS = [
  { dx: "-31%", dy: "7%", r: "-12deg", z: 1 },
  { dx: "-15.5%", dy: "1%", r: "-6deg", z: 2 },
  { dx: "0%", dy: "-3%", r: "0deg", z: 3 },
  { dx: "15.5%", dy: "1%", r: "6deg", z: 2 },
  { dx: "31%", dy: "7%", r: "12deg", z: 1 },
];

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = () =>
  typeof matchMedia === "function" && matchMedia("(hover:hover) and (pointer:fine)").matches;

// Inclinação 3D com brilho que segue o ponteiro (só mouse fino, sem reduce).
function useTilt() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !finePointer() || prefersReducedMotion()) return;
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--ry", `${((x - 0.5) * 22).toFixed(1)}deg`);
      el.style.setProperty("--rx", `${((0.5 - y) * 22).toFixed(1)}deg`);
      el.style.setProperty("--gx", `${x * 100}%`);
      el.style.setProperty("--gy", `${y * 100}%`);
      el.classList.add("on");
    };
    const leave = () => {
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
      el.classList.remove("on");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);
  return ref;
}

// Imagem resiliente (mesma ideia do CardArt do App), isolada para o leque.
function CardArtImg({ ae }) {
  const [broken, setBroken] = useState(false);
  const src = `/assets/cards/${ae.id}.jpg`;
  if (broken) {
    return <span className="ab-tilt-fallback" aria-hidden="true">{ae.name}</span>;
  }
  return <img src={src} alt={`Carta ${ae.name}`} onError={() => setBroken(true)} />;
}

export default function HomeHero({
  alterEgos,
  selectedId,
  onChoose,
  onMontarDeck,
  search,
  onSearchChange,
  onSearchSubmit,
}) {
  const fanRef = useRef(null);
  const [fanState, setFanState] = useState("");
  const list = (alterEgos || []).slice(0, 5);

  // Entrada em leque, uma vez. Com reduce, aparece pronto.
  useEffect(() => {
    if (prefersReducedMotion()) {
      setFanState("in done");
      return;
    }
    const r1 = requestAnimationFrame(() =>
      requestAnimationFrame(() => setFanState("in"))
    );
    const t = setTimeout(() => setFanState("in done"), 1900);
    return () => {
      cancelAnimationFrame(r1);
      clearTimeout(t);
    };
  }, []);

  const selIndex = list.findIndex((ae) => ae.id === selectedId);
  const hasSelection = selIndex >= 0;

  return (
    <section className="ab-hero ab-ink-texture">
      <div className="ab-hero-left">
        <h1 className="ab-hero-title">Forje seu<br />Alter Ego</h1>
        <p className="ab-hero-lede">
          Monte seu deck, entre em torneios e compare sua lista com a comunidade do jogo de cartas Alter Ego.
        </p>
        <div className="ab-hero-search">
          <input
            className="ab-input ab-hero-input"
            placeholder="Pesquisar carta…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSearchSubmit();
            }}
            aria-label="Pesquisar carta"
          />
        </div>
        <div className="ab-hero-cta">
          <button type="button" className="ab-hero-btn main" onClick={onMontarDeck}>
            Montar deck
          </button>
          <button type="button" className="ab-hero-btn ghost" onClick={onMontarDeck}>
            Ver Alter Egos
          </button>
        </div>
      </div>

      <div
        className={`ab-fan ${fanState} ${hasSelection ? "has-sel" : ""}`}
        ref={fanRef}
        aria-label="Alter Egos do jogo"
      >
        {list.map((ae, i) => {
          const selected = ae.id === selectedId;
          const pos = { ...FAN_POS[i] };
          // Carta escolhida sobe e cresce; as outras se afastam e escurecem.
          const sx = hasSelection ? (selected ? "0%" : i > selIndex ? "26%" : "-26%") : "0%";
          const sc = selected ? "1.1" : "1";
          return (
            <button
              key={ae.id}
              type="button"
              className={`ab-fan-c ${selected ? "sel" : ""}`}
              style={{
                "--i": i,
                "--dx": pos.dx,
                "--dy": pos.dy,
                "--r": pos.r,
                "--z": selected ? 10 : pos.z,
                "--sx": sx,
                "--sc": sc,
                "--cc": accentFor(ae).ac,
              }}
              aria-label={`Escolher ${ae.name}`}
              aria-pressed={selected}
              onClick={() => onChoose(ae.id)}
            >
              <FanTilt ae={ae} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function FanTilt({ ae }) {
  const tiltRef = useTilt();
  return (
    <span className="ab-tilt" ref={tiltRef}>
      <CardArtImg ae={ae} />
    </span>
  );
}
