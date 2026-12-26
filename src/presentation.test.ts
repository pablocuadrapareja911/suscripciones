import { describe, expect, test } from "bun:test";
import {
  allSubsTotals, amountSubLabel, billingSubtitle, expandedDayOrigin,
  pageTurnDecision,
} from "./presentation";

const fmt = (cents: number) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" })
    .format(cents / 100);

describe("lista «Todas tus suscripciones» (captura de Pablo)", () => {
  test("mensual: Día 4 de cada mes / al mes", () => {
    const sub = { cycle: "monthly" as const, billingDay: 4, billingMonth: null, billingWeekday: null };
    expect(billingSubtitle(sub)).toBe("Día 4 de cada mes");
    expect(amountSubLabel(sub, 1199, fmt)).toBe("al mes");
  });
  test("anual: 27 de enero · anual / 8,33 €/mes", () => {
    const sub = { cycle: "yearly" as const, billingDay: 27, billingMonth: 1, billingWeekday: null };
    expect(billingSubtitle(sub)).toBe("27 de enero · anual");
    expect(amountSubLabel(sub, 9999 / 12, fmt)).toBe("8,33 €/mes");
  });
  test("anual de mayo y último día", () => {
    expect(billingSubtitle({ cycle: "yearly", billingDay: 4, billingMonth: 5, billingWeekday: null }))
      .toBe("4 de mayo · anual");
    expect(billingSubtitle({ cycle: "monthly", billingDay: 32, billingMonth: null, billingWeekday: null }))
      .toBe("Último día de cada mes");
  });
  test("otros ciclos no se quedan sin texto", () => {
    expect(billingSubtitle({ cycle: "weekly", billingDay: 1, billingMonth: null, billingWeekday: 1 }))
      .toBe("Cada lunes");
    expect(billingSubtitle({ cycle: "fourweekly", billingDay: 1, billingMonth: null, billingWeekday: null }))
      .toBe("Cada 28 días");
    expect(billingSubtitle({ cycle: "quarterly", billingDay: 9, billingMonth: null, billingWeekday: null }))
      .toBe("Día 9 · cada 3 meses");
  });
  test("tarjetas cuadran: 121,62 al mes y 1459,44 al año", () => {
    // Los seis visibles en la captura suman 97,98 €/mes; el resto
    // hasta 121,62 € está bajo el pliegue de la lista.
    const totals = allSubsTotals([1199, 2299, 9999 / 12, 2200, 3100, 1999 / 12, 2364]);
    expect(totals.monthlyCents).toBe(12162);
    expect(totals.yearlyCents).toBe(145944);
    expect(fmt(totals.monthlyCents)).toBe("121,62 €");
    expect(fmt(totals.yearlyCents)).toBe("1459,44 €");
  });
});

describe("volteo de hoja del calendario", () => {
  test("arrastre largo a la izquierda pasa al mes siguiente", () => {
    expect(pageTurnDecision(-90, 0, 390)).toBe(1);
    expect(pageTurnDecision(90, 0, 390)).toBe(-1);
  });
  test("flick rápido pasa aunque el arrastre sea corto", () => {
    expect(pageTurnDecision(-30, -0.8, 390)).toBe(1);
    expect(pageTurnDecision(30, 0.8, 390)).toBe(-1);
  });
  test("arrastre corto y lento vuelve con muelle", () => {
    expect(pageTurnDecision(-30, -0.1, 390)).toBe(0);
    expect(pageTurnDecision(0, 0, 390)).toBe(0);
  });
});

describe("día expandido sobre el calendario", () => {
  test("origen en el centro de la casilla", () => {
    const o = expandedDayOrigin(24, 0);
    expect(o.col).toBe(2);
    expect(o.row).toBe(3);
    expect(o.xPct).toBe(36);
  });
});
