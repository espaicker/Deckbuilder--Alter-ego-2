/** Monta o relatorio HTML (um arquivo so, sem nada externo) a partir da comparacao. */
import { diferenca } from "./redacao.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const valor = (v) => (v === null || v === undefined || v === "" ? "nenhum" : Array.isArray(v) ? v.join(" e ") : v);

const SECOES = [
  ["nova", "Cartas novas", "Não existem no banco. Alter Egos novos vêm desmarcados; se marcados, entram ocultos."],
  ["jogo", "Mudança de jogo", "Muda o que acontece na partida: custo, atributo, tipo, cor ou o sentido do efeito.", (c) => !c.soAlvo],
  ["jogo", "Mudança de jogo: saiu a palavra “alvo”", "O único motivo é a retirada de “alvo” do texto. A etiqueta “confira o alcance” marca as que também trocaram quem ou o que pode ser escolhido.", (c) => c.soAlvo],
  ["redacao", "Só redação", "O texto mudou, mas a carta faz a mesma coisa."],
  ["imagem", "Só imagem", "Os dados são iguais; a imagem do Canva é diferente da do site."],
];

function htmlEfeito(m) {
  return `<p class="efeito">${diferenca(m.antigo, m.novo).map((p) =>
    p.tipo === "igual" ? esc(p.texto) : p.tipo === "saiu" ? `<del>${esc(p.texto)}</del>` : `<ins>${esc(p.texto)}</ins>`).join(" ")}</p>`;
}

function htmlCarta(c) {
  const nome = c.banco?.name ?? c.canva.nome ?? "Sem nome";
  const efeito = c.mudancas.find((m) => m.campo === "effect");
  const campos = c.mudancas.filter((m) => m.campo !== "effect");
  const etiquetas = [];
  if (c.renomeada) etiquetas.push("renomeada");
  if (efeito?.alcance) etiquetas.push("confira o alcance");
  if (c.imagem) etiquetas.push(c.imagem.arteNova ? "arte nova" : c.imagem.mudou ? "imagem nova" : "imagem igual à do site");
  const novos = c.banco ? "" : `<p>${esc([c.canva.type, c.canva.subtype].filter(Boolean).join(" "))}${c.canva.colors ? `, ${esc(c.canva.colors.join(" e "))}` : ""}${c.canva.cost !== null ? `, custo ${c.canva.cost}` : ""}${Object.entries(c.canva.attributes).map(([k, v]) => `, ${({ vida: "Vida", ataque: "Dano", defesa: "Resistência" })[k]} ${valor(v)}`).join("")}</p><p class="efeito">${esc(c.canva.effect)}</p>`;
  return `<article class="carta">
<label class="escolha"><input type="checkbox" data-pagina="${c.pagina}"${c.marcada ? " checked" : ""}><span><strong>${esc(nome)}</strong> <small>${esc(c.banco?.id ?? "sem ID")}, página ${c.pagina}</small></span></label>
<div class="etiquetas">${etiquetas.map((e) => `<span>${esc(e)}</span>`).join("")}</div>
<div class="corpo"><div class="imagens">${c.miniaturas?.antiga ? `<figure><img loading="lazy" src="${c.miniaturas.antiga}" alt="${esc(nome)} no site"><figcaption>Site</figcaption></figure>` : ""}${c.miniaturas?.nova ? `<figure><img loading="lazy" src="${c.miniaturas.nova}" alt="${esc(nome)} no Canva"><figcaption>Canva</figcaption></figure>` : ""}</div>
<div class="texto">${campos.length ? `<dl>${campos.map((m) => `<div><dt>${esc(m.rotulo)}</dt><dd><del>${esc(valor(m.antigo))}</del> <ins>${esc(valor(m.novo))}</ins></dd></div>`).join("")}</dl>` : ""}${efeito ? htmlEfeito(efeito) : ""}${novos}${c.avisos.map((a) => `<p class="aviso">${esc(a)}</p>`).join("")}</div></div>
</article>`;
}

export function montarRelatorio({ cartas, sumiram, avisos, resumo, origem }) {
  const cartoes = [
    ["Mudança de jogo", resumo.jogo], ["Dessas, só pela palavra “alvo”", resumo.soAlvo], ["Só redação", resumo.redacao], ["Só imagem", resumo.soImagem], ["Iguais", resumo.iguais],
    ["Novas", resumo.novas], ["Renomeadas", resumo.renomeadas], ["Imagens novas, no total", resumo.imagem], ["Ignoradas", resumo.ignoradas], ["Sumiram do Canva", resumo.sumiram],
  ];
  const todosAvisos = [
    ...avisos,
    ...cartas.flatMap((c) => c.avisos.map((a) => `${c.banco?.name ?? c.canva.nome ?? "Sem nome"} (página ${c.pagina}): ${a}`)),
  ];
  const nomes = (s) => cartas.filter((c) => c.situacao === s).map((c) => c.banco?.name ?? c.canva.nome);
  const lista = (titulo, itens) => (itens.length ? `<section><h2>${titulo} <small>${itens.length}</small></h2><p>${itens.map(esc).join(", ")}</p></section>` : "");
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Cartas: Canva e site</title>
<style>
:root{color-scheme:light;--tinta:#1c1b22;--fraca:#625f6c;--linha:#d9d6cf;--papel:#f6f4ee;--saiu:#a3231b;--entrou:#0b6637}
*{box-sizing:border-box}body{margin:0;background:var(--papel);color:var(--tinta);font:16px/1.5 system-ui,"Segoe UI",sans-serif}
header,main{max-width:1080px;margin:0 auto;padding:24px 20px}main{padding-top:0;padding-bottom:110px}h1{margin:0 0 4px;font-size:28px}h2{margin:40px 0 4px;font-size:21px}small{color:var(--fraca);font-weight:400}p{margin:6px 0}
.resumo{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:1px;background:var(--linha);border:1px solid var(--linha);margin-top:20px}.resumo div{background:#fff;padding:12px 14px}.resumo b{display:block;font-size:26px;line-height:1.1;font-variant-numeric:tabular-nums}
.avisos{background:#fff7dc;border:1px solid #e2cd84;padding:12px 18px;margin-top:20px}.avisos ul{margin:6px 0;padding-left:20px}
.carta{background:#fff;border:1px solid var(--linha);padding:16px;margin-top:14px}.escolha{display:flex;gap:10px;align-items:baseline;cursor:pointer;font-size:18px}.escolha input{width:18px;height:18px;flex:none;transform:translateY(3px)}
.etiquetas{margin:4px 0 0 28px;display:flex;flex-wrap:wrap;gap:6px}.etiquetas span{font-size:13px;border:1px solid var(--linha);padding:1px 8px}
.corpo{display:flex;gap:20px;margin-top:12px;flex-wrap:wrap}.imagens{display:flex;gap:10px}figure{margin:0;width:180px}img{width:100%;display:block}figcaption{font-size:13px;color:var(--fraca)}.texto{flex:1 1 340px;min-width:0}
dl{margin:0 0 10px}dl div{display:flex;gap:10px}dt{width:95px;color:var(--fraca)}dd{margin:0}del{color:var(--saiu);text-decoration:line-through}ins{color:var(--entrou);text-decoration:none;font-weight:600;background:#dff3e6}.aviso{border-left:3px solid #d1a516;padding-left:10px;font-size:15px}
.barra{position:fixed;inset:auto 0 0;background:var(--tinta);color:#fff;padding:12px 20px;display:flex;gap:16px;align-items:center;justify-content:center;flex-wrap:wrap}button{font:inherit;padding:8px 18px;border:0;background:#fff;color:var(--tinta);cursor:pointer;font-weight:600}button:focus-visible,input:focus-visible{outline:3px solid #6aa8ff;outline-offset:2px}
@media(max-width:480px){figure{width:calc(50vw - 42px)}}
</style></head><body>
<header><h1>Cartas: Canva e site</h1><p>${esc(origem)}</p><p>Nada foi alterado no site. Desmarque o que não quiser levar e salve a seleção.</p>
<div class="resumo">${cartoes.map(([t, n]) => `<div><b>${n}</b>${t}</div>`).join("")}</div>
${todosAvisos.length ? `<div class="avisos"><strong>Avisos</strong><ul>${todosAvisos.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>` : ""}</header>
<main>${SECOES.map(([s, titulo, texto, filtro = () => true]) => {
    const l = cartas.filter((c) => c.situacao === s && filtro(c));
    return l.length ? `<section><h2>${titulo} <small>${l.length}</small></h2><p>${texto}</p>${l.map(htmlCarta).join("\n")}</section>` : "";
  }).join("\n")}
${lista("Iguais", nomes("igual"))}${lista("Ignoradas", nomes("ignorada"))}${lista("Sumiram do Canva", sumiram.map((c) => `${c.name} (${c.id})${c.hidden ? ", oculta" : ""}`))}</main>
<div class="barra"><span id="conta" role="status"></span><button type="button" id="salvar">Salvar seleção</button></div>
<script>
const caixas=[...document.querySelectorAll("input[data-pagina]")],conta=document.getElementById("conta");
const contar=()=>{conta.textContent=caixas.filter(c=>c.checked).length+" de "+caixas.length+" cartas marcadas"};
caixas.forEach(c=>c.addEventListener("change",contar));contar();
document.getElementById("salvar").addEventListener("click",async()=>{
  const paginas=caixas.filter(c=>c.checked).map(c=>Number(c.dataset.pagina));
  try{const r=await fetch("/aprovadas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({paginas})});if(!r.ok)throw 0;
    conta.textContent=paginas.length+" cartas salvas em canva-export/aprovadas.json"}
  catch{conta.textContent="Não consegui salvar. Abra o relatório pelo conferir-cartas.bat e deixe a janela dele aberta."}
});
</script></body></html>`;
}
