# Forja de Alter Egos — Deck Builder

Deck builder web para o card game. Front-end em React + Vite, com um
backend leve (Express + SQLite via `sql.js`, sem compilação nativa) para
contas de jogador, comunidade de decks publicados e painel admin. Os
decks montados individualmente continuam funcionando 100% offline, salvos
no `localStorage` do navegador — o backend só entra em cena se você
quiser publicar um deck na comunidade ou acessar o painel admin.

Pra publicar o site de verdade (não só rodar na sua máquina), veja o
[guia de publicação](./DEPLOY.md).

## Rodando localmente

Pré-requisito: [Node.js](https://nodejs.org/) 18 ou mais recente.

```bash
npm install
npm run dev:server   # backend, em outro terminal — http://localhost:3001
npm run dev          # front-end — http://localhost:5173
```

(ou `npm run dev:all` pra subir os dois de uma vez). Qualquer alteração
no código recarrega a página automaticamente. Sem o backend rodando, o
deck builder individual funciona normalmente — só a aba "Comunidade" e o
login ficam indisponíveis.

## Painel admin e segurança

- **Decks publicados são validados no servidor** (`server/routes/decks.js`),
  usando as mesmas regras do front-end (`src/lib/deckRules.js`): cartas
  precisam existir de verdade, respeitar o máximo de 4 cópias, usar só
  cores do Alter Ego escolhido, e ter exatamente 50 cartas no deck e 10 no
  monte de Drops. Isso vale mesmo se alguém chamar a API diretamente,
  sem passar pela interface — protege a comunidade e as estatísticas do
  admin contra dados incompletos ou adulterados.
- **Limite de tentativas de login** (rate limiting): 10 tentativas a cada
  15 min por IP no login de jogador, 10 registros por hora, e 5 tentativas
  a cada 15 min no login de admin (o alvo mais sensível). Passado o
  limite, a API responde `429` até a janela de tempo passar.

O painel admin (aba "Admin", visível só depois de logar como admin) usa
credenciais que **nunca ficam expostas em texto puro no código**:

- Na primeira vez que o backend roda (`npm run dev:server`), ele gera uma
  senha aleatória, mostra ela **uma única vez** no terminal, e salva só o
  hash em `server/.admin-credentials.json` (arquivo local, fora do Git).
  Guarde essa senha assim que aparecer — não tem como recuperá-la depois.
- Pra usar uma senha própria (ex: ao publicar o site de verdade), defina
  as variáveis de ambiente `ADMIN_USERNAME` e `ADMIN_PASSWORD` antes de
  rodar o servidor — elas sempre têm prioridade sobre o arquivo gerado.
- Esqueceu a senha gerada? Apague `server/.admin-credentials.json` e
  reinicie o servidor — uma nova será gerada.
- O segredo usado para assinar os logins (JWT) segue a mesma lógica: por
  padrão é gerado automaticamente em `server/.jwt-secret`, ou você pode
  fixar via `JWT_SECRET` no ambiente.

**Ao publicar o site de verdade**, configure `ADMIN_PASSWORD` e
`JWT_SECRET` como variáveis de ambiente no painel do seu serviço de
hospedagem (Render, Railway, etc.) em vez de depender dos arquivos
gerados localmente.

## Testes

As regras de deck (`src/lib/deckRules.js`) são cobertas por testes
automatizados:

```bash
npm test
```

## Build para publicar

```bash
npm run build
```

Gera a pasta `dist/` com os arquivos estáticos prontos. Essa pasta pode ser
publicada em qualquer serviço de hospedagem estática — não precisa de
servidor próprio (Vercel, Netlify ou GitHub Pages, por exemplo).

## Estrutura do projeto

```
├── public/
│   └── assets/cards/         ← imagens das cartas (nome = {id}.jpg)
├── src/
│   ├── data/
│   │   └── modelo_cartas.json  ← banco de dados das cartas
│   ├── lib/
│   │   └── deckRules.js        ← regras de deck (puro, testável)
│   ├── App.jsx                 ← interface do deck builder
│   ├── App.css                  ← estilos
│   └── main.jsx                  ← ponto de entrada do React
├── test/
│   └── deckRules.test.mjs      ← testes das regras de deck
├── index.html
├── package.json
└── vite.config.js
```

## Funcionalidades

- **Buscar Cartas** — catálogo com todas as cartas do jogo, filtrável por
  cor/tipo/subtipo e busca por nome, disponível mesmo antes de escolher um
  Alter Ego. Útil pra conferir o texto e a arte de qualquer carta.
- **Escolha de Alter Ego** — define as cores permitidas no deck. Clique no
  texto de efeito expande/retrai a descrição completa.
- **Montagem do deck e do monte de Drops** — respeitando cor, cópias
  máximas e tamanho fixo (ver regras abaixo).
- **Distribuição de cores** — o HUD mostra uma barra segmentada com a
  proporção de cada cor no deck e nos Drops (passe o mouse pra ver o
  percentual exato); a aba Resumo traz a mesma informação com os números
  explícitos.
- **Estatísticas do deck** (aba Resumo, aparece assim que houver cartas no
  deck) — quatro gráficos leves em SVG/CSS puro (sem biblioteca externa):
  - **Cores do deck**: gráfico de rosca com a proporção de cada cor.
  - **Curva de custo**: barras mostrando quantas cartas existem em cada
    valor de custo — ajuda a ver se o deck está bem balanceado ou "pesado"
    demais em cartas caras.
  - **Composição por tipo**: barra segmentada por subtipo dentro de cada
    tipo (Ação/Reação/Tática).
  - **Combate**: média de Ataque e Defesa das cartas do deck, ponderada
    pela quantidade de cada carta.
- **Visualização de carta cheia** — botão "Ver carta" (ou clique na
  miniatura) abre um modal com a arte grande e o efeito completo.
- **Decks salvos** — ficam no `localStorage` do navegador (não
  sincronizam entre dispositivos).
- **Gerar PDF de proxies** — na aba Resumo, monta uma folha A4 (3 cartas
  por linha, 63×88mm) com o Alter Ego, os Drops e todas as cartas do deck
  nas quantidades corretas, abrindo a caixa de impressão do navegador
  (escolha "Salvar como PDF").

## Adicionando novas cartas

1. Edite `src/data/modelo_cartas.json` seguindo o padrão já existente.
2. Salve a arte da carta como `public/assets/cards/{id}.jpg` (JPEG,
   qualidade ~80-85%, lado maior por volta de 900px).
3. Não precisa reiniciar nada: o Vite recarrega sozinho em desenvolvimento.

Se uma carta ainda não tiver arte pronta, o app não quebra — mostra um
retângulo de cor sólida no lugar até você adicionar o arquivo.

### Cartas editadas pelo painel admin (`DATA_DIR`)

O servidor guarda as cartas editáveis em `DATA_DIR/cards/modelo_cartas.json`
(sem `DATA_DIR`, em desenvolvimento: `server/cards/modelo_cartas.json`) e as
imagens/avatares enviados em `DATA_DIR/assets/`. Na primeira execução essas
cópias são semeadas a partir de `src/data/modelo_cartas.json` e de
`public/assets/` — depois disso, o JSON de `src/data/` é só o ponto de
partida e o fallback do frontend (que busca as cartas atuais em
`GET /api/cards`).

- Para voltar ao JSON do repositório no dev, apague `server/cards/modelo_cartas.json`
  e reinicie o servidor (ele é semeado de novo).
- Para levar ao repositório as cartas que você editou no admin local, copie
  `server/cards/modelo_cartas.json` de volta para `src/data/modelo_cartas.json`.

### Cartas de Drop

As 5 cartas de Drop (uma por cor) usam os ids `"82"` a `"86"` em
`modelo_cartas.json` e suas imagens em `public/assets/cards/82.jpg` a
`86.jpg`. O mapeamento cor → id de imagem usado na geração do PDF fica na
constante `DROP_IMAGE_ID` dentro de `printProxyPdf`, em `src/App.jsx`.

## Regras de deck configuráveis

As regras de montagem ficam centralizadas em `src/lib/deckRules.js`:

```js
export const DECK_RULES = Object.freeze({
  mainDeckSize: 50,  // tamanho fixo do deck principal
  dropPileSize: 10,  // tamanho fixo do monte de Drops
  maxCopies: 4,       // cópias máximas por carta
});
```

Mudar esses valores atualiza automaticamente a validação, os medidores do
HUD e a geração de PDF — é a única fonte de verdade dessas regras.

## Links compartilháveis e metagame

Cada tela da Comunidade tem um endereço próprio, que pode ser copiado pelo
botão "Compartilhar link":

| Endereço | Tela |
| --- | --- |
| `/comunidade/decks/<id>` | Deck publicado |
| `/comunidade/torneios/<id>` | Torneio |
| `/comunidade/jogadores/<usuário>` | Perfil público |
| `/comunidade/meta` | Metagame |

Ao colar um desses links no WhatsApp ou Discord, a prévia mostra o título e a
descrição da página: o servidor injeta as tags Open Graph no `index.html`
(`server/lib/ogTags.js`). A imagem da prévia exige URL absoluta, então em
produção defina `SITE_URL` (ou deixe o Render preencher `RENDER_EXTERNAL_URL`).

A aba **Meta** usa `GET /api/meta` (público, cache de 1 minuto): participação
de cada Alter Ego nos decks publicados, taxa de vitória nos torneios
finalizados (`?oficial=1` considera só os oficiais) e a lista típica de cada
arquétipo (cartas presentes em pelo menos metade dos decks).

## Página de cada carta

Cada carta tem uma página pública em `/catalogo/<id>`, com os decks que a usam
e as estatísticas de uso (`GET /api/cards/<id>/stats`, sem dados privados de
jogadores). Os nomes de cartas no catálogo, no Meta e nos decks são links
para ela. O JSON de cartas não tem coleção, raridade nem artista, então a
página não mostra esses campos.

## Edição de decks e histórico de versões

O dono de um deck publicado pode editá-lo pelo botão "Editar deck" (ou por
`PUT /api/decks/:id`). Regras:

- Só o dono edita (outros usuários recebem 403, visitantes 401, a conta de
  administrador não edita decks).
- O Alter Ego é fixo e o `id` do deck não muda; o monte de Drops continua
  sendo o padrão do Alter Ego (o `drop_pile` enviado é ignorado).
- A validação é a mesma da publicação; a nota da alteração (opcional) tem até
  200 caracteres. Salvar sem mudar nada responde 409.
- Cada edição grava uma versão. A versão 1 é criada implicitamente na primeira
  edição, com o conteúdo anterior; decks nunca editados mostram uma versão 1
  virtual.

Endpoints públicos de leitura: `GET /api/decks/:id/versions`,
`GET /api/decks/:id/versions/:n` e `GET /api/decks/:id/diff?from=&to=`. A
interface mostra o histórico no detalhe do deck, com comparação entre versões
(`+ Adicionada`, `− Removida`, `↔ antes → depois`, sem depender só de cor).

### Regra de torneios

Um deck inscrito em torneio que ainda não terminou não pode ser editado (409)
até o torneio ser finalizado ou cancelado. Limitação: não existe snapshot do
deck por inscrição. Estatísticas, ranking e perfil leem o conteúdo ATUAL do
deck, então editar um deck depois que o torneio terminou muda a forma como os
resultados passados são atribuídos a ele.

## Como enviar mudanças para o GitHub (passo a passo fácil)

Duas pastas guardam o seu trabalho de forma diferente: o admin local grava as
cartas em `server/cards/` e `server/assets/cards/`, que o Git **ignora**. Por
isso, editar uma carta no admin não basta para ela subir.

1. **Editou cartas no admin local?** Dê dois cliques em
   `sincronizar-cartas.bat`. Ele copia cartas novas, textos alterados e artes
   novas para `src/data/` e `public/assets/cards/`, e mostra o que mudou.
   (Cartas que você deixou ocultas no admin local não são copiadas.)
2. **Dê dois cliques em `subir.bat`.** Ele mostra o que mudou, salva em um
   commit (você escreve uma frase), junta com o que já está no GitHub e envia.
   Se o GitHub tiver mudanças que você não tem (por exemplo, um PR aceito pelo
   site), ele as junta sozinho antes de enviar, sem apagar nada.

Se o `subir.bat` avisar de conflito, nada é enviado e nada se perde; rode
`git rebase --abort` e peça ajuda com uma foto da tela.

Opções do primeiro passo (rodando `node tools/sincronizarCartas.js`):
`--simular` (só mostra), `--com-ocultas` (leva o estado oculto) e
`--incluir-remocoes` (apaga do projeto as cartas removidas no admin local).

## Cartas ocultas (só o admin vê)

No painel admin, aba Cartas, o botão **Ocultar** tira uma carta da vista dos
usuários sem excluí-la. Ela continua guardada no JSON de cartas (com
`"hidden": true`) e só o administrador logado a enxerga, marcada como
**Oculta**. O botão vira **Mostrar** para reverter. Também dá para ocultar ao
criar ou editar a carta (caixa "Ocultar dos usuários") e filtrar a lista por
"Só ocultas".

Para quem não é admin, uma carta oculta:

- some de `GET /api/cards` (catálogo e deck builder);
- responde 404 em `/api/cards/<id>/stats` e na página `/catalogo/<id>`, e cai
  na prévia padrão ao colar o link (sem nome nem imagem);
- não pode entrar em decks novos nem editados (o servidor a trata como
  inexistente); decks já publicados com ela continuam no ar, sem mostrá-la;
- não aparece no metagame público (um Alter Ego oculto sai dos arquétipos);
- não vai dentro do JavaScript do site: o build (`tools/stripHiddenCards.js`)
  e o fallback do frontend descartam as cartas ocultas do JSON embutido.

Limite conhecido: a **imagem** da carta (`/assets/cards/<id>.jpg`) continua
acessível por quem souber o endereço exato, porque imagens são servidas sem
login. Para cartas ainda secretas, só envie a imagem quando for liberá-la.

## Impressão de deck como proxy (PDF)

O botão "Gerar PDF de proxies" (aba Resumo) abre uma janela com a folha de
impressão e dispara a caixa de impressão do navegador automaticamente
assim que as imagens carregam — escolha "Salvar como PDF" como destino.

O que vem na folha:

- **Página de conferência** (primeira página): lista com o nome do Alter
  Ego, todas as cartas do deck e a quantidade de cada Drop, pra você bater
  o olho antes de recortar e confirmar que saiu tudo certo.
- **Páginas de cartas**: 9 cartas por página (3×3), cada uma com **marcas
  de corte nos 4 cantos** (o mesmo padrão usado por sites de proxy) —
  facilita muito cortar reto sem precisar medir com régua.
- **Rodapé** em toda página com o nome do Alter Ego, a data e a numeração
  de página, útil quando você imprime vários decks e quer organizar depois.

As medidas são calibradas para encaixar exatamente numa A4 com 6mm de
margem: cartas em 63×88mm (tamanho físico real, padrão MTG/Pokémon) com
4.5mm de espaço entre elas — a matemática fecha certinho (198mm de largura
de conteúdo em 198mm úteis), então não há corte cortado ou desalinhamento
por acúmulo de erro de arredondamento.
