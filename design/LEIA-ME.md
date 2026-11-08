# Pacote Kiro — redesenho "Papel & Tinta" da Forja de Alter Egos

## 1. Criar a cópia local (sem tocar no repositório original)
```bash
git clone https://github.com/espaicker/Deckbuilder--Alter-ego-2.git alter-ego-redesign
cd alter-ego-redesign
git checkout -b redesign/papel-e-tinta
npm install
```
Rodar o app (no Windows, em dois terminais):
```bash
npm run dev:server     # terminal 1: API
npm run dev            # terminal 2: front (Vite)
```
Enquanto você só clonar e não der `git push`, nada muda no repositório original.

## 2. Preparar o Kiro
1. Abra a pasta `alter-ego-redesign` no Kiro.
2. Copie este pacote para dentro dela:
   - `steering/design-alter-ego.md` para `.kiro/steering/design-alter-ego.md`
   - `design-tokens.css` e a pasta `referencia/` para a raiz do projeto (ou uma pasta `design/`)
   - a pasta `prompts/` pode ficar na raiz também
3. Se o seu Kiro tiver "steering", o arquivo acima será lido em todas as conversas; se não, cole o conteúdo no início de cada etapa.

## 3. Executar por etapas (uma por vez, testando no navegador)
Cole o conteúdo de cada arquivo de `prompts/` na ordem 01 → 06. Depois de cada etapa: abra o app, confira, rode `npm test`, e só então siga. Se algo ficar ruim, faça `git restore .` (ou `git stash`) e peça ajuste na mesma etapa. Faça um commit por etapa: `git add -A && git commit -m "etapa 03: início"`.

## 4. Comparar com o protótipo
Abra `referencia/prototipo-v2.html` no navegador ao lado do app. As imagens do protótipo apontam para `/assets/cards/...`, então ele mostra as cartas se for aberto servido pelo Vite (ex.: copiar para `public/` e abrir `http://localhost:5173/prototipo-v2.html`); sem isso, as imagens ficam quebradas, mas o layout aparece. O protótipo com imagens está no link publicado do Claude.

## 5. Publicar quando aprovar
Crie o repositório novo vazio no GitHub e:
```bash
git remote set-url origin https://github.com/SEU-USUARIO/NOVO-REPO.git
git push -u origin redesign/papel-e-tinta
```
