# Etapa 2 — Cabeçalho (HUD), abas e subabas

Reestilizar `.ab-hud`, `.ab-logo*`, `.ab-hud-alterego`, `.ab-meter*`, `.ab-tabs`, `.ab-tab`, `.ab-subtabs`, `.ab-subtab` em `src/App.css` e a marcação correspondente em `src/App.jsx` (linhas ~800–900), seguindo o cabeçalho do protótipo.

- Fundo `--ink` com a textura de papel amassado do protótipo (classe `.ink`), logo em Big Shoulders Display 900 caixa alta.
- Abas (`Início`, `Construção de Deck`, `Comunidade`, `Admin`): texto, sem caixas pesadas; aba ativa com sublinhado na cor `--spark`. Subabas (`1 · Alter Ego`, `2 · Deck e Sideboard`, `3 · Resumo`) mais discretas, com a ativa na cor `--ac`.
- Manter os medidores DECK e SIDE, o chip do Alter Ego atual e o login/perfil funcionando como hoje; só mudar o visual (linhas finas, sem sombra dura).
- No mobile (≤760px), abas rolam na horizontal sem quebrar linha.

Critérios de aceite: nenhuma função mudou; navegação entre abas igual à anterior; `npm test` passa.
