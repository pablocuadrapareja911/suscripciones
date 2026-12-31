// Pruebas de idiomas (es/en/no): diccionario completo, formatos
// por locale sin cambiar importes y categorías guardadas intactas.
import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EN, NO } from "./i18n-dict";
import {
  categoryLabel, getLang, getLocale, presetNameLabel, setLang, t,
  translateServerMessage,
} from "./i18n";
import { amountInput, fmtFor, parseAmount } from "./lib";
import { csvHeaders, parseImportCsv, subsToCsv } from "./csv";
import type { Sub } from "./types";

afterAll(() => setLang("es"));

/** Todas las claves t("...") literales del cliente. */
function usedKeys(): Set<string> {
  const root = join(import.meta.dir);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(root);
  const keys = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\bt\(("(?:[^"\\]|\\.)*")/g)) {
      keys.add(JSON.parse(m[1]!) as string);
    }
  }
  return keys;
}

// Claves que no salen como t("...") literal: catálogo, categorías,
// cabeceras CSV, presets genéricos y pasos de cancelación.
const EXTRA_KEYS = [
  "Streaming", "Música", "Juegos", "Nube", "Software", "Salud", "Hogar",
  "Finanzas", "Transporte", "Educación", "Telefonía", "Otros", "Todas",
  "Semanal", "Mensual", "Cada 2 meses", "Cada 4 semanas", "Trimestral",
  "Semestral", "Anual", "cada semana", "cada mes", "cada 2 meses",
  "cada 4 semanas", "cada 3 meses", "cada 6 meses", "cada año",
  "Apple (App Store)", "Google Play", "PayPal", "Web del servicio", "Otro",
  "Activa", "Pausada", "Cancelada",
  "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo",
  "Gimnasio", "Internet", "Móvil", "Luz", "Agua", "Seguro",
  "Nombre", "Importe", "Día", "Mes", "Día semana", "Periodicidad",
  "Categoría", "Método de pago", "Estado", "Color", "Nota", "Web",
  "Personas", "Aviso días", "Inicio", "Fin", "Fin prueba", "Quién paga",
  "Mi parte", "Moneda", "Variable", "Pausa hasta", "Permanencia hasta",
  "Canal", "Compartida con", "Precio anual", "Enlace cancelación",
  "Sin cobros desde", "Sin cobros hasta", "Logo", "Último uso",
];

describe("diccionario completo", () => {
  test("ninguna clave usada falta en inglés ni en noruego", () => {
    const missing: string[] = [];
    for (const key of [...usedKeys(), ...EXTRA_KEYS]) {
      if (!(key in EN)) missing.push(`EN: ${key}`);
      if (!(key in NO)) missing.push(`NO: ${key}`);
    }
    expect(missing).toEqual([]);
  });

  test("los huecos {n} coinciden entre español, inglés y noruego", () => {
    const holes = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort();
    const bad: string[] = [];
    for (const key of Object.keys(EN)) {
      if (JSON.stringify(holes(key)) !== JSON.stringify(holes(EN[key]!))) bad.push(`EN: ${key}`);
      if (JSON.stringify(holes(key)) !== JSON.stringify(holes(NO[key] ?? ""))) bad.push(`NO: ${key}`);
    }
    expect(bad).toEqual([]);
    expect(Object.keys(EN).sort()).toEqual(Object.keys(NO).sort());
  });

  test("mensajes conocidos del servidor se traducen en cliente", () => {
    setLang("en");
    expect(translateServerMessage("Tu sesión ha caducado. Inicia sesión otra vez."))
      .toBe("Your session has expired. Sign in again.");
    setLang("no");
    expect(translateServerMessage("Esa suscripción ya no existe"))
      .toBe("Det abonnementet finnes ikke lenger");
    setLang("es");
  });
});

describe("t() y selector", () => {
  test("traduce con huecos y vuelve al español", () => {
    setLang("en");
    expect(getLang()).toBe("en");
    expect(getLocale()).toBe("en-GB");
    expect(t("Guardar")).toBe("Save");
    expect(t("Se cobra {0}", "1 Jan")).toBe("1 Jan is charged");
    setLang("no");
    expect(getLocale()).toBe("nb-NO");
    expect(t("Guardar")).toBe("Lagre");
    setLang("es");
    expect(getLocale()).toBe("es-ES");
    expect(t("Guardar")).toBe("Guardar");
  });

  test("categorías: se enseñan traducidas, se guardan en español", () => {
    setLang("en");
    expect(categoryLabel("Música")).toBe("Music");
    expect(categoryLabel("Mi categoría")).toBe("Mi categoría");
    expect(presetNameLabel("Gimnasio")).toBe("Gym");
    expect(presetNameLabel("Netflix")).toBe("Netflix");
    setLang("no");
    expect(categoryLabel("Música")).toBe("Musikk");
    setLang("es");
    expect(categoryLabel("Música")).toBe("Música");
  });
});

describe("formatos por idioma sin cambiar importes", () => {
  test("moneda según locale, mismo importe", () => {
    setLang("es");
    expect(fmtFor("EUR")(1299)).toContain("12,99");
    setLang("en");
    expect(fmtFor("EUR")(1299)).toContain("12.99");
    setLang("no");
    expect(fmtFor("EUR")(1299)).toContain("12,99");
    setLang("es");
  });

  test("parseAmount acepta coma y punto en los tres idiomas", () => {
    for (const lang of ["es", "en", "no"] as const) {
      setLang(lang);
      expect(parseAmount("12,99")).toBe(1299);
      expect(parseAmount("12.99")).toBe(1299);
      expect(parseAmount("1.299,99")).toBe(129999);
      expect(parseAmount("1,299.99")).toBe(129999);
    }
    setLang("es");
    expect(amountInput(1299)).toBe("12,99");
    setLang("en");
    expect(amountInput(1299)).toBe("12.99");
    setLang("no");
    expect(amountInput(1299)).toBe("12,99");
    setLang("es");
  });
});

describe("CSV en inglés y noruego", () => {
  const sub = {
    id: 1, name: "Netflix", amountCents: 1299, billingDay: 15,
    billingMonth: null, billingWeekday: null, cycle: "monthly",
    color: "#e50914", notes: "", active: true, category: "Música",
    paymentMethod: "", reminderDays: 3, trialEndsOn: null,
    startDate: null, endDate: null, website: "", splitCount: 1,
    payerName: "", myShareCents: null, status: "active",
    variableAmount: false, amountMinCents: null, amountMaxCents: null,
    pauseUntil: null, commitmentEnd: null, cancelUrl: "",
    billingChannel: "web", currency: "EUR", annualPriceCents: null,
    sharedWith: "", anchorDate: null, inactiveFrom: null,
    inactiveUntil: null, logoKey: null, logoUrl: null, lastUsedOn: null,
  } as Sub;

  test("cabeceras traducidas y reimportación a la categoría guardada", () => {
    setLang("en");
    expect(csvHeaders()[0]).toBe("Name");
    const enCsv = subsToCsv([sub]);
    expect(enCsv).toContain("Music");
    expect(enCsv).toContain("Monthly");
    const backEn = parseImportCsv(enCsv);
    expect(backEn.rows[0]?.category).toBe("Música");
    expect(backEn.rows[0]?.cycle).toBe("monthly");
    expect(backEn.rows[0]?.amountCents).toBe(1299);

    setLang("no");
    expect(csvHeaders()[0]).toBe("Navn");
    const noCsv = subsToCsv([sub]);
    expect(noCsv).toContain("Musikk");
    expect(noCsv).toContain("Månedlig");
    const backNo = parseImportCsv(noCsv);
    expect(backNo.rows[0]?.category).toBe("Música");
    expect(backNo.rows[0]?.amountCents).toBe(1299);
    setLang("es");
  });
});
