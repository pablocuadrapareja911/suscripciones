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
