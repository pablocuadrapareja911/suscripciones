// Cliente del servidor propio de SubCalendar.
//
// Antes esto era el cliente de acciones de Muse (@hatch/space-sdk).
// Ahora es un fetch normal: POST {action, args} a SERVER_URL, con el
// token de sesión guardado en localStorage inyectado en args como
// `sessionToken` (y también como cabecera Authorization: Bearer, por
// si el servidor prefiere leerlo de ahí; las dos formas llevan el
// mismo token).
//
// SERVER_URL se fija al compilar (build-client.mjs, variable de
// entorno SERVER_URL) y por defecto es el Render de producción.

import type {
  Attachment, BackupAttachment, ChargeRecord, Payload, PriceChange,
  Settings, Status, Sub, TrashItem,
} from "./types";
import { STARTUP_CACHE_KEY } from "./startup-cache";
import { getLang, t, translateServerMessage } from "./i18n";

declare const __SERVER_URL__: string | undefined;
declare const __APP_VERSION__: string | undefined;

export const SERVER_URL: string =
  typeof __SERVER_URL__ === "string" && __SERVER_URL__
    ? __SERVER_URL__
    : "https://suscripciones-server.onrender.com/actions";

export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__ ? __APP_VERSION__ : "1.0.4";

/** Origen del servidor (para construir el enlace ICS /ics/<token>.ics). */
export const SERVER_ORIGIN: string = (() => {
  try { return new URL(SERVER_URL).origin; } catch { return "https://suscripciones-server.onrender.com"; }
})();

const TOKEN_KEY = "suscripciones-session-token";
export const SESSION_EXPIRED_EVENT = "suscripciones:session-expired";
/** La sesión dura 90 días (decisión 2 de Pablo), también en el móvil. */
export const SESSION_TTL_SECONDS = 90 * 86_400;

// El token se guarda en localStorage y, de espejo, en una cookie de
// 90 días del mismo origen. En el iPhone, Safari y la web de
// pantalla de inicio tienen almacenamientos separados y Safari
// puede limpiar el almacenamiento de un sitio que no se visita;
// si un almacén desaparece pero el otro sigue, la sesión se
// recupera sola en vez de pedir la contraseña otra vez. La cookie
// es del mismo origen que localStorage (mismo nivel de exposición)
// y solo viaja a GitHub Pages, nunca al servidor de acciones.
const cookiePath = (): string => {
  try {
    return window.location.pathname.startsWith("/suscripciones")
      ? "/suscripciones" : "/";
  } catch { return "/"; }
};
const readTokenCookie = (): string | null => {
  try {
    if (typeof document === "undefined") return null;
    for (const part of document.cookie.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === TOKEN_KEY && rest.length > 0) {
        return decodeURIComponent(rest.join("=")) || null;
      }
    }
  } catch { /* sin cookies */ }
  return null;
};
const writeTokenCookie = (token: string | null) => {
  try {
    if (typeof document === "undefined") return;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    for (const path of new Set([cookiePath(), "/"])) {
      document.cookie = token
        ? `${TOKEN_KEY}=${encodeURIComponent(token)}; Max-Age=${SESSION_TTL_SECONDS}; Path=${path}; SameSite=Lax${secure}`
        : `${TOKEN_KEY}=; Max-Age=0; Path=${path}; SameSite=Lax${secure}`;
    }
  } catch { /* sin cookies: queda localStorage */ }
};

/**
 * Pide al navegador que no limpie el almacenamiento de la app
 * (Safari/iPhone lo borra de sitios sin uso si no es persistente;
 * la web de pantalla de inicio ya es persistente). Sin promesas:
 * si el navegador dice que no, se sigue igual.
 */
export const requestPersistentStorage = (): void => {
  try {
    void navigator.storage?.persist?.().catch(() => false);
  } catch { /* navegador viejo */ }
};

export const getSessionToken = (): string | null => {
  try {
    const stored = window.localStorage.getItem(TOKEN_KEY);
    if (stored) return stored;
  } catch { /* sigue con la cookie */ }
  const fromCookie = readTokenCookie();
  if (fromCookie) {
    // Rehidratar localStorage para la próxima apertura.
    try { window.localStorage.setItem(TOKEN_KEY, fromCookie); } catch { /* nada */ }
    return fromCookie;
  }
  return null;
};

/** Devuelve si el token quedó guardado en algún almacén. */
export const setSessionToken = (token: string | null): boolean => {
  let saved = false;
  try {
    if (token) {
      try {
        window.localStorage.setItem(TOKEN_KEY, token);
      } catch {
        // Almacenamiento lleno (el origen github.io se comparte con
        // las demás webs de Pablo): la sesión manda sobre la copia
        // sin conexión y el borrador, se liberan y se reintenta.
        window.localStorage.removeItem(STARTUP_CACHE_KEY);
        window.localStorage.removeItem("sub-draft-v2");
        window.localStorage.setItem(TOKEN_KEY, token);
      }
      saved = true;
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
      saved = true;
    }
  } catch { /* queda la cookie */ }
  writeTokenCookie(token);
  if (token) {
    requestPersistentStorage();
    if (readTokenCookie() === token) saved = true;
  }
  return saved;
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 0, code = "") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Saca el mensaje de error de las formas habituales de respuesta. */
const errorMessage = (body: unknown): string | null => {
  if (!isRecord(body)) return null;
  if (typeof body.error === "string" && body.error) return body.error;
  if (isRecord(body.error) && typeof body.error.message === "string") return body.error.message;
  if (typeof body.message === "string" && body.message && body.ok === false) return body.message;
  return null;
};
const errorCode = (body: unknown): string => {
  if (!isRecord(body)) return "";
  if (typeof body.code === "string") return body.code;
  if (isRecord(body.error) && typeof body.error.code === "string") return body.error.code;
  return "";
};

/**
 * Desenvuelve el sobre del servidor. El servidor real responde
 * {data: …} en TODAS las acciones (ver server/src/server.ts:
 * `json(req, { data })`), sin ok:true. Si no se desenvuelve ese
 * sobre, register/login parecen no devolver la cuenta («El servidor
 * no ha devuelto tu cuenta») aunque el servidor haya respondido 200
 * con sessionToken y user dentro de data. También se aceptan las
 * formas {ok:true, result|data: …} y {result: …} por si cambian.
 */
export const unwrapServerBody = (body: unknown): unknown => {
  if (isRecord(body) && body.ok === true) {
    if ("result" in body) return body.result;
    if ("data" in body) return body.data;
  }
  if (isRecord(body) && Object.keys(body).length === 1) {
    if ("data" in body) return body.data;
    if ("result" in body) return body.result;
  }
  return body;
};
const unwrap = unwrapServerBody;

// Acciones que no necesitan sesión (si fallan con 401 no es que la
// sesión haya caducada: es que los datos no son correctos).
const PUBLIC_ACTIONS = new Set([
  "register", "login", "requestPasswordReset", "resetPassword",
]);

// Acciones donde un 401 significa «contraseña/código mal», no sesión
// caducada: equivocarse al teclear en Cuenta no debe expulsar a
// nadie. El servidor lo dice con code:"invalid_credentials" y el de
// sesión con code:"session_expired"; esta lista cubre además un
// servidor viejo que aún no mande código.
const CREDENTIAL_ACTIONS = new Set([
  "changePassword", "setupTwoFactor", "enableTwoFactor",
  "disableTwoFactor", "deleteAccount", "verifySettingsEmail",
  "logoutAllSessions", "regenerateRecoveryCodes",
  "verifyEmailCode", "resendEmailVerification",
]);

/**
 * ¿Este 401 confirma que la sesión ya no vale? Solo entonces se
 * borra el token y se expulsa (fallo real de Pablo, 26/12/2026:
 * «cada dos por tres me saca la sesión iniciada»; la 1.0.3 borraba
 * el token ante CUALQUIER 401 que no fuera de entrar/registrarse,
 * incluido equivocarse con la contraseña en Cuenta, y la primera
 * 1.0.4 ante cualquier 401 sin código).
 *
 * Reglas: hace falta un 401, haber mandado token, y que el servidor
 * lo diga con code:"session_expired". Sin código (servidor viejo)
 * solo vale si el mensaje es el de sesión caducada y la acción no
 * es de credenciales. Todo lo demás —contraseña o código mal,
 * errores 5xx, red, timeout, servidor dormido o desplegándose—
 * NUNCA cierra la sesión ni borra el token.
 */
export function isConfirmedSessionExpired(
  action: string, status: number, code: string,
  message: string | null, hadToken: boolean,
): boolean {
  if (status !== 401 || !hadToken) return false;
  if (PUBLIC_ACTIONS.has(action)) return false;
  if (code === "session_expired") return true;
  if (code) return false; // invalid_credentials u otro: no es la sesión
  if (CREDENTIAL_ACTIONS.has(action)) return false;
  return /sesión ha caducado|inicia sesión para continuar/i.test(message ?? "");
}

/** Fallo temporal: merece reintento en acciones de solo lectura. */
export const isTransientStatus = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

// Acciones de solo lectura: reintentarlas tras un 502/503 (Render
// despertando o desplegando) o un corte de red es seguro y evita
// que abrir la app con el servidor dormido parezca un cierre.
const SAFE_RETRY_ACTIONS = new Set([
  "me", "listHouseholds", "listSubscriptions", "listTrash",
  "listExtras", "getSettings", "exportBackup",
]);

/**
 * Llama a una acción del servidor. Nunca rompe la pantalla: cualquier
 * fallo sale como ApiError con un mensaje claro en español. Un fallo
 * temporal (red, timeout, 408/429/5xx, Render despertando o
 * desplegando) jamás borra el token; en acciones de solo lectura se
 * reintenta dos veces antes de rendirse.
 */
export async function callAction<T>(
  action: string,
  args: Record<string, unknown> = {},
  opts: { retryDelaysMs?: number[] } = {},
): Promise<T> {
  const delays = SAFE_RETRY_ACTIONS.has(action)
    ? (opts.retryDelaysMs ?? [1_500, 4_000]) : [];
  let lastError: ApiError | null = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => window.setTimeout(r, delays[attempt - 1]));
    }
    try {
      return await callActionOnce<T>(action, args);
    } catch (e) {
      lastError = e instanceof ApiError ? e : new ApiError(String(e));
      const transient = lastError.status === 0 || isTransientStatus(lastError.status);
      if (!transient || attempt === delays.length) throw lastError;
    }
  }
  throw lastError ?? new ApiError(t("No se ha podido completar."));
}

async function callActionOnce<T>(action: string, args: Record<string, unknown>): Promise<T> {
  const token = getSessionToken();
  const payload: Record<string, unknown> = { ...args };
  // El idioma elegido viaja al servidor para correos, calendario
  // ICS y mensajes en el mismo idioma (un servidor viejo lo ignora).
  if (payload.lang === undefined) payload.lang = getLang();
  if (token && payload.sessionToken === undefined) payload.sessionToken = token;

  let response: Response;
  const controller = new AbortController();
  // El servidor gratuito de Render se duerme: la primera petición puede
  // tardar ~1 minuto en despertar. Damos margen de sobra.
  const timer = window.setTimeout(() => controller.abort(), 90_000);
  try {
    response = await fetch(SERVER_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action, args: payload }),
      signal: controller.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new ApiError(t("El servidor está tardando mucho en responder (puede estar despertando). Espera un poco y vuelve a intentarlo."));
    }
    throw new ApiError(t("No se ha podido conectar con el servidor. Comprueba tu conexión y vuelve a intentarlo en un momento."));
  } finally {
    window.clearTimeout(timer);
  }

  let body: unknown = null;
  const text = await response.text().catch(() => "");
  if (text) {
    try { body = JSON.parse(text) as unknown; } catch { body = null; }
  }

  if (!response.ok || errorMessage(body)) {
    const serverMsg = errorMessage(body);
    const code = errorCode(body);
    if (isConfirmedSessionExpired(action, response.status, code, serverMsg, Boolean(token))) {
      setSessionToken(null);
      try { window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); } catch { /* nada */ }
      throw new ApiError(t("Tu sesión ha caducado. Entra otra vez, por favor."), 401, "session_expired");
    }
    if (response.status === 401 && serverMsg) {
      throw new ApiError(translateServerMessage(serverMsg), 401, code || "invalid_credentials");
    }
    if (response.status === 404 || code === "unknown_action" || code === "not_found") {
      throw new ApiError(
        serverMsg && !/unknown|not found/i.test(serverMsg)
          ? translateServerMessage(serverMsg)
          : t("Esta parte todavía no está lista en el servidor. Inténtalo más tarde; tus datos están a salvo."),
        response.status, code || "unknown_action",
      );
    }
    if (isTransientStatus(response.status)) {
      throw new ApiError(
        (serverMsg ? translateServerMessage(serverMsg) : null) ?? t("El servidor está despertando o ha tenido un problema temporal. Tu sesión sigue guardada; vuelve a intentarlo en un momento."),
        response.status, code,
      );
    }
    throw new ApiError(serverMsg ? translateServerMessage(serverMsg) : t("No se ha podido completar. Revisa los datos y vuelve a intentarlo."), response.status, code);
  }

  return unwrap(body) as T;
}

// ---- Acciones de suscripciones (las de siempre) ----

export const api = {
  listSubscriptions: (args: Record<string, never> = {}) =>
    callAction<{ subscriptions: Sub[] }>("listSubscriptions", args),
  createSubscription: (payload: Payload) =>
    callAction<{ subscription: Sub }>("createSubscription", { ...payload }),
  updateSubscription: (args: Payload & { id: number }) =>
    callAction<{ subscription: Sub }>("updateSubscription", { ...args }),
  setSubscriptionStatus: (args: { id: number; status: Status; pauseUntil: string | null; statusEffectiveDate: string | null }) =>
    callAction<{ subscription: Sub }>("setSubscriptionStatus", { ...args }),
  markUsed: (args: { id: number; lastUsedOn: string | null }) =>
    callAction<{ subscription: Sub }>("markUsed", { ...args }),
  deleteSubscription: (args: { id: number }) =>
    callAction<{ ok: boolean }>("deleteSubscription", { ...args }),
  listTrash: (args: Record<string, never> = {}) =>
    callAction<{ trash: TrashItem[] }>("listTrash", args),
  restoreSubscription: (args: { id: number }) =>
    callAction<{ ok: boolean }>("restoreSubscription", { ...args }),
  purgeSubscription: (args: { id: number }) =>
    callAction<{ ok: boolean }>("purgeSubscription", { ...args }),
  importSubscriptions: (args: { subscriptions: Payload[] }) =>
    callAction<{ imported: number; rowErrors?: Array<{ row: number; message: string }> }>(
      "importSubscriptions", { subscriptions: args.subscriptions }),
  listExtras: (args: Record<string, never> = {}) =>
    callAction<{ priceChanges: PriceChange[]; chargeRecords: ChargeRecord[]; attachments: Attachment[] }>("listExtras", args),
  setChargeRecord: (args: { subscriptionId: number; chargeDate: string; status: "paid" | "failed" | "skipped" | null; amountCents: number }) =>
    callAction<{ ok: boolean }>("setChargeRecord", { ...args }),
  setChargeSettlement: (args: { subscriptionId: number; chargeDate: string; settled: boolean; amountCents: number }) =>
    callAction<{ ok: boolean }>("setChargeSettlement", { ...args }),
  addPriceChange: (args: { subscriptionId: number; newCents: number; effectiveDate: string }) =>
    callAction<{ ok: boolean }>("addPriceChange", { ...args }),
  uploadAttachment: (args: { subscriptionId: number; kind: Attachment["kind"]; fileName: string; mimeType: string; dataBase64: string }) =>
    callAction<{
      attachment: Attachment;
      quotaWarning?: string | null;
      storageUsedBytes?: number; attachmentCount?: number;
    }>("uploadAttachment", { ...args }),
  deleteAttachment: (args: { id: number }) =>
    callAction<{ ok: boolean }>("deleteAttachment", { ...args }),
  getSettings: (args: Record<string, never> = {}) =>
    callAction<Settings>("getSettings", args),
  updateSettings: (settings: Settings) =>
    callAction<Settings & {
      emailVerificationPending?: boolean;
      emailVerificationSent?: boolean;
      emailConfigured?: boolean;
    }>("updateSettings", { ...settings }),
  verifySettingsEmail: (args: { code: string }) =>
    callAction<Settings & { emailVerificationPending?: boolean }>(
      "verifySettingsEmail", { ...args }),
  exportBackup: (args: { includeAttachments?: boolean } = {}) =>
    callAction<{
      backup: string; attachmentsIncluded?: boolean; attachmentCount?: number;
    }>("exportBackup", { ...args }),
  restoreBackup: (args: {
    settings: Settings;
    subscriptions: Sub[];
    priceChanges: PriceChange[];
    chargeRecords: ChargeRecord[];
    attachments?: BackupAttachment[];
    version?: number;
  }) => callAction<{ restored: number; attachmentsRestored?: number }>(
    "restoreBackup", { ...args }),
};

/** Lee un archivo como base64 (antes lo hacía el SDK de Muse). */
export async function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { dataBase64: window.btoa(binary), mimeType: file.type || "application/octet-stream" };
}
