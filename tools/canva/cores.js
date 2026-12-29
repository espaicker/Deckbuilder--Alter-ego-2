/**
 * Cor da carta lida da imagem exportada do Canva.
 *
 * Cartas do deck: a cor esta no anel em volta do custo (a barra do nome e branca).
 * Alter Egos: duas cores, uma em cada ponta da barra do nome (gradiente).
 * DROPs: a pagina inteira tem a cor.
 */
import sharp from "sharp";

/** As 5 cores do jogo, como o Canva as exporta. */
export const CORES = {
  Vermelho: [255, 49, 49],
  Verde: [0, 191, 99],
  Azul: [56, 182, 255],
  Amarelo: [240, 209, 83],
  Roxo: [140, 82, 255],
};
/** Distancia maxima (RGB) para aceitar uma cor. As cores do jogo ficam a mais de 150 entre si. */
const LIMITE = 45;

/** Pontos de amostra, em fracao da pagina. */
const PONTOS = {
  deck: [[70 / 815, 134 / 1110], [196 / 815, 134 / 1110]],
  alterEgo: [[232 / 815, 929 / 1110], [584 / 815, 929 / 1110]],
  drop: [[0.04, 0.03], [0.96, 0.03], [0.04, 0.97], [0.96, 0.97]],
};

/** Cor do jogo mais proxima, ou null se nenhuma estiver perto. */
export function corMaisProxima(rgb) {
  let melhor = null;
  for (const [nome, ref] of Object.entries(CORES)) {
    const d = Math.hypot(...ref.map((v, i) => v - rgb[i]));
    if (d <= LIMITE && (!melhor || d < melhor.d)) melhor = { nome, d };
  }
  return melhor?.nome ?? null;
}

/** @returns {Promise<{ colors: string[] | null, aviso: string | null }>} */
export async function lerCores(imagem, especie) {
  const { data, info } = await sharp(imagem).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const amostra = ([fx, fy]) => {
    const cx = Math.round(fx * info.width), cy = Math.round(fy * info.height), soma = [0, 0, 0];
    let n = 0;
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < 0 || y < 0 || x >= info.width || y >= info.height) continue;
      const p = (y * info.width + x) * info.channels;
      for (let c = 0; c < 3; c++) soma[c] += data[p + c];
      n++;
    }
    return soma.map((v) => v / n);
  };
  const lidas = PONTOS[especie].map((p) => corMaisProxima(amostra(p)));
  if (lidas.includes(null)) return { colors: null, aviso: "Cor incerta: conferir à mão." };
  if (especie === "alterEgo") return { colors: lidas, aviso: null };
  if (new Set(lidas).size > 1) return { colors: null, aviso: `Cor incerta (${[...new Set(lidas)].join(" ou ")}): conferir à mão.` };
  return { colors: [lidas[0]], aviso: null };
}
