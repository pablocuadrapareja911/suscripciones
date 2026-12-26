// Regresión del fallo real de Pablo (26/12/2026): al crear cuenta y
// al entrar, la web decía «El servidor no ha devuelto tu cuenta».
// Causa: el servidor responde {data: {sessionToken, user, …}} sin
// ok:true y el cliente no desenvolvía ese sobre, así que leía token
// y usuario como nulos aunque el servidor respondiera 200.
// Estas pruebas fijan la forma real del servidor (server.ts:
// `json(req, { data })` en todas las acciones).

import { describe, expect, test } from "bun:test";
import { unwrapServerBody } from "./api";

describe("sobre {data} del servidor real", () => {
  test("register: sessionToken y user salen de data", () => {
    const body = {
      data: {
        sessionToken: "token-de-prueba",
        user: { id: 1, email: "pablo@ejemplo.es", name: "Pablo", avatarUrl: null },
        households: [{ id: 1, name: "Mi hogar", members: [] }],
        activeHouseholdId: 1,
      },
    };
    const res = unwrapServerBody(body) as typeof body.data;
    expect(res.sessionToken).toBe("token-de-prueba");
    expect(res.user.email).toBe("pablo@ejemplo.es");
    expect(res.user.name).toBe("Pablo");
  });

  test("login: needsTwoFactor y user salen de data", () => {
    const body = {
      data: {
        needsTwoFactor: false,
        sessionToken: "token-de-prueba",
        user: { id: 1, email: "pablo@ejemplo.es", name: "Pablo" },
        households: [],
        activeHouseholdId: 1,
      },
    };
    const res = unwrapServerBody(body) as typeof body.data;
    expect(res.needsTwoFactor).toBe(false);
    expect(res.user.email).toBe("pablo@ejemplo.es");
  });

  test("listSubscriptions: subscriptions sale de data", () => {
    const body = { data: { subscriptions: [{ id: 7, name: "Netflix" }], householdId: 1 } };
    const res = unwrapServerBody(body) as typeof body.data;
    expect(res.subscriptions).toHaveLength(1);
    expect(res.householdId).toBe(1);
  });

  test("acciones que devuelven {ok:true} dentro de data", () => {
    expect(unwrapServerBody({ data: { ok: true } })).toEqual({ ok: true });
    expect(unwrapServerBody({ data: { ok: true, emailConfigured: true } }))
      .toEqual({ ok: true, emailConfigured: true });
  });

  test("otras formas de sobre siguen valiendo", () => {
    expect(unwrapServerBody({ ok: true, data: { a: 1 } })).toEqual({ a: 1 });
    expect(unwrapServerBody({ ok: true, result: { a: 1 } })).toEqual({ a: 1 });
    expect(unwrapServerBody({ result: { a: 1 } })).toEqual({ a: 1 });
  });

  test("sin sobre se devuelve tal cual (errores y cuerpos sueltos)", () => {
    expect(unwrapServerBody({ error: "Correo o contraseña incorrectos." }))
      .toEqual({ error: "Correo o contraseña incorrectos." });
    // Un payload con data y más claves no es el sobre: no se toca.
    expect(unwrapServerBody({ data: 1, otra: 2 })).toEqual({ data: 1, otra: 2 });
    expect(unwrapServerBody(null)).toBeNull();
  });
});

describe("decisiones D1-D8: formas nuevas del servidor", () => {
  test("register con correo por confirmar no trae sesión (D3)", () => {
    const res = unwrapServerBody({
      data: {
        needsEmailVerification: true, emailVerificationSent: true,
        emailVerified: false, user: { id: 2, email: "rocio@ejemplo.es" },
      },
    }) as { needsEmailVerification: boolean; sessionToken?: string };
    expect(res.needsEmailVerification).toBe(true);
    expect(res.sessionToken).toBeUndefined();
  });

  test("enableTwoFactor trae los 8 códigos de reserva (D4)", () => {
    const codes = Array.from({ length: 8 }, (_, i) => `ABCD-000${i}`);
    const res = unwrapServerBody({
      data: { ok: true, twoFactorEnabled: true, recoveryCodes: codes },
    }) as { recoveryCodes: string[] };
    expect(res.recoveryCodes).toHaveLength(8);
  });

  test("getInviteCode trae la caducidad de 7 días (D5)", () => {
    const expiresAt = Date.now() + 7 * 86_400_000;
    const res = unwrapServerBody({
      data: { code: "ABCD2345", joinUrl: "https://x/join?code=ABCD2345", expiresAt },
    }) as { code: string; expiresAt: number };
    expect(res.code).toBe("ABCD2345");
    expect(res.expiresAt).toBe(expiresAt);
  });
});

// ---------- Regresión: «cada dos por tres me saca la sesión» ----------
// Pablo, 26/12/2026, web 1.0.3 en su iPhone contra el servidor
// nuevo. Caminos que expulsaban o lo parecían: cualquier 401 que no
// fuera de entrar/registrarse borraba el token (1.0.3), un 401 sin
// código también (primera 1.0.4), y un fallo temporal al abrir sin
// copia local dejaba la pantalla de acceso. Estas pruebas fijan que
// solo un 401 confirmado de sesión caducada expulsa.

import {
  callAction, getSessionToken, isConfirmedSessionExpired, setSessionToken,
} from "./api";

describe("qué 401 expulsa y cuál no", () => {
  const casos: Array<[string, string, number, string, string, boolean, boolean]> = [
    // [nombre, acción, status, code, mensaje, había token, expulsa]
    ["sesión caducada confirmada", "me", 401, "session_expired", "Tu sesión ha caducado.", true, true],
    ["contraseña mal en Cuenta", "changePassword", 401, "invalid_credentials", "La contraseña actual no es correcta.", true, false],
    ["código mal al verificar correo", "verifyEmailCode", 401, "invalid_credentials", "El código no es correcto.", true, false],
    ["login mal con token viejo guardado", "login", 401, "invalid_credentials", "Correo o contraseña incorrectos.", true, false],
    ["401 sin código y mensaje genérico", "listSubscriptions", 401, "", "No autorizado", true, false],
    ["401 sin código, servidor viejo, sesión caducada", "me", 401, "", "Tu sesión ha caducado. Inicia sesión otra vez.", true, true],
    ["401 sin código en acción de credenciales", "deleteAccount", 401, "", "Tu sesión ha caducado.", true, false],
    ["sin token no hay nada que expulsar", "me", 401, "session_expired", "Inicia sesión para continuar.", false, false],
    ["502 de Render desplegando", "me", 502, "", "Bad Gateway", true, false],
    ["503 servidor dormido", "listSubscriptions", 503, "", "", true, false],
    ["500 interno", "me", 500, "", "Error interno del servidor.", true, false],
    ["429 demasiadas peticiones", "me", 429, "", "Demasiadas peticiones.", true, false],
  ];
  for (const [nombre, accion, status, code, msg, hadToken, expulsa] of casos) {
    test(nombre, () => {
      expect(isConfirmedSessionExpired(accion, status, code, msg, hadToken)).toBe(expulsa);
    });
  }
});

describe("callAction con servidor simulado: el token aguanta", () => {
  type FakeResponse = { ok: boolean; status: number; text: () => Promise<string> };
  const respuesta = (status: number, body: unknown): FakeResponse => ({
    ok: status >= 200 && status < 300, status,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  });

  function montarEntorno(cola: Array<FakeResponse | Error>) {
    const almacen = new Map<string, string>();
    const cookies = new Map<string, string>();
    const eventos: string[] = [];
    let llamadas = 0;
    const localStorage = {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => { almacen.set(k, v); },
      removeItem: (k: string) => { almacen.delete(k); },
    };
    const fakeWindow = {
      localStorage,
      setTimeout, clearTimeout,
      dispatchEvent: (e: Event) => { eventos.push(e.type); return true; },
      location: { pathname: "/suscripciones/", protocol: "https:" },
    };
    const fakeDocument = {
      get cookie() {
        return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      },
      set cookie(raw: string) {
        const [par, ...attrs] = raw.split(";").map((x) => x.trim());
        const [name, ...rest] = (par ?? "").split("=");
        if (!name) return;
        if (attrs.some((a) => /^max-age=0$/i.test(a))) cookies.delete(name);
        else cookies.set(name, rest.join("="));
      },
    };
    const g = globalThis as Record<string, unknown>;
    g.window = fakeWindow;
    g.document = fakeDocument;
    g.fetch = async () => {
      llamadas++;
      const next = cola.shift();
      if (!next) throw new Error("sin respuesta simulada");
      if (next instanceof Error) throw next;
      return next;
    };
    return { almacen, cookies, eventos, llamadas: () => llamadas };
  }

  test("401 de contraseña mal: no borra el token ni expulsa", async () => {
    const env = montarEntorno([
      respuesta(401, { error: "La contraseña actual no es correcta.", code: "invalid_credentials" }),
    ]);
    setSessionToken("token-bueno");
    await expect(callAction("changePassword", { currentPassword: "mal" }))
      .rejects.toThrow("La contraseña actual no es correcta.");
    expect(getSessionToken()).toBe("token-bueno");
    expect(env.eventos).toEqual([]);
  });

  test("401 sin código genérico: tampoco expulsa", async () => {
    const env = montarEntorno([respuesta(401, { error: "No autorizado" })]);
    setSessionToken("token-bueno");
    await expect(callAction("listSubscriptions", {}, { retryDelaysMs: [0, 0] }))
      .rejects.toThrow("No autorizado");
    expect(getSessionToken()).toBe("token-bueno");
    expect(env.eventos).toEqual([]);
  });

  test("401 session_expired confirmado: borra token y avisa una vez", async () => {
    const env = montarEntorno([
      respuesta(401, { error: "Tu sesión ha caducado. Inicia sesión otra vez.", code: "session_expired" }),
    ]);
    setSessionToken("token-viejo");
    await expect(callAction("me", {}, { retryDelaysMs: [0, 0] }))
      .rejects.toThrow("Tu sesión ha caducado. Entra otra vez, por favor.");
    expect(getSessionToken()).toBeNull();
    expect(env.almacen.size).toBe(0);
    expect(env.cookies.size).toBe(0);
    expect(env.eventos).toEqual(["suscripciones:session-expired"]);
  });

  test("reapertura con Render desplegando (502, 503 y luego bien): entra sin perder sesión", async () => {
    montarEntorno([
      respuesta(502, "<html>Bad Gateway</html>"),
      respuesta(503, { error: "Service Unavailable" }),
      respuesta(200, { data: { user: { id: 1, email: "pablo@ejemplo.es", name: "Pablo" } } }),
    ]);
    setSessionToken("token-bueno");
    const res = await callAction<{ user: { email: string } }>(
      "me", {}, { retryDelaysMs: [0, 0] });
    expect(res.user.email).toBe("pablo@ejemplo.es");
    expect(getSessionToken()).toBe("token-bueno");
  });

  test("sin conexión al abrir: error temporal y token intacto", async () => {
    const env = montarEntorno([
      new Error("network"), new Error("network"), new Error("network"),
    ]);
    setSessionToken("token-bueno");
    await expect(callAction("me", {}, { retryDelaysMs: [0, 0] }))
      .rejects.toThrow("No se ha podido conectar");
    expect(env.llamadas()).toBe(3);
    expect(getSessionToken()).toBe("token-bueno");
    expect(env.eventos).toEqual([]);
  });

  test("503 en una acción que escribe: no se reintenta a ciegas y el token aguanta", async () => {
    const env = montarEntorno([respuesta(503, { error: "Service Unavailable" })]);
    setSessionToken("token-bueno");
    await expect(callAction("createSubscription", { name: "Netflix" }))
      .rejects.toThrow("Service Unavailable");
    expect(env.llamadas()).toBe(1);
    expect(getSessionToken()).toBe("token-bueno");
  });

  test("si Safari limpia localStorage, la cookie espejo recupera la sesión", () => {
    const env = montarEntorno([]);
    setSessionToken("token-bueno");
    env.almacen.clear(); // limpieza del navegador
    expect(getSessionToken()).toBe("token-bueno");
    expect(env.almacen.get("suscripciones-session-token")).toBe("token-bueno");
  });

  test("almacenamiento lleno: se libera la copia sin conexión y el token se guarda", () => {
    const env = montarEntorno([]);
    env.almacen.set("subs-cache-v2", "x".repeat(1000));
    const original = (globalThis as Record<string, any>).window.localStorage;
    original.setItem = (k: string, v: string) => {
      if (env.almacen.has("subs-cache-v2") && k === "suscripciones-session-token") {
        throw new Error("QuotaExceededError");
      }
      env.almacen.set(k, v);
    };
    expect(setSessionToken("token-bueno")).toBe(true);
    expect(env.almacen.get("suscripciones-session-token")).toBe("token-bueno");
    expect(env.almacen.has("subs-cache-v2")).toBe(false);
  });
});
