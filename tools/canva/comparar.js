/**
 * Compara as cartas lidas do Canva com as do banco. Funcoes puras: nao leem
 * nem gravam arquivos. O resultado alimenta o relatorio.
 */
import { semAcento } from "./lerPdf.js";
import { compararEfeito, contarAlvo } from "./redacao.js";

const chaveNome = (s) => semAcento(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const MINUSCULAS = new Set(["a", "ao", "as", "da", "das", "de", "do", "dos", "e", "em", "o", "os"]);
/** Semelhanca minima do nome para sugerir que a carta foi renomeada. */
const LIMITE_NOME = 0.75;

export function distancia(a, b) {
  let linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}
export const semelhanca = (a, b) => (a || b ? 1 - distancia(a, b) / Math.max(a.length, b.length) : 0);

/** "INICIAR HERESIAS" -> "Iniciar Heresias" (o Canva escreve os nomes em maiusculas). */
export function nomeDoBanco(nome) {
  return nome.toLowerCase().split(" ").map((p, i) => (i && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
}

/** Liga cada carta do Canva a uma do banco pelo nome; o que sobra pode ter sido renomeado. */
function casar(canva, banco) {
  const livres = new Map(banco.map((c) => [c.id, c]));
  const porNome = new Map(banco.map((c) => [chaveNome(c.name), c]));
  const pares = new Map();
  for (const c of canva) {
    const achada = c.nome && porNome.get(chaveNome(c.nome));
    if (achada && livres.delete(achada.id)) pares.set(c, { banco: achada, renomeada: false });
  }
  const candidatos = canva.filter((c) => c.nome && !pares.has(c))
    .flatMap((c) => [...livres.values()].map((b) => ({ c, b, s: semelhanca(chaveNome(c.nome), chaveNome(b.name)) })))
    .sort((x, y) => y.s - x.s);
  const sugestoes = new Map();
  for (const { c, b, s } of candidatos) {
    if (!sugestoes.has(c)) sugestoes.set(c, { id: b.id, name: b.name, semelhanca: s });
    if (s >= LIMITE_NOME && !pares.has(c) && livres.has(b.id)) { livres.delete(b.id); pares.set(c, { banco: b, renomeada: true }); }
  }
  return { pares, livres: [...livres.values()], sugestoes };
}

const mesmo = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const NOMES_ATRIBUTO = { vida: "Vida", ataque: "Dano", defesa: "Resistência" };

/** Campos que mudaram entre a carta do banco e a do Canva: [{ campo, rotulo, antigo, novo, classe }]. */
export function compararCampos(b, c, renomeada) {
  const mudancas = [];
  const por = (campo, rotulo, antigo, novo, classe = "jogo") => mudancas.push({ campo, rotulo, antigo, novo, classe });
  if (renomeada) por("name", "Nome", b.name, nomeDoBanco(c.nome), "nome");
  // O que nao foi lido (null) ja virou aviso: nao e tratado como mudanca.
  if (c.type && c.type !== b.type) por("type", "Tipo", b.type, c.type);
  if (c.type && (c.subtype || c.type === "Alter Ego") && !mesmo(b.subtype, c.subtype)) por("subtype", "Subtipo", b.subtype, c.subtype);
  if (c.cost !== null && b.cost !== c.cost) por("cost", "Custo", b.cost, c.cost);
  for (const k of Object.keys(NOMES_ATRIBUTO)) {
    const antigo = b.attributes?.[k] ?? null, novo = c.attributes[k] ?? null;
    const naoLido = k in c.attributes && c.attributes[k] === null;
    if (c.type && !naoLido && antigo !== novo) por(`attributes.${k}`, NOMES_ATRIBUTO[k], antigo, novo);
  }
  if (c.colors && !mesmo([...b.colors].sort(), [...c.colors].sort())) por("colors", "Cor", b.colors, c.colors);
  const efeito = compararEfeito(b.effect, c.effect, b, { name: c.nome ?? b.name, cost: c.cost ?? b.cost });
  if (efeito.classe !== "igual") mudancas.push({ campo: "effect", rotulo: "Efeito", antigo: b.effect, novo: c.effect, classe: efeito.classe, alcance: efeito.alcance, soAlvo: efeito.soAlvo === true });
  return mudancas;
}

/** Palavras do efeito que o banco nunca usou e que parecem erro de digitacao de uma conhecida. */
function palavrasSuspeitas(efeito, vocabulario) {
  const vistas = new Set();
  for (const p of (efeito ?? "").toLowerCase().match(/\p{L}{5,}/gu) ?? []) {
    if (vocabulario.has(p) || vistas.has(p)) continue;
    const letras = [...p].sort().join("");
    const certa = [...vocabulario].find((v) => v.length === p.length && [...v].sort().join("") === letras);
    if (certa) vistas.add(`${p} → ${certa}`);
    else for (let n = 4; n <= p.length - 4; n++) {
      if (vocabulario.has(p.slice(0, n)) && vocabulario.has(p.slice(n))) { vistas.add(`${p} → ${p.slice(0, n)} ${p.slice(n)}`); break; }
    }
  }
  return [...vistas];
}

/**
 * @param canva   cartas lidas ({ pagina, nome, type, ..., colors, avisos })
 * @param banco   cartas de modelo_cartas.json
 * @param ignorar nomes a ignorar (ignorar.json)
 * @returns {{ cartas, sumiram, avisos, resumo }}
 *   situacao de cada carta: "nova" | "jogo" | "redacao" | "imagem" | "igual" | "ignorada"
 */
export function comparar({ canva, banco, ignorar = [] }) {
  const ignoradas = new Set(ignorar.map(chaveNome));
  const deck = banco.filter((c) => c.type !== "Drop");
  const vocabulario = new Set(deck.flatMap((c) => `${c.effect ?? ""} ${c.name}`.toLowerCase().match(/\p{L}{4,}/gu) ?? []));
  const validas = canva.filter((c) => !(c.nome && ignoradas.has(chaveNome(c.nome))));
  const { pares, livres, sugestoes } = casar(validas, deck);
  const repetidos = new Set(canva.map((c) => c.nome && chaveNome(c.nome)).filter((n, i, l) => n && l.indexOf(n) !== i));

  const cartas = canva.map((c) => {
    const avisos = [...c.avisos];
    if (c.nome && repetidos.has(chaveNome(c.nome))) avisos.push("Nome repetido em mais de uma página.");
    for (const p of palavrasSuspeitas(c.effect, vocabulario)) avisos.push(`Possível erro de digitação no Canva: ${p}.`);
    if (c.nome && contarAlvo(c.effect, { name: c.nome, cost: c.cost })) avisos.push('O texto no Canva ainda usa a palavra "alvo".');
    const base = { pagina: c.pagina, canva: c, avisos, mudancas: [], banco: null, renomeada: false };
    if (c.nome && ignoradas.has(chaveNome(c.nome))) return { ...base, situacao: "ignorada", marcada: false };
    const par = pares.get(c);
    if (!par) {
      const s = sugestoes.get(c);
      if (s) avisos.push(`Não está no banco. Nome mais parecido: ${s.name} (${s.id}).`);
      return { ...base, situacao: "nova", marcada: c.type !== "Alter Ego" && !!c.nome };
    }
    const mudancas = compararCampos(par.banco, c, par.renomeada);
    if (par.renomeada && semAcento(c.effect ?? "").toLowerCase().includes(semAcento(par.banco.name).toLowerCase())) {
      avisos.push(`O efeito no Canva ainda usa o nome antigo, "${par.banco.name}".`);
    }
    const situacao = mudancas.some((m) => m.classe === "jogo") ? "jogo" : mudancas.length ? "redacao" : "igual";
    const deJogo = mudancas.filter((m) => m.classe === "jogo");
    return { ...base, soAlvo: deJogo.length > 0 && deJogo.every((m) => m.soAlvo), banco: par.banco, renomeada: par.renomeada, mudancas, situacao, marcada: situacao !== "igual" };
  });
  return { cartas, sumiram: livres.map(({ id, name, hidden }) => ({ id, name, hidden: hidden === true })) };
}

/** Quantas cartas ha em cada situacao (renomeadas e imagens novas tambem estao nas outras contas). */
export function resumir({ cartas, sumiram }) {
  const conta = (f) => cartas.filter(f).length;
  return {
    novas: conta((c) => c.situacao === "nova"),
    renomeadas: conta((c) => c.renomeada),
    jogo: conta((c) => c.situacao === "jogo"),
    soAlvo: conta((c) => c.soAlvo),
    redacao: conta((c) => c.situacao === "redacao"),
    soImagem: conta((c) => c.situacao === "imagem"),
    imagem: conta((c) => c.imagem?.mudou),
    iguais: conta((c) => c.situacao === "igual"),
    ignoradas: conta((c) => c.situacao === "ignorada"),
    sumiram: sumiram.length,
  };
}
