// Poda los assets viejos de www/assets antes de publicar.
//
// La www/ commiteada en GitHub acumula los assets con hash de
// versiones anteriores (el snapshot que sube el código no borra), y
// sin poda esos archivos viejos viajaban dentro del paquete OTA, de
// la web y de la APK (la 1.0.11 llevaba 41 assets, solo 4 actuales).
// Este script deja en assets/ solo lo que la versión actual
// referencia: lo que nombra index.html y, en cadena, lo que nombran
// los JS/CSS conservados (los chunks web-*.js se referencian desde
// el JS principal, no desde el HTML).
//
// Uso: node scripts/prune-www.mjs [wwwDir]   (por defecto www/)
// Falla en voz alta si no encuentra index.html o si index.html no
// referencia ningún asset: publicar sin assets sería peor.

import { readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const WWW_DIR = process.argv[2] ?? join(APP_DIR, "www");
const ASSETS_DIR = join(WWW_DIR, "assets");

const indexHtml = await readFile(join(WWW_DIR, "index.html"), "utf8").catch(
  () => {
    console.error(`prune-www: no hay index.html en ${WWW_DIR}; no se poda nada.`);
    process.exit(1);
  },
);

const all = [];
for (const name of await readdir(ASSETS_DIR).catch(() => [])) {
  if ((await stat(join(ASSETS_DIR, name))).isFile()) all.push(name);
}

const kept = new Set();
let frontier = [indexHtml];
while (frontier.length > 0) {
  const texts = frontier;
  frontier = [];
  for (const name of all) {
    if (kept.has(name)) continue;
    if (texts.some((text) => text.includes(name))) {
      kept.add(name);
      if (/\.(js|css|html)$/.test(name)) {
        frontier.push(await readFile(join(ASSETS_DIR, name), "utf8"));
      }
    }
  }
}

if (kept.size === 0) {
  console.error(
    "prune-www: index.html no referencia ningún asset; algo va mal, no se poda nada.",
  );
  process.exit(1);
}

let removedBytes = 0;
for (const name of all) {
  if (kept.has(name)) continue;
  removedBytes += (await stat(join(ASSETS_DIR, name))).size;
  await rm(join(ASSETS_DIR, name));
}
console.log(
  `prune-www: ${kept.size} assets actuales conservados, ` +
    `${all.length - kept.size} viejos podados (${removedBytes} bytes) en ${ASSETS_DIR}`,
);
