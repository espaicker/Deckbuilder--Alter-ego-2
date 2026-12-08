# Etapa 3 — Página Início (hero com leque de cartas)

Em `src/App.jsx` (bloco `tab === "inicio"`, `.ab-homepage*`), refazer o visual seguindo a seção `.hero` do protótipo, **mantendo a busca de cartas e o link de busca avançada** que já existem.

- Título gigante "Forje seu Alter Ego" à esquerda, texto curto, busca existente e botão principal "Montar deck" (leva a `alterego` como o botão atual).
- À direita, leque com os 5 Alter Egos reais (ler do JSON: `type === "Alter Ego"`; não fixar IDs). Cada carta usa `CardArt` dentro de um wrapper `.tilt`. Clicar numa carta escolhe aquele Alter Ego (mesmo handler da tela de escolha) e leva à aba `alterego`.
- Animações: entrada em leque (uma vez, escalonada), inclinação 3D com brilho (hover:hover), e o destaque do Alter Ego escolhido: ele sobe e cresce com brilho na cor `--cc` dele; os demais se afastam (`translateX` ±26% da largura da carta), escurecem e continuam visíveis; passar o mouse numa carta escurecida devolve a cor.
- Borda inferior de papel rasgado (`clip-path`) e rodapé com o nome gigante, como no protótipo.

Critérios de aceite: com `prefers-reduced-motion` o leque aparece pronto e sem transições; em 360px o leque cabe sem rolagem horizontal; a busca continua funcionando.
