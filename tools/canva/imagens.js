/**
 * Imagens do ZIP do Canva: liga cada uma a sua pagina do PDF e compara com a do site.
 */
import AdmZip from "adm-zip";
import sharp from "sharp";

/**
 * Le o ZIP: [{ nome, dados }] em ordem de pagina. O Canva numera pelas paginas do
 * arquivo e pula as ocultas (1, 3, 5...), mas o PDF sai com as mesmas paginas, na
 * mesma ordem: a primeira imagem e a primeira pagina, e assim por diante.
 */
export function lerZip(caminho) {
  return new AdmZip(caminho).getEntries()
    .filter((e) => !e.isDirectory && /(^|\/)[^/]*\d+\.png$/i.test(e.entryName))
    .map((e) => ({ nome: e.entryName, n: Number(e.entryName.match(/(\d+)\.png$/i)[1]), dados: e.getData() }))
    .sort((a, b) => a.n - b.n);
}

const LARGURA = 480, ALTURA = 656, BLOCO = 16, FOLGA = 2;
/** Diferenca media de cinza (0-255) para um bloco contar como mudado. */
export const LIMITE_BLOCO = 12;
/** Na metade de cima fica so a arte (e o custo): muitos blocos mudados ali = arte nova. */
const LIMITE_ARTE = 0.2;

const reduzir = (img) => sharp(img).removeAlpha().greyscale().resize(LARGURA, ALTURA, { fit: "fill" }).blur(1).raw().toBuffer();

/** Menor diferenca media do bloco, testando deslocamentos de ate FOLGA pontos. */
function diferencaDoBloco(a, b, bx, by) {
  let menor = Infinity;
  for (let dy = -FOLGA; dy <= FOLGA; dy++) for (let dx = -FOLGA; dx <= FOLGA; dx++) {
    if (bx + dx < 0 || by + dy < 0 || bx + dx + BLOCO > LARGURA || by + dy + BLOCO > ALTURA) continue;
    let soma = 0;
    for (let y = 0; y < BLOCO; y++) {
      const la = (by + y) * LARGURA + bx, lb = (by + dy + y) * LARGURA + bx + dx;
      for (let x = 0; x < BLOCO; x++) soma += Math.abs(a[la + x] - b[lb + x]);
    }
    menor = Math.min(menor, soma);
  }
  return menor / (BLOCO * BLOCO);
}

/**
 * Semelhanca visual entre a imagem nova e a do site, bloco a bloco: um unico
 * numero trocado ja aparece. JPEG, tamanho e pequenos deslocamentos (as imagens
 * antigas foram redimensionadas) nao contam.
 */
export async function compararImagens(nova, atual) {
  const [a, b] = await Promise.all([reduzir(nova), reduzir(atual)]);
  let maior = 0, mudados = 0, naArte = 0, blocosArte = 0;
  for (let by = 0; by < ALTURA; by += BLOCO) for (let bx = 0; bx < LARGURA; bx += BLOCO) {
    const d = diferencaDoBloco(a, b, bx, by);
    const arte = by + BLOCO <= ALTURA / 2;
    if (arte) blocosArte++;
    if (d > maior) maior = d;
    if (d > LIMITE_BLOCO) { mudados++; if (arte) naArte++; }
  }
  return { maior, mudados, mudou: mudados > 0, arteNova: naArte / blocosArte > LIMITE_ARTE };
}

/** Miniatura JPEG embutida no relatorio (data URI). */
export async function miniatura(imagem, largura = 360) {
  const jpg = await sharp(imagem).resize({ width: largura, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}
