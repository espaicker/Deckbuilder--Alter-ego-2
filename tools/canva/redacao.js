/**
 * Decide se dois textos de efeito dizem a mesma coisa ("só redação") ou se a
 * carta mudou ("mudança de jogo").
 *
 * Cada regra abaixo e uma troca de redacao que nao muda a partida, tirada da
 * comparacao manual (CARTAS-CANVA-VS-SITE.md, secao 3). O que nenhuma regra
 * explica e mudanca de jogo: na duvida, a ferramenta aponta em vez de esconder.
 */
import { semAcento } from "./lerPdf.js";

const LEMBRETES = ["transpor", "exumar", "improvisar"];

/** Trocas que nao mudam nada, nem quem pode ser escolhido. */
const TROCAS = [
  // Artigos ("a Tática alvo" / "uma Tática"). "duas", "três" etc. continuam contando.
  [/\b(a|o|as|os|um|uma)\b/g, " "],
  [/\b(ao|aos)\b/g, "a"],
  // "alvo" so diz que se escolhe; quem pode ser escolhido esta no resto da frase.
  [/\balvo\b/g, " "],
  [/\balter ego de (outro )?jogador\b/g, "alter ego"],
  // Onde a carta esta.
  [/\bem seu\b/g, "no seu"],
  [/\bque (esteja|estejam) (desativad[oa]s? )?(?=no seu campo)/g, " "],
  [/\bdesativad[oa]s? (?=no seu campo)/g, " "],
  [/\bcartas (que voce controla|no seu campo) forem ativadas\b/g, "cartas forem ativadas"],
  // Tempo verbal e concordancia.
  [/\bdess[ea]\b/g, "deste"],
  [/\bganha\b/g, "ganhara"],
  [/\bolhes\b/g, "olhe"],
  [/\bequivalente\b/g, "equivalentes"],
  [/\bdeixar campo\b/g, "sair de campo"],
  [/\bfinal do seu ataque\b/g, "final do ataque"],
  // Sinonimos.
  [/\bcoloque (tatica|carta)( em campo para mao)\b/g, "retorne $1$2"],
  [/\bpontos de dano de estacarta\b/g, "atributo de estacarta"],
  [/\balter ego (de )?(?=mais oponentes|ou mais oponentes)/g, " "],
];

/** Trocas em quem ou o que a carta alcanca: "só redação", mas com etiqueta para voce conferir. */
const ALCANCE = [
  [/\balter ego de (outro )?(oponente|jogador)\b/g, "alter ego"],
  [/(?<!cada )\b(outro )?(oponente|jogador)\b/g, "jogador"],
  [/\bacao (ofensiva|defensiva)\b/g, "$1"],
];

const limpar = (s) => s.replace(/\s+/g, " ").trim();
const aplicar = (s, regras) => regras.reduce((t, [de, para]) => limpar(t.replace(de, para)), s);
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const simples = (s) => limpar(semAcento(s).toLowerCase().replace(/[-–!"“”']/g, " "));

/** Texto do efeito reduzido ao que importa: frases em ordem fixa e lembretes a parte. */
function frases(efeito, carta, semLembrete = true) {
  let t = simples(efeito ?? "");
  if (semLembrete) t = t.replace(/\([^)]*\)/g, " ");
  // O nome da propria carta (inteiro ou so a primeira palavra antes de "ganha").
  const nome = simples(carta.name);
  t = t.replace(new RegExp(`\\b${escapar(nome)}(?!\\w)`, "g"), "estacarta");
  const curto = nome.split(" ")[0];
  if (curto.length > 3) t = t.replace(new RegExp(`\\b${escapar(curto)} (?=ganha)`, "g"), "estacarta ");
  t = t.replace(/\beste alter ego\b/g, "estacarta");
  // "exceto por <ela mesma>" nao faz diferenca se o custo dela ja a deixa de fora.
  const limite = t.match(/custo (\d+) ou menor/);
  if (limite && carta.cost > Number(limite[1])) t = t.replace(/,? exceto por estacarta/g, "");
  // Onde a frase quebra e so pontuacao; "se fizer isso" x "em seguida" continua contando.
  t = t.replace(/[,.]\s*(se fizer isso|em seguida)\b/g, ". $1");

  const lembretes = [];
  for (const k of LEMBRETES) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), () => { lembretes.push(k); return "."; });
  return t
    // "Anexe esta carta..." e "Coloque esta carta..." so repetem a regra do tipo da carta.
    .replace(/(^|[.])\s*(anexe esta carta ao seu alter ego|coloque esta carta (em|no) seu campo)\s*(?=[.]|$)/g, "$1 ")
    .split(".")
    .map((f) => limpar(f.replace(/[,;:]/g, " ")))
    .filter(Boolean)
    .concat(lembretes);
}

/** Quantas vezes o efeito usa a palavra "alvo", sem contar o nome da propria carta. */
export const contarAlvo = (efeito, carta) => frases(efeito, carta, false).join(" ").match(/\balvo\b/g)?.length ?? 0;

/**
 * @returns {{ classe: "igual" | "redacao" | "jogo", alcance: boolean, soAlvo?: boolean }}
 * `alcance`: mudou a palavra que diz quem ou o que pode ser escolhido.
 * `soAlvo`: o texto diz o mesmo, mas perdeu ou ganhou a palavra "alvo". Por decisao
 * do autor (28/12/2026), isso e mudanca de jogo, nao redacao.
 */
export function compararEfeito(antigo, novo, cartaAntiga, cartaNova) {
  const r = compararSentido(antigo, novo, cartaAntiga, cartaNova);
  if (r.classe !== "redacao" || contarAlvo(antigo, cartaAntiga) === contarAlvo(novo, cartaNova)) return r;
  return { classe: "jogo", alcance: r.alcance, soAlvo: true };
}

function compararSentido(antigo, novo, cartaAntiga, cartaNova) {
  if ((antigo ?? "") === (novo ?? "")) return { classe: "igual", alcance: false };
  if (limpar(antigo ?? "") === limpar(novo ?? "")) return { classe: "igual", alcance: false };
  const a = frases(antigo, cartaAntiga).map((f) => aplicar(f, TROCAS));
  const b = frases(novo, cartaNova).map((f) => aplicar(f, TROCAS));
  const junto = (l) => [...l].sort().join("|");
  if (junto(a) === junto(b)) return { classe: "redacao", alcance: false };
  const alcance = (l) => junto(l.map((f) => aplicar(aplicar(f, ALCANCE), TROCAS)));
  if (alcance(a) === alcance(b)) return { classe: "redacao", alcance: true };
  return { classe: "jogo", alcance: false };
}

/** Diferenca palavra a palavra: [{ tipo: "igual" | "saiu" | "entrou", texto }]. */
export function diferenca(antigo, novo) {
  const partes = (s) => (s ?? "").split(/\s+/).filter(Boolean);
  const a = partes(antigo), b = partes(novo);
  const t = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  }
  const saida = [];
  const por = (tipo, texto) => {
    if (saida.at(-1)?.tipo === tipo) saida.at(-1).texto += ` ${texto}`;
    else saida.push({ tipo, texto });
  };
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { por("igual", a[i]); i++; j++; }
    else if (i < a.length && (j >= b.length || t[i + 1][j] >= t[i][j + 1])) por("saiu", a[i++]);
    else por("entrou", b[j++]);
  }
  return saida;
}
