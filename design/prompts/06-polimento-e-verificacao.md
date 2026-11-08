# Etapa 6 — Polimento e verificação

1. Procurar resquícios do visual antigo (`Bangers`, `Oswald`, `--yellow`, `--red`, `--blue`, `box-shadow` com offset duro fora do painel do Alter Ego) e substituir pelos tokens.
2. Revisar `@media (prefers-reduced-motion: reduce)`: nenhuma animação nova deve rodar.
3. Testar larguras 360, 768 e 1280px: sem rolagem horizontal, textos sem sobreposição, alvos de toque ≥ 40px.
4. Conferir contraste: texto `--ink` sobre cada `--c-*` e `--spark`; texto `--cream` sobre `--ink`.
5. Rodar `npm test` e `npm run build`; corrigir o que quebrar sem mexer em lógica.
6. Listar, ao final, os arquivos alterados e qualquer ponto em que o protótipo e o app divergem.

Páginas ainda fora desta fase (só herdam tokens): Comunidade, Torneios, Ranking, Fórum, Perfil, Admin.
