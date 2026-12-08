/**
 * Copia as edicoes de cartas feitas no admin LOCAL para os arquivos que o Git
 * versiona.
 *
 * O admin grava em server/cards/modelo_cartas.json e server/assets/cards/
 * (pastas ignoradas pelo Git de proposito). Para essas mudancas irem ao
 * GitHub, elas precisam estar em src/data/modelo_cartas.json e
 * public/assets/cards/. Este script faz essa copia.
 *
 * Uso:  node tools/sincronizarCartas.js [--simular] [--com-ocultas] [--incluir-remocoes]
 *   --simular            so mostra o que mudaria, sem copiar nada
 *   --com-ocultas        mantem o estado "oculta" das cartas (padrao: nao copia)
 *   --incluir-remocoes   apaga do repositorio as cartas que o admin local removeu
 */
import { existsSync, readFileSync, writeFileSync, readdirSync, copyFileSync, mkdirSync } from "fs";
import { createHash } from "crypto";
import { join, resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { resolvePaths } from "../server/lib/paths.js";

/**
 * Compara as cartas do admin local (`edited`) com as do repositorio (`repo`).
 * Funcao pura: nao le nem grava arquivos.
 */
export function planSync({ edited, repo, keepHidden = false, applyRemovals = false }) {
  const repoById = new Map(repo.cards.map((c) => [c.id, c]));
  const editedIds = new Set(edited.cards.map((c) => c.id));

  const hiddenStripped = [];
  const cards = edited.cards.map((c) => {
    const copy = { ...c };
    if (!keepHidden && copy.hidden !== undefined) {
      hiddenStripped.push(copy.id);
      delete copy.hidden;
    }
    return copy;
  });

  // Cartas que existem so no repositorio: por padrao ficam (nao apaga nada sem pedir).
  const onlyRepo = repo.cards.filter((c) => !editedIds.has(c.id));
  if (!applyRemovals) cards.push(...onlyRepo);

  const added = cards.filter((c) => !repoById.has(c.id)).map((c) => c.id);
  const changed = cards
    .filter((c) => repoById.has(c.id) && JSON.stringify(repoById.get(c.id)) !== JSON.stringify(c))
    .map((c) => c.id);

  return {
    data: { ...repo, ...edited, cards },
    added,
    changed,
    onlyRepo: onlyRepo.map((c) => c.id),
    hiddenStripped,
    hasChanges: added.length > 0 || changed.length > 0 || (applyRemovals && onlyRepo.length > 0),
  };
}

const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Imagens novas ou diferentes entre a pasta local e a do repositorio. */
export function diffImages(localDir, repoDir) {
  const added = [];
  const changed = [];
  if (!existsSync(localDir)) return { added, changed };
  for (const name of readdirSync(localDir)) {
    if (!/\.(jpg|jpeg|png|webp)$/i.test(name)) continue;
    const target = join(repoDir, name);
    if (!existsSync(target)) added.push(name);
    else if (sha(join(localDir, name)) !== sha(target)) changed.push(name);
  }
  return { added, changed };
}

function list(ids) {
  return ids.length ? ids.join(", ") : "nenhuma";
}

function main() {
  const args = new Set(process.argv.slice(2));
  const dry = args.has("--simular");
  const paths = resolvePaths(process.env);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

  if (!existsSync(paths.CARDS_JSON_PATH)) {
    console.log("Nao encontrei as cartas do admin local em:");
    console.log("  " + paths.CARDS_JSON_PATH);
    console.log("Abra o admin local (npm run dev:server) e edite alguma carta primeiro.");
    process.exitCode = 1;
    return;
  }

  const edited = JSON.parse(readFileSync(paths.CARDS_JSON_PATH, "utf-8"));
  const repoPath = paths.SEED_CARDS_JSON_PATH;
  const repo = JSON.parse(readFileSync(repoPath, "utf-8"));
  const plan = planSync({
    edited,
    repo,
    keepHidden: args.has("--com-ocultas"),
    applyRemovals: args.has("--incluir-remocoes"),
  });
  const images = diffImages(paths.CARDS_IMG_DIR, paths.PUBLIC_CARDS_IMG_DIR);

  console.log(dry ? "SIMULACAO (nada sera copiado)\n" : "Sincronizando cartas...\n");
  console.log("Cartas novas:                " + list(plan.added));
  console.log("Cartas com texto alterado:   " + list(plan.changed));
  console.log("Imagens novas:               " + list(images.added));
  console.log("Imagens com arte nova:       " + list(images.changed));
  if (plan.hiddenStripped.length > 0) {
    console.log(`\nOcultas no admin local (continuam VISIVEIS no repositorio): ${plan.hiddenStripped.join(", ")}`);
    console.log("Use --com-ocultas se quiser levar tambem o estado oculto.");
  }
  if (plan.onlyRepo.length > 0) {
    console.log(`\nSo no repositorio, mantidas: ${plan.onlyRepo.join(", ")}`);
    console.log("Use --incluir-remocoes para apagar do repositorio o que voce removeu no admin local.");
  }

  const nothing = !plan.hasChanges && images.added.length === 0 && images.changed.length === 0;
  if (nothing) {
    console.log("\nNada para sincronizar: o repositorio ja esta igual ao admin local.");
    return;
  }
  if (dry) return;

  if (plan.hasChanges) writeFileSync(repoPath, JSON.stringify(plan.data, null, 2) + "\n");
  mkdirSync(paths.PUBLIC_CARDS_IMG_DIR, { recursive: true });
  for (const name of [...images.added, ...images.changed]) {
    copyFileSync(join(paths.CARDS_IMG_DIR, name), join(paths.PUBLIC_CARDS_IMG_DIR, name));
  }
  console.log("\nPronto. Arquivos atualizados em " + root);
  console.log("Proximo passo: de dois cliques em subir.bat para enviar ao GitHub.");
}

// So executa quando chamado direto (nao quando importado pelos testes).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
