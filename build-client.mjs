// Build del cliente de «Calendario de suscripciones» -> www/.
//
// La misma www/ va a la APK Android (Capacitor, webDir www) y a la
// web (GitHub Pages): app y web al unísono, patrón Home Stuff.
// Bun.build + plugin de Tailwind, como el artefacto de Muse del que
// viene el código, pero sin el SDK de Muse.
//
// Configuración al compilar (variables de entorno):
//   SERVER_URL     endpoint de acciones. Por defecto, producción:
//                  https://suscripciones-server.onrender.com/actions
//                  Para probar contra un servidor local hay que
//                  permitirlo a propósito: ALLOW_NONPROD_SERVER=1
//                  (ese www/ no se debe publicar).
//   BUILD_VERSION  si se pasa, debe coincidir con package.json o el
//                  build falla (tag de Release y versión de la app
//                  tienen que ser la misma). Prueba local deliberada:
//                  ALLOW_VERSION_MISMATCH=1.
//
// Uso: bun ./build-client.mjs   (o bun run build:client)

import { cp, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindPlugin from "bun-plugin-tailwind";

const APP_DIR = dirname(fileURLToPath(import.meta.url));
const OUTDIR = join(APP_DIR, "www");
// Temporal único por proceso: dos builds a la vez no se pisan y un
// fallo no deja www/ a medias (patrón Home Stuff).
const TMPDIR = join(APP_DIR, `www.tmp-${process.pid}-${Date.now()}`);
const OLDDIR = join(APP_DIR, `www.old-${process.pid}-${Date.now()}`);

const PRODUCTION_SERVER_URL = "https://suscripciones-server.onrender.com/actions";
const SERVER_URL = process.env.SERVER_URL?.trim() || PRODUCTION_SERVER_URL;
if (SERVER_URL !== PRODUCTION_SERVER_URL && process.env.ALLOW_NONPROD_SERVER !== "1") {
  throw new Error(
    `SERVER_URL no es el de producción (${SERVER_URL}). Build detenido; ` +
    "para una prueba local, ALLOW_NONPROD_SERVER=1 (y ese www/ no se publica).",
  );
}
if (SERVER_URL !== PRODUCTION_SERVER_URL) {
  console.warn(`\n*** AVISO (ALLOW_NONPROD_SERVER=1): servidor ${SERVER_URL}. Este www/ NO se debe publicar. ***\n`);
}

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const pkg = JSON.parse(await readFile(join(APP_DIR, "package.json"), "utf8"));
const PACKAGE_VERSION = typeof pkg.version === "string" ? pkg.version.trim() : "";
const BUILD_VERSION = process.env.BUILD_VERSION?.trim().replace(/^[vV]/, "");
if (!VERSION_RE.test(PACKAGE_VERSION)) {
  throw new Error(`Versión de package.json no válida: "${PACKAGE_VERSION}" (tiene que ser N.N.N sin ceros a la izquierda).`);
}
if (BUILD_VERSION && BUILD_VERSION !== PACKAGE_VERSION) {
  const msg = `BUILD_VERSION=${BUILD_VERSION} no coincide con package.json (${PACKAGE_VERSION})`;
  if (process.env.ALLOW_VERSION_MISMATCH !== "1") {
    throw new Error(`${msg}. Build detenido; sube la versión en package.json antes de publicar, o ALLOW_VERSION_MISMATCH=1 solo para una prueba local.`);
  }
  console.warn(`\n*** AVISO (ALLOW_VERSION_MISMATCH=1): ${msg}. Este www/ NO se debe publicar. ***\n`);
}
const APP_VERSION = PACKAGE_VERSION;

const result = await Bun.build({
  entrypoints: [join(APP_DIR, "index.html")],
  outdir: TMPDIR,
  minify: true,
  splitting: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __SERVER_URL__: JSON.stringify(SERVER_URL),
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  await rm(TMPDIR, { force: true, recursive: true }).catch(() => {});
  throw new Error("Bun.build falló; ver los errores anteriores");
}

// Como en el build del artefacto: Bun emite los assets en assets/ pero
// a veces escribe su URL como ./<nombre>; re-prefijar a ./assets/.
const assetFiles = result.outputs
  .filter((o) => o.kind === "asset")
  .map((o) => basename(o.path));
for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) await Bun.write(output.path, text);
}

// Compatibilidad con WebViews viejos (lección de Home Stuff): bajar el
// JS a ES2019 para que un Android con WebView antiguo pueda parsearlo.
const esbuild = await import("esbuild");
for (const output of result.outputs) {
  if (!/\.js$/.test(output.path)) continue;
  const text = await output.text();
  const down = await esbuild.transform(text, {
    loader: "js",
    target: "es2019",
    minify: true,
  });
  await Bun.write(output.path, down.code);
  console.log(`  ES2019: ${basename(output.path)} (${text.length} -> ${down.code.length} bytes)`);
}

// PWA: manifiesto e iconos para «Añadir a pantalla de inicio» en
// iPhone y para instalar la web en Android/ordenador.
await cp(join(APP_DIR, "public"), TMPDIR, { recursive: true });
const builtIndexPath = join(TMPDIR, "index.html");
const builtIndex = await readFile(builtIndexPath, "utf8");
const ICON_PLACEHOLDER = '<link rel="icon" href="data:," />';
if (!builtIndex.includes(ICON_PLACEHOLDER)) {
  await rm(TMPDIR, { force: true, recursive: true });
  throw new Error("build-client: no se encontró el marcador de iconos en index.html; no se pueden poner favicon/manifiesto.");
}
await Bun.write(
  builtIndexPath,
  builtIndex.replace(
    ICON_PLACEHOLDER,
    '<link rel="icon" href="./favicon.png" />\n' +
    '    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />\n' +
    '    <link rel="manifest" href="./manifest.webmanifest" />',
  ),
);

// Comprobaciones mínimas antes de sustituir www/: si falta algo
// esencial, fallar en voz alta y dejar el www/ anterior intacto.
const indexHtml = await readFile(join(TMPDIR, "index.html"), "utf8");
for (const needle of ["manifest.webmanifest", "apple-touch-icon.png", "data-app-root"]) {
  if (!indexHtml.includes(needle)) {
    await rm(TMPDIR, { force: true, recursive: true });
    throw new Error(`build-client: index.html construido sin "${needle}". Revisa index.html.`);
  }
}
for (const file of ["manifest.webmanifest", "apple-touch-icon.png", "favicon.png", "icons/icon-192.png", "icons/icon-512.png"]) {
  await readFile(join(TMPDIR, file)).catch(async () => {
    await rm(TMPDIR, { force: true, recursive: true });
    throw new Error(`build-client: falta ${file} en www/ (revisa public/).`);
  });
}

// Intercambio sin ventana sin www/: renombrar y solo entonces borrar.
let movedOld = false;
try {
  await rename(OUTDIR, OLDDIR).then(
    () => { movedOld = true; },
    (e) => { if (e.code !== "ENOENT") throw e; },
  );
  await rename(TMPDIR, OUTDIR);
} catch (e) {
  if (movedOld) await rename(OLDDIR, OUTDIR).catch(() => {});
  await rm(TMPDIR, { force: true, recursive: true }).catch(() => {});
  throw e;
}
if (movedOld) await rm(OLDDIR, { force: true, recursive: true });

console.log(`OK: www/ construida (versión ${APP_VERSION}, servidor ${SERVER_URL})`);
for (const o of result.outputs) {
  const finalPath = o.path.replace(TMPDIR, OUTDIR);
  const size = await stat(finalPath).then((s) => s.size).catch(() => o.size);
  console.log(`  ${finalPath} (${size} bytes)`);
}
