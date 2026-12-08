# Etapa 4 — Aba "1 · Alter Ego" (seletor com painel)

Em `src/App.jsx` (bloco `tab === "alterego"`, classes `.ab-ae-*`), trocar a grade atual pelo layout da seção `.pick` do protótipo, usando os dados reais.

- Esquerda: nomes gigantes dos Alter Egos como botões (`aria-pressed`), com marcador que cresce no ativo.
- Direita: painel na cor `--ac` com a carta grande (inclinação 3D + brilho; giro ao trocar), barras e números de Vida/Ataque/Defesa que enchem e contam (escalas: vida/40, ataque/6, defesa/3, ajustar se algum Alter Ego novo passar disso), as duas cores do Alter Ego com bolinhas e o **texto do efeito** (como a tela atual, com o "expandir" existente; o protótipo omitiu isso, mas é essencial para jogar).
- Botão "Escolher e montar deck" usa o handler que já define o Alter Ego e vai para a subaba `deck`.
- Papel rasgado na entrada da seção. Mobile: nomes viram uma linha que quebra, painel abaixo em coluna.

Critérios de aceite: o Alter Ego escolhido persiste como hoje (mesmo estado/localStorage); `deckRules` intocado; `npm test` passa.
