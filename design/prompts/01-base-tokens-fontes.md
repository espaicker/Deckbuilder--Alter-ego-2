# Etapa 1 — Base: fontes, tokens e acento por Alter Ego

Leia `.kiro/steering/design-alter-ego.md`, `design-tokens.css` e `referencia/prototipo-v2.html`.

Tarefas:
1. Em `index.html`, trocar o link de fontes por Big Shoulders Display (800, 900) e Schibsted Grotesk (400, 600). Manter JetBrains Mono só se ainda for usada.
2. Em `src/App.css`, substituir o bloco `:root` e o `.ab-app` pelos tokens de `design-tokens.css`. Mapear as variáveis antigas (`--yellow`, `--red`, `--blue`, `--bg-color`, etc.) para os novos valores em vez de apagá-las de uma vez, para o app não quebrar entre etapas. Trocar `font-family` de Oswald/Bangers por `var(--body)` e `var(--display)`.
3. Criar o arquivo novo `src/lib/colorAccent.js` com `accentFor(alterEgo)` que devolve `{ ac, ac2 }` a partir de `alterEgo.colors[0]` e `[1]` (mapa Vermelho/Verde/Azul/Amarelo/Roxo para `var(--c-*)`; se faltar cor 2, repetir a 1; se não houver Alter Ego, usar Azul/Vermelho).
4. No `App.jsx`, aplicar `style={{'--ac':..., '--ac2':...}}` no elemento raiz `.ab-app` quando o Alter Ego escolhido mudar, com `transition` de cor suave onde `--ac` for usado.
5. Atualizar `ColorMeterFill` e qualquer lugar que pinte as cores do jogo para usar os novos `--c-*`, mais vivos.

Critérios de aceite: app abre sem erros; `npm test` e `npm run build` passam; fontes novas carregam; ao escolher outro Alter Ego a variável `--ac` muda no DevTools.
