// Arranque rápido (1.0.11): la copia guardada se enseña al instante
// y se actualiza sola; papelera/extras no bloquean Inicio.

import { describe, expect, test } from "bun:test";
import {
  initialAuthStatus, mergeStartupSnapshot, ownerKeyFor,
  parseStartupSnapshot, readStartupSnapshot, shouldFetchExtras,
  shouldFetchTrash, writeStartupSnapshot, STARTUP_CACHE_KEY,
  type StartupSnapshot,
} from "./startup-cache";
import type { Settings, Sub } from "./types";

const settings: Settings = {
  budgetCents: null, currency: "EUR", paydayDay: null, email: "",
  weeklySummary: false, usdRateMilli: 920, gbpRateMilli: 1170,
};
const sub = { id: 1, name: "Netflix" } as Sub;
const snapshot = (extra: Partial<StartupSnapshot> = {}): StartupSnapshot => ({
  subs: [sub], settings, priceChanges: [], chargeRecords: [], ...extra,
});

describe("copia de arranque", () => {
  test("se lee la copia de la misma cuenta", () => {
    const raw = JSON.stringify(snapshot({ ownerKey: "pablo@ejemplo.es" }));
    expect(parseStartupSnapshot(raw, "pablo@ejemplo.es")?.subs[0]?.name).toBe("Netflix");
  });

  test("la copia de otra cuenta no se enseña", () => {
    const raw = JSON.stringify(snapshot({ ownerKey: "otra@ejemplo.es" }));
    expect(parseStartupSnapshot(raw, "pablo@ejemplo.es")).toBeNull();
    expect(parseStartupSnapshot(raw, null)).toBeNull();
  });

  test("copia antigua sin dueña (versiones anteriores) se acepta", () => {
    const raw = JSON.stringify({ subs: [sub], settings });
    const parsed = parseStartupSnapshot(raw, "pablo@ejemplo.es");
    expect(parsed?.subs).toHaveLength(1);
    expect(parsed?.priceChanges).toEqual([]);
    expect(parsed?.chargeRecords).toEqual([]);
  });

  test("copia rota o incompleta: null, se espera al servidor", () => {
    expect(parseStartupSnapshot(null, "a@b.es")).toBeNull();
    expect(parseStartupSnapshot("{roto", "a@b.es")).toBeNull();
    expect(parseStartupSnapshot(JSON.stringify({ subs: "no" }), "a@b.es")).toBeNull();
    expect(parseStartupSnapshot(JSON.stringify({ subs: [] }), "a@b.es")).toBeNull();
  });

  test("guardar y leer en el almacén del móvil", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    writeStartupSnapshot(storage, snapshot({ ownerKey: "pablo@ejemplo.es", savedAt: 123 }));
    expect(store.has(STARTUP_CACHE_KEY)).toBe(true);
    expect(readStartupSnapshot(storage, "pablo@ejemplo.es")?.savedAt).toBe(123);
    expect(readStartupSnapshot(storage, "rocio@ejemplo.es")).toBeNull();
  });

  test("sin espacio al guardar no rompe nada", () => {
    const storage = { setItem: () => { throw new Error("lleno"); } };
    expect(() => writeStartupSnapshot(storage, snapshot())).not.toThrow();
  });

  test("ownerKeyFor: correo en minúsculas, si no el id", () => {
    expect(ownerKeyFor({ id: 24, email: " Pablo@Ejemplo.es " })).toBe("pablo@ejemplo.es");
    expect(ownerKeyFor({ id: 24, email: "" })).toBe("24");
    expect(ownerKeyFor(null)).toBeNull();
  });
});

describe("guardar datos frescos sin perder extras", () => {
  const charge = { id: 1, subscriptionId: 1, chargeDate: "2026-12-28", status: "paid" as const, amountCents: 1399 };
  const previous = snapshot({ chargeRecords: [charge], ownerKey: "pablo@ejemplo.es" });

  test("extras diferido: se conservan los de la copia anterior", () => {
    const merged = mergeStartupSnapshot(previous, {
      subs: [], settings, extras: null, ownerKey: "pablo@ejemplo.es", now: 999,
    });
    expect(merged.chargeRecords).toEqual([charge]);
    expect(merged.savedAt).toBe(999);
  });

  test("extras fresco: sustituye al anterior", () => {
    const merged = mergeStartupSnapshot(previous, {
      subs: [], settings,
      extras: { priceChanges: [], chargeRecords: [] },
      ownerKey: "pablo@ejemplo.es", now: 999,
    });
    expect(merged.chargeRecords).toEqual([]);
  });

  test("sin copia anterior y sin extras: listas vacías", () => {
    const merged = mergeStartupSnapshot(null, {
      subs: [sub], settings, ownerKey: null, now: 1,
    });
    expect(merged.priceChanges).toEqual([]);
    expect(merged.chargeRecords).toEqual([]);
  });
});

describe("sesión conocida al abrir", () => {
  test("token y usuario guardados: dentro al instante", () => {
    expect(initialAuthStatus(true, true)).toBe("in");
  });
  test("token sin usuario guardado: se espera a comprobar", () => {
    expect(initialAuthStatus(true, false)).toBe("loading");
  });
  test("sin token: pantalla de acceso", () => {
    expect(initialAuthStatus(false, true)).toBe("out");
    expect(initialAuthStatus(false, false)).toBe("out");
  });
});

describe("papelera y extras no bloquean Inicio", () => {
  test("extras espera a que Inicio tenga datos", () => {
    expect(shouldFetchExtras({ tab: "home", detailOpen: false, homeDataSettled: false })).toBe(false);
    expect(shouldFetchExtras({ tab: "home", detailOpen: false, homeDataSettled: true })).toBe(true);
  });
  test("extras sí al abrir Análisis o una ficha", () => {
    expect(shouldFetchExtras({ tab: "analysis", detailOpen: false, homeDataSettled: false })).toBe(true);
    expect(shouldFetchExtras({ tab: "home", detailOpen: true, homeDataSettled: false })).toBe(true);
  });
  test("papelera solo en Gestionar", () => {
    expect(shouldFetchTrash("home")).toBe(false);
    expect(shouldFetchTrash("analysis")).toBe(false);
    expect(shouldFetchTrash("account")).toBe(false);
    expect(shouldFetchTrash("manage")).toBe(true);
  });
});
