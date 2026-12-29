/**
 * Leitura do PDF exportado do Canva: uma carta por pagina.
 *
 * - `lerPdf(caminho)`    abre o PDF e devolve as paginas com os textos e a posicao de cada um.
 * - `montarCarta(pagina)` funcao pura: transforma os textos de uma pagina nos campos da carta.
 *
 * O Canva repete cada texto (contorno + preenchimento) no mesmo lugar e as vezes
 * parte uma palavra em varios pedacos; por isso tudo aqui e decidido pela posicao.
 * Posicoes em fracao da pagina (0 a 1): x da esquerda para a direita, y de cima para baixo.
 */

/** Tipos como aparecem no Canva (sem acento) -> como o banco escreve. */
const TIPOS = { "ALTER EGO": "Alter Ego", ACAO: "Ação", REACAO: "Reação", TATICA: "Tática" };
/** Subtipos do Canva -> banco. O Canva escreve "básica"; o banco usa "básico". */
const SUBTIPOS = {
  OFENSIVA: "ofensiva", DEFENSIVA: "defensiva", AUXILIAR: "auxiliar", ESPECIAL: "especial",
  BASICA: "básico", BASICO: "básico", SUPERIOR: "superior",
};
/** Faixas da carta. O nome fica logo acima da linha do tipo, no rodape. */
const RODAPE_Y = 0.79;
const TOPO_Y = 0.25;

export const semAcento = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const chave = (s) => semAcento(s).toUpperCase().replace(/\s+/g, " ").trim();

/** Abre o PDF e devolve [{ numero, itens: [{ texto, x, y, largura, altura }] }]. */
export async function lerPdf(caminho) {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const tarefa = getDocument({ url: caminho, verbosity: VerbosityLevel.ERRORS });
  const doc = await tarefa.promise;
  try {
    const paginas = [];
    for (let numero = 1; numero <= doc.numPages; numero++) {
      const pagina = await doc.getPage(numero);
      const vista = pagina.getViewport({ scale: 1 });
      const { items } = await pagina.getTextContent();
      paginas.push({ numero, itens: items.filter((i) => i.str?.trim()).map((i) => itemRelativo(i, vista)) });
      pagina.cleanup();
    }
    return paginas;
  } finally {
    await tarefa.destroy();
  }
}

function itemRelativo(item, vista) {
  const [x, y] = vista.convertToViewportPoint(item.transform[4], item.transform[5]);
  const f = (n) => Math.round(n * 1e4) / 1e4;
  return { texto: item.str, x: f(x / vista.width), y: f(y / vista.height), largura: f(item.width / vista.width), altura: f(item.height / vista.height) };
}

/** Tira as copias do mesmo texto no mesmo lugar (contorno do Canva). */
export function semRepetidos(itens) {
  const vistos = [];
  for (const i of itens) {
    if (!vistos.some((v) => v.texto === i.texto && Math.abs(v.x - i.x) < 0.005 && Math.abs(v.y - i.y) < 0.004)) vistos.push(i);
  }
  return vistos;
}

/** Junta os itens em linhas, de cima para baixo e da esquerda para a direita. */
export function montarLinhas(itens) {
  const linhas = [];
  for (const i of [...itens].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const linha = linhas.at(-1);
    if (linha && Math.abs(linha.y - i.y) < 0.012) linha.itens.push(i);
    else linhas.push({ y: i.y, itens: [i] });
  }
  return linhas.map(({ y, itens: partes }) => {
    let texto = "", fim = null;
    for (const p of partes.sort((a, b) => a.x - b.x)) {
      // Pedacos encostados sao a mesma palavra ("reduz" + "ido"); com vao, palavras separadas.
      if (fim !== null && p.x - fim > 0.0045) texto += " ";
      texto += p.texto;
      fim = p.x + p.largura;
    }
    return { y, x: partes[0].x, texto: texto.replace(/\s+/g, " ").trim() };
  });
}

/** Junta as linhas do efeito; um vao maior que uma linha separa paragrafos. */
function montarEfeito(itens) {
  const linhas = montarLinhas(itens);
  let texto = "";
  linhas.forEach((l, n) => {
    if (n) texto += l.y - linhas[n - 1].y > 0.042 ? "\n\n" : " ";
    texto += l.texto;
  });
  return texto || null;
}

/**
 * Campos da carta de uma pagina, no formato do banco (sem id, cores e palavras-chave).
 * Devolve null para pagina sem texto. O que nao foi lido vira um aviso, nunca um palpite.
 */
export function montarCarta(pagina) {
  const itens = semRepetidos(pagina.itens);
  if (!itens.length) return null;
  const avisos = [];
  const usados = new Set();
  const usar = (i) => { usados.add(i); return i; };

  const rodape = itens.filter((i) => i.y > RODAPE_Y);
  const itemTipo = rodape.find((i) => TIPOS[chave(i.texto)]);
  const type = itemTipo ? TIPOS[chave(usar(itemTipo).texto)] : null;
  if (!type) avisos.push("Tipo não foi lido.");
  const alterEgo = type === "Alter Ego";

  const itemSubtipo = rodape.find((i) => SUBTIPOS[chave(i.texto)] && Math.abs(i.y - (itemTipo?.y ?? i.y)) < 0.02);
  const subtype = itemSubtipo ? SUBTIPOS[chave(usar(itemSubtipo).texto)] : null;
  if (!subtype && type && !alterEgo) avisos.push("Subtipo não foi lido.");

  // Numeros: decididos pelo canto da carta em que estao.
  const numeros = itens.filter((i) => /^\d{1,2}$/.test(i.texto.trim()));
  const ler = (nome, teste, obrigatorio) => {
    const achados = numeros.filter((i) => !usados.has(i) && teste(i));
    achados.forEach(usar);
    if (achados.length > 1) avisos.push(`${nome}: mais de um número no mesmo canto (${achados.map((i) => i.texto).join(", ")}).`);
    if (achados.length !== 1) {
      if (obrigatorio && !achados.length) avisos.push(`${nome} não foi lido.`);
      return null;
    }
    return Number(achados[0].texto);
  };
  const topo = ler(alterEgo ? "Vida" : "Custo", (i) => i.y < TOPO_Y && i.x < 0.3, true);
  const temDano = alterEgo || subtype === "ofensiva";
  const temResistencia = alterEgo || subtype === "defensiva";
  const dano = ler("Dano", (i) => i.y > RODAPE_Y && i.x < 0.35, temDano);
  const resistencia = ler("Resistência", (i) => i.y > RODAPE_Y && i.x > 0.65, temResistencia);
  if (type && dano !== null && !temDano) avisos.push(`Número ${dano} no canto do Dano, mas a carta não é Ofensiva.`);
  if (type && resistencia !== null && !temResistencia) avisos.push(`Número ${resistencia} no canto da Resistência, mas a carta não é Defensiva.`);

  const linhaNome = montarLinhas(rodape.filter((i) => !usados.has(i) && (!itemTipo || i.y < itemTipo.y - 0.02)));
  rodape.forEach((i) => { if (!itemTipo || i.y < itemTipo.y - 0.02) usar(i); });
  const nome = linhaNome.map((l) => l.texto).join(" ") || null;
  if (!nome) avisos.push("Nome não foi lido.");
  const sobras = rodape.filter((i) => !usados.has(i));
  if (sobras.length) avisos.push(`Texto não reconhecido no rodapé: ${sobras.map((i) => i.texto).join(" / ")}.`);

  let effect = montarEfeito(itens.filter((i) => !usados.has(i) && i.y <= RODAPE_Y));
  // Minuscula seguida de maiuscula ("aoAlter") e espaco que faltou no proprio Canva.
  const grudadas = effect?.match(/\p{L}*\p{Ll}\p{Lu}\p{L}*/gu) ?? [];
  for (const g of grudadas) {
    const certa = g.replace(/(\p{Ll})(?=\p{Lu})/gu, "$1 ");
    effect = effect.replace(g, certa);
    avisos.push(`Falta um espaço no Canva: "${g}" (lido como "${certa}").`);
  }
  const attributes = {};
  if (alterEgo) attributes.vida = topo;
  if (temDano) attributes.ataque = dano;
  if (temResistencia) attributes.defesa = resistencia;
  return { pagina: pagina.numero, nome, type, subtype, cost: alterEgo ? null : topo, attributes, effect, avisos };
}
