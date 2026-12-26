// Simulación OTA de principio a fin con servidor local de prueba:
//
//   bun ./build-client.mjs        (www/ de la carcasa 1.0.4)
//   bun scripts/simulate-ota.mjs
//
// Genera un paquete futuro 1.0.5 con el mismo make-ota.mjs de CI, lo
// sirve por HTTP local y corre el núcleo real (src/ota.ts) con un
// «plugin nativo» simulado que hace lo que hace el de verdad:
// descargar el zip, verificar su SHA-256 contra el manifiesto y solo
// entonces aplicarlo. Comprueba que la sesión guardada sobrevive,
// que no se reaplica lo mismo, que una versión que no arranca vuelve
// atrás y queda bloqueada, y que downgrade / checksum malo / cambio
// nativo no descargan nada.
//
// Lo único que no simula es el WebView de Android en sí: eso se
// prueba en el móvil real con la 1.0.4 instalada y la siguiente
// versión publicada.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runOtaCheck } from "../src/ota.ts";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = await mkdtemp(join(tmpdir(), "suscripciones-ota-sim-"));
let failures = 0;
const check = (label, ok) => {
  console.log(`${ok ? "  OK " : "FALLO"} ${label}`);
  if (!ok) failures++;
};

// --- Paquete futuro 1.0.5 a partir de la www/ actual -------------------
const simWww = join(tmp, "www-1.0.5");
await cp(join(APP_DIR, "www"), simWww, { recursive: true }).catch(() => {
  throw new Error("Falta www/: ejecuta antes bun ./build-client.mjs");
});
const indexPath = join(simWww, "index.html");
await writeFile(
  indexPath,
  (await readFile(indexPath, "utf8")).replace(
    "</title>",
    "</title><!-- simulación OTA 1.0.5 -->",
  ),
);
const simOut = join(tmp, "publicado");
const made = spawnSync(
  "node",
  [join(APP_DIR, "scripts/make-ota.mjs"), simWww, simOut],
  { env: { ...process.env, OTA_VERSION_OVERRIDE: "1.0.5" }, encoding: "utf8" },
);
if (made.status !== 0) throw new Error(`make-ota falló:\n${made.stdout}\n${made.stderr}`);
console.log(made.stdout.trim());

// --- Servidor local que hace de GitHub Pages ---------------------------
let servedManifest = JSON.parse(await readFile(join(simOut, "ota.json"), "utf8"));
let corruptZip = false;
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/suscripciones/ota.json") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(servedManifest));
      return;
    }
    const zipName = req.url?.match(/^\/suscripciones\/ota\/(suscripciones-[\d.]+\.zip)$/)?.[1];
    if (zipName) {
      let data = await readFile(join(simOut, "ota", zipName));
      if (corruptZip) data = Buffer.concat([data, Buffer.from("corrupto")]);
      res.setHeader("content-type", "application/zip");
      res.end(data);
      return;
    }
    res.statusCode = 404;
    res.end("no");
  } catch {
    res.statusCode = 404;
    res.end("no");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/suscripciones`;
console.log(`Servidor local de prueba: ${base}/ota.json`);

// --- «Móvil» simulado: carcasa 1.0.4 con sesión iniciada ---------------
const device = {
  bundleVersion: "1.0.4",
  nativeVersion: "1.0.4",
  downloads: 0,
  storageMap: new Map([
    ["suscripciones-session-token", "token-de-rocio"],
    ["subs-cache-v2", JSON.stringify({ subs: ["Netflix"] })],
  ]),
};
const storage = {
  get: (k) => device.storageMap.get(k) ?? null,
  set: (k, v) => { if (v) device.storageMap.set(k, v); else device.storageMap.delete(k); },
};
const zipEntries = (buf) => {
  // Nombres del directorio central del zip (sin descomprimir).
  const names = [];
  for (let i = 0; i + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(i) === 0x02014b50) {
      const nameLen = buf.readUInt16LE(i + 28);
      names.push(buf.subarray(i + 46, i + 46 + nameLen).toString("utf8"));
    }
  }
  return names;
};
const deps = {
  fetchManifest: async () => (await fetch(`${base}/ota.json`)).json(),
  current: async () => ({
    bundleVersion: device.bundleVersion,
    nativeVersion: device.nativeVersion,
  }),
  download: async (manifest) => {
    device.downloads++;
    // El manifiesto manda la URL oficial; en la simulación se sirve
    // el mismo archivo desde el servidor local.
    const localUrl = manifest.bundleUrl.replace(
      "https://pablocuadrapareja911.github.io/suscripciones",
      base,
    );
    const data = Buffer.from(await (await fetch(localUrl)).arrayBuffer());
    const sha = createHash("sha256").update(data).digest("hex");
    if (sha !== manifest.checksum) throw new Error("checksum mismatch");
    if (!zipEntries(data).includes("index.html")) throw new Error("zip sin index.html");
    return { id: `bundle-${manifest.version}` };
  },
  set: async (id) => { device.bundleVersion = id.replace("bundle-", ""); },
  next: async (id) => { device.bundleVersion = id.replace("bundle-", ""); },
  storage,
  now: () => Date.now(),
};
const sessionIntact = () =>
  device.storageMap.get("suscripciones-session-token") === "token-de-rocio" &&
  device.storageMap.get("subs-cache-v2")?.includes("Netflix");

try {
  console.log("\n1) Abrir la app 1.0.4 habiendo 1.0.5 publicada (solo web):");
  let res = await runOtaCheck(deps);
  check(`se actualiza sola (resultado: ${res.kind})`, res.kind === "applied");
  check(`ahora corre la ${device.bundleVersion}`, device.bundleVersion === "1.0.5");
  check("la sesión y los datos locales siguen ahí", sessionIntact());

  console.log("\n2) Abrir otra vez ya en 1.0.5:");
  const before = device.downloads;
  res = await runOtaCheck(deps);
  check(`no se descarga nada (resultado: ${res.kind})`,
    res.kind === "up-to-date" && device.downloads === before);
  check("la sesión sigue ahí", sessionIntact());

  console.log("\n3) Versión 1.0.6 que no arranca: vuelta atrás sin bucle:");
  servedManifest = {
    ...servedManifest,
    version: "1.0.6",
    bundleUrl: servedManifest.bundleUrl.replace("1.0.5", "1.0.6"),
    apkUrl: servedManifest.apkUrl.replace("v1.0.5", "v1.0.6"),
    releaseUrl: servedManifest.releaseUrl.replace("v1.0.5", "v1.0.6"),
  };
  // El zip servido sigue siendo el de la 1.0.5 pero el manifiesto de
  // la 1.0.6 llevaría su propio checksum; aquí se reutiliza para
  // simular «descarga bien, pero el paquete no confirma arranque».
  await cp(join(simOut, "ota/suscripciones-1.0.5.zip"),
           join(simOut, "ota/suscripciones-1.0.6.zip"));
  res = await runOtaCheck(deps);
  check(`se aplica la 1.0.6 (resultado: ${res.kind})`, res.kind === "applied");
  device.bundleVersion = "1.0.5"; // el plugin vuelve atrás: no arrancó
  const downloadsBeforeRetry = device.downloads;
  res = await runOtaCheck(deps);
  check(`al reabrir no se reintenta (resultado: ${res.kind})`,
    res.kind === "blocked" && device.downloads === downloadsBeforeRetry);
  check("sigue en la 1.0.5 con su sesión",
    device.bundleVersion === "1.0.5" && sessionIntact());

  console.log("\n4) Paquete corrupto (checksum no cuadra): no se aplica:");
  servedManifest = {
    ...servedManifest,
    version: "1.0.7",
    bundleUrl: servedManifest.bundleUrl.replace("1.0.6", "1.0.7"),
    apkUrl: servedManifest.apkUrl.replace("v1.0.6", "v1.0.7"),
    releaseUrl: servedManifest.releaseUrl.replace("v1.0.6", "v1.0.7"),
  };
  await cp(join(simOut, "ota/suscripciones-1.0.5.zip"),
           join(simOut, "ota/suscripciones-1.0.7.zip"));
  corruptZip = true;
  res = await runOtaCheck(deps);
  corruptZip = false;
  check(`se rechaza (resultado: ${res.kind})`,
    res.kind === "error" && device.bundleVersion === "1.0.5" && sessionIntact());

  console.log("\n5) Versión que exigiera APK nueva: aviso, sin descargar:");
  servedManifest = {
    ...servedManifest,
    version: "1.0.8",
    bundleUrl: servedManifest.bundleUrl.replace("1.0.7", "1.0.8"),
    apkUrl: servedManifest.apkUrl.replace("v1.0.7", "v1.0.8"),
    releaseUrl: servedManifest.releaseUrl.replace("v1.0.7", "v1.0.8"),
    minNativeVersion: "1.0.8",
    requiresNativeUpdate: true,
  };
  const downloadsBeforeNative = device.downloads;
  res = await runOtaCheck(deps);
  check(`avisa dentro de la app (resultado: ${res.kind})`,
    res.kind === "native-update" && device.downloads === downloadsBeforeNative);
  if (res.kind === "native-update") {
    check(`botón a la Release oficial: ${res.manifest.apkUrl}`,
      res.manifest.apkUrl ===
        "https://github.com/pablocuadrapareja911/suscripciones/releases/download/v1.0.8/app-debug.apk");
  }

  console.log("\n6) Manifiesto viejo (downgrade): se ignora:");
  servedManifest = {
    ...servedManifest,
    version: "1.0.3",
    bundleUrl: servedManifest.bundleUrl.replace("1.0.8", "1.0.3"),
    apkUrl: servedManifest.apkUrl.replace("v1.0.8", "v1.0.3"),
    releaseUrl: servedManifest.releaseUrl.replace("v1.0.8", "v1.0.3"),
    minNativeVersion: "1.0.4",
    requiresNativeUpdate: false,
  };
  res = await runOtaCheck(deps);
  check(`no baja de versión (resultado: ${res.kind})`,
    res.kind === "up-to-date" && device.bundleVersion === "1.0.5" && sessionIntact());
} finally {
  server.close();
  await rm(tmp, { recursive: true, force: true });
}

console.log(failures === 0
  ? "\nSimulación OTA completa: TODO OK"
  : `\nSimulación OTA: ${failures} FALLO(S)`);
process.exit(failures === 0 ? 0 : 1);
