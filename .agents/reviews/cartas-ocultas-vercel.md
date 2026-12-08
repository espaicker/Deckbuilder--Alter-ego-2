# Cartas ocultas ainda aparecem no Vercel e acesso admin no Vercel

## Resumo

- **Causa:** o estado "oculta" só existe no `server/cards/modelo_cartas.json` do PC do usuário. Esse arquivo está no `.gitignore`, então nunca chega ao GitHub nem ao Vercel. O Vercel publica só o site estático, sem API. O site usa o JSON embutido no build (`src/data/modelo_cartas.json`), que não tem nenhuma carta com `hidden`.
- **Admin no Vercel:** não é possível hoje. O Vercel não executa `server/` (Express + sql.js), e o frontend chama `/api/...` com caminho relativo. Não há `vercel.json`, nem variável de URL da API, nem proxy.
- **Correção recomendada:** hospedar a API no Render (já existe `render.yaml`) e entrar como admin nela. Para o site estático, quem decide a ocultação é o JSON do repositório: o `sincronizar-cartas.bat` deve manter `hidden` por padrão, porque o plugin do Vite já remove essas cartas do bundle público.

## Evidências

### 1. Por que as cartas ocultas continuam aparecendo

- `server/cards/modelo_cartas.json` local tem `hidden: true` em **ACE-0004** e **TAB-0005** (112 cartas no total). Verificado lendo o arquivo.
- `.gitignore` contém `server/cards/`, `server/assets/` e `server/backups/` ("Dados mutáveis em DATA_DIR"). A ocultação feita no admin local fica só nesse arquivo.
- `git show main:src/data/modelo_cartas.json` e `git show redesign/papel-e-tinta:src/data/modelo_cartas.json` têm **0** ocorrências de `"hidden"`. `git log -S'"hidden"'` nesse arquivo não retorna nada, então o campo nunca foi commitado.
- `tools/sincronizarCartas.js`, linhas 29-35 (`planSync`): quando `keepHidden` é falso, ele faz `delete copy.hidden`. A flag `--com-ocultas` (linha ~98) só é usada se passada. O `sincronizar-cartas.bat` roda `node tools\sincronizarCartas.js %*` sem a flag. As linhas 108-110 do script avisam que as cartas ocultas "continuam VISIVEIS no repositorio". Foi esse sync que levou as cartas ao Git, e ele removeu `hidden` de ACE-0004 e TAB-0005.
- Frontend sem API no Vercel:
  - Todas as chamadas usam caminho relativo: `src/lib/cardDataSource.js` (`CARDS_ENDPOINT = "/api/cards"`), `src/components/AdminPanel.jsx:43` (`/api/admin/login`) e `src/hooks/useAuth.js:32`.
  - `grep VITE_|import.meta.env` em `src/` não retorna nada. Não há `vercel.json` nem URL de API configurável.
  - `vite.config.js` só tem proxy `/api` → `localhost:3001` em desenvolvimento (`server.proxy`). Não vale para o build.
  - `fetchCardData` (`cardDataSource.js`) devolve o fallback embutido em qualquer falha, incluindo status diferente de 200 e JSON inválido. No Vercel, `/api/cards` dá 404 ou HTML, e o resultado é `source: "bundled"`.
  - `src/hooks/useCardData.jsx:7` aplica `withoutHidden(BUNDLED_RAW_CARD_DATA)`, e `tools/stripHiddenCards.js` (plugin no `vite.config.js`) também remove cartas ocultas do bundle. Os dois funcionam, mas não têm nada para remover, porque o JSON do repositório não tem `hidden`.
- O código de ocultação em si está correto: `src/lib/cardVisibility.js` (`withoutHidden`, `isHiddenCard`) e as rotas do servidor.

### 2. Admin no Vercel

- As rotas de login e admin ficam em `server/routes/admin.js`: `/api/admin/login` (linhas 29-44) compara o usuário com `getAdminCredentials()`.
- `server/secrets.js` (linhas 41-76) cria a credencial assim:
  1. `ADMIN_USERNAME` (padrão `admin`) e `ADMIN_PASSWORD` do ambiente.
  2. Se não existirem, gera uma senha aleatória no primeiro start, mostra uma única vez no terminal e salva o hash em `DATA_DIR/.admin-credentials.json` (`server/lib/paths.js:28`).
- O servidor é Express com `sql.js`. O banco fica em arquivo (`DATA_DIR/deckbuilder.db`) e as cartas em `DATA_DIR/cards/modelo_cartas.json`. Isso precisa de Node permanente e disco gravável. O Vercel serve só `dist/` estático ou funções serverless de sistema de arquivos efêmero, então esse servidor não roda lá de forma útil.
- A API está preparada para o **Render**. `render.yaml` define `plan: starter`, disco persistente em `/data`, `DATA_DIR=/data`, `JWT_SECRET` gerado e `ADMIN_PASSWORD` pedida no painel (`sync: false`). O `DEPLOY.md` descreve o passo a passo. No plano grátis o disco é efêmero e apaga banco e cartas a cada deploy.
- CORS em produção (`server/middleware/security.js:43-54`): sem `ALLOWED_ORIGINS`, só aceita `SITE_URL` e `RENDER_EXTERNAL_URL`. Um frontend no domínio do Vercel chamando a API do Render seria bloqueado, e como as chamadas são relativas nem chegaria lá.
- Efeito colateral no Render: `server/lib/seedData.js:26` só copia `src/data/modelo_cartas.json` para `/data/cards/` se o arquivo ainda não existir. Depois do primeiro start, os commits de cartas novas (como a TAS-0010) **não atualizam** as cartas da API no Render. O admin precisa editar lá, ou o arquivo em `/data` precisa ser substituído.
- O `README.md:80` diz que o `dist/` pode ir para hospedagem estática (Vercel, Netlify). Isso vale para o deck builder offline, que usa localStorage. Admin, comunidade e login não funcionam nesse modo.

## Conclusões e correção recomendada

Duas fontes de verdade existem hoje:

- **API (Render ou local):** `DATA_DIR/cards/modelo_cartas.json`, onde o admin oculta cartas.
- **Bundle estático (Vercel):** `src/data/modelo_cartas.json`, versionado no Git.

Ocultar no admin não altera o segundo. Opções:

**(a) Manter `hidden` no sync por padrão (menor mudança).**
- Em `tools/sincronizarCartas.js`, inverter o padrão: manter `hidden` e remover só com uma flag nova (ex. `--sem-ocultas`). Ajustar as linhas 28-35, ~98 e 108-110, e os testes de `planSync` em `test/`.
- Com isso, ACE-0004 e TAB-0005 vão ao Git com `hidden: true`, o plugin `stripHiddenCards` as remove do bundle e `withoutHidden` as filtra no fallback.
- Trade-off: o JSON versionado passa a revelar quais cartas estão ocultas (o texto e a arte delas ficam no repositório, mas não no JavaScript baixado). As imagens em `public/assets/cards/<ID>.jpg` continuam acessíveis por URL direta. Se a arte for segredo, não copiar a imagem da carta oculta para `public/`. O sync não faz essa verificação hoje.
- Não exige dependência nova. `npm test` e `npm run build` devem continuar passando, desde que os testes do sync sejam atualizados.
- Esse caminho é o único que esconde as cartas no Vercel sem API.

**(b) Hospedar a API e o front juntos no Render (modelo previsto no `DEPLOY.md`).**
- O Express serve `dist/` (`server/index.js:101`) e a API na mesma origem, então não há CORS. O admin oculta cartas em `/admin` e `GET /api/cards` filtra por token.
- Trade-off: custo do plano Starter e disco. O Vercel deixa de ser necessário.

**(c) Vercel só para o front, com API no Render.** Exigiria uma URL de API configurável no frontend (hoje não existe, ~10 pontos de `fetch` relativo) ou rewrites no `vercel.json` de `/api/*` para o Render, mais `ALLOWED_ORIGINS`. É mais trabalho e não faz parte do escopo "só visual" nem do mínimo. Não recomendado agora.

Recomendação: **(a) agora** para as cartas ocultas sumirem no Vercel, e **(b)** se o usuário quiser admin em produção.

## Passos para o usuário

1. **Esconder já no Vercel:** rodar `node tools/sincronizarCartas.js --com-ocultas` (ou `sincronizar-cartas.bat --com-ocultas`). Depois enviar com o `subir.bat`, fazer o merge do PR no GitHub e esperar o build do Vercel. ACE-0004 e TAB-0005 saem do site público. Depois da correção (a), isso passa a ser o padrão.
2. **Testar o admin localmente (sem risco):**
   - `npm run dev:server` sobe a API em `:3001`. Na primeira execução ele mostra a senha admin no terminal e a salva em `server/.admin-credentials.json`. Dá para fixar com `.env` (`ADMIN_USERNAME`, `ADMIN_PASSWORD`).
   - Em outro terminal, `npm run dev` abre o Vite com proxy de `/api` para `localhost:3001`. Entrar em `/admin`, ocultar uma carta e conferir no site que ela some para usuários sem login.
   - Alternativa: `npm run build` e `npm start`, que serve tudo na porta 3001.
3. **Admin online:** usar o Render conforme `DEPLOY.md` (Blueprint com `render.yaml`, definir `ADMIN_PASSWORD`, plano Starter com disco). Entrar em `https://<servico>.onrender.com/admin`. Lembrar que, depois do primeiro start, as cartas do repositório não substituem as de `/data/cards/`.
4. O Vercel, sozinho, não tem admin. É esperado que `/admin` lá não consiga logar.

## Limitações

- Não consegui ver o painel do Vercel, então não sei se há rewrites ou variáveis configuradas fora do repositório. Dentro do repo não há nenhuma.
- Não testei o comportamento real da URL pública do Vercel. A conclusão vem do código e do histórico do Git.
