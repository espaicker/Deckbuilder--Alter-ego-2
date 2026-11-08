# Redesenho visual — Forja de Alter Egos ("Papel & Tinta")

## Contexto do projeto
- App React 18 + Vite + react-router. Estilos em `src/App.css` (prefixo de classes `ab-`). Componentes em `src/App.jsx` e `src/components/`.
- Dados das cartas: `src/data/modelo_cartas.json` via `src/hooks/useCardData.jsx`. Regras do jogo: `src/lib/deckRules.js`. API: `server/`.
- Cartas em `public/assets/cards/<ID>.jpg`; usar o componente `CardArt` existente.

## Regra de ouro
Esta tarefa é **somente visual**. Não alterar lógica, hooks, `src/lib/*` existentes, `server/`, `test/` nem a assinatura de props/handlers. Se precisar de algo novo, criar arquivo novo. `npm test` e `npm run build` devem continuar passando a cada etapa.

## Fonte da verdade visual
`referencia/prototipo-v2.html` (HTML único, abrir no navegador). Copiar estrutura, CSS e animações dele, mas **trocar os dados fixos do protótipo por dados reais** do app. O protótipo não tem lógica de login, busca, sideboard, comunidade etc.: essas partes do app permanecem como estão, só recebem os tokens novos.

## Direção de design
- Estética: papel creme e tinta preta (inspirada em capas de quadrinhos), tipografia gigante ultra-condensada, papel rasgado **apenas** em transições entre seções (Início, escolha de Alter Ego, rodapé). Nunca dentro da área de trabalho do deck.
- Fontes: Big Shoulders Display (800/900, caixa alta) para títulos e números; Schibsted Grotesk (400/600) para texto. Remover Bangers e Oswald. Verificar com grep se `JetBrains Mono` ainda é usada antes de remover.
- Cor: tokens em `design-tokens.css`. Há **um laranja de ação** (`--spark`) para o site e **o acento muda conforme o Alter Ego escolhido**: `--ac` = cor 1 do Alter Ego, `--ac2` = cor 2, mapeadas de `colors[0]` e `colors[1]` (Vermelho, Verde, Azul, Amarelo, Roxo → `--c-*`). Funciona para qualquer Alter Ego novo sem tabela por personagem. Texto sobre qualquer acento é sempre `--ink`.
- Deck builder e Resumo: sóbrios. Fundo `--surface`, painéis `--panel`, linhas finas `--hair`, raio 4–6px, sem sombras duras, sem inclinação, sem papel rasgado.

## Movimento
Animações aprovadas (todas do protótipo): cartas entrando em leque no Início (uma vez, ao carregar), inclinação 3D com brilho que segue o ponteiro (somente `(hover:hover) and (pointer:fine)`), destaque do Alter Ego escolhido (sobe, cresce, brilho na cor dele; os outros se afastam, escurecem e continuam visíveis), giro da carta ao trocar de Alter Ego, barras e números de atributos enchendo, entrada escalonada das cartas do pool, destaque da linha alterada na lista do deck. Respeitar `prefers-reduced-motion: reduce` desligando tudo isso. Sem bibliotecas de animação: CSS e React puro.

## Acessibilidade
Botões reais (`<button>`), `aria-pressed` em seleções, foco visível, alvos de toque de pelo menos 40px, layout funcional até 360px de largura.

## Não fazer
Não adicionar dependências. Não renomear rotas. Não mexer em Comunidade, Torneios, Ranking, Fórum, Admin além dos tokens globais (fases futuras).
