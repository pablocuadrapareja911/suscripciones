// Vigila la carcasa nativa congelada en la 1.0.4.
//
// La 1.0.4 es la última APK que Rocío instala; todo lo futuro llega
// por OTA. Este chequeo (en CI, antes de publicar) falla en voz alta
// si alguien cambia la parte nativa sin darse cuenta: plugins
// Capacitor/Capgo distintos de los congelados, otro appId, o una
// APK mínima mayor que la carcasa. Cambiar eso a propósito es el
// caso excepcional que obligaría a instalar otra APK: hay que
// actualizar también esta lista y avisar a Pablo y a Rocío.
//
// Uso: node scripts/check-native-shell.mjs

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const NATIVE_SHELL_VERSION = "1.0.4";

// Plugins nativos dentro de la carcasa 1.0.4, versión exacta.
// El JS de cada plugin puede llegar o cambiar por OTA; lo que no
// puede cambiar sin otra APK es esta parte nativa.
const FROZEN_PLUGINS = {
  "@capgo/capacitor-updater": "7.54.14", // actualización OTA + vuelta atrás
  "@capacitor/action-sheet": "7.0.4", // menús nativos
  "@capacitor/android": "^7.0.0", // plataforma
  "@capacitor/app": "7.1.2", // enlaces profundos, estado, botón atrás
  "@capacitor/browser": "7.0.5", // enlaces externos
  "@capacitor/camera": "7.0.5", // cámara y fotos
  "@capacitor/clipboard": "7.0.4", // copiar enlaces/códigos
  "@capacitor/core": "^7.0.0",
  "@capacitor/device": "7.0.5",
  "@capacitor/dialog": "7.0.4", // avisos nativos
  "@capacitor/filesystem": "7.1.9", // guardar CSV/ICS/copias
  "@capacitor/haptics": "7.0.5", // vibración en gestos
  "@capacitor/keyboard": "7.0.6",
  "@capacitor/local-notifications": "7.0.7", // recordatorios de cobro
  "@capacitor/network": "7.0.4",
  "@capacitor/preferences": "7.0.4", // almacenamiento nativo
  "@capacitor/share": "7.0.4", // compartir invitación/resumen
  "@capacitor/splash-screen": "7.0.5",
  "@capacitor/status-bar": "7.0.6",
  "@capacitor/toast": "7.0.4",
  // Herramientas de build (no van dentro de la APK):
  "@capacitor/assets": "^3.0.1",
  "@capacitor/cli": "^7.0.0",
};

const fail = (msg) => {
  console.error(`check-native-shell: ${msg}`);
  console.error(
    "La carcasa nativa está congelada en la 1.0.4 (última APK que se instala). " +
    "Si este cambio nativo es imprescindible, es el caso excepcional: actualiza " +
    "scripts/check-native-shell.mjs y ota.config.json a propósito y avisa de que " +
    "habrá que instalar una APK nueva una vez.",
  );
  process.exit(1);
};

const pkg = JSON.parse(await readFile(join(APP_DIR, "package.json"), "utf8"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
for (const [name, version] of Object.entries(FROZEN_PLUGINS)) {
  if (deps[name] !== version) {
    fail(`${name} debería ser ${version} y es ${deps[name] ?? "(ausente)"}.`);
  }
}
for (const name of Object.keys(deps)) {
  if ((name.startsWith("@capacitor/") || name.startsWith("@capgo/")) &&
      !(name in FROZEN_PLUGINS)) {
    fail(`plugin nativo nuevo no congelado: ${name}@${deps[name]}.`);
  }
}

const capacitorConfig = await readFile(join(APP_DIR, "capacitor.config.ts"), "utf8");
if (!capacitorConfig.includes('appId: "com.suscripciones.app"')) {
  fail("appId cambiado en capacitor.config.ts (sería otra app para Android).");
}

const otaConfig = JSON.parse(
  await readFile(join(APP_DIR, "ota.config.json"), "utf8"),
);
if (otaConfig.minNativeVersion !== NATIVE_SHELL_VERSION) {
  fail(
    `ota.config.json pide APK mínima ${otaConfig.minNativeVersion} y la carcasa ` +
    `congelada es ${NATIVE_SHELL_VERSION}.`,
  );
}

const harden = await readFile(join(APP_DIR, "scripts/harden-android.py"), "utf8");
for (const marker of [
  'android:scheme="suscripciones"',
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.SCHEDULE_EXACT_ALARM",
]) {
  if (!harden.includes(marker)) fail(`harden-android.py ya no pone ${marker}.`);
}

console.log(
  `Carcasa nativa congelada OK (APK ${NATIVE_SHELL_VERSION}, ` +
  `${Object.keys(FROZEN_PLUGINS).length} paquetes nativos exactos).`,
);
