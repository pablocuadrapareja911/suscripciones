// Cliente del servidor propio de «Calendario de suscripciones».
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

export const getSessionToken = (): string | null => {
  try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setSessionToken = (token: string | null) => {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch { /* sin almacenamiento: la sesión dura lo que dure la pestaña */ }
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
// sesión haya caducado: es que los datos no son correctos).
const PUBLIC_ACTIONS = new Set([
  "register", "login", "requestPasswordReset", "resetPassword",
  "verifyEmailCode", "resendEmailVerification",
]);

// Acciones donde un 401 significa «contraseña/código mal», no sesión
// caducada: equivocarse al teclear en Cuenta no debe expulsar a
// nadie. El servidor nuevo lo dice con code:"invalid_credentials" y
// el de sesión con code:"session_expired"; esta lista cubre además
// un servidor viejo que aún no mande código.
const CREDENTIAL_ACTIONS = new Set([
  "changePassword", "setupTwoFactor", "enableTwoFactor",
  "disableTwoFactor", "deleteAccount", "verifySettingsEmail",
  "logoutAllSessions", "regenerateRecoveryCodes",
]);

/**
 * Llama a una acción del servidor. Nunca rompe la pantalla: cualquier
 * fallo sale como ApiError con un mensaje claro en español.
 */
export async function callAction<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = getSessionToken();
  const payload: Record<string, unknown> = { ...args };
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
      throw new ApiError("El servidor está tardando mucho en responder (puede estar despertando). Espera un poco y vuelve a intentarlo.");
    }
    throw new ApiError("No se ha podido conectar con el servidor. Comprueba tu conexión y vuelve a intentarlo en un momento.");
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
    const sessionExpired = response.status === 401
      && !PUBLIC_ACTIONS.has(action)
      && code !== "invalid_credentials"
      && (code === "session_expired" || !CREDENTIAL_ACTIONS.has(action));
    if (sessionExpired) {
      setSessionToken(null);
      try { window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); } catch { /* nada */ }
      throw new ApiError("Tu sesión ha caducado. Entra otra vez, por favor.", 401, code || "unauthorized");
    }
    if (response.status === 401 && serverMsg) {
      throw new ApiError(serverMsg, 401, code || "invalid_credentials");
    }
    if (response.status === 404 || code === "unknown_action" || code === "not_found") {
      throw new ApiError(
        serverMsg && !/unknown|not found/i.test(serverMsg)
          ? serverMsg
          : "Esta parte todavía no está lista en el servidor. Inténtalo más tarde; tus datos están a salvo.",
        response.status, code || "unknown_action",
      );
    }
    if (response.status >= 500) {
      throw new ApiError(serverMsg ?? "El servidor ha tenido un problema. Vuelve a intentarlo en un momento.", response.status, code);
    }
    throw new ApiError(serverMsg ?? "No se ha podido completar. Revisa los datos y vuelve a intentarlo.", response.status, code);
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
