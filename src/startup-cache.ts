// Arranque rápido (1.0.11): enseñar al instante lo último guardado
// en el móvil mientras el servidor responde, como Home Stuff.
//
// Antes la copia local («subs-cache-v2») solo se usaba si el
// servidor fallaba: cada apertura esperaba en serie a comprobar la
// sesión («me») y después a las 4 consultas de datos. Ahora:
//  - Con token y usuario guardados se entra directamente («in») y
//    la sesión se verifica en segundo plano; solo un 401 confirmado
//    de sesión caducada expulsa a la pantalla de acceso (api.ts).
//  - Inicio pinta la última copia guardada (suscripciones, ajustes
//    y extras) y se actualiza sola cuando llega lo nuevo.
//  - Papelera y extras no bloquean Inicio: extras se pide cuando
//    los datos de Inicio ya llegaron (o al abrir Análisis/ficha) y
//    la papelera al abrir Gestionar.
//
// La copia lleva la cuenta dueña: si en el mismo móvil entra otra
// persona, su copia no se le enseña (además, al entrar se borra la
// copia anterior, ver auth.tsx). Las copias de versiones anteriores
// no llevan dueña; se aceptan porque solo podían crearse con la
// sesión de quien las guardó y se borran al cambiar de cuenta.

import type { ChargeRecord, PriceChange, Settings, Sub, Tab, User } from "./types";

export const STARTUP_CACHE_KEY = "subs-cache-v2";

/** Al cambiar de hogar, la copia en memoria también se borra. */
export const HOUSEHOLD_CHANGED_EVENT = "suscripciones:household-changed";

export type StartupSnapshot = {
  subs: Sub[];
  settings: Settings;
  priceChanges: PriceChange[];
  chargeRecords: ChargeRecord[];
  /** Cuenta dueña de la copia (correo en minúsculas o id). */
  ownerKey?: string;
  savedAt?: number;
};

/** Clave de cuenta para atar la copia a su dueña. */
export const ownerKeyFor = (user: Pick<User, "id" | "email"> | null | undefined): string | null => {
  if (!user) return null;
  const email = user.email?.trim().toLowerCase();
  if (email) return email;
  return user.id !== "" && user.id != null ? String(user.id) : null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Lee la copia guardada. Devuelve null si no hay, está rota o es de
 * otra cuenta: en esos casos se arranca como antes, esperando al
 * servidor, sin enseñar datos de nadie.
 */
export function parseStartupSnapshot(
  raw: string | null | undefined,
  ownerKey: string | null,
): StartupSnapshot | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw) as unknown; } catch { return null; }
  if (!isRecord(parsed)) return null;
  if (!Array.isArray(parsed.subs) || !isRecord(parsed.settings)) return null;
  const owner = typeof parsed.ownerKey === "string" && parsed.ownerKey
    ? parsed.ownerKey : undefined;
  if (owner && owner !== ownerKey) return null;
  return {
    subs: parsed.subs as Sub[],
    settings: parsed.settings as Settings,
    priceChanges: Array.isArray(parsed.priceChanges)
      ? parsed.priceChanges as PriceChange[] : [],
    chargeRecords: Array.isArray(parsed.chargeRecords)
      ? parsed.chargeRecords as ChargeRecord[] : [],
    ownerKey: owner,
    savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : undefined,
  };
}

export function readStartupSnapshot(
  storage: Pick<Storage, "getItem">,
  ownerKey: string | null,
): StartupSnapshot | null {
  try {
    return parseStartupSnapshot(storage.getItem(STARTUP_CACHE_KEY), ownerKey);
  } catch { return null; }
}

export function writeStartupSnapshot(
  storage: Pick<Storage, "setItem">,
  snapshot: StartupSnapshot,
): void {
  try {
    storage.setItem(STARTUP_CACHE_KEY, JSON.stringify(snapshot));
  } catch { /* sin espacio: la sesión manda, se sigue sin copia */ }
}

/**
 * Nueva copia tras llegar datos frescos. Si extras aún no ha
 * llegado (va diferido), se conservan los extras de la copia
 * anterior: guardar [] borraría los cobros marcados y el historial
 * de precios que Inicio enseña al instante en la próxima apertura.
 */
export function mergeStartupSnapshot(
  previous: StartupSnapshot | null,
  fresh: {
    subs: Sub[];
    settings: Settings;
    extras?: { priceChanges: PriceChange[]; chargeRecords: ChargeRecord[] } | null;
    ownerKey: string | null;
    now: number;
  },
): StartupSnapshot {
  return {
    subs: fresh.subs,
    settings: fresh.settings,
    priceChanges: fresh.extras?.priceChanges ?? previous?.priceChanges ?? [],
    chargeRecords: fresh.extras?.chargeRecords ?? previous?.chargeRecords ?? [],
    ownerKey: fresh.ownerKey ?? previous?.ownerKey,
    savedAt: fresh.now,
  };
}

/**
 * Estado inicial de sesión. Con token y usuario guardados se entra
 * al instante y «me» verifica en segundo plano (si la sesión
 * caducó de verdad, el 401 confirmado expulsa como antes). Sin
 * usuario guardado se espera a «me», como antes; sin token, acceso.
 */
export function initialAuthStatus(
  hasToken: boolean,
  hasCachedUser: boolean,
): "loading" | "out" | "in" {
  if (!hasToken) return "out";
  return hasCachedUser ? "in" : "loading";
}

/**
 * Extras (historial de precios, cobros marcados, adjuntos) no hace
 * falta para ver Inicio: se pide cuando los datos de Inicio ya
 * llegaron, o antes si se abre Análisis o una ficha, que sí lo usan.
 */
export function shouldFetchExtras(state: {
  tab: Tab;
  detailOpen: boolean;
  homeDataSettled: boolean;
}): boolean {
  return state.homeDataSettled || state.tab === "analysis" || state.detailOpen;
}

/** La papelera solo se ve en Gestionar: se pide al abrirlo. */
export function shouldFetchTrash(tab: Tab): boolean {
  return tab === "manage";
}
