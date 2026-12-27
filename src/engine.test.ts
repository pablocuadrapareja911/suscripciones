// Pruebas automáticas del motor de cálculo (casos difíciles).
// Ejecutar: bun test client/src/engine.test.ts
import { describe, expect, test } from "bun:test";
import {
  amountAtDate, annualDeltaVsStartCents, chargeDatesInMonth, chargesPerYear,
  cancelledEndMarkersBetween, cancelledLastDay, convertCents, dateKey, isEffectivelyActive, monthlyEquivalent,
  occurrencesBetween, originalAmountCents, sumOccurrences,
  type Rates, type SubLike,
} from "./engine";

const rates: Rates = { base: "EUR", usdRateMilli: 920, gbpRateMilli: 1170 };
const base: SubLike = {
  id: 1, name: "Prueba", amountCents: 1000, billingDay: 15, billingMonth: null,
  billingWeekday: null, cycle: "monthly", status: "active", splitCount: 1,
  myShareCents: null, trialEndsOn: null, startDate: null, endDate: null,
  pauseUntil: null, anchorDate: null, inactiveFrom: null, inactiveUntil: null,
  currency: "EUR", variableAmount: false,
};
const keys = (sub: SubLike, y: number, m: number) =>
  chargeDatesInMonth(sub, y, m).map(dateKey);

describe("fechas difíciles", () => {
  test("día 31 en febrero cae el 28 (2026 no bisiesto)", () => {
    expect(keys({ ...base, billingDay: 31 }, 2026, 1)).toEqual(["2026-02-28"]);
  });
  test("día 31 en febrero bisiesto cae el 29 (2028)", () => {
    expect(keys({ ...base, billingDay: 31 }, 2028, 1)).toEqual(["2028-02-29"]);
  });
  test("día 31 no se desplaza: marzo vuelve al 31", () => {
    expect(keys({ ...base, billingDay: 31 }, 2026, 2)).toEqual(["2026-03-31"]);
    expect(keys({ ...base, billingDay: 31 }, 2026, 3)).toEqual(["2026-04-30"]);
  });
  test("último día del mes (32)", () => {
    expect(keys({ ...base, billingDay: 32 }, 2026, 1)).toEqual(["2026-02-28"]);
    expect(keys({ ...base, billingDay: 32 }, 2026, 0)).toEqual(["2026-01-31"]);
  });
  test("trimestral con ancla en diciembre cruza el año", () => {
    const sub = { ...base, cycle: "quarterly" as const, billingMonth: 12 };
    expect(keys(sub, 2026, 11)).toEqual(["2026-12-15"]);
    expect(keys(sub, 2027, 2)).toEqual(["2027-03-15"]);
    expect(keys(sub, 2027, 0)).toEqual([]);
  });
  test("cada 2 meses con ancla en noviembre", () => {
    const sub = { ...base, cycle: "bimonthly" as const, billingMonth: 11 };
    expect(keys(sub, 2027, 0)).toEqual(["2027-01-15"]);
    expect(keys(sub, 2026, 11)).toEqual([]);
  });
  test("cada 4 semanas desde el ancla, sin derivar", () => {
    const sub = { ...base, cycle: "fourweekly" as const, anchorDate: "2026-01-05" };
    expect(keys(sub, 2026, 0)).toEqual(["2026-01-05"]);
    expect(keys(sub, 2026, 1)).toEqual(["2026-02-02"]);
    expect(keys(sub, 2026, 2)).toEqual(["2026-03-02", "2026-03-30"]);
  });
  test("anual el 29 de febrero cae el 28 en años no bisiestos", () => {
    const sub = { ...base, cycle: "yearly" as const, billingDay: 29, billingMonth: 2 };
    expect(keys(sub, 2028, 1)).toEqual(["2028-02-29"]);
    expect(keys(sub, 2027, 1)).toEqual(["2027-02-28"]);
  });
});

describe("estados", () => {
  test("fantasma: activa con fin pasado no es activa de verdad", () => {
    const sub = { ...base, endDate: "2025-01-01" };
    expect(isEffectivelyActive(sub, new Date(2026, 0, 10))).toBe(false);
    expect(keys(sub, 2026, 0)).toEqual([]);
  });
  test("pausa hasta fecha: no cobra antes, sí después", () => {
    const sub = { ...base, status: "paused" as const, pauseUntil: "2026-02-20" };
    expect(keys(sub, 2026, 1)).toEqual([]);
    expect(keys(sub, 2026, 2)).toEqual(["2026-03-15"]);
  });
  test("cancelar no borra los cobros de meses anteriores", () => {
    const sub = { ...base, status: "cancelled" as const, inactiveFrom: "2026-02-01", inactiveUntil: null };
    expect(keys(sub, 2026, 0)).toEqual(["2026-01-15"]);
    expect(keys(sub, 2026, 1)).toEqual([]);
    expect(keys(sub, 2026, 5)).toEqual([]);
  });
  test("pausar no borra el pasado y al volver cobra otra vez", () => {
    const sub = {
      ...base, status: "paused" as const, pauseUntil: "2026-03-31",
      inactiveFrom: "2026-02-01", inactiveUntil: "2026-03-31",
    };
    expect(keys(sub, 2026, 0)).toEqual(["2026-01-15"]);
    expect(keys(sub, 2026, 1)).toEqual([]);
    expect(keys(sub, 2026, 2)).toEqual([]);
    expect(keys(sub, 2026, 3)).toEqual(["2026-04-15"]);
  });
  test("reactivar conserva el periodo pausado sin cobros", () => {
    const sub = { ...base, status: "active" as const, inactiveFrom: "2026-02-01", inactiveUntil: "2026-02-28" };
    expect(keys(sub, 2026, 0)).toEqual(["2026-01-15"]);
    expect(keys(sub, 2026, 1)).toEqual([]);
    expect(keys(sub, 2026, 2)).toEqual(["2026-03-15"]);
  });
  test("cancelada: último día visible el 8 de enero, sin cobro ni meses siguientes", () => {
    // Caso Pablo: Claude día 8, cancelada el 27 dic con acceso hasta el 8 ene.
    const claude = { ...base, name: "Claude", billingDay: 8, status: "cancelled" as const,
      endDate: "2027-01-08", inactiveFrom: "2026-12-28", inactiveUntil: null };
    expect(keys(claude, 2026, 11)).toEqual(["2026-12-08"]);
    expect(keys(claude, 2027, 0)).toEqual([]);
    const jan = cancelledEndMarkersBetween([claude], new Date(2027, 0, 1), new Date(2027, 0, 31));
    expect(jan.map((o) => dateKey(o.date))).toEqual(["2027-01-08"]);
    expect(jan[0]?.cancelledEnd).toBe(true);
    expect(sumOccurrences(jan)).toBe(0);
    expect(cancelledEndMarkersBetween([claude], new Date(2027, 1, 1), new Date(2027, 1, 28))).toEqual([]);
    expect(occurrencesBetween([claude], new Date(2027, 0, 1), new Date(2027, 1, 28), rates)).toEqual([]);
  });
  test("cancelada sin fecha de fin: último día deducido del día de cobro (Basic-Fit día 7)", () => {
    const basicFit = { ...base, name: "Basic-Fit", billingDay: 7, status: "cancelled" as const,
      endDate: null, inactiveFrom: "2026-12-28", inactiveUntil: null };
    expect(dateKey(cancelledLastDay(basicFit)!)).toBe("2027-01-07");
    const jan = cancelledEndMarkersBetween([basicFit], new Date(2027, 0, 1), new Date(2027, 0, 31));
    expect(jan.map((o) => dateKey(o.date))).toEqual(["2027-01-07"]);
    expect(cancelledEndMarkersBetween([basicFit], new Date(2027, 1, 1), new Date(2027, 1, 28))).toEqual([]);
    const claude = { ...base, name: "Claude", billingDay: 8, status: "cancelled" as const,
      endDate: "2027-01-08", inactiveFrom: "2026-12-28", inactiveUntil: null };
    expect(dateKey(cancelledLastDay(claude)!)).toBe("2027-01-08");
  });
  test("prueba gratuita: el primer cobro es tras el fin de prueba", () => {
    const sub = { ...base, trialEndsOn: "2026-01-20" };
    expect(keys(sub, 2026, 0)).toEqual([]);
    expect(keys(sub, 2026, 1)).toEqual(["2026-02-15"]);
  });
});

describe("precios e historial", () => {
  const changes = [{
    subscriptionId: 1, oldCents: 1000, newCents: 1200, effectiveDate: "2026-03-01",
  }];
  test("el pasado no se reescribe al subir el precio", () => {
    const sub = { ...base, amountCents: 1200 };
    expect(amountAtDate(sub, new Date(2026, 0, 15), changes)).toBe(1000);
    expect(amountAtDate(sub, new Date(2026, 2, 15), changes)).toBe(1200);
  });
  test("cobros marcados: saltado no suma, fallido tampoco por defecto", () => {
    const occ = occurrencesBetween(
      [base], new Date(2026, 0, 1), new Date(2026, 2, 31), rates, [],
      [
        { subscriptionId: 1, chargeDate: "2026-01-15", status: "skipped", amountCents: 1000 },
        { subscriptionId: 1, chargeDate: "2026-02-15", status: "failed", amountCents: 1000 },
        { subscriptionId: 1, chargeDate: "2026-03-15", status: "paid", amountCents: 1000 },
      ],
    );
    expect(sumOccurrences(occ)).toBe(1000);
    expect(sumOccurrences(occ, { includeFailed: true })).toBe(2000);
  });
});

describe("aprender de los precios", () => {
  const history = [
    { subscriptionId: 1, oldCents: 1000, newCents: 1200, effectiveDate: "2026-03-01" },
    { subscriptionId: 1, oldCents: 1200, newCents: 1399, effectiveDate: "2026-09-01" },
  ];
  test("el precio de partida es el antiguo del primer cambio", () => {
    expect(originalAmountCents({ ...base, amountCents: 1399 }, history)).toBe(1000);
    expect(originalAmountCents(base, [])).toBe(1000);
  });
  test("subida mensual de 3,99 € son 47,88 € más al año que al empezar", () => {
    const sub = { ...base, amountCents: 1399 };
    expect(annualDeltaVsStartCents(sub, rates, history, new Date(2026, 11, 1))).toBe(4788);
  });
  test("antes de la primera subida no hay diferencia", () => {
    const sub = { ...base, amountCents: 1399 };
    expect(annualDeltaVsStartCents(sub, rates, history, new Date(2026, 0, 15))).toBe(0);
  });
  test("compartida a medias: solo cuenta tu mitad de la subida", () => {
    const sub = { ...base, amountCents: 1399, splitCount: 2 };
    // Tu parte: 7,00 € ahora (redondeo) frente a 5,00 € al empezar.
    expect(annualDeltaVsStartCents(sub, rates, history, new Date(2026, 11, 1))).toBe(2400);
  });
  test("preguntar por un precio hipotético y bajada de precio", () => {
    const sub = { ...base, amountCents: 1000 };
    expect(annualDeltaVsStartCents(sub, rates, [], new Date(2026, 0, 1), 1500)).toBe(6000);
    expect(annualDeltaVsStartCents(sub, rates, history, new Date(2026, 11, 1), 800)).toBe(-2400);
  });
  test("cobros al año por periodicidad", () => {
    expect(chargesPerYear("weekly")).toBe(52);
    expect(chargesPerYear("fourweekly")).toBe(13);
    expect(chargesPerYear("quarterly")).toBe(4);
    expect(chargesPerYear("yearly")).toBe(1);
  });
});

describe("monedas y medias", () => {
  test("conversión USD->EUR con tipo guardado", () => {
    expect(convertCents(1000, "USD", rates)).toBe(920);
    expect(convertCents(1000, "EUR", rates)).toBe(1000);
  });
  test("media mensual de cada 4 semanas: 13 cobros al año", () => {
    const sub = { ...base, cycle: "fourweekly" as const, amountCents: 1200 };
    expect(monthlyEquivalent(sub, rates)).toBe(1300);
  });
  test("próximos 30 días exactos: del 1 al 30 de enero hay 30 días", () => {
    const daily = { ...base, cycle: "weekly" as const, billingWeekday: 3 };
    const occ = occurrencesBetween(
      [daily], new Date(2026, 0, 1), new Date(2026, 0, 30), rates,
    );
    // Miércoles de enero 2026 dentro del rango: 7, 14, 21, 28.
    expect(occ.map((o) => dateKey(o.date))).toEqual([
      "2026-01-07", "2026-01-14", "2026-01-21", "2026-01-28",
    ]);
  });
});
