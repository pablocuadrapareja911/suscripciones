// Cuenta, hogar compartido y enlace ICS.
//
// Pantalla de acceso (entrar / crear cuenta / he olvidado mi
// contraseña) y sección «Cuenta» dentro de la app (perfil, miembros
// del hogar, código de invitación para compartir con Rocío, unirse
// con un código y enlace ICS para el calendario del iPhone/Google).
//
// Acciones del servidor que usa: register, login, logout, me,
// updateProfile, requestPasswordReset, resetPassword, getHousehold,
// createInvite, joinHousehold, leaveHousehold, getIcsToken,
// rotateIcsToken. Si alguna todavía no existe en el servidor, se
// enseña un mensaje claro y la app no se rompe (ver api.ts).

import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type FormEvent, type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ApiError, SERVER_ORIGIN, SESSION_EXPIRED_EVENT, callAction,
  fileToBase64, getSessionToken, setSessionToken,
} from "./api";
import type { Household, HouseholdMember, User } from "./types";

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

function readHousehold(v: unknown, me: User | null): Household {
  const root = isRecord(v) ? v : {};
  // Forma del servidor real: {households: [...], activeHouseholdId}.
  const list = Array.isArray(root.households) ? root.households.filter(isRecord) : [];
  const active = list.find((h) => h.id === root.activeHouseholdId) ?? list[0];
  const house = isRecord(root.household) ? root.household : active ?? root;
  const rawMembers = Array.isArray(house.members) ? house.members
    : Array.isArray(root.members) ? root.members : [];
  const members = rawMembers
    .map((m) => readMember(m, me))
    .filter((m): m is HouseholdMember => m !== null);
  const id = house.id ?? house.householdId;
  return {
    id: typeof id === "number" || typeof id === "string" ? id : null,
    name: str(house.name) ?? "Tu hogar",
    members,
    inviteCode: str(house.inviteCode),
  };
}

function readInviteCode(v: unknown): string | null {
  if (!isRecord(v)) return null;
  const invite = isRecord(v.invite) ? v.invite : v;
  return str(invite.code) ?? str(invite.inviteCode) ?? str(v.code) ?? str(v.inviteCode);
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
  status: "loading" | "out" | "in";
  user: User | null;
  notice: string;
  login: (email: string, password: string, totpCode?: string) => Promise<boolean>;
  completeAuth: (res: unknown) => Promise<void>;
  register: (name: string, email: string, password: string, photo: PhotoPick | null) => Promise<void>;
  logout: () => Promise<void>;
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
  try { window.localStorage.removeItem("subs-cache-v2"); } catch { /* nada */ }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthState["status"]>(() => (getSessionToken() ? "loading" : "out"));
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

  useEffect(() => {
    if (!getSessionToken()) return;
    let alive = true;
    void (async () => {
      try {
        const res = await callAction<unknown>("me", {});
        if (!alive) return;
        const me = readUser(res);
        if (me) setUser(me);
        setStatus("in");
      } catch (e) {
        if (!alive) return;
        // 401 ya lo ha gestionado api.ts (evento de sesión caducada).
        // Otro fallo (sin conexión, servidor dormido): dejamos entrar
        // con la última copia si la hay; la app enseñará el aviso de
        // sin conexión. Sin copia, a la pantalla de acceso.
        if (e instanceof ApiError && e.status === 401) return;
        if (cachedUser()) setStatus("in");
        else {
          setStatus("out");
          setNotice("No se ha podido comprobar tu sesión. Entra otra vez, por favor.");
        }
      }
    })();
    return () => { alive = false; };
  }, [setUser]);

  const finishAuth = useCallback(async (res: unknown) => {
    const token = readToken(res);
    if (token) setSessionToken(token);
    let me = readUser(res);
    if (!me && (token || getSessionToken())) {
      try { me = readUser(await callAction<unknown>("me", {})); } catch { me = null; }
    }
    if (!me) {
      throw new Error("El servidor no ha devuelto tu cuenta. Vuelve a intentarlo en un momento.");
    }
    clearOfflineCache();
    setUser(me);
    setNotice("");
    setStatus("in");
    void queryClient.invalidateQueries();
  }, [queryClient, setUser]);

  const login = useCallback(async (email: string, password: string, totpCode?: string) => {
    const res = await callAction<unknown>("login", {
      email: email.trim(), password,
      ...(totpCode ? { totpCode: totpCode.trim() } : {}),
    });
    // Cuenta con verificación en dos pasos: el servidor pide el código.
    if (isRecord(res) && res.needsTwoFactor === true) return true;
    await finishAuth(res);
    return false;
  }, [finishAuth]);

  const register = useCallback(async (name: string, email: string, password: string, photo: PhotoPick | null) => {
    const res = await callAction<unknown>("register", {
      name: name.trim(),
      email: email.trim(),
      password,
    });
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
        return;
      } catch { /* la cuenta ya existe: entrar sin foto y que la suba luego */ }
    }
    await finishAuth(res);
  }, [finishAuth]);

  const logout = useCallback(async () => {
    try { await callAction<unknown>("logout", {}); } catch { /* salimos igual */ }
    signOutLocal("Has cerrado sesión. Hasta luego.");
  }, [signOutLocal]);

  return (
    <AuthContext.Provider value={{
      status, user, notice, login, register, logout, setUser, completeAuth: finishAuth,
      clearNotice: () => setNotice(""),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

// ---------- Pantalla de acceso ----------

const inputCls = "w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3.5 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]";
const labelCls = "mb-1.5 block text-sm font-bold";

type AuthMode = "login" | "register" | "forgot" | "reset";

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
  const [busy, setBusy] = useState(false);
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
        const askCode = await login(cleanEmail, password, needsTotp ? totpCode : undefined);
        if (askCode) {
          setNeedsTotp(true);
          setInfo("Tu cuenta tiene verificación en dos pasos: escribe el código de tu app de códigos y toca Entrar otra vez.");
        }
      } else if (mode === "register") {
        if (!name.trim()) throw new Error("Pon tu nombre, por favor.");
        if (password.length < 8) throw new Error("La contraseña necesita al menos 8 caracteres.");
        if (password !== password2) throw new Error("Las dos contraseñas no coinciden.");
        await register(name, cleanEmail, password, photo);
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
        const res = await callAction<unknown>("resetPassword", {
          email: cleanEmail, code: code.trim(), newPassword: password,
        });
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
            {mode === "reset" && (
              <div>
                <label htmlFor="auth-code" className={labelCls}>Código del correo</label>
                <input id="auth-code" className={inputCls} value={code} autoComplete="one-time-code"
                  onChange={(e) => setCode(e.target.value)} placeholder="El código que te ha llegado" maxLength={120} />
              </div>
            )}
            {mode !== "forgot" && (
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
            {mode === "login" && needsTotp && (
              <div>
                <label htmlFor="auth-totp" className={labelCls}>Código de verificación</label>
                <input id="auth-totp" className={inputCls} value={totpCode} inputMode="numeric"
                  autoComplete="one-time-code" maxLength={10}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="El código de 6 números" />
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

  const [household, setHousehold] = useState<Household | null>(null);
  const [householdError, setHouseholdError] = useState("");
  const [householdLoading, setHouseholdLoading] = useState(true);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [joinCode, setJoinCode] = useState(() => pendingJoinCode());
  const [joinBusy, setJoinBusy] = useState(false);
  const [houseMsg, setHouseMsg] = useState("");
  const [houseError, setHouseError] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);

  const [icsUrl, setIcsUrl] = useState("");
  const [icsError, setIcsError] = useState("");
  const [icsLoading, setIcsLoading] = useState(true);
  const [icsBusy, setIcsBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [icsMsg, setIcsMsg] = useState("");

  const [confirmLogout, setConfirmLogout] = useState(false);

  const loadHousehold = useCallback(async () => {
    setHouseholdLoading(true);
    setHouseholdError("");
    try {
      const res = await callWithFallback("listHouseholds", {}, "getHousehold", {});
      const house = readHousehold(res, user);
      setHousehold(house);
      if (house.inviteCode) setInviteCode((prev) => prev || house.inviteCode || "");
    } catch (e) {
      setHouseholdError(errText(e, "No se ha podido cargar tu hogar."));
    } finally {
      setHouseholdLoading(false);
    }
  }, [user]);

  const loadIcs = useCallback(async () => {
    setIcsLoading(true);
    setIcsError("");
    try {
      const res = await callWithFallback("getCalendarLink", {}, "getIcsToken", {});
      const url = readIcsUrl(res);
      if (!url) throw new Error("El servidor no ha devuelto el enlace del calendario.");
      setIcsUrl(url);
    } catch (e) {
      setIcsError(errText(e, "No se ha podido cargar el enlace del calendario."));
    } finally {
      setIcsLoading(false);
    }
  }, []);

  useEffect(() => { void loadHousehold(); }, [loadHousehold]);
  useEffect(() => { void loadIcs(); }, [loadIcs]);
  useEffect(() => { setProfileName(user?.name ?? ""); }, [user?.name]);

  if (!user) return null;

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

  const createInvite = async (rotate = false) => {
    setHouseMsg("");
    setHouseError("");
    setInviteBusy(true);
    try {
      const res = await callWithFallback("getInviteCode", { rotate }, "createInvite", {});
      const code = readInviteCode(res);
      if (!code) throw new Error("El servidor no ha devuelto el código de invitación.");
      setInviteCode(code);
      setHouseMsg(rotate ? "Código nuevo creado: el anterior ya no vale." : "Comparte este código con quien quieras que vea este hogar.");
    } catch (e) {
      setHouseError(errText(e, "No se ha podido crear el código."));
    } finally {
      setInviteBusy(false);
    }
  };

  const inviteLink = inviteCode
    ? `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(inviteCode)}`
    : "";

  const shareInvite = async () => {
    const text = `Únete a mi hogar en Calendario de suscripciones con este código: ${inviteCode}\n${inviteLink}`;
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
      await callAction<unknown>("joinHousehold", { code });
      clearPendingJoinCode();
      setJoinCode("");
      setHouseMsg("Ya estás en el hogar. Ahora veis las mismas suscripciones.");
      await loadHousehold();
      void queryClient.invalidateQueries();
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
      await callAction<unknown>("leaveHousehold",
        typeof household?.id === "number" ? { householdId: household.id } : {});
      setConfirmLeave(false);
      setInviteCode("");
      setHouseMsg("Has salido del hogar. Te hemos creado uno nuevo solo para ti.");
      await loadHousehold();
      void queryClient.invalidateQueries();
    } catch (e) {
      setHouseError(errText(e, "No se ha podido salir del hogar."));
    } finally {
      setLeaveBusy(false);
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
      else await loadIcs();
      setConfirmRotate(false);
      setIcsMsg("Enlace nuevo creado. El anterior ya no funciona: vuelve a suscribirte con este.");
    } catch (e) {
      setIcsError(errText(e, "No se ha podido crear un enlace nuevo."));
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
      </section>

      <section aria-label="Tu hogar" className={cardCls}>
        <h2 className="text-lg font-extrabold tracking-tight">Tu hogar</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Quien esté en tu hogar ve las mismas suscripciones que tú. Comparte el código
          de invitación, por ejemplo con Rocío, y entrará con su propia cuenta.
        </p>

        {householdLoading && <p role="status" className="mt-4 text-sm font-semibold text-[var(--dim)]">Cargando tu hogar…</p>}
        {householdError && (
          <div className={errCls} role="alert">
            <p>{householdError}</p>
            <button type="button" onClick={() => void loadHousehold()}
              className="spring mt-2 rounded-full bg-[var(--surface)] px-4 py-2 font-bold text-[var(--text)]"
              aria-label="Reintentar cargar el hogar">
              Reintentar
            </button>
          </div>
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
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <h3 className="font-extrabold">Invitar a alguien</h3>
          {!inviteCode ? (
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
            Si te han pasado un código, escríbelo aquí. Pasarás a ver las suscripciones de ese hogar.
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
                  Si sales, dejarás de ver las suscripciones de este hogar y empezarás
                  con un hogar nuevo solo para ti. Las suscripciones se quedan con el hogar.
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

        {icsLoading && <p role="status" className="mt-4 text-sm font-semibold text-[var(--dim)]">Cargando tu enlace…</p>}
        {icsError && (
          <div className={errCls} role="alert">
            <p>{icsError}</p>
            <button type="button" onClick={() => void loadIcs()}
              className="spring mt-2 rounded-full bg-[var(--surface)] px-4 py-2 font-bold text-[var(--text)]"
              aria-label="Reintentar cargar el enlace del calendario">
              Reintentar
            </button>
          </div>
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
            {!confirmRotate ? (
              <button type="button" onClick={() => setConfirmRotate(true)}
                className="spring mt-4 w-full py-1 text-sm font-bold text-[var(--accent)]"
                aria-label="Crear un enlace nuevo del calendario">
                Crear un enlace nuevo (el de ahora dejará de funcionar)
              </button>
            ) : (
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
          </>
        )}
        {icsMsg && <p role="status" className={msgCls}>{icsMsg}</p>}
      </section>
    </div>
  );
}
