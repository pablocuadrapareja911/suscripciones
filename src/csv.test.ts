// Pruebas de CSV: exportar y reimportar, formato internacional y extracto.
// Ejecutar: bun test client/src/csv.test.ts
import { describe, expect, test } from "bun:test";
import { parseBankStatement, parseCsvRows, parseImportCsv, subsToCsv } from "./csv";
import type { Sub } from "./types";

const sub: Sub = {
  id: 7, name: "Netflix, plan estándar", amountCents: 1299, billingDay: 15,
  billingMonth: null, billingWeekday: null, cycle: "monthly", color: "#e50914",
  notes: "Compartido; con Rocío", active: false, category: "Streaming",
  paymentMethod: "Tarjeta principal", reminderDays: 3, trialEndsOn: null,
  startDate: "2026-01-15", endDate: null, website: "", splitCount: 2,
  payerName: "Yo", myShareCents: 650, status: "cancelled",
  variableAmount: false, amountMinCents: null, amountMaxCents: null,
  pauseUntil: null, commitmentEnd: null, cancelUrl: "", billingChannel: "web",
  currency: "EUR", annualPriceCents: 12999, sharedWith: "Rocío",
  anchorDate: null, inactiveFrom: "2026-12-25", inactiveUntil: null,
  logoKey: "netflix", logoUrl: null, lastUsedOn: null,
};

describe("exportar y reimportar el mismo CSV", () => {
  test("el importe «12,99» no se rompe al reimportar nuestro archivo", () => {
    const { rows, errors } = parseImportCsv(subsToCsv([sub]));
    expect(errors).toBe(0);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.name).toBe("Netflix, plan estándar");
    expect(row?.amountCents).toBe(1299);
    expect(row?.billingDay).toBe(15);
    expect(row?.myShareCents).toBe(650);
    expect(row?.annualPriceCents).toBe(12999);
    expect(row?.notes).toBe("Compartido; con Rocío");
    expect(row?.status).toBe("cancelled");
    expect(row?.inactiveFrom).toBe("2026-12-25");
    expect(row?.inactiveUntil).toBeNull();
    expect(row?.sharedWith).toBe("Rocío");
    expect(row?.logoKey).toBe("netflix");
  });

  test("CSV internacional con comas y decimales con punto", () => {
    const text = [
      "Name,Amount,Day,Month,Weekday,Cycle,Category,Payment,Status,Color,Note,Web,People,Reminder,Start,End,Trial,Payer,Share,Currency,Variable,Pause,Commitment,Channel,Shared,Annual,Cancel",
      'Spotify,"11.99",3,,,Monthly,Music,Card,Active,#1db954,,,,1,3,,,,,,EUR,No,,,Web,,,',
    ].join("\n");
    const { rows, errors } = parseImportCsv(text);
    expect(errors).toBe(0);
    expect(rows[0]?.name).toBe("Spotify");
    expect(rows[0]?.amountCents).toBe(1199);
    expect(rows[0]?.billingDay).toBe(3);
  });

  test("celdas entrecomilladas con saltos de línea", () => {
    const rows = parseCsvRows('Nombre;Nota\nNetflix;"primera línea\nsegunda línea"');
    expect(rows).toEqual([
      ["Nombre", "Nota"],
      ["Netflix", "primera línea\nsegunda línea"],
    ]);
  });
});

describe("extracto bancario español", () => {
  test("detecta cargos repetidos con «;» y decimales con coma", () => {
    const statement = [
      "Fecha;Concepto;Importe",
      "15/10/2026;RECIBO NETFLIX;-12,99",
      "15/11/2026;RECIBO NETFLIX;-12,99",
      "15/12/2026;RECIBO NETFLIX;-12,99",
      "02/12/2026;COMPRA SUPERMERCADO;-43,20",
    ].join("\n");
    const candidates = parseBankStatement(statement, []);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.amountCents).toBe(1299);
    expect(candidates[0]?.day).toBe(15);
    expect(candidates[0]?.cycle).toBe("monthly");
    expect(candidates[0]?.count).toBe(3);
  });
});
