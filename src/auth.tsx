// Cuenta, hogar compartido y enlace ICS.
//
// Pantalla de acceso (entrar / crear cuenta / he olvidado mi
// contraseña) y sección «Cuenta» dentro de la app (perfil, miembros
// del hogar, código de invitación para compartir con Rocío, unirse
// con un código y enlace ICS para el calendario del iPhone/Google).
//
// Acciones del servidor que usa: register, verifyEmailCode,
// resendEmailVerification, login, logout, logoutAllSessions, me,
// updateProfile, changePassword, setupTwoFactor, enableTwoFactor,
// regenerateRecoveryCodes, disableTwoFactor, deleteAccount,
// requestPasswordReset,
// resetPassword, listHouseholds, createHousehold, renameHousehold,
// switchHousehold, getInviteCode, joinHousehold, leaveHousehold,
// removeMember, getCalendarLink, revokeCalendarLink. Si alguna
// todavía no existe en el servidor, se enseña un mensaje claro y
// la app no se rompe (ver api.ts).

import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type FormEvent, type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ApiError, SERVER_ORIGIN, SESSION_EXPIRED_EVENT, callAction,
  fileToBase64, getSessionToken, requestPersistentStorage, setSessionToken,
} from "./api";
import type { Household, HouseholdMember, User } from "./types";
import {
  HOUSEHOLD_CHANGED_EVENT, initialAuthStatus, STARTUP_CACHE_KEY,
} from "./startup-cache";

// ---------- Lectura flexible de respuestas del servidor ----------
// El servidor es nuevo: aceptamos las formas razonables de respuesta
// ({user}, {me}, el usuario suelto, {sessionToken} o {token}…) para
// que un detalle de forma no deje a nadie fuera.

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function readUser(v: unknown): User | null {
  if (!isRecord(v)) return null;
  const inner = isRecord(v.user) ? v.user : isRecord(v.me) ? v.me : isRecord(v.account) ? v.account : v;
  const email = str(inner.email);
  const name = str(inner.name) ?? str(inner.displayName);
  if (!email && !name) return null;
  const id = inner.id;
  return {
    id: typeof id === "number" || typeof id === "string" ? id : email ?? name ?? "",
    name: name ?? email ?? "Tu cuenta",
    email: email ?? "",
    photoUrl: str(inner.photoUrl) ?? str(inner.avatarUrl) ?? str(inner.photo) ?? null,
    twoFactorEnabled: inner.twoFactorEnabled === true,
    // D3: un servidor viejo no manda el campo: se da por confirmado.
    emailVerified: inner.emailVerified !== false,
    recoveryCodesLeft: typeof inner.recoveryCodesLeft === "number"
      ? inner.recoveryCodesLeft : null,
  };
}

function readToken(v: unknown): string | null {
  if (!isRecord(v)) return null;
  return str(v.sessionToken) ?? str(v.token) ?? str(v.session_token);
}

function readMember(v: unknown, me: User | null): HouseholdMember | null {
  if (!isRecord(v)) return null;
  const user = isRecord(v.user) ? v.user : v;
  const name = str(user.name) ?? str(v.name);
  const email = str(user.email) ?? str(v.email) ?? "";
  if (!name && !email) return null;
  const id = user.id ?? v.id ?? v.userId;
  return {
    id: typeof id === "number" || typeof id === "string" ? id : email,
    name: name ?? email,
    email,
    photoUrl: str(user.photoUrl) ?? str(user.avatarUrl) ?? str(v.photoUrl) ?? null,
    role: str(v.role),
    isMe: v.isMe === true || v.me === true
      || (me !== null && email !== "" && email.toLowerCase() === me.email.toLowerCase()),
  };
}

function readOneHousehold(house: Record<string, unknown>, me: User | null): Household {
  const rawMembers = Array.isArray(house.members) ? house.members : [];
  const members = rawMembers
    .map((m) => readMember(m, me))
    .filter((m): m is HouseholdMember => m !== null);
  const id = house.id ?? house.householdId;
  const ownerId = house.ownerId;
  return {
    id: typeof id === "number" || typeof id === "string" ? id : null,
    name: str(house.name) ?? "Tu hogar",
    members,
    ownerId: typeof ownerId === "number" || typeof ownerId === "string" ? ownerId : null,
    isOwner: house.isOwner === true
      || (me !== null && ownerId !== undefined && String(ownerId) === String(me.id)),
    role: str(house.role),
  };
}

/** Todos los hogares de la cuenta + cuál es el activo (selector A8). */
function readHouseholds(
  v: unknown, me: User | null,
): { households: Household[]; activeId: number | string | null } {
  const root = isRecord(v) ? v : {};
  const list = Array.isArray(root.households) ? root.households.filter(isRecord) : [];
  if (list.length > 0) {
    const households = list.map((h) => readOneHousehold(h, me));
    const active = households.find((h) => String(h.id) === String(root.activeHouseholdId))
      ?? households[0]!;
    return { households, activeId: active.id };
  }
  const house = isRecord(root.household) ? root.household : root;
  const single = readOneHousehold(house, me);
  return { households: [single], activeId: single.id };
}


function readInvite(v: unknown): {
  code: string | null; joinUrl: string | null; expiresAt: number | null;
} {
  if (!isRecord(v)) return { code: null, joinUrl: null, expiresAt: null };
  const invite = isRecord(v.invite) ? v.invite : v;
  const expiresAt = invite.expiresAt ?? v.expiresAt;
  return {
    code: str(invite.code) ?? str(invite.inviteCode) ?? str(v.code) ?? str(v.inviteCode),
    expiresAt: typeof expiresAt === "number" ? expiresAt : null,
    // A9: el enlace bueno lo da el servidor. Construirlo con
    // window.location.origin en la APK daba capacitor://localhost,
    // un enlace muerto al compartir la invitación.
    joinUrl: str(invite.joinUrl) ?? str(v.joinUrl),
  };
}

function readIcsUrl(v: unknown): string | null {
  if (!isRecord(v)) return null;
  const url = str(v.url) ?? str(v.icsUrl) ?? str(v.calendarUrl) ?? str(v.link);
  if (url) return url.startsWith("http") ? url : `${SERVER_ORIGIN}${url.startsWith("/") ? "" : "/"}${url}`;
  const token = str(v.token) ?? str(v.icsToken);
  return token ? `${SERVER_ORIGIN}/ics/${encodeURIComponent(token)}.ics` : null;
}

/**
 * Llama a la acción del servidor real y, si ese servidor no la conoce
 * (404 / unknown_action), prueba el nombre alternativo. Así el cliente
 * funciona con el servidor tal cual está y con los nombres previstos
 * al principio (getHousehold/createInvite/getIcsToken/rotateIcsToken).
 */
async function callWithFallback(
  primary: string,
  primaryArgs: Record<string, unknown>,
  fallback: string,
  fallbackArgs: Record<string, unknown> = primaryArgs,
): Promise<unknown> {
  try {
    return await callAction<unknown>(primary, primaryArgs);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.code === "unknown_action")) {
      // Ojo: un 404 con mensaje propio (p. ej. código de invitación que
      // no vale) no debe reintentarse con otro nombre.
      if (e.code === "unknown_action" || /todavía no está lista/.test(e.message)) {
        return callAction<unknown>(fallback, fallbackArgs);
      }
    }
    throw e;
  }
}

const errText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

// ---------- Foto de perfil: se reduce antes de subirla ----------

type PhotoPick = { base64: string; mimeType: string; preview: string };

async function preparePhoto(file: File): Promise<PhotoPick> {
  if (!file.type.startsWith("image/")) throw new Error("Elige una imagen, por favor.");
  try {
    const bitmap = await createImageBitmap(file);
    const size = 512;
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("sin lienzo");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { base64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg", preview: dataUrl };
  } catch {
    if (file.size > 2_000_000) throw new Error("Esa foto es demasiado grande. Elige otra más pequeña.");
    const { dataBase64, mimeType } = await fileToBase64(file);
    return { base64: dataBase64, mimeType, preview: `data:${mimeType};base64,${dataBase64}` };
  }
}

export function Avatar({ name, photoUrl, size = 40 }: { name: string; photoUrl?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  if (photoUrl && !failed) {
    return (
      <img src={photoUrl} alt="" width={size} height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
        onError={() => setFailed(true)} draggable={false} />
    );
  }
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold text-white"
      style={{
        width: size, height: size, fontSize: size * 0.38,
        background: "linear-gradient(145deg,#0a84ff,#bf5af2)",
      }}>
      {initials}
    </span>
  );
}

function PhotoPicker({ name, photoUrl, onPick, label, optional = true }: {
  name: string;
  photoUrl: string | null;
  onPick: (photo: PhotoPick | null) => void;
  label: string;
  optional?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  return (
    <div className="flex items-center gap-3">
      <Avatar name={name || "?"} photoUrl={preview ?? photoUrl} size={56} />
      <div className="min-w-0">
        <button type="button" onClick={() => inputRef.current?.click()}
          className="spring rounded-full bg-[var(--surface-2)] px-4 py-2 text-sm font-bold"
          aria-label={label}>
          {preview || photoUrl ? "Cambiar foto" : optional ? "Añadir foto (opcional)" : "Añadir foto"}
        </button>
        {error && <p role="alert" className="mt-1 text-xs font-semibold text-[#d61c4e]">{error}</p>}
      </div>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" aria-label={label}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const photo = await preparePhoto(file);
            setPreview(photo.preview);
            setError("");
            onPick(photo);
          } catch (err) {
            setError(errText(err, "No se pudo usar esa foto."));
          }
        }} />
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

// ---------- Contexto de sesión ----------

type AuthState = {
  // "unreachable": hay sesión guardada pero el servidor no responde
  // (dormido, desplegando, sin conexión). NUNCA se pasa a "out" por
  // un fallo temporal: la sesión sigue guardada y se reintenta.
  status: "loading" | "out" | "in" | "unreachable";
  retrySession: () => void;
  user: User | null;
  notice: string;
  login: (email: string, password: string, totpCode?: string) => Promise<{
    needsTwoFactor: boolean; needsEmailVerification: boolean;
  }>;
  completeAuth: (res: unknown) => Promise<void>;
  register: (name: string, email: string, password: string, photo: PhotoPick | null) => Promise<{
    needsEmailVerification: boolean;
  }>;
  logout: (msg?: string) => Promise<void>;
  setUser: (user: User) => void;
  clearNotice: () => void;
};

const AuthContext = createContext<AuthState | null>(null);
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth fuera de AuthProvider");
  return ctx;
}

const USER_CACHE_KEY = "suscripciones-user";
const PENDING_JOIN_KEY = "suscripciones-pending-join-code";

export const pendingJoinCode = (): string => {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("join");
    if (fromUrl) {
      window.localStorage.setItem(PENDING_JOIN_KEY, fromUrl.trim().toUpperCase());
      return fromUrl.trim().toUpperCase();
    }
    return window.localStorage.getItem(PENDING_JOIN_KEY) ?? "";
  } catch { return ""; }
};
export const clearPendingJoinCode = () => {
  try { window.localStorage.removeItem(PENDING_JOIN_KEY); } catch { /* nada */ }
};

const cacheUser = (user: User | null) => {
  try {
    if (user) window.localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(USER_CACHE_KEY);
  } catch { /* nada */ }
};
const cachedUser = (): User | null => {
  try {
    const raw = window.localStorage.getItem(USER_CACHE_KEY);
    return raw ? readUser(JSON.parse(raw) as unknown) : null;
  } catch { return null; }
};
// La copia sin conexión es de la cuenta anterior: al cambiar de cuenta
// se borra para no enseñar datos de otra persona en el mismo móvil.
const clearOfflineCache = () => {
  try { window.localStorage.removeItem(STARTUP_CACHE_KEY); } catch { /* nada */ }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  // Arranque rápido: con sesión conocida (token + usuario guardados)
  // se entra al instante y «me» verifica en segundo plano en
  // paralelo con los datos; si la sesión caducó de verdad, el 401
  // confirmado expulsa a acceso como antes (evento de api.ts).
  const [status, setStatus] = useState<AuthState["status"]>(() =>
    initialAuthStatus(Boolean(getSessionToken()), cachedUser() !== null));
  const [user, setUserState] = useState<User | null>(() => (getSessionToken() ? cachedUser() : null));
  const [notice, setNotice] = useState("");

  const setUser = useCallback((next: User) => {
    setUserState(next);
    cacheUser(next);
  }, []);

  const signOutLocal = useCallback((msg: string) => {
    setSessionToken(null);
    cacheUser(null);
    clearOfflineCache();
    setUserState(null);
    setStatus("out");
    setNotice(msg);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    const onExpired = () => signOutLocal("Tu sesión ha caducado. Entra otra vez, por favor.");
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [signOutLocal]);

  const [sessionCheck, setSessionCheck] = useState(0);
  const retrySession = useCallback(() => {
    setStatus((prev) => (prev === "unreachable" ? "loading" : prev));
    setSessionCheck((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!getSessionToken()) return;
    requestPersistentStorage();
    let alive = true;
    let timer: number | undefined;
    // Reapertura con servidor dormido/desplegando o sin conexión:
    // se reintenta con espera creciente y la sesión NO se toca.
    // Solo un 401 confirmado de sesión caducada (evento de api.ts)
    // lleva a la pantalla de acceso. Antes, sin copia local del
    // usuario, un fallo temporal al abrir dejaba a Pablo en la
    // pantalla de acceso como si le hubieran cerrado la sesión.
    const delays = [3_000, 8_000, 20_000, 45_000];
    const attempt = async (n: number): Promise<void> => {
      try {
        const res = await callAction<unknown>("me", {});
        if (!alive) return;
        const me = readUser(res);
        if (!me) throw new ApiError("Respuesta sin cuenta.", 0, "bad_shape");
        setUser(me);
        setNotice("");
        setStatus("in");
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.code === "session_expired") return;
        if (cachedUser()) { setStatus("in"); return; }
        setStatus(n >= delays.length ? "unreachable" : "loading");
        if (n < delays.length) {
          timer = window.setTimeout(() => { void attempt(n + 1); }, delays[n]);
        } else {
          setStatus("unreachable");
        }
      }
    };
    void attempt(0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [setUser, sessionCheck]);

  const finishAuth = useCallback(async (res: unknown) => {
    const token = readToken(res);
    const saved = token ? setSessionToken(token) : true;
    let me = readUser(res);
    if (!me && (token || getSessionToken())) {
      try { me = readUser(await callAction<unknown>("me", {})); } catch { me = null; }
    }
    if (!me) {
      throw new Error("El servidor no ha devuelto tu cuenta. Vuelve a intentarlo en un momento.");
    }
    clearOfflineCache();
    setUser(me);
    setNotice(saved ? ""
      : "Este navegador no deja guardar la sesión: al cerrar, tendrás que entrar otra vez. Añade la web a la pantalla de inicio para que se quede guardada.");
    setStatus("in");
    void queryClient.invalidateQueries();
  }, [queryClient, setUser]);

  const login = useCallback(async (email: string, password: string, totpCode?: string) => {
    const res = await callAction<unknown>("login", {
      email: email.trim(), password,
      ...(totpCode ? { totpCode: totpCode.trim() } : {}),
    });
    // Cuenta con verificación en dos pasos: el servidor pide el código.
    if (isRecord(res) && res.needsTwoFactor === true) {
      return { needsTwoFactor: true, needsEmailVerification: false };
    }
    // D3: correo sin confirmar y el servidor ya puede mandar el
    // código a todo el mundo: se pide antes de entrar.
    if (isRecord(res) && res.needsEmailVerification === true) {
      return { needsTwoFactor: false, needsEmailVerification: true };
    }
    await finishAuth(res);
    return { needsTwoFactor: false, needsEmailVerification: false };
  }, [finishAuth]);

  const register = useCallback(async (name: string, email: string, password: string, photo: PhotoPick | null) => {
    const res = await callAction<unknown>("register", {
      name: name.trim(),
      email: email.trim(),
      password,
    });
    // D3: si el correo de la app llega a todo el mundo, hay que
    // confirmar el código antes de entrar (la foto se sube después
    // de confirmar, en la pantalla de acceso).
    if (isRecord(res) && res.needsEmailVerification === true) {
      return { needsEmailVerification: true };
    }
    const token = readToken(res);
    if (token) setSessionToken(token);
    if (photo) {
      // El registro no lleva foto: se sube justo después como perfil.
      try {
        const updated = await callAction<unknown>("updateProfile", {
          name: name.trim(),
          avatarImageBase64: photo.base64,
          avatarMimeType: photo.mimeType,
        });
        await finishAuth(updated);
        return { needsEmailVerification: false };
      } catch { /* la cuenta ya existe: entrar sin foto y que la suba luego */ }
    }
    await finishAuth(res);
    return { needsEmailVerification: false };
  }, [finishAuth]);

  const logout = useCallback(async (msg?: string) => {
    try { await callAction<unknown>("logout", {}); } catch { /* salimos igual */ }
    signOutLocal(msg ?? "Has cerrado sesión. Hasta luego.");
  }, [signOutLocal]);

  return (
    <AuthContext.Provider value={{
      status, user, notice, login, register, logout, setUser, retrySession,
      completeAuth: finishAuth,
      clearNotice: () => setNotice(""),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

// ---------- Pantalla de acceso ----------

const inputCls = "w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3.5 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]";
const labelCls = "mb-1.5 block text-sm font-bold";

type AuthMode = "login" | "register" | "forgot" | "reset" | "verifyEmail";

export function AuthScreen() {
  const { login, register, notice, clearNotice, completeAuth } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const resetFromUrl = params.get("reset") ?? "";
  const [mode, setMode] = useState<AuthMode>(resetFromUrl ? "reset" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [photo, setPhoto] = useState<PhotoPick | null>(null);
  const [code, setCode] = useState(resetFromUrl);
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [resetNeedsTotp, setResetNeedsTotp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const joinPending = pendingJoinCode();

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setPassword("");
    setPassword2("");
    setError("");
    setInfo("");
    clearNotice();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    clearNotice();
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Ese correo no parece válido. Revísalo, por favor.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        if (!password) throw new Error("Escribe tu contraseña.");
        if (needsTotp && !totpCode.trim()) throw new Error("Escribe el código de verificación de tu app de códigos.");
        const ask = await login(cleanEmail, password, needsTotp ? totpCode : undefined);
        if (ask.needsTwoFactor) {
          setNeedsTotp(true);
          setInfo("Tu cuenta tiene verificación en dos pasos: escribe el código de tu app de códigos (o un código de reserva) y toca Entrar otra vez.");
        } else if (ask.needsEmailVerification) {
          setMode("verifyEmail");
          setCode("");
          setInfo(`Te hemos mandado un código de 6 números a ${cleanEmail}. Escríbelo para confirmar tu correo y entrar.`);
        }
      } else if (mode === "register") {
        if (!name.trim()) throw new Error("Pon tu nombre, por favor.");
        if (password.length < 8) throw new Error("La contraseña necesita al menos 8 caracteres.");
        if (password !== password2) throw new Error("Las dos contraseñas no coinciden.");
        const reg = await register(name, cleanEmail, password, photo);
        if (reg.needsEmailVerification) {
          setMode("verifyEmail");
          setCode("");
          setInfo(`Te hemos mandado un código de 6 números a ${cleanEmail}. Escríbelo para terminar de crear tu cuenta.`);
        }
      } else if (mode === "verifyEmail") {
        if (!code.trim()) throw new Error("Escribe el código que te ha llegado por correo.");
        const res = await callAction<unknown>("verifyEmailCode", {
          email: cleanEmail, password, code: code.trim(),
          ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        });
        setPassword("");
        setPassword2("");
        await completeAuth(res);
        if (photo) {
          try {
            await callAction<unknown>("updateProfile", {
              name: name.trim(),
              avatarImageBase64: photo.base64,
              avatarMimeType: photo.mimeType,
            });
          } catch { /* la cuenta ya está creada: la foto puede subirla luego */ }
        }
      } else if (mode === "forgot") {
        const res = await callAction<unknown>("requestPasswordReset", { email: cleanEmail });
        setMode("reset");
        setInfo(isRecord(res) && res.emailConfigured === false
          ? "El envío de correos todavía no está configurado en el servidor, así que el código no te llegará. Avisa a Pablo para que lo active."
          : "Si ese correo tiene cuenta, te llegará un código de 6 números para cambiar la contraseña (vale 15 minutos). Revisa también el correo no deseado.");
      } else {
        if (!code.trim()) throw new Error("Escribe el código que te ha llegado por correo.");
        if (password.length < 8) throw new Error("La contraseña nueva necesita al menos 8 caracteres.");
        if (password !== password2) throw new Error("Las dos contraseñas no coinciden.");
        if (resetNeedsTotp && !totpCode.trim()) {
          throw new Error("Escribe también el código de verificación de tu app de códigos.");
        }
        const res = await callAction<unknown>("resetPassword", {
          email: cleanEmail, code: code.trim(), newPassword: password,
          ...(resetNeedsTotp ? { totpCode: totpCode.trim() } : {}),
        });
        // A3: recuperar por correo no salta la verificación en dos
        // pasos: si la cuenta la tiene, se pide también ese código
        // antes de cambiar nada.
        if (isRecord(res) && res.needsTwoFactor === true) {
          setResetNeedsTotp(true);
          setInfo("Tu cuenta tiene verificación en dos pasos: escribe el código de tu app de códigos y toca «Cambiar contraseña» otra vez. El código del correo sigue valiendo.");
          return;
        }
        setPassword("");
        setPassword2("");
        if (readToken(res)) {
          // El servidor ya te deja dentro con la contraseña nueva.
          await completeAuth(res);
        } else {
          setMode("login");
          setInfo("Contraseña cambiada. Entra con la nueva, por favor.");
        }
      }
    } catch (err) {
      setError(errText(err, "No se ha podido. Vuelve a intentarlo."));
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<AuthMode, { title: string; sub: string; button: string }> = {
    login: { title: "Hola otra vez", sub: "Entra para ver tus suscripciones y tus próximos cobros.", button: "Entrar" },
    register: { title: "Crea tu cuenta", sub: "Solo tu nombre, tu correo y una contraseña. La foto es opcional.", button: "Crear cuenta" },
    forgot: { title: "¿Has olvidado tu contraseña?", sub: "Pon tu correo y te mandamos un código para cambiarla.", button: "Mandarme el código" },
    reset: { title: "Pon una contraseña nueva", sub: "Escribe el código que te ha llegado por correo y tu contraseña nueva.", button: "Cambiar contraseña" },
    verifyEmail: { title: "Confirma tu correo", sub: "Te hemos mandado un código de 6 números. Escríbelo aquí para entrar.", button: "Confirmar y entrar" },
  };
  const t = titles[mode];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-md px-4 pb-16 pt-10">
        <section className="relative overflow-hidden rounded-[32px] bg-[#101018] p-6 text-white shadow-2xl">
          <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#0a84ff]/35 blur-3xl" />
          <div aria-hidden className="absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-[#bf5af2]/30 blur-3xl" />
          <div className="relative">
            <img src="./icons/icon-192.png" alt="" width={64} height={64}
              className="mb-4 rounded-[18px] shadow-lg" draggable={false} />
            <h1 className="text-3xl font-extrabold tracking-tight">Calendario de suscripciones</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              Tus cobros en un calendario: qué te cobran, qué día y cuánto te queda por pagar.
            </p>
          </div>
        </section>

        {joinPending && (
          <p role="status" className="anim-rise mt-4 rounded-[22px] bg-[#0a84ff]/14 px-4 py-3 text-sm font-semibold">
            Tienes un código de invitación guardado (<strong>{joinPending}</strong>).
            Entra o crea tu cuenta y luego únete al hogar desde «Cuenta».
          </p>
        )}
        {notice && !error && (
          <p role="status" className="anim-rise mt-4 rounded-[22px] bg-[#ff9f0a]/16 px-4 py-3 text-sm font-semibold">{notice}</p>
        )}

        <section aria-label={t.title} className="anim-rise mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
          <h2 className="text-xl font-extrabold tracking-tight">{t.title}</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">{t.sub}</p>

          <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-4" noValidate>
            {mode === "register" && (
              <>
                <div>
                  <label htmlFor="auth-name" className={labelCls}>Tu nombre</label>
                  <input id="auth-name" className={inputCls} value={name} autoComplete="name"
                    onChange={(e) => setName(e.target.value)} placeholder="Pablo" maxLength={60} />
                </div>
                <PhotoPicker name={name} photoUrl={null} onPick={setPhoto} label="Elegir foto de perfil" />
              </>
            )}
            <div>
              <label htmlFor="auth-email" className={labelCls}>Correo electrónico</label>
              <input id="auth-email" className={inputCls} type="email" inputMode="email"
                autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.es" maxLength={120} />
            </div>
            {(mode === "reset" || mode === "verifyEmail") && (
              <div>
                <label htmlFor="auth-code" className={labelCls}>Código del correo</label>
                <input id="auth-code" className={inputCls} value={code} autoComplete="one-time-code"
                  onChange={(e) => setCode(e.target.value)} placeholder="El código que te ha llegado" maxLength={120} />
              </div>
            )}
            {mode !== "forgot" && mode !== "verifyEmail" && (
              <div>
                <label htmlFor="auth-password" className={labelCls}>
                  {mode === "reset" ? "Contraseña nueva" : "Contraseña"}
                </label>
                <div className="relative">
                  <input id="auth-password" className={`${inputCls} pr-20`}
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "login" ? "Tu contraseña" : "Al menos 8 caracteres"} />
                  <button type="button" onClick={() => setShowPassword((v) => !v)}
                    className="spring absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 text-sm font-bold text-[var(--accent)]"
                    aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}>
                    {showPassword ? "Ocultar" : "Ver"}
                  </button>
                </div>
              </div>
            )}
            {((mode === "login" && needsTotp) || (mode === "reset" && resetNeedsTotp)
              || (mode === "verifyEmail" && needsTotp)) && (
              <div>
                <label htmlFor="auth-totp" className={labelCls}>Código de verificación</label>
                <input id="auth-totp" className={inputCls} value={totpCode}
                  autoComplete="one-time-code" maxLength={12}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Código de 6 números o de reserva" />
              </div>
            )}
            {(mode === "register" || mode === "reset") && (
              <div>
                <label htmlFor="auth-password2" className={labelCls}>Repite la contraseña</label>
                <input id="auth-password2" className={inputCls}
                  type={showPassword ? "text" : "password"} autoComplete="new-password"
                  value={password2} onChange={(e) => setPassword2(e.target.value)}
                  placeholder="La misma otra vez" />
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-2xl bg-[#ff375f]/12 px-4 py-3 text-sm font-semibold text-[#b3123f]">{error}</p>
            )}
            {info && (
              <p role="status" className="rounded-2xl bg-[#30d158]/16 px-4 py-3 text-sm font-semibold">{info}</p>
            )}

            <button type="submit" disabled={busy}
              className="spring w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/35 disabled:opacity-50"
              aria-label={t.button}>
              {busy ? "Un momento… (el servidor puede estar despertando)" : t.button}
            </button>
          </form>

          {mode === "verifyEmail" && (
            <button type="button" disabled={resending}
              onClick={async () => {
                setError("");
                setResending(true);
                try {
                  const res = await callAction<unknown>("resendEmailVerification", {
                    email: email.trim(), password,
                  });
                  setInfo(isRecord(res) && res.emailVerificationSent === true
                    ? "Código nuevo mandado. Revisa tu correo (y el no deseado)."
                    : "No se ha podido mandar el código ahora. Espera un poco y prueba otra vez.");
                } catch (err) {
                  setError(errText(err, "No se ha podido mandar el código."));
                } finally {
                  setResending(false);
                }
              }}
              className="spring mt-3 w-full py-1.5 text-sm font-bold text-[var(--accent)] disabled:opacity-50">
              {resending ? "Mandando…" : "No me llega: mandarme otro código"}
            </button>
          )}
          <div className="mt-5 space-y-1 text-center text-sm font-semibold">
            {mode === "login" && (
              <>
                <button type="button" onClick={() => switchMode("forgot")}
                  className="spring block w-full py-1.5 text-[var(--accent)]">
                  He olvidado mi contraseña
                </button>
                <button type="button" onClick={() => switchMode("register")}
                  className="spring block w-full py-1.5 text-[var(--accent)]">
                  Todavía no tengo cuenta: crear una
                </button>
              </>
            )}
            {mode !== "login" && (
              <button type="button" onClick={() => switchMode("login")}
                className="spring block w-full py-1.5 text-[var(--accent)]">
                Ya tengo cuenta: entrar
              </button>
            )}
            {mode === "forgot" && (
              <button type="button" onClick={() => switchMode("reset")}
                className="spring block w-full py-1.5 text-[var(--accent)]">
                Ya tengo el código
              </button>
            )}
          </div>
        </section>

        <p className="mt-4 px-2 text-center text-xs leading-relaxed text-[var(--dim)]">
          Tus suscripciones se guardan en tu hogar: si compartes el código de invitación,
          la otra persona verá las mismas suscripciones que tú.
        </p>
      </main>
    </div>
  );
}

export function SessionUnreachable() {
  const { retrySession } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-[var(--text)]">
      <div className="max-w-sm text-center">
        <img src="./icons/icon-192.png" alt="" width={72} height={72}
          className="mx-auto rounded-[20px] shadow-lg" draggable={false} />
        <p role="status" className="mt-4 font-bold">Tu sesión sigue guardada</p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Ahora mismo no se puede hablar con el servidor (puede estar
          despertando). No tienes que entrar otra vez: espera un poco
          y reinténtalo.
        </p>
        <button type="button" onClick={retrySession}
          className="spring mt-5 rounded-full bg-[var(--accent)] px-6 py-3 font-bold text-white shadow-lg">
          Reintentar
        </button>
      </div>
    </div>
  );
}

export function AuthLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-[var(--text)]">
      <div className="text-center">
        <img src="./icons/icon-192.png" alt="" width={72} height={72}
          className="mx-auto rounded-[20px] shadow-lg" draggable={false} />
        <p role="status" className="mt-4 font-bold">Abriendo tus suscripciones…</p>
        <p className="mt-1 text-sm text-[var(--dim)]">Si el servidor estaba dormido, puede tardar un poco.</p>
      </div>
    </div>
  );
}

// ---------- Sección «Cuenta» ----------

export function AccountSection({ onFlash }: { onFlash: (msg: string) => void }) {
  const { user, logout, setUser } = useAuth();
  const queryClient = useQueryClient();

  const [profileName, setProfileName] = useState(user?.name ?? "");
  const [profilePhoto, setProfilePhoto] = useState<PhotoPick | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");

  // Seguridad (A8): cambiar contraseña, dos pasos y borrar cuenta
  // existían en el servidor pero no tenían botón en la app.
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [newPw2, setNewPw2] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwError, setPwError] = useState("");
  const [twoFactorPw, setTwoFactorPw] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpUrl, setTotpUrl] = useState("");
  const [totpCodeInput, setTotpCodeInput] = useState("");
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorMsg, setTwoFactorMsg] = useState("");
  const [twoFactorError, setTwoFactorError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePw, setDeletePw] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [households, setHouseholds] = useState<Household[]>([]);
  const [activeHouseholdId, setActiveHouseholdId] = useState<number | string | null>(null);
  const [householdError, setHouseholdError] = useState("");
  const [householdLoading, setHouseholdLoading] = useState(true);
  const [houseBusy, setHouseBusy] = useState(false);
  const [newHouseholdName, setNewHouseholdName] = useState("");
  const [renameName, setRenameName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [inviteJoinUrl, setInviteJoinUrl] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [joinCode, setJoinCode] = useState(() => pendingJoinCode());
  const [joinBusy, setJoinBusy] = useState(false);
  const [houseMsg, setHouseMsg] = useState("");
  const [houseError, setHouseError] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<HouseholdMember | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const [icsUrl, setIcsUrl] = useState("");
  const [icsError, setIcsError] = useState("");
  const [icsBusy, setIcsBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [icsMsg, setIcsMsg] = useState("");

  const [confirmLogout, setConfirmLogout] = useState(false);
  // D2: cerrar sesión en todos los dispositivos.
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [logoutAllPw, setLogoutAllPw] = useState("");
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);
  const [logoutAllError, setLogoutAllError] = useState("");
  // D3: confirmar el correo desde Cuenta (si el código llega).
  const [emailCode, setEmailCode] = useState("");
  const [emailVerifyBusy, setEmailVerifyBusy] = useState(false);
  const [emailVerifyMsg, setEmailVerifyMsg] = useState("");
  const [emailVerifyError, setEmailVerifyError] = useState("");
  const [emailBannerDismissed, setEmailBannerDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(
        `suscripciones-email-banner-${user?.email ?? ""}`) === "1";
    } catch { return false; }
  });
  // D4: códigos de reserva recién creados (se enseñan una vez).
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  // D5: cuándo caduca el código de invitación enseñado.
  const [inviteExpiresAt, setInviteExpiresAt] = useState<number | null>(null);

  const household = households.find((h) => String(h.id) === String(activeHouseholdId))
    ?? households[0] ?? null;
  const isOwner = household?.isOwner === true;
  const householdIdNum = typeof household?.id === "number"
    ? household.id
    : household?.id != null && Number.isFinite(Number(household.id))
      ? Number(household.id) : null;

  const applyHouseholds = useCallback((res: unknown): Household | null => {
    const { households: list, activeId } = readHouseholds(res, user);
    setHouseholds(list);
    setActiveHouseholdId(activeId);
    return list.find((h) => String(h.id) === String(activeId)) ?? list[0] ?? null;
  }, [user]);

  const loadHousehold = useCallback(async () => {
    setHouseholdLoading(true);
    setHouseholdError("");
    try {
      const res = await callWithFallback("listHouseholds", {}, "getHousehold", {});
      applyHouseholds(res);
    } catch (e) {
      setHouseholdError(errText(e, "No se ha podido cargar tu hogar."));
    } finally {
      setHouseholdLoading(false);
    }
  }, [applyHouseholds]);

  // A8: el enlace ICS ya no se crea solo por abrir «Cuenta»: se pide
  // con un botón y solo entonces existe.
  const loadIcs = useCallback(async () => {
    setIcsBusy(true);
    setIcsError("");
    try {
      const res = await callWithFallback("getCalendarLink", {}, "getIcsToken", {});
      const url = readIcsUrl(res);
      if (!url) throw new Error("El servidor no ha devuelto el enlace del calendario.");
      setIcsUrl(url);
    } catch (e) {
      setIcsError(errText(e, "No se ha podido cargar el enlace del calendario."));
    } finally {
      setIcsBusy(false);
    }
  }, []);

  useEffect(() => { void loadHousehold(); }, [loadHousehold]);
  useEffect(() => { setProfileName(user?.name ?? ""); }, [user?.name]);
  useEffect(() => { setRenameName(household?.name ?? ""); }, [household?.id, household?.name]);

  if (!user) return null;

  const afterHouseholdChange = (res: unknown): Household | null => {
    const active = applyHouseholds(res);
    setInviteCode("");
    setInviteJoinUrl("");
    setInviteExpiresAt(null);
    setIcsUrl("");
    setConfirmLeave(false);
    setConfirmRemove(null);
    clearOfflineCache();
    try { window.dispatchEvent(new Event(HOUSEHOLD_CHANGED_EVENT)); } catch { /* nada */ }
    void queryClient.invalidateQueries();
    return active;
  };

  const saveProfile = async () => {
    setProfileMsg("");
    setProfileError("");
    if (!profileName.trim()) {
      setProfileError("Pon tu nombre, por favor.");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await callAction<unknown>("updateProfile", {
        name: profileName.trim(),
        ...(profilePhoto
          ? { avatarImageBase64: profilePhoto.base64, avatarMimeType: profilePhoto.mimeType }
          : {}),
      });
      const updated = readUser(res);
      setUser(updated ?? {
        ...user,
        name: profileName.trim(),
        photoUrl: profilePhoto ? profilePhoto.preview : user.photoUrl,
      });
      setProfilePhoto(null);
      setProfileMsg("Perfil guardado.");
      void loadHousehold();
    } catch (e) {
      setProfileError(errText(e, "No se ha podido guardar el perfil."));
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setPwMsg("");
    setPwError("");
    if (!currentPw) { setPwError("Escribe tu contraseña actual."); return; }
    if (newPw.length < 8) { setPwError("La contraseña nueva necesita al menos 8 caracteres."); return; }
    if (newPw !== newPw2) { setPwError("Las dos contraseñas nuevas no coinciden."); return; }
    setPwBusy(true);
    try {
      await callAction<unknown>("changePassword", {
        currentPassword: currentPw, newPassword: newPw,
      });
      setCurrentPw("");
      setNewPw("");
      setNewPw2("");
      setPwMsg("Contraseña cambiada. Se han cerrado las sesiones de tus otros dispositivos y te hemos mandado un aviso a tu correo.");
    } catch (e) {
      setPwError(errText(e, "No se ha podido cambiar la contraseña."));
    } finally {
      setPwBusy(false);
    }
  };

  const startTwoFactor = async () => {
    setTwoFactorMsg("");
    setTwoFactorError("");
    if (!twoFactorPw) { setTwoFactorError("Escribe tu contraseña para activar la verificación en dos pasos."); return; }
    setTwoFactorBusy(true);
    try {
      const res = await callAction<unknown>("setupTwoFactor", { password: twoFactorPw });
      const secret = isRecord(res) ? str(res.secret) : null;
      const url = isRecord(res) ? str(res.otpauthUrl) : null;
      if (!secret) throw new Error("El servidor no ha devuelto la clave de activación.");
      setTotpSecret(secret);
      setTotpUrl(url ?? "");
      setTwoFactorMsg("Añade la clave a tu app de códigos (Google Authenticator, 1Password…) y escribe abajo el código de 6 números que te enseñe. La clave caduca en 15 minutos.");
    } catch (e) {
      setTwoFactorError(errText(e, "No se ha podido empezar la activación."));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const confirmTwoFactor = async () => {
    setTwoFactorMsg("");
    setTwoFactorError("");
    if (!totpCodeInput.trim()) { setTwoFactorError("Escribe el código de 6 números de tu app de códigos."); return; }
    setTwoFactorBusy(true);
    try {
      const res = await callAction<unknown>("enableTwoFactor", {
        password: twoFactorPw, code: totpCodeInput.trim(),
      });
      const codes = isRecord(res) && Array.isArray(res.recoveryCodes)
        ? res.recoveryCodes.filter((c): c is string => typeof c === "string") : [];
      setRecoveryCodes(codes);
      setUser({ ...user, twoFactorEnabled: true, recoveryCodesLeft: codes.length || 8 });
      setTotpSecret("");
      setTotpUrl("");
      setTotpCodeInput("");
      setTwoFactorPw("");
      setTwoFactorMsg("Verificación en dos pasos activada. Guarda los códigos de reserva de abajo en papel: si pierdes el móvil, con uno de ellos puedes entrar. Te hemos mandado un aviso a tu correo.");
    } catch (e) {
      setTwoFactorError(errText(e, "No se ha podido activar. Revisa el código y prueba otra vez."));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const disableTwoFactor = async () => {
    setTwoFactorMsg("");
    setTwoFactorError("");
    if (!twoFactorPw) { setTwoFactorError("Escribe tu contraseña."); return; }
    if (!totpCodeInput.trim()) { setTwoFactorError("Escribe el código de tu app de códigos o un código de reserva."); return; }
    setTwoFactorBusy(true);
    try {
      await callAction<unknown>("disableTwoFactor", {
        password: twoFactorPw, code: totpCodeInput.trim(),
      });
      setUser({ ...user, twoFactorEnabled: false, recoveryCodesLeft: null });
      setRecoveryCodes([]);
      setTotpCodeInput("");
      setTwoFactorPw("");
      setTwoFactorMsg("Verificación en dos pasos desactivada y códigos de reserva borrados. Te hemos mandado un aviso a tu correo.");
    } catch (e) {
      setTwoFactorError(errText(e, "No se ha podido desactivar. Revisa la contraseña y el código."));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const regenerateRecovery = async () => {
    setTwoFactorMsg("");
    setTwoFactorError("");
    if (!twoFactorPw) { setTwoFactorError("Escribe tu contraseña."); return; }
    if (!totpCodeInput.trim()) { setTwoFactorError("Escribe el código de tu app de códigos."); return; }
    setTwoFactorBusy(true);
    try {
      const res = await callAction<unknown>("regenerateRecoveryCodes", {
        password: twoFactorPw, code: totpCodeInput.trim(),
      });
      const codes = isRecord(res) && Array.isArray(res.recoveryCodes)
        ? res.recoveryCodes.filter((c): c is string => typeof c === "string") : [];
      setRecoveryCodes(codes);
      setUser({ ...user, recoveryCodesLeft: codes.length || 8 });
      setTotpCodeInput("");
      setTwoFactorPw("");
      setTwoFactorMsg("Códigos de reserva nuevos creados: los anteriores ya no valen. Guárdalos en papel.");
    } catch (e) {
      setTwoFactorError(errText(e, "No se han podido crear códigos nuevos."));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const deleteAccount = async () => {
    setDeleteError("");
    if (!deletePw) { setDeleteError("Escribe tu contraseña para borrar la cuenta."); return; }
    setDeleteBusy(true);
    try {
      await callAction<unknown>("deleteAccount", { password: deletePw });
      await logout("Tu cuenta se ha borrado. Hasta luego.");
    } catch (e) {
      setDeleteError(errText(e, "No se ha podido borrar la cuenta."));
      setDeleteBusy(false);
    }
  };

  const verifyMyEmail = async () => {
    setEmailVerifyMsg("");
    setEmailVerifyError("");
    if (!emailCode.trim()) { setEmailVerifyError("Escribe el código de 6 números."); return; }
    setEmailVerifyBusy(true);
    try {
      await callAction<unknown>("verifyEmailCode", { code: emailCode.trim() });
      setUser({ ...user, emailVerified: true });
      setEmailCode("");
      setEmailVerifyMsg("Correo confirmado. Gracias.");
    } catch (e) {
      setEmailVerifyError(errText(e, "No se ha podido confirmar. Revisa el código."));
    } finally {
      setEmailVerifyBusy(false);
    }
  };

  const resendMyEmailCode = async () => {
    setEmailVerifyMsg("");
    setEmailVerifyError("");
    setEmailVerifyBusy(true);
    try {
      const res = await callAction<unknown>("resendEmailVerification", {});
      setEmailVerifyMsg(isRecord(res) && res.emailVerificationSent === true
        ? "Código mandado a tu correo. Revisa también el no deseado."
        : "Ahora mismo el correo de la app no puede llegar a todo el mundo, así que el código puede no llegarte. No pasa nada: puedes seguir usando la app y confirmarlo más adelante.");
    } catch (e) {
      setEmailVerifyError(errText(e, "No se ha podido mandar el código."));
    } finally {
      setEmailVerifyBusy(false);
    }
  };

  const logoutAll = async () => {
    setLogoutAllError("");
    if (!logoutAllPw) { setLogoutAllError("Escribe tu contraseña para confirmar."); return; }
    setLogoutAllBusy(true);
    try {
      await callAction<unknown>("logoutAllSessions", { password: logoutAllPw });
      await logout("Has cerrado sesión en todos tus dispositivos. Entra otra vez con tu contraseña.");
    } catch (e) {
      setLogoutAllError(errText(e, "No se ha podido cerrar sesión en todos los dispositivos."));
      setLogoutAllBusy(false);
    }
  };

  const switchHousehold = async (id: number | string) => {
    setHouseMsg("");
    setHouseError("");
    setHouseBusy(true);
    try {
      const res = await callAction<unknown>("switchHousehold", { householdId: Number(id) });
      const active = afterHouseholdChange(res);
      setHouseMsg(active ? `Ahora estás en «${active.name}».` : "Hogar cambiado.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido cambiar de hogar."));
    } finally {
      setHouseBusy(false);
    }
  };

  const createHousehold = async () => {
    const name = newHouseholdName.trim();
    setHouseMsg("");
    setHouseError("");
    if (!name) { setHouseError("Pon un nombre al hogar nuevo, por ejemplo «Casa de mamá»."); return; }
    setHouseBusy(true);
    try {
      const res = await callAction<unknown>("createHousehold", { name });
      const active = afterHouseholdChange(res);
      setNewHouseholdName("");
      setHouseMsg(active ? `Hogar «${active.name}» creado y estás en él. Tus otros hogares siguen arriba para cambiar cuando quieras.` : "Hogar creado.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido crear el hogar."));
    } finally {
      setHouseBusy(false);
    }
  };

  const renameHousehold = async () => {
    const name = renameName.trim();
    setHouseMsg("");
    setHouseError("");
    if (!name || householdIdNum === null) { setHouseError("Pon un nombre al hogar."); return; }
    setHouseBusy(true);
    try {
      const res = await callAction<unknown>("renameHousehold", {
        householdId: householdIdNum, name,
      });
      applyHouseholds(res);
      setHouseMsg("Nombre del hogar guardado.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido cambiar el nombre del hogar."));
    } finally {
      setHouseBusy(false);
    }
  };

  const createInvite = async (rotate = false) => {
    setHouseMsg("");
    setHouseError("");
    setInviteBusy(true);
    try {
      const res = await callWithFallback("getInviteCode", { rotate }, "createInvite", {});
      const invite = readInvite(res);
      if (!invite.code) throw new Error("El servidor no ha devuelto el código de invitación.");
      setInviteCode(invite.code);
      setInviteJoinUrl(invite.joinUrl ?? "");
      setInviteExpiresAt(invite.expiresAt);
      setHouseMsg(rotate ? "Código nuevo creado: el anterior ya no vale." : "Comparte este código con quien quieras que vea este hogar.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido crear el código."));
    } finally {
      setInviteBusy(false);
    }
  };

  // A9: enlace del servidor, nunca window.location.origin (en la APK
  // es capacitor://localhost y el enlace salía muerto).
  const inviteLink = inviteJoinUrl
    || (inviteCode ? `${SERVER_ORIGIN}/join?code=${encodeURIComponent(inviteCode)}` : "");

  const shareInvite = async () => {
    const expiry = inviteExpiresAt
      ? `\nVale hasta el ${new Date(inviteExpiresAt).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}.`
      : "";
    const text = `Únete a mi hogar en Calendario de suscripciones con este código: ${inviteCode}\n${inviteLink}${expiry}`;
    if (navigator.share) {
      try { await navigator.share({ title: "Calendario de suscripciones", text }); return; }
      catch { /* si cancela, ofrecemos copiar */ }
    }
    onFlash(await copyText(text) ? "Invitación copiada: pégala donde quieras" : "No se ha podido copiar");
  };

  const joinHousehold = async () => {
    const code = joinCode.trim().toUpperCase();
    setHouseMsg("");
    setHouseError("");
    if (!code) {
      setHouseError("Escribe el código de invitación que te han pasado.");
      return;
    }
    setJoinBusy(true);
    try {
      const res = await callAction<unknown>("joinHousehold", { code });
      clearPendingJoinCode();
      setJoinCode("");
      const active = afterHouseholdChange(res);
      setHouseMsg(active
        ? `Ya estás en «${active.name}». Ahora veis las mismas suscripciones. Tu hogar de antes sigue arriba, en «Tus hogares».`
        : "Ya estás en el hogar. Ahora veis las mismas suscripciones.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido unir al hogar con ese código."));
    } finally {
      setJoinBusy(false);
    }
  };

  const leaveHousehold = async () => {
    setHouseMsg("");
    setHouseError("");
    setLeaveBusy(true);
    try {
      const res = await callAction<unknown>("leaveHousehold",
        householdIdNum !== null ? { householdId: householdIdNum } : {});
      const active = afterHouseholdChange(res);
      setHouseMsg(active
        ? `Has salido del hogar. Ahora estás en «${active.name}». El código de invitación y el enlace del calendario de aquel hogar han cambiado, así que lo que conocías ya no vale.`
        : "Has salido del hogar.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido salir del hogar."));
    } finally {
      setLeaveBusy(false);
    }
  };

  const removeMember = async () => {
    if (!confirmRemove || householdIdNum === null) return;
    setHouseMsg("");
    setHouseError("");
    setRemoveBusy(true);
    try {
      const res = await callAction<unknown>("removeMember", {
        householdId: householdIdNum, userId: Number(confirmRemove.id),
      });
      const name = confirmRemove.name;
      afterHouseholdChange(res);
      setHouseMsg(`${name} ya no está en el hogar. El código de invitación y el enlace del calendario han cambiado solos, así que no podrá volver con lo que conocía.`);
    } catch (e) {
      setHouseError(errText(e, "No se ha podido echar a esa persona del hogar."));
    } finally {
      setRemoveBusy(false);
    }
  };

  const rotateIcs = async () => {
    setIcsMsg("");
    setIcsError("");
    setIcsBusy(true);
    try {
      const res = await callWithFallback("getCalendarLink", { rotate: true }, "rotateIcsToken", {});
      const url = readIcsUrl(res);
      if (url) setIcsUrl(url);
      setConfirmRotate(false);
      setIcsMsg("Enlace nuevo creado. El anterior ya no funciona: vuelve a suscribirte con este.");
    } catch (e) {
      setIcsError(errText(e, "No se ha podido crear un enlace nuevo."));
    } finally {
      setIcsBusy(false);
    }
  };

  const revokeIcs = async () => {
    setIcsMsg("");
    setIcsError("");
    setIcsBusy(true);
    try {
      await callAction<unknown>("revokeCalendarLink", {});
      setIcsUrl("");
      setConfirmRevoke(false);
      setIcsMsg("Enlace borrado: ese calendario ya no se actualizará en ningún móvil. Puedes crear uno nuevo cuando quieras.");
    } catch (e) {
      setIcsError(errText(e, "No se ha podido borrar el enlace."));
    } finally {
      setIcsBusy(false);
    }
  };

  const webcalUrl = icsUrl.replace(/^https?:\/\//, "webcal://");
  const cardCls = "rounded-[28px] bg-[var(--surface)] p-5 shadow-sm";
  const msgCls = "mt-3 rounded-2xl bg-[#30d158]/16 px-4 py-3 text-sm font-semibold";
  const errCls = "mt-3 rounded-2xl bg-[#ff375f]/12 px-4 py-3 text-sm font-semibold text-[#b3123f]";

  return (
    <div className="anim-tab space-y-4">
      <section aria-label="Tu perfil" className={cardCls}>
        <h2 className="text-lg font-extrabold tracking-tight">Tu cuenta</h2>
        <div className="mt-4">
          <PhotoPicker name={profileName || user.name} photoUrl={user.photoUrl}
            onPick={setProfilePhoto} label="Cambiar foto de perfil" optional={false} />
        </div>
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="profile-name" className={labelCls}>Tu nombre</label>
            <input id="profile-name" className={inputCls} value={profileName} autoComplete="name"
              onChange={(e) => setProfileName(e.target.value)} maxLength={60} />
          </div>
          <div>
            <span className={labelCls}>Correo electrónico</span>
            <p className="rounded-2xl bg-[var(--surface-2)] px-4 py-3.5 font-semibold">{user.email}</p>
          </div>
        </div>
        {profileMsg && <p role="status" className={msgCls}>{profileMsg}</p>}
        {profileError && <p role="alert" className={errCls}>{profileError}</p>}
        <button type="button" disabled={savingProfile} onClick={() => void saveProfile()}
          className="spring mt-4 w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/35 disabled:opacity-50"
          aria-label="Guardar perfil">
          {savingProfile ? "Guardando…" : "Guardar perfil"}
        </button>
        {user.emailVerified === false && !emailBannerDismissed && (
          <div className="anim-rise mt-4 rounded-[22px] bg-[#ff9f0a]/14 p-4">
            <p className="text-sm font-semibold">
              Tu correo está por confirmar. Si te llega un código de 6 números a {user.email},
              escríbelo aquí. Si no te llega, no pasa nada: puedes seguir usando la app
              y confirmarlo más adelante.
            </p>
            <div className="mt-3 flex gap-2">
              <label htmlFor="my-email-code" className="sr-only">Código de confirmación de tu correo</label>
              <input id="my-email-code" className={`${inputCls} min-w-0 flex-1`} inputMode="numeric"
                autoComplete="one-time-code" maxLength={6} value={emailCode}
                onChange={(e) => setEmailCode(e.target.value)} placeholder="Código de 6 números" />
              <button type="button" disabled={emailVerifyBusy} onClick={() => void verifyMyEmail()}
                className="spring shrink-0 rounded-2xl bg-[#101018] px-5 font-bold text-white disabled:opacity-50"
                aria-label="Confirmar mi correo con el código">
                {emailVerifyBusy ? "…" : "Confirmar"}
              </button>
            </div>
            <div className="mt-2 flex gap-2 text-sm font-bold">
              <button type="button" disabled={emailVerifyBusy} onClick={() => void resendMyEmailCode()}
                className="spring py-1 text-[var(--accent)] disabled:opacity-50">
                Mandarme el código
              </button>
              <button type="button"
                onClick={() => {
                  setEmailBannerDismissed(true);
                  try {
                    window.localStorage.setItem(
                      `suscripciones-email-banner-${user.email}`, "1");
                  } catch { /* nada */ }
                }}
                className="spring py-1 text-[var(--dim)]">
                Ahora no
              </button>
            </div>
            {emailVerifyMsg && <p role="status" className={msgCls}>{emailVerifyMsg}</p>}
            {emailVerifyError && <p role="alert" className={errCls}>{emailVerifyError}</p>}
          </div>
        )}
        {user.emailVerified === false && emailVerifyMsg && emailBannerDismissed && (
          <p role="status" className={msgCls}>{emailVerifyMsg}</p>
        )}
        <p className="mt-4 text-xs leading-relaxed text-[var(--dim)]">
          Tu sesión dura 90 días en este dispositivo. Si pierdes el móvil o quieres
          echar a todo el mundo de tu cuenta, cierra sesión en todos los dispositivos.
        </p>
        {!confirmLogout ? (
          <button type="button" onClick={() => setConfirmLogout(true)}
            className="spring mt-3 w-full rounded-2xl bg-[var(--surface-2)] py-3 font-bold"
            aria-label="Cerrar sesión">
            Cerrar sesión
          </button>
        ) : (
          <div className="anim-rise mt-3 rounded-[22px] bg-[#ff9f0a]/14 p-4" role="alert">
            <p className="text-sm font-semibold">¿Seguro que quieres cerrar sesión en este dispositivo?</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => void logout()}
                className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white"
                aria-label="Sí, cerrar sesión">
                Sí, cerrar sesión
              </button>
              <button type="button" onClick={() => setConfirmLogout(false)}
                className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                Mejor no
              </button>
            </div>
          </div>
        )}
        {!confirmLogoutAll ? (
          <button type="button" onClick={() => setConfirmLogoutAll(true)}
            className="spring mt-3 w-full rounded-2xl bg-[var(--surface-2)] py-3 font-bold"
            aria-label="Cerrar sesión en todos los dispositivos">
            Cerrar sesión en todos los dispositivos
          </button>
        ) : (
          <div className="anim-rise mt-3 rounded-[22px] bg-[#ff375f]/10 p-4" role="alert">
            <p className="text-sm font-semibold">
              Se cerrará tu sesión en este móvil y en todos los demás. Para volver a
              entrar necesitarás tu contraseña.
            </p>
            <label htmlFor="logout-all-password" className={`${labelCls} mt-3`}>
              Escribe tu contraseña para confirmar
            </label>
            <input id="logout-all-password" className={inputCls} type="password"
              autoComplete="current-password" value={logoutAllPw}
              onChange={(e) => setLogoutAllPw(e.target.value)} />
            {logoutAllError && <p role="alert" className={errCls}>{logoutAllError}</p>}
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={logoutAllBusy} onClick={() => void logoutAll()}
                className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                aria-label="Sí, cerrar sesión en todos los dispositivos">
                {logoutAllBusy ? "Cerrando…" : "Sí, cerrar en todos"}
              </button>
              <button type="button" onClick={() => { setConfirmLogoutAll(false); setLogoutAllPw(""); setLogoutAllError(""); }}
                className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                Mejor no
              </button>
            </div>
          </div>
        )}
      </section>

      <section aria-label="Seguridad de tu cuenta" className={cardCls}>
        <h2 className="text-lg font-extrabold tracking-tight">Seguridad</h2>

        <h3 className="mt-4 font-extrabold">Cambiar contraseña</h3>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="current-password" className={labelCls}>Contraseña actual</label>
            <input id="current-password" className={inputCls} type="password" autoComplete="current-password"
              value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
          </div>
          <div>
            <label htmlFor="new-password" className={labelCls}>Contraseña nueva</label>
            <input id="new-password" className={inputCls} type="password" autoComplete="new-password"
              value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="Al menos 8 caracteres" />
          </div>
          <div>
            <label htmlFor="new-password-2" className={labelCls}>Repite la contraseña nueva</label>
            <input id="new-password-2" className={inputCls} type="password" autoComplete="new-password"
              value={newPw2} onChange={(e) => setNewPw2(e.target.value)} />
          </div>
        </div>
        {pwMsg && <p role="status" className={msgCls}>{pwMsg}</p>}
        {pwError && <p role="alert" className={errCls}>{pwError}</p>}
        <button type="button" disabled={pwBusy} onClick={() => void changePassword()}
          className="spring mt-3 w-full rounded-2xl bg-[#101018] py-3.5 font-bold text-white disabled:opacity-50"
          aria-label="Cambiar contraseña">
          {pwBusy ? "Cambiando…" : "Cambiar contraseña"}
        </button>
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
          Al cambiarla se cierran las sesiones de tus otros dispositivos y te mandamos un aviso a tu correo.
        </p>

        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold">Verificación en dos pasos</h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {user.twoFactorEnabled
              ? "Está activada: al entrar, además de la contraseña, te pedimos el código de tu app de códigos."
              : "Un código de tu app de códigos (Google Authenticator, 1Password…) además de la contraseña. Si alguien te roba la contraseña o el correo, sin ese código no entra."}
          </p>
          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="two-factor-password" className={labelCls}>Tu contraseña</label>
              <input id="two-factor-password" className={inputCls} type="password" autoComplete="current-password"
                value={twoFactorPw} onChange={(e) => setTwoFactorPw(e.target.value)} />
            </div>
            {!user.twoFactorEnabled && !totpSecret && (
              <button type="button" disabled={twoFactorBusy} onClick={() => void startTwoFactor()}
                className="spring w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white disabled:opacity-50"
                aria-label="Activar verificación en dos pasos">
                {twoFactorBusy ? "Un momento…" : "Activar verificación en dos pasos"}
              </button>
            )}
            {!user.twoFactorEnabled && totpSecret && (
              <div className="anim-rise space-y-3">
                <div className="rounded-2xl bg-[var(--surface-2)] px-4 py-3">
                  <p className="text-xs font-bold text-[var(--dim)]">Clave para tu app de códigos</p>
                  <p className="mt-1 break-all font-mono text-base font-bold tracking-wider" aria-label={`Clave de activación ${totpSecret}`}>
                    {totpSecret.replace(/(.{4})/g, "$1 ").trim()}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                    En tu app de códigos elige «añadir cuenta» e introduce esta clave a mano,
                    o toca el botón de abajo si la app está en este mismo móvil.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {totpUrl && (
                    <a href={totpUrl}
                      className="spring flex items-center justify-center rounded-2xl bg-[#101018] py-3 text-center font-bold text-white"
                      aria-label="Añadir a mi app de códigos">
                      Añadir a mi app
                    </a>
                  )}
                  <button type="button"
                    onClick={() => void copyText(totpSecret).then((ok) => onFlash(ok ? "Clave copiada" : "No se ha podido copiar"))}
                    className="spring rounded-2xl bg-[var(--surface-2)] py-3 font-bold"
                    aria-label="Copiar clave de activación">
                    Copiar clave
                  </button>
                </div>
                <div>
                  <label htmlFor="two-factor-code" className={labelCls}>Código de 6 números de tu app</label>
                  <input id="two-factor-code" className={inputCls} inputMode="numeric" autoComplete="one-time-code"
                    maxLength={10} value={totpCodeInput} onChange={(e) => setTotpCodeInput(e.target.value)}
                    placeholder="El código que te enseña la app" />
                </div>
                <button type="button" disabled={twoFactorBusy} onClick={() => void confirmTwoFactor()}
                  className="spring w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white disabled:opacity-50"
                  aria-label="Confirmar y activar la verificación en dos pasos">
                  {twoFactorBusy ? "Comprobando…" : "Confirmar y activar"}
                </button>
              </div>
            )}
            {user.twoFactorEnabled && (
              <>
                <p className="text-sm leading-relaxed text-[var(--dim)]">
                  {typeof user.recoveryCodesLeft === "number"
                    ? `Te quedan ${user.recoveryCodesLeft} de 8 códigos de reserva sin usar. ` +
                      "Si pierdes el móvil de la app de códigos, entra con uno de ellos " +
                      "(cada uno vale una sola vez)."
                    : "Si pierdes el móvil de la app de códigos, puedes entrar con un " +
                      "código de reserva. Crea los tuyos con el botón de abajo."}
                </p>
                <div>
                  <label htmlFor="two-factor-code-off" className={labelCls}>
                    Código de tu app (o de reserva para desactivar)
                  </label>
                  <input id="two-factor-code-off" className={inputCls} autoComplete="one-time-code"
                    maxLength={12} value={totpCodeInput} onChange={(e) => setTotpCodeInput(e.target.value)}
                    placeholder="Código de 6 números o de reserva" />
                </div>
                <button type="button" disabled={twoFactorBusy} onClick={() => void regenerateRecovery()}
                  className="spring w-full rounded-2xl bg-[#101018] py-3.5 font-bold text-white disabled:opacity-50"
                  aria-label="Crear códigos de reserva nuevos">
                  {twoFactorBusy ? "Un momento…" : "Crear códigos de reserva nuevos"}
                </button>
                <p className="text-xs leading-relaxed text-[var(--dim)]">
                  Al crearlos, los códigos de reserva anteriores dejan de valer.
                </p>
                <button type="button" disabled={twoFactorBusy} onClick={() => void disableTwoFactor()}
                  className="spring w-full rounded-2xl bg-[var(--surface-2)] py-3.5 font-bold disabled:opacity-50"
                  aria-label="Desactivar verificación en dos pasos">
                  {twoFactorBusy ? "Un momento…" : "Desactivar verificación en dos pasos"}
                </button>
              </>
            )}
            {recoveryCodes.length > 0 && (
              <div className="anim-rise rounded-[22px] bg-[#30d158]/14 p-4" role="status">
                <p className="text-sm font-extrabold">Tus 8 códigos de reserva</p>
                <p className="mt-1 text-sm leading-relaxed">
                  Apúntalos en papel y guárdalos en un sitio seguro. No se vuelven a
                  enseñar. Cada uno vale una sola vez si pierdes el móvil.
                </p>
                <ul className="mt-3 grid grid-cols-2 gap-2" aria-label="Códigos de reserva">
                  {recoveryCodes.map((c) => (
                    <li key={c} className="rounded-xl bg-[var(--surface)] px-3 py-2 text-center font-mono font-bold tracking-wider">
                      {c}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button"
                    onClick={() => void copyText(recoveryCodes.join("\n")).then((ok) =>
                      onFlash(ok ? "Códigos de reserva copiados" : "No se han podido copiar"))}
                    className="spring rounded-2xl bg-[#101018] py-3 font-bold text-white"
                    aria-label="Copiar códigos de reserva">
                    Copiar códigos
                  </button>
                  <button type="button" onClick={() => setRecoveryCodes([])}
                    className="spring rounded-2xl bg-[var(--surface)] py-3 font-bold"
                    aria-label="Ya los he guardado, ocultar códigos de reserva">
                    Ya los he guardado
                  </button>
                </div>
              </div>
            )}
          </div>
          {twoFactorMsg && <p role="status" className={msgCls}>{twoFactorMsg}</p>}
          {twoFactorError && <p role="alert" className={errCls}>{twoFactorError}</p>}
        </div>

        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold text-[#d61c4e]">Borrar mi cuenta</h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            Se borra tu cuenta y sales de todos tus hogares. Si un hogar se queda sin nadie,
            se borra entero con sus suscripciones; si queda alguien, el hogar sigue con esa persona.
            Esto no se puede deshacer.
          </p>
          {!confirmDelete ? (
            <button type="button" onClick={() => setConfirmDelete(true)}
              className="spring mt-3 w-full py-1 text-sm font-bold text-[#d61c4e]"
              aria-label="Borrar mi cuenta">
              Borrar mi cuenta
            </button>
          ) : (
            <div className="anim-rise mt-3 rounded-[22px] bg-[#ff375f]/10 p-4" role="alert">
              <label htmlFor="delete-password" className={labelCls}>Escribe tu contraseña para confirmar</label>
              <input id="delete-password" className={inputCls} type="password" autoComplete="current-password"
                value={deletePw} onChange={(e) => setDeletePw(e.target.value)} />
              {deleteError && <p role="alert" className={errCls}>{deleteError}</p>}
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={deleteBusy} onClick={() => void deleteAccount()}
                  className="spring flex-1 rounded-xl bg-[#d61c4e] py-2.5 font-bold text-white disabled:opacity-50"
                  aria-label="Sí, borrar mi cuenta para siempre">
                  {deleteBusy ? "Borrando…" : "Sí, borrar para siempre"}
                </button>
                <button type="button" onClick={() => { setConfirmDelete(false); setDeletePw(""); setDeleteError(""); }}
                  className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                  Mejor no
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section aria-label="Tus hogares" className={cardCls}>
        <h2 className="text-lg font-extrabold tracking-tight">Tus hogares</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Quien esté en un hogar ve las mismas suscripciones que tú en ese hogar.
          Puedes estar en varios y cambiar de uno a otro cuando quieras: cada hogar
          guarda lo suyo por separado.
        </p>

        {householdLoading && <p role="status" className="mt-4 text-sm font-semibold text-[var(--dim)]">Cargando tus hogares…</p>}
        {householdError && (
          <div className={errCls} role="alert">
            <p>{householdError}</p>
            <button type="button" onClick={() => void loadHousehold()}
              className="spring mt-2 rounded-full bg-[var(--surface)] px-4 py-2 font-bold text-[var(--text)]"
              aria-label="Reintentar cargar los hogares">
              Reintentar
            </button>
          </div>
        )}

        {households.length > 1 && (
          <ul className="mt-4 space-y-2" aria-label="Cambiar de hogar">
            {households.map((h) => {
              const active = String(h.id) === String(household?.id);
              return (
                <li key={String(h.id)}>
                  <button type="button" disabled={houseBusy || active}
                    onClick={() => h.id !== null && void switchHousehold(h.id)}
                    className={`spring flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left font-bold ${active ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2)]"}`}
                    aria-label={active ? `Hogar actual: ${h.name}` : `Cambiar al hogar ${h.name}`}
                    aria-current={active ? "true" : undefined}>
                    <span className="min-w-0 flex-1 truncate">{h.name}</span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${active ? "bg-white/25 text-white" : "bg-[var(--surface)] text-[var(--dim)]"}`}>
                      {active ? "Estás aquí" : `${h.members.length} ${h.members.length === 1 ? "persona" : "personas"}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {household && (
          <>
            <p className="mt-4 text-sm font-bold">{household.name}</p>
            <ul className="mt-2 space-y-2">
              {household.members.length === 0 && (
                <li className="rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-sm font-semibold">
                  De momento solo estás tú.
                </li>
              )}
              {household.members.map((member) => (
                <li key={String(member.id)} className="flex items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-3 py-2.5">
                  <Avatar name={member.name} photoUrl={member.photoUrl} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">
                      {member.name}{member.isMe ? " (tú)" : ""}
                    </span>
                    {member.email && <span className="block truncate text-xs text-[var(--dim)]">{member.email}</span>}
                  </span>
                  {member.role && (
                    <span className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--dim)]">
                      {member.role === "admin" ? "Admin" : member.role === "member" ? "Miembro" : member.role === "owner" ? "Dueño" : member.role}
                    </span>
                  )}
                  {isOwner && !member.isMe && (
                    <button type="button" onClick={() => setConfirmRemove(member)}
                      className="spring shrink-0 rounded-full bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[#d61c4e]"
                      aria-label={`Echar a ${member.name} del hogar`}>
                      Echar
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {confirmRemove && (
              <div className="anim-rise mt-3 rounded-[22px] bg-[#ff375f]/10 p-4" role="alert">
                <p className="text-sm font-semibold">
                  ¿Echar a {confirmRemove.name} de «{household.name}»? Dejará de ver estas
                  suscripciones y el código de invitación y el enlace del calendario cambiarán
                  solos, así que no podrá volver con lo que conoce. Eso sí: los archivos que ya
                  se hubiera descargado no se pueden des-ver.
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={removeBusy} onClick={() => void removeMember()}
                    className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                    aria-label={`Sí, echar a ${confirmRemove.name}`}>
                    {removeBusy ? "Echando…" : "Sí, echar"}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(null)}
                    className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                    Mejor no
                  </button>
                </div>
              </div>
            )}
            {isOwner && (
              <div className="mt-4 flex gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor="rename-household" className="sr-only">Nombre del hogar</label>
                  <input id="rename-household" className={inputCls} value={renameName} maxLength={60}
                    onChange={(e) => setRenameName(e.target.value)} placeholder="Nombre del hogar" />
                </div>
                <button type="button" disabled={houseBusy} onClick={() => void renameHousehold()}
                  className="spring shrink-0 rounded-2xl bg-[var(--surface-2)] px-5 font-bold disabled:opacity-50"
                  aria-label="Guardar el nombre del hogar">
                  Renombrar
                </button>
              </div>
            )}
          </>
        )}

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold">Crear otro hogar</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Por ejemplo, uno para ti y otro compartido. No se mezcla nada entre hogares.
          </p>
          <div className="mt-3 flex gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="new-household" className="sr-only">Nombre del hogar nuevo</label>
              <input id="new-household" className={inputCls} value={newHouseholdName} maxLength={60}
                onChange={(e) => setNewHouseholdName(e.target.value)} placeholder="Nombre del hogar nuevo" />
            </div>
            <button type="button" disabled={houseBusy} onClick={() => void createHousehold()}
              className="spring shrink-0 rounded-2xl bg-[#101018] px-5 font-bold text-white disabled:opacity-50"
              aria-label="Crear hogar nuevo">
              Crear
            </button>
          </div>
        </div>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold">Invitar a alguien a este hogar</h3>
          {!isOwner ? (
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Solo la persona que creó el hogar puede invitar a más gente.
              Pídele el código si quieres que entre alguien más.
            </p>
          ) : !inviteCode ? (
            <button type="button" disabled={inviteBusy} onClick={() => void createInvite(false)}
              className="spring mt-3 w-full rounded-2xl bg-[#101018] py-3.5 font-bold text-white disabled:opacity-50"
              aria-label="Crear código de invitación">
              {inviteBusy ? "Creando código…" : "Crear código de invitación"}
            </button>
          ) : (
            <div className="anim-rise mt-3">
              <p className="rounded-2xl bg-[var(--surface-2)] px-4 py-4 text-center text-2xl font-black tracking-[0.2em]"
                aria-label={`Código de invitación ${inviteCode}`}>
                {inviteCode}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button"
                  onClick={() => void copyText(inviteCode).then((ok) => onFlash(ok ? "Código copiado" : "No se ha podido copiar"))}
                  className="spring rounded-2xl bg-[var(--surface-2)] py-3 font-bold"
                  aria-label="Copiar código de invitación">
                  Copiar código
                </button>
                <button type="button" onClick={() => void shareInvite()}
                  className="spring rounded-2xl bg-[var(--accent)] py-3 font-bold text-white"
                  aria-label="Compartir invitación">
                  Compartir
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                Enlace para compartir: <span className="break-all font-semibold">{inviteLink}</span>
              </p>
              <p className="mt-1 text-xs font-semibold text-[var(--dim)]">
                {inviteExpiresAt
                  ? `El código caduca el ${new Date(inviteExpiresAt).toLocaleDateString("es-ES", { day: "numeric", month: "long" })} (vale 7 días). Si alguien sale del hogar o lo echas, el código cambia solo.`
                  : "El código vale 7 días. Si alguien sale del hogar o lo echas, el código cambia solo."}
              </p>
              <button type="button" disabled={inviteBusy} onClick={() => void createInvite(true)}
                className="spring mt-2 w-full py-1 text-sm font-bold text-[var(--accent)] disabled:opacity-50"
                aria-label="Crear un código de invitación nuevo">
                Crear un código nuevo (el de ahora dejará de valer)
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold">Unirse a otro hogar</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Si te han pasado un código, escríbelo aquí. Pasarás a ver las suscripciones de
            ese hogar, y tu hogar de antes seguirá en la lista de arriba.
          </p>
          <div className="mt-3 flex gap-2">
            <label htmlFor="join-code" className="sr-only">Código de invitación</label>
            <input id="join-code" className={`${inputCls} uppercase`} value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="CÓDIGO" autoComplete="off" maxLength={32} />
            <button type="button" disabled={joinBusy} onClick={() => void joinHousehold()}
              className="spring shrink-0 rounded-2xl bg-[#101018] px-5 font-bold text-white disabled:opacity-50"
              aria-label="Unirse al hogar con el código">
              {joinBusy ? "…" : "Unirme"}
            </button>
          </div>
        </div>

        {houseMsg && <p role="status" className={msgCls}>{houseMsg}</p>}
        {houseError && <p role="alert" className={errCls}>{houseError}</p>}

        {household && household.members.length > 1 && (
          <div className="mt-5 border-t border-[var(--border)] pt-4">
            {!confirmLeave ? (
              <button type="button" onClick={() => setConfirmLeave(true)}
                className="spring w-full py-1 text-sm font-bold text-[#d61c4e]"
                aria-label="Salir de este hogar">
                Salir de este hogar
              </button>
            ) : (
              <div className="anim-rise rounded-[22px] bg-[#ff375f]/10 p-4" role="alert">
                <p className="text-sm font-semibold">
                  Si sales, dejarás de ver las suscripciones de este hogar. Las suscripciones
                  se quedan con el hogar, y su código de invitación y su enlace del calendario
                  cambiarán solos. Si tienes otro hogar, volverás a él; si no, te creamos uno
                  nuevo solo para ti.
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={leaveBusy} onClick={() => void leaveHousehold()}
                    className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                    aria-label="Sí, salir del hogar">
                    {leaveBusy ? "Saliendo…" : "Sí, salir"}
                  </button>
                  <button type="button" onClick={() => setConfirmLeave(false)}
                    className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                    Mejor no
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-label="Calendario en tu móvil" className={cardCls}>
        <h2 className="text-lg font-extrabold tracking-tight">Tus cobros en el calendario del móvil</h2>
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          Suscribe este enlace y tus cobros aparecerán solos en el calendario de tu
          iPhone o de Google, y se actualizarán cuando cambies algo aquí.
          Es un enlace secreto: no lo compartas con nadie.
        </p>

        {icsError && (
          <div className={errCls} role="alert">
            <p>{icsError}</p>
          </div>
        )}
        {!icsUrl && (
          <>
            <button type="button" disabled={icsBusy} onClick={() => void loadIcs()}
              className="spring mt-4 w-full rounded-2xl bg-[#101018] py-3.5 font-bold text-white disabled:opacity-50"
              aria-label="Mostrar mi enlace del calendario">
              {icsBusy ? "Un momento…" : "Mostrar mi enlace del calendario"}
            </button>
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              El enlace solo se crea cuando lo pides aquí.
            </p>
          </>
        )}
        {icsUrl && (
          <>
            <p className="mt-4 break-all rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-xs font-semibold">{icsUrl}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button"
                onClick={() => void copyText(icsUrl).then((ok) => onFlash(ok ? "Enlace copiado" : "No se ha podido copiar"))}
                className="spring rounded-2xl bg-[#101018] py-3 font-bold text-white"
                aria-label="Copiar enlace del calendario">
                Copiar enlace
              </button>
              <a href={webcalUrl}
                className="spring flex items-center justify-center rounded-2xl bg-[var(--accent)] py-3 text-center font-bold text-white"
                aria-label="Añadir al calendario de este dispositivo">
                Añadir a mi calendario
              </a>
            </div>
            <div className="mt-4 space-y-2 text-sm leading-relaxed text-[var(--dim)]">
              <p><strong className="text-[var(--text)]">En iPhone:</strong> toca «Añadir a mi calendario» y acepta la suscripción. Si no va, copia el enlace y ve a Ajustes → Calendario → Cuentas → Añadir cuenta → Otra → Añadir calendario suscrito, y pégalo.</p>
              <p><strong className="text-[var(--text)]">En Google Calendar:</strong> en el ordenador, entra en calendar.google.com → Otros calendarios → + → Desde URL, y pega el enlace copiado.</p>
            </div>
            {!isOwner && (
              <p className="mt-4 text-xs leading-relaxed text-[var(--dim)]">
                Solo la persona que creó el hogar puede cambiar o borrar este enlace.
                Tú puedes usarlo en tu calendario.
              </p>
            )}
            {isOwner && !confirmRotate && !confirmRevoke && (
              <div className="mt-4 space-y-1">
                <button type="button" onClick={() => setConfirmRotate(true)}
                  className="spring w-full py-1 text-sm font-bold text-[var(--accent)]"
                  aria-label="Crear un enlace nuevo del calendario">
                  Crear un enlace nuevo (el de ahora dejará de funcionar)
                </button>
                <button type="button" onClick={() => setConfirmRevoke(true)}
                  className="spring w-full py-1 text-sm font-bold text-[#d61c4e]"
                  aria-label="Borrar el enlace del calendario">
                  Borrar el enlace (deja de funcionar en todos los móviles)
                </button>
              </div>
            )}
            {confirmRotate && (
              <div className="anim-rise mt-4 rounded-[22px] bg-[#ff9f0a]/14 p-4" role="alert">
                <p className="text-sm font-semibold">
                  El enlace de ahora dejará de funcionar y tendrás que volver a
                  suscribirte con el nuevo en cada móvil. ¿Seguro?
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={icsBusy} onClick={() => void rotateIcs()}
                    className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                    aria-label="Sí, crear enlace nuevo">
                    {icsBusy ? "Creando…" : "Sí, enlace nuevo"}
                  </button>
                  <button type="button" onClick={() => setConfirmRotate(false)}
                    className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                    Mejor no
                  </button>
                </div>
              </div>
            )}
            {confirmRevoke && (
              <div className="anim-rise mt-4 rounded-[22px] bg-[#ff375f]/10 p-4" role="alert">
                <p className="text-sm font-semibold">
                  El enlace dejará de funcionar en todos los móviles donde esté suscrito
                  y no habrá enlace hasta que crees uno nuevo. ¿Seguro?
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={icsBusy} onClick={() => void revokeIcs()}
                    className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                    aria-label="Sí, borrar el enlace del calendario">
                    {icsBusy ? "Borrando…" : "Sí, borrar enlace"}
                  </button>
                  <button type="button" onClick={() => setConfirmRevoke(false)}
                    className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold">
                    Mejor no
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {icsMsg && <p role="status" className={msgCls}>{icsMsg}</p>}
      </section>
    </div>
  );
}
