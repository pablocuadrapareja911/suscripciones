// Genera el paquete OTA y su manifiesto a partir de www/ construida:
//
//   <out>/ota.json                              manifiesto que mira la app
//   <out>/ota/suscripciones-<versión>.zip       la misma www/ en zip
//                                               (index.html en la raíz)
//
// El workflow publica eso en GitHub Pages JUNTO a la web (la web es
// www/ tal cual; el zip y el manifiesto van al lado, nunca dentro de
// www/, para que el paquete no se contenga a sí mismo). La app
// Android descarga el zip de esa carpeta oficial, el plugin nativo
// verifica su SHA-256 contra el manifiesto y lo aplica solo.
//
// La versión sale de package.json. ota.config.json dice la APK
// mínima que puede correr este paquete y si la versión exige APK
// nueva (cambio nativo): en ese caso la app no descarga nada y avisa
// con botón a la Release.
//
// Uso: node scripts/make-ota.mjs [wwwDir] [outDir]
// Solo para la simulación local: OTA_VERSION_OVERRIDE=1.0.5 (ese
// paquete NO se publica nunca).

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const WWW_DIR = process.argv[2] ?? join(APP_DIR, "www");
const OUT_DIR = process.argv[3] ?? join(APP_DIR, "ota-out");

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const cmp = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
};

const pkg = JSON.parse(await readFile(join(APP_DIR, "package.json"), "utf8"));
const override = process.env.OTA_VERSION_OVERRIDE?.trim();
if (override) {
  console.warn(`*** AVISO (OTA_VERSION_OVERRIDE=${override}): paquete de prueba, NO publicar. ***`);
}
const VERSION = override || pkg.version;
if (!VERSION_RE.test(VERSION)) {
  throw new Error(`make-ota: versión no válida "${VERSION}" (package.json).`);
}

const otaConfig = JSON.parse(
  await readFile(join(APP_DIR, "ota.config.json"), "utf8"),
);
const { minNativeVersion, requiresNativeUpdate } = otaConfig;
if (!VERSION_RE.test(minNativeVersion ?? "")) {
  throw new Error("make-ota: ota.config.json sin minNativeVersion válida (N.N.N).");
}
if (typeof requiresNativeUpdate !== "boolean") {
  throw new Error("make-ota: ota.config.json sin requiresNativeUpdate (true/false).");
}
if (cmp(minNativeVersion, VERSION) > 0) {
  throw new Error(
    `make-ota: minNativeVersion (${minNativeVersion}) es mayor que la versión (${VERSION}).`,
  );
}
if (requiresNativeUpdate && minNativeVersion !== VERSION) {
  throw new Error(
    "make-ota: requiresNativeUpdate=true exige minNativeVersion = la versión " +
    `(${VERSION}), porque la APK nueva es la de esta versión. Ajusta ota.config.json.`,
  );
}

// --- Recoger www/ -------------------------------------------------------
const files = [];
const walk = async (dir) => {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`make-ota: enlace simbólico en www/ (${path}); no se empaqueta.`);
    }
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile()) files.push(path);
  }
};
await walk(WWW_DIR);
let names = files
  .map((p) => relative(WWW_DIR, p).split(sep).join("/"))
  .sort();
// Poda de assets viejos: la www/ commiteada en GitHub acumula los
// assets con hash de versiones anteriores (el snapshot que sube el
// código no borra) y sin esto viajaban dentro del paquete OTA (la
// 1.0.11 llevaba 41 assets, solo 4 actuales, 2,24 MB). En el zip
// solo entran los assets que la versión actual referencia: los que
// nombra index.html y, en cadena, los que nombran los JS/CSS
// conservados (los chunks web-*.js se referencian desde el JS
// principal). El resto de www/ (iconos, manifiesto) entra tal cual.
{
  const assetNames = names
    .filter((n) => n.startsWith("assets/"))
    .map((n) => n.slice("assets/".length));
  const kept = new Set();
  let frontier = [await readFile(join(WWW_DIR, "index.html"), "utf8")];
  while (frontier.length > 0) {
    const texts = frontier;
    frontier = [];
    for (const name of assetNames) {
      if (kept.has(name)) continue;
      if (texts.some((text) => text.includes(name))) {
        kept.add(name);
        if (/\.(js|css|html)$/.test(name)) {
          frontier.push(await readFile(join(WWW_DIR, "assets", name), "utf8"));
        }
      }
    }
  }
  if (assetNames.length > 0 && kept.size === 0) {
    throw new Error(
      "make-ota: index.html no referencia ningún asset; no se empaqueta a ciegas.",
    );
  }
  const before = names.length;
  names = names.filter(
    (n) => !n.startsWith("assets/") || kept.has(n.slice("assets/".length)),
  );
  if (names.length < before) {
    console.log(
      `make-ota: podados ${before - names.length} assets viejos del paquete ` +
        `(${kept.size} actuales conservados).`,
    );
  }
}
if (!names.includes("index.html")) {
  throw new Error("make-ota: www/ sin index.html en la raíz; no es un paquete válido.");
}
if (names.some((n) => n === "ota.json" || n.startsWith("ota/"))) {
  throw new Error("make-ota: www/ contiene ota.json u ota/; el paquete se contendría a sí mismo.");
}

// --- Zip determinista (sin dependencias) --------------------------------
// Mismo www/ -> mismo zip -> mismo SHA-256: entradas ordenadas, fecha
// fija y deflate. Formato zip clásico (sin zip64: el paquete es
// pequeño; si creciera por encima de lo razonable, fallar en voz alta).
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const localParts = [];
const centralParts = [];
let offset = 0;
let totalRaw = 0;
for (const name of names) {
  const data = await readFile(join(WWW_DIR, name));
  totalRaw += data.length;
  const compressed = deflateRawSync(data, { level: 9 });
  const useDeflate = compressed.length < data.length;
  const body = useDeflate ? compressed : data;
  const nameBuf = Buffer.from(name, "utf8");
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // firma local
  local.writeUInt16LE(20, 4); // versión necesaria
  local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
  local.writeUInt16LE(useDeflate ? 8 : 0, 8); // método
  local.writeUInt16LE(0, 10); // hora DOS (00:00:00)
  local.writeUInt16LE(0x21, 12); // fecha DOS (1980-01-01)
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28); // sin extra
  localParts.push(local, nameBuf, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); // firma central
  central.writeUInt16LE(20, 4); // versión creadora
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(useDeflate ? 8 : 0, 10);
  central.writeUInt16LE(0, 12);
  central.writeUInt16LE(0x21, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE((0o100644 * 65536) >>> 0, 38); // permisos Unix
  central.writeUInt32LE(offset, 42);
  centralParts.push(central, nameBuf);

  offset += local.length + nameBuf.length + body.length;
}
if (totalRaw > 20 * 1024 * 1024) {
  throw new Error(`make-ota: www/ pesa ${totalRaw} bytes; demasiado para OTA sin revisar.`);
}
const centralSize = centralParts.reduce((n, p) => n + p.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(names.length, 8);
end.writeUInt16LE(names.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...localParts, ...centralParts, end]);

const checksum = createHash("sha256").update(zip).digest("hex");
const manifest = {
  schema: 1,
  version: VERSION,
  bundleUrl:
    `https://pablocuadrapareja911.github.io/suscripciones/ota/suscripciones-${VERSION}.zip`,
  checksum,
  minNativeVersion,
  requiresNativeUpdate,
  apkUrl:
    `https://github.com/pablocuadrapareja911/suscripciones/releases/download/v${VERSION}/app-debug.apk`,
  releaseUrl:
    `https://github.com/pablocuadrapareja911/suscripciones/releases/tag/v${VERSION}`,
};

await mkdir(join(OUT_DIR, "ota"), { recursive: true });
const zipPath = join(OUT_DIR, "ota", `suscripciones-${VERSION}.zip`);
await writeFile(zipPath, zip);
await writeFile(join(OUT_DIR, "ota.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const { size } = await stat(zipPath);
console.log(`OK OTA: ${zipPath} (${size} bytes, ${names.length} archivos)`);
console.log(`  manifiesto: ${join(OUT_DIR, "ota.json")} (versión ${VERSION}, SHA-256 ${checksum})`);
console.log(
  `  APK mínima: ${minNativeVersion}; exige APK nueva: ${requiresNativeUpdate ? "sí" : "no"}`,
);
