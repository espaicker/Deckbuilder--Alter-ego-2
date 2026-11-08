# Etapa 5 — "2 · Deck e Sideboard" e "3 · Resumo" (visual sóbrio)

Reestilizar sem mudar comportamento: `.ab-card-grid`, `.ab-card*`, `.ab-card-img-*`, filtros, controles de quantidade, painel do deck/sideboard, resumo.

- Base do protótipo (`.builder`): fundo `--surface`, painéis `--panel`, bordas `1px solid var(--hair)`, cantos 4–6px, chips de filtro arredondados com o ativo preenchido em `--ac` e texto `--ink`, botões +/− em bloco com hover em `--ac`, medidor com barra fina em `--ac`.
- Cartas do pool: entrada escalonada curta (fade + 14px), selo "×N" em `--ac` com pequeno "pop" ao adicionar, borda `--ac` no hover.
- Lista do deck: linha alterada pisca em `--ac` (~0,7s), custo em `--ac`, quantidade em Big Shoulders. Sticky no desktop, estática no mobile.
- Nada de papel rasgado, rotação ou sombra dura aqui. Manter sideboard, limites (50/15/4 cópias), validações, mensagens de erro e exportações como estão.

Critérios de aceite: todas as regras de `deckRules` continuam sendo aplicadas na tela; legibilidade em 360px; `npm test` e `npm run build` passam.
