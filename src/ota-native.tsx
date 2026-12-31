// Parte nativa de la actualización automática (OTA), solo Android.
// En web/iPhone no hace nada: la web ya se actualiza sola al abrirla.
//
// Al abrir la app:
//  1. Se confirma al plugin que este paquete arranca bien
//     (notifyAppReady). Si un paquete nuevo no llega hasta aquí, el
//     plugin vuelve solo al anterior: vuelta atrás automática.
//  2. Se comprueba el manifiesto oficial y, si hay paquete web más
//     nuevo compatible, se descarga (el plugin verifica su SHA-256)
//     y se aplica recargando. Sesión y datos locales no se tocan.
//  3. Si la versión nueva exige APK nueva, sale un aviso con botón
//     que abre la descarga de la Release en el navegador. Android no
//     permite instalar una APK en silencio fuera de Play: habrá que
//     tocar «Instalar» una vez, y eso se dice tal cual en el aviso.
//
// El plugin es @capgo/capacitor-updater (código abierto, modo manual,
// sin cuenta ni servidor de Capgo: stats desactivadas en
// capacitor.config.ts y el paquete sale de GitHub Pages, gratis).
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { useEffect, useRef, useState } from "react";
import { APP_VERSION } from "./api";
import { joinCodeFromDeepLink, PENDING_JOIN_KEY } from "./deep-link";
import {
  isVersion,
  OTA_MANIFEST_URL,
  runOtaCheck,
  type OtaManifest,
  type OtaStorage,
} from "./ota";
import { onLangChange, t } from "./i18n";

const storage: OtaStorage = {
  get: (key) => {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set: (key, value) => {
    try {
      if (value) window.localStorage.setItem(key, value);
      else window.localStorage.removeItem(key);
    } catch { /* sin almacenamiento: el plugin sigue protegiendo */ }
  },
};

const fetchManifest = async (): Promise<unknown> => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(OTA_MANIFEST_URL, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`ota.json ${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
};

type OtaUiState =
  | { kind: "idle" }
  | { kind: "updating" }
  | { kind: "native"; manifest: OtaManifest };

export function OtaBanner() {
  const [state, setState] = useState<OtaUiState>({ kind: "idle" });
  const [dismissed, setDismissed] = useState(false);
  const [, setLangTick] = useState(0);
  useEffect(() => onLangChange(() => setLangTick((n) => n + 1)), []);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
      return;
    }
    // Enlace profundo (invitación al hogar): guardar el código donde
    // ya lo busca la pantalla de acceso y recargar sin perder sesión.
    void App.addListener("appUrlOpen", ({ url }) => {
      const code = joinCodeFromDeepLink(url);
      if (!code) return;
      try {
        if (window.localStorage.getItem(PENDING_JOIN_KEY) === code) return;
        window.localStorage.setItem(PENDING_JOIN_KEY, code);
      } catch { return; }
      window.location.reload();
    }).catch(() => { /* sin enlaces profundos: la app sigue igual */ });
    void (async () => {
      try {
        // Primero confirmar que este paquete vive (anti vuelta atrás
        // innecesaria), luego ya comprobar si hay uno más nuevo.
        await CapacitorUpdater.notifyAppReady();
      } catch { /* si el plugin no responde, la app sigue igual */ }
      const result = await runOtaCheck({
        fetchManifest,
        current: async () => {
          const current = await CapacitorUpdater.current();
          return {
            // La versión del JS que está corriendo es la verdad del
            // paquete; la del plugin, la de la APK instalada.
            bundleVersion: isVersion(APP_VERSION)
              ? APP_VERSION
              : current.bundle.version,
            nativeVersion: current.native,
          };
        },
        download: (manifest) =>
          CapacitorUpdater.download({
            url: manifest.bundleUrl,
            version: manifest.version,
            checksum: manifest.checksum,
          }),
        set: async (id) => { await CapacitorUpdater.set({ id }); },
        next: async (id) => { await CapacitorUpdater.next({ id }); },
        storage,
        now: () => Date.now(),
        onEvent: () => setState({ kind: "updating" }),
      });
      if (result.kind === "native-update") {
        setState({ kind: "native", manifest: result.manifest });
      } else if (result.kind !== "applied") {
        setState({ kind: "idle" });
      }
    })();
  }, []);

  if (dismissed || state.kind === "idle") return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 z-50 mx-auto max-w-md rounded-3xl bg-[#14141c] p-4 text-white shadow-xl"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 92px)" }}
    >
      {state.kind === "updating" ? (
        <p className="text-sm font-semibold">{t("Actualizando la app…")}</p>
      ) : (
        <>
          <p className="text-sm font-semibold">
            {t("Hay una versión nueva (")}{state.manifest.version}{t(") que necesita instalar la app otra vez.")} </p>
          <p className="mt-1 text-[13px] leading-snug text-white/70">
            {t("Esta vez no se puede actualizar sola: toca el botón, descarga la app y toca «Instalar». Tu sesión y tus datos se quedan.")} </p>
          <div className="mt-3 flex gap-2">
            <a
              href={state.manifest.apkUrl}
              className="flex-1 rounded-full bg-white px-4 py-2.5 text-center text-sm font-bold text-[#14141c]"
            >
              {t("Descargar e instalar")} </a>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="rounded-full bg-white/15 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {t("Ahora no")} </button>
          </div>
        </>
      )}
    </div>
  );
}
