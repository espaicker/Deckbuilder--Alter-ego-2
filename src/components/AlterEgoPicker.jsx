import { useEffect, useRef, useState } from "react";
import { accentFor } from "../lib/colorAccent.js";
import { COLOR_HEX } from "../lib/constants.js";

/**
 * Aba "1 · Alter Ego" (seletor com painel, "Papel & Tinta").
 * Esquerda: nomes gigantes como botões. Direita: painel na cor --ac com a
 * carta grande (inclinação 3D + giro ao trocar), barras/números de atributos,
 * as cores e o texto do efeito (com expandir). Só visual; usa os handlers.
 *
 * Props:
 * - alterEgos, selectedId, onChoose(id), onMontarDeck(), CardArt
 */
// Escalas das barras: cobrem os valores atuais (máx vida 38, ataque 5, defesa 2).
const SCALE = { vida: 40, ataque: 6, defesa: 3 };

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = () =>
  typeof matchMedia === "function" && matchMedia("(hover:hover) and (pointer:fine)").matches;

function useTilt() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !finePointer() || prefersReducedMotion()) return;
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty("--ry", `${((x - 0.5) * 20).toFixed(1)}deg`);
      el.style.setProperty("--rx", `${((0.5 - y) * 20).toFixed(1)}deg`);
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

// Número que conta até o valor (respeita reduced-motion).
function useCount(value) {
  const [n, setN] = useState(value);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setN(value);
      return;
    }
    let raf;
    const t0 = performance.now();
    const from = 0;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 700);
      setN(Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return n;
}

function StatBar({ label, value, scale }) {
  const shown = useCount(value);
  const pct = Math.max(0, Math.min(100, (value / scale) * 100));
  return (
    <div className="ab-pick-stat">
      <b>
        {label} <span>{shown}</span>
      </b>
      <div className="ab-pick-bar">
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function BigCard({ ae, CardArt, swapKey }) {
  const tiltRef = useTilt();
  const [swap, setSwap] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    setSwap(false);
    const r = requestAnimationFrame(() => setSwap(true));
    const t = setTimeout(() => setSwap(false), 450);
    return () => {
      cancelAnimationFrame(r);
      clearTimeout(t);
    };
  }, [swapKey]);
  return (
    <div className="ab-pick-stage">
      <div className={`ab-pick-flip ${swap ? "swap" : ""}`}>
        <span className="ab-tilt ab-pick-tilt" ref={tiltRef}>
          <CardArt id={ae.id} className="ab-pick-art" />
        </span>
      </div>
    </div>
  );
}

export default function AlterEgoPicker({
  alterEgos,
  selectedId,
  onChoose,
  onMontarDeck,
  CardArt,
}) {
  const list = alterEgos || [];
  const [activeId, setActiveId] = useState(selectedId || (list[0] && list[0].id) || null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (selectedId) setActiveId(selectedId);
  }, [selectedId]);

  const active = list.find((ae) => ae.id === activeId) || list[0] || null;
  if (!active) return null;

  const { ac, ac2 } = accentFor(active);
  const attrs = active.attributes || {};

  return (
    <section className="ab-pick ab-ink-texture">
      <div className="ab-pick-tear" aria-hidden="true" />
      <h1 className="ab-pick-title">Escolha seu Alter Ego</h1>
      <p className="ab-pick-sub">
        Cada Alter Ego entra em jogo com vida, ataque e defesa próprios. A escolha define quais cartas aparecem no deck builder.
      </p>

      <div className="ab-pick-grid">
        <div className="ab-pick-names" role="group" aria-label="Alter Egos">
          {list.map((ae) => (
            <button
              key={ae.id}
              type="button"
              className="ab-pick-name"
              aria-pressed={ae.id === activeId}
              onClick={() => {
                setActiveId(ae.id);
                setExpanded(false);
              }}
            >
              {ae.name}
            </button>
          ))}
        </div>

        <div className="ab-pick-panel" style={{ "--ac": ac, "--ac2": ac2 }} aria-live="polite">
          <BigCard ae={active} CardArt={CardArt} swapKey={active.id} />
          <div className="ab-pick-stats">
            <StatBar label="Vida" value={attrs.vida ?? 0} scale={SCALE.vida} />
            <StatBar label="Ataque" value={attrs.ataque ?? 0} scale={SCALE.ataque} />
            <StatBar label="Defesa" value={attrs.defesa ?? 0} scale={SCALE.defesa} />

            <ul className="ab-pick-cols">
              {active.colors.map((name, j) => (
                <li key={name}>
                  <i style={{ background: j ? COLOR_HEX[active.colors[1]] : COLOR_HEX[active.colors[0]] }} />
                  {name}
                </li>
              ))}
            </ul>

            {active.effect && (
              <div className="ab-pick-effect-wrap">
                <div className={`ab-pick-effect ${expanded ? "is-expanded" : ""}`}>
                  {active.effect}
                </div>
                <button
                  type="button"
                  className="ab-pick-effect-toggle"
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? "mostrar menos ▲" : "mostrar mais ▼"}
                </button>
              </div>
            )}

            <button
              type="button"
              className="ab-pick-go"
              onClick={() => onChoose(active.id)}
            >
              Escolher e montar deck
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
