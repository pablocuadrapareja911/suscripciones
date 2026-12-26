// Actualización automática (OTA) del contenido web dentro de la app
// Android: al abrir, la app mira si hay una www/ nueva publicada en
// la web oficial (GitHub Pages del propio repo), la descarga con
// comprobación de integridad (SHA-256) y la aplica sin que Rocío
// tenga que descargar la APK otra vez. La sesión y los datos locales
// (localStorage, mismo origen) no se tocan: solo cambia el paquete
// web que sirve el WebView.
//
// Este archivo es el núcleo puro y testeable: no importa Capacitor
// ni el plugin nativo. La parte nativa vive en ota-native.tsx y le
// pasa las dependencias (descargar, aplicar, almacenamiento).
//
// Reglas de seguridad, sin excepciones:
//  - Solo se acepta el manifiesto de la URL oficial fija de abajo y
//    paquetes de esa misma carpeta oficial, con el nombre exacto
//    para su versión. Cualquier otra URL se rechaza.
//  - Nunca se baja de versión: el paquete tiene que ser estrictamente
//    más nuevo que el que está corriendo.
//  - El checksum SHA-256 del manifiesto lo verifica el plugin nativo
//    al descargar; si no coincide, la descarga falla y no se aplica.
//  - Si el paquete nuevo no arranca (no llega a confirmar que vive),
//    el plugin vuelve solo al anterior y aquí esa versión queda
//    bloqueada para no entrar en un bucle de reintentos.
//  - Si la versión nueva exige APK nueva (cambio nativo), no se
//    descarga nada: se avisa dentro de la app con botón a la Release.

export const OTA_MANIFEST_URL =
  "https://pablocuadrapareja911.github.io/suscripciones/ota.json";
export const OTA_BUNDLE_DIR =
  "https://pablocuadrapareja911.github.io/suscripciones/ota/";
export const OTA_RELEASES_DIR =
  "https://github.com/pablocuadrapareja911/suscripciones/releases/";

export const otaBundleUrl = (version: string): string =>
  `${OTA_BUNDLE_DIR}suscripciones-${version}.zip`;
export const otaApkUrl = (version: string): string =>
  `${OTA_RELEASES_DIR}download/v${version}/app-debug.apk`;
export const otaReleaseUrl = (version: string): string =>
  `${OTA_RELEASES_DIR}tag/v${version}`;

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const CHECKSUM_RE = /^[0-9a-f]{64}$/;

export const isVersion = (v: unknown): v is string =>
  typeof v === "string" && VERSION_RE.test(v);

/** -1 si a<b, 0 si iguales, 1 si a>b; null si alguna no es N.N.N. */
export const compareVersions = (a: string, b: string): number | null => {
  if (!isVersion(a) || !isVersion(b)) return null;
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! < pb[i]! ? -1 : 1;
  }
  return 0;
};

export interface OtaManifest {
  version: string;
  bundleUrl: string;
  checksum: string;
  /** APK mínima que puede correr este paquete web. */
  minNativeVersion: string;
  /** true si esta versión exige instalar APK nueva sí o sí. */
  requiresNativeUpdate: boolean;
  apkUrl: string;
  releaseUrl: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Valida el manifiesto descargado. Estricto a propósito: versión
 * N.N.N, checksum SHA-256 en hex minúscula y URLs exactamente las
 * oficiales para esa versión. Si algo no cuadra, null y no se hace
 * nada (la app sigue con lo que tiene).
 */
export const parseOtaManifest = (raw: unknown): OtaManifest | null => {
  if (!isRecord(raw)) return null;
  const { version, bundleUrl, checksum, minNativeVersion } = raw;
  if (!isVersion(version) || !isVersion(minNativeVersion)) return null;
  if (typeof checksum !== "string" || !CHECKSUM_RE.test(checksum)) return null;
  if (bundleUrl !== otaBundleUrl(version)) return null;
  const requiresNativeUpdate = raw.requiresNativeUpdate === true;
  // apkUrl/releaseUrl: si vienen, tienen que ser las oficiales; si no
  // vienen, se construyen. Nunca se abre una URL que mande el manifiesto.
  if (raw.apkUrl !== undefined && raw.apkUrl !== otaApkUrl(version)) return null;
  if (raw.releaseUrl !== undefined && raw.releaseUrl !== otaReleaseUrl(version)) return null;
  return {
    version,
    bundleUrl,
    checksum,
    minNativeVersion,
    requiresNativeUpdate,
    apkUrl: otaApkUrl(version),
    releaseUrl: otaReleaseUrl(version),
  };
};

export type OtaDecision =
  | { kind: "up-to-date" }
  | { kind: "download"; manifest: OtaManifest }
  | { kind: "native-update"; manifest: OtaManifest }
  | { kind: "blocked"; manifest: OtaManifest };

export const decideOta = (args: {
  manifest: OtaManifest;
  bundleVersion: string;
  nativeVersion: string;
  blockedVersion: string | null;
}): OtaDecision => {
  const { manifest, bundleVersion, nativeVersion, blockedVersion } = args;
  const vsBundle = compareVersions(manifest.version, bundleVersion);
  if (vsBundle === null) return { kind: "up-to-date" };
  const nativeCmp = compareVersions(nativeVersion, manifest.minNativeVersion);
  const needsNative =
    manifest.requiresNativeUpdate || nativeCmp === null || nativeCmp < 0;
  const vsNative = compareVersions(manifest.version, nativeVersion);
  // Hay APK más nueva que la instalada y el paquete web no puede (o
  // no debe) aplicarse solo: aviso con botón a la Release. Esto vale
  // también si el paquete ya corriera esa versión pero la APK no.
  if (needsNative && (vsNative === null || vsNative > 0)) {
    return { kind: "native-update", manifest };
  }
  if (vsBundle <= 0) return { kind: "up-to-date" }; // nunca bajar
  if (blockedVersion === manifest.version) return { kind: "blocked", manifest };
  return { kind: "download", manifest };
};

// --- Estado local anti-bucle -------------------------------------------
// Antes de aplicar un paquete se apunta su versión como «pendiente».
// Al arrancar: si el paquete que corre ES el pendiente, arrancó bien
// y se limpia; si corre otro, el plugin hizo vuelta atrás y esa
// versión queda «bloqueada» (no se reintenta hasta que salga otra).

export const OTA_PENDING_KEY = "suscripciones-ota-pending";
export const OTA_BLOCKED_KEY = "suscripciones-ota-blocked";

export interface OtaStorage {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}

export const reconcileOtaBoot = (
  storage: OtaStorage,
  bundleVersion: string,
): { blockedVersion: string | null } => {
  const pending = storage.get(OTA_PENDING_KEY);
  if (pending) {
    storage.set(OTA_PENDING_KEY, null);
    if (pending === bundleVersion) {
      storage.set(OTA_BLOCKED_KEY, null);
    } else if (isVersion(pending)) {
      storage.set(OTA_BLOCKED_KEY, pending);
    }
  }
  const blocked = storage.get(OTA_BLOCKED_KEY);
  return { blockedVersion: isVersion(blocked) ? blocked : null };
};

// --- Comprobación completa (con dependencias inyectadas) ---------------

export interface OtaDeps {
  fetchManifest(): Promise<unknown>;
  current(): Promise<{ bundleVersion: string; nativeVersion: string }>;
  download(manifest: OtaManifest): Promise<{ id: string }>;
  /** Aplica ya y recarga la app. */
  set(id: string): Promise<void>;
  /** Deja el paquete para el próximo arranque. */
  next(id: string): Promise<void>;
  storage: OtaStorage;
  now(): number;
  onEvent?(event: "downloading" | "applying"): void;
}

export type OtaResult =
  | { kind: "up-to-date" | "blocked" | "invalid-manifest" | "error" }
  | { kind: "native-update"; manifest: OtaManifest }
  | { kind: "applied"; manifest: OtaManifest }
  | { kind: "deferred"; manifest: OtaManifest };

// Si la descarga tarda más que esto, el usuario ya está usando la
// app: no se le recarga en la cara, se aplica al próximo arranque.
export const OTA_APPLY_NOW_LIMIT_MS = 15_000;

/**
 * Una comprobación OTA. Nunca lanza: cualquier fallo (sin red,
 * manifiesto raro, checksum que no cuadra en el plugin…) deja la app
 * como estaba y se reintenta en la próxima apertura.
 */
export const runOtaCheck = async (deps: OtaDeps): Promise<OtaResult> => {
  try {
    const startedAt = deps.now();
    const [raw, current] = await Promise.all([
      deps.fetchManifest(),
      deps.current(),
    ]);
    const manifest = parseOtaManifest(raw);
    if (!manifest) return { kind: "invalid-manifest" };
    const { blockedVersion } = reconcileOtaBoot(deps.storage, current.bundleVersion);
    const decision = decideOta({
      manifest,
      bundleVersion: current.bundleVersion,
      nativeVersion: current.nativeVersion,
      blockedVersion,
    });
    if (decision.kind === "up-to-date") return { kind: "up-to-date" };
    if (decision.kind === "blocked") return { kind: "blocked" };
    if (decision.kind === "native-update") {
      return { kind: "native-update", manifest: decision.manifest };
    }
    deps.onEvent?.("downloading");
    const bundle = await deps.download(decision.manifest);
    // Apuntar el pendiente ANTES de aplicar: si el paquete nuevo no
    // arranca y el plugin vuelve atrás, al arrancar el viejo lo
    // bloquea y no hay bucle. Si aplicar fallara, el pendiente se
    // queda a propósito por la misma razón.
    deps.storage.set(OTA_PENDING_KEY, decision.manifest.version);
    if (deps.now() - startedAt > OTA_APPLY_NOW_LIMIT_MS) {
      await deps.next(bundle.id);
      return { kind: "deferred", manifest: decision.manifest };
    }
    deps.onEvent?.("applying");
    await deps.set(bundle.id);
    return { kind: "applied", manifest: decision.manifest };
  } catch {
    return { kind: "error" };
  }
};
