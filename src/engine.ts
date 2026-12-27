// Motor único de cálculo de la app: fechas de cobro, importes y monedas.
// Todo el dinero se maneja en céntimos (enteros) para evitar errores de redondeo.

export type Cycle =
  | "weekly" | "monthly" | "bimonthly" | "fourweekly"
  | "quarterly" | "semiannual" | "yearly";
export type Status = "active" | "paused" | "cancelled";
export type Currency = "EUR" | "USD" | "GBP";

export interface SubLike {
  id: number;
  name: string;
  amountCents: number;
  billingDay: number; // 1-31, o 32 = último día del mes
  billingMonth: number | null;
  billingWeekday: number | null;
  cycle: Cycle;
  status: Status;
  splitCount: number;
  myShareCents: number | null;
  trialEndsOn: string | null;
  startDate: string | null;
  endDate: string | null;
  pauseUntil: string | null;
  anchorDate: string | null;
  // Intervalo sin cobros por pausa/cancelación (null = sin bloqueo guardado).
  inactiveFrom: string | null;
  inactiveUntil: string | null;
  currency: Currency;
  variableAmount: boolean;
}

export interface PriceChangeLike {
  subscriptionId: number;
  oldCents: number;
  newCents: number;
  effectiveDate: string;
}

export interface ChargeRecordLike {
  subscriptionId: number;
  chargeDate: string;
  status: "paid" | "failed" | "skipped";
  amountCents: number;
  settled?: boolean;
}

export interface Rates {
  base: Currency;
  // Céntimos de la moneda base por cada unidad de USD/GBP, en milésimas.
  usdRateMilli: number;
  gbpRateMilli: number;
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const diffDays = (a: Date, b: Date) =>
  Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86_400_000);
export const parseDateKey = (value: string | null): Date | null => {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Convierte céntimos de una moneda a céntimos de la moneda base. */
export function convertCents(cents: number, from: Currency, rates: Rates): number {
  if (from === rates.base) return cents;
  // Primero a EUR (referencia de los tipos guardados), luego a la base.
  const toEur = (c: number, cur: Currency) => {
    if (cur === "EUR") return c;
    const milli = cur === "USD" ? rates.usdRateMilli : rates.gbpRateMilli;
    return (c * milli) / 1000;
  };
  const eur = toEur(cents, from);
  if (rates.base === "EUR") return Math.round(eur);
  const milli = rates.base === "USD" ? rates.usdRateMilli : rates.gbpRateMilli;
  return Math.round((eur * 1000) / milli);
}

/** Importe total vigente en una fecha según el historial de precios. */
export function amountAtDate(
  sub: SubLike,
  date: Date,
  priceChanges: PriceChangeLike[],
): number {
  const changes = priceChanges
    .filter((p) => p.subscriptionId === sub.id)
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  if (changes.length === 0) return sub.amountCents;
  const key = dateKey(date);
  let amount: number | null = null;
  for (const change of changes) {
    if (change.effectiveDate <= key) amount = change.newCents;
    else if (amount === null) amount = change.oldCents;
  }
  return amount ?? sub.amountCents;
}

/** Tu parte de un cobro, ya convertida a la moneda base. */
export function personalAmount(
  sub: SubLike,
  rates: Rates,
  date?: Date,
  priceChanges: PriceChangeLike[] = [],
): number {
  const total = date ? amountAtDate(sub, date, priceChanges) : sub.amountCents;
  const share =
    sub.myShareCents !== null && total === sub.amountCents
      ? sub.myShareCents
      : sub.myShareCents !== null && sub.amountCents > 0
        ? Math.round((total * sub.myShareCents) / sub.amountCents)
        : Math.round(total / Math.max(1, sub.splitCount));
  return convertCents(share, sub.currency, rates);
}

/** Cobros al año según la periodicidad (para anualizar subidas de precio). */
export function chargesPerYear(cycle: Cycle): number {
  switch (cycle) {
    case "weekly": return 52;
    case "fourweekly": return 13;
    case "monthly": return 12;
    case "bimonthly": return 6;
    case "quarterly": return 4;
    case "semiannual": return 2;
    case "yearly": return 1;
  }
}

/**
 * Precio con el que empezó la suscripción según el historial:
 * el «precio antiguo» del primer cambio registrado. Sin historial,
 * el precio actual (nunca ha cambiado, que sepamos).
 */
export function originalAmountCents(
  sub: SubLike,
  priceChanges: PriceChangeLike[],
): number {
  const changes = priceChanges
    .filter((p) => p.subscriptionId === sub.id)
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  return changes[0]?.oldCents ?? sub.amountCents;
}

/**
 * Cuánto más (o menos, si es negativo) te cuesta al año tu parte
 * frente a cuando empezaste, en céntimos de la moneda base.
 * `currentTotalCents` permite preguntar «¿y si pongo este precio?».
 */
export function annualDeltaVsStartCents(
  sub: SubLike,
  rates: Rates,
  priceChanges: PriceChangeLike[] = [],
  today: Date = new Date(),
  currentTotalCents?: number,
): number {
  const original = originalAmountCents(sub, priceChanges);
  const current = currentTotalCents ?? amountAtDate(sub, today, priceChanges);
  if (current === original) return 0;
  // Tu parte escala igual que en personalAmount: parte exacta proporcional
  // si la hay, o a partes iguales entre splitCount.
  const shareOf = (total: number) =>
    sub.myShareCents !== null && sub.amountCents > 0
      ? Math.round((total * sub.myShareCents) / sub.amountCents)
      : Math.round(total / Math.max(1, sub.splitCount));
  const perCharge = convertCents(shareOf(current), sub.currency, rates)
    - convertCents(shareOf(original), sub.currency, rates);
  return perCharge * chargesPerYear(sub.cycle);
}

export function monthlyEquivalent(
  sub: SubLike,
  rates: Rates,
  priceChanges: PriceChangeLike[] = [],
  today: Date = new Date(),
): number {
  const amount = personalAmount(sub, rates, today, priceChanges);
  switch (sub.cycle) {
    case "weekly": return (amount * 52) / 12;
    case "fourweekly": return (amount * 13) / 12;
    case "monthly": return amount;
    case "bimonthly": return amount / 2;
    case "quarterly": return amount / 3;
    case "semiannual": return amount / 6;
    case "yearly": return amount / 12;
  }
}

/**
 * ¿La suscripción cobra en esa fecha?
 * Pausar o cancelar bloquea solo su intervalo guardado (inactiveFrom…
 * inactiveUntil): los cobros de meses anteriores se conservan, y al
 * reactivar el periodo pausado sigue sin cobrar. Sin intervalo guardado
 * (datos antiguos) se aplica el estado a todo el historial, como antes.
 */
export function isChargeAllowed(sub: SubLike, date: Date): boolean {
  const start = parseDateKey(sub.startDate);
  const end = parseDateKey(sub.endDate);
  const trial = parseDateKey(sub.trialEndsOn);
  if (start && date < start) return false;
  if (end && date > end) return false;
  if (trial && date <= trial) return false;
  const inactiveFrom = parseDateKey(sub.inactiveFrom);
  if (inactiveFrom) {
    const inactiveUntil = parseDateKey(sub.inactiveUntil);
    if (date >= inactiveFrom && (!inactiveUntil || date <= inactiveUntil)) return false;
    return true;
  }
  if (sub.status === "cancelled") return false;
  if (sub.status === "paused") {
    const until = parseDateKey(sub.pauseUntil);
    if (!until || date <= until) return false;
  }
  return true;
}

/** Activa de verdad hoy: ni cancelada, ni pausada sin fecha, ni con fin pasado. */
export function isEffectivelyActive(sub: SubLike, today: Date): boolean {
  if (sub.status === "cancelled") return false;
  const end = parseDateKey(sub.endDate);
  if (end && end < startOfDay(today)) return false;
  if (sub.status === "paused") {
    const until = parseDateKey(sub.pauseUntil);
    return Boolean(until && until < startOfDay(today));
  }
  return true;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

export function chargeDatesInMonth(sub: SubLike, y: number, m: number): Date[] {
  const dim = daysInMonth(y, m);
  let dates: Date[] = [];
  if (sub.cycle === "weekly") {
    const wanted = sub.billingWeekday ?? 1;
    for (let day = 1; day <= dim; day++) {
      const date = new Date(y, m, day);
      const weekday = ((date.getDay() + 6) % 7) + 1;
      if (weekday === wanted) dates.push(date);
    }
  } else if (sub.cycle === "fourweekly") {
    const anchor = parseDateKey(sub.anchorDate) ?? parseDateKey(sub.startDate)
      ?? new Date(y, m, Math.min(sub.billingDay, dim));
    const monthStart = new Date(y, m, 1);
    const monthEnd = new Date(y, m, dim);
    // Primer cobro >= inicio de mes, alineado con el ancla cada 28 días.
    const offset = diffDays(monthStart, anchor);
    const firstOffset = offset + mod(-offset, 28);
    for (let d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + firstOffset);
      d <= monthEnd;
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 28)) {
      if (d >= monthStart) dates.push(new Date(d));
    }
  } else {
    const anchor = sub.billingMonth ?? m + 1;
    const monthNumber = m + 1;
    const matches =
      sub.cycle === "monthly" ||
      (sub.cycle === "bimonthly" && mod(monthNumber - anchor, 2) === 0) ||
      (sub.cycle === "quarterly" && mod(monthNumber - anchor, 3) === 0) ||
      (sub.cycle === "semiannual" && mod(monthNumber - anchor, 6) === 0) ||
      (sub.cycle === "yearly" && monthNumber === anchor);
    if (matches) {
      // Día 31 en febrero -> último día (28/29). 32 = siempre último día.
      const day = sub.billingDay >= 32 ? dim : Math.min(sub.billingDay, dim);
      dates = [new Date(y, m, day)];
    }
  }
  return dates.filter((date) => isChargeAllowed(sub, date));
}

export interface Occurrence<S extends SubLike = SubLike> {
  sub: S;
  date: Date;
  amountCents: number;
  recordStatus: "paid" | "failed" | "skipped" | null;
  /** Compartida: Bizum ya saldado en este cobro. */
  settled: boolean;
  /** Marcador de último día de una cancelada: se ve en el calendario, no es un cobro ni suma. */
  cancelledEnd?: boolean;
}

/**
 * Último día de acceso de las canceladas, como marcador de calendario.
 * Caso Pablo: Claude se cobra el día 8; si la cancela con acceso hasta
 * el 8 de enero, ese día sigue saliendo marcada «Cancelada» y no
 * desaparece, pero no cuenta como cobro ni en meses siguientes.
 */
/** Último día de una cancelada: el guardado, o deducido del día de
 * cobro siguiente a la cancelación (Basic-Fit de Pablo: cancelada
 * día 7 sin fecha de fin guardada, sale el 7 como último día). */
export function cancelledLastDay(sub: SubLike): Date | null {
  if (sub.status !== "cancelled") return null;
  const end = parseDateKey(sub.endDate);
  if (end) return end;
  const from = parseDateKey(sub.inactiveFrom);
  if (!from) return null;
  const raw: SubLike = { ...sub, status: "active", endDate: null, inactiveFrom: null, inactiveUntil: null, pauseUntil: null };
  for (let i = 0; i < 25; i++) {
    const cursor = new Date(from.getFullYear(), from.getMonth() + i, 1);
    for (const date of chargeDatesInMonth(raw, cursor.getFullYear(), cursor.getMonth())) {
      if (date >= startOfDay(from)) return date;
    }
  }
  return null;
}

export function cancelledEndMarkersBetween<S extends SubLike>(
  subs: S[],
  from: Date,
  to: Date,
): Occurrence<S>[] {
  const out: Occurrence<S>[] = [];
  for (const sub of subs) {
    if (sub.status !== "cancelled") continue;
    const end = cancelledLastDay(sub);
    if (!end) continue;
    if (end >= startOfDay(from) && end <= startOfDay(to)) {
      out.push({ sub, date: end, amountCents: 0, recordStatus: null, settled: false, cancelledEnd: true });
    }
  }
  return out;
}

export function occurrencesBetween<S extends SubLike>(
  subs: S[],
  from: Date,
  to: Date,
  rates: Rates,
  priceChanges: PriceChangeLike[] = [],
  chargeRecords: ChargeRecordLike[] = [],
): Occurrence<S>[] {
  const recordMap = new Map(
    chargeRecords.map((r) => [`${r.subscriptionId}|${r.chargeDate}`, r]),
  );
  const out: Occurrence<S>[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  const last = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cursor <= last) {
    for (const sub of subs) {
      for (const date of chargeDatesInMonth(sub, cursor.getFullYear(), cursor.getMonth())) {
        if (date >= startOfDay(from) && date <= startOfDay(to)) {
          const record = recordMap.get(`${sub.id}|${dateKey(date)}`);
          out.push({
            sub,
            date,
            amountCents: record
              ? convertCents(record.amountCents, sub.currency, rates)
              : personalAmount(sub, rates, date, priceChanges),
            recordStatus: record?.status ?? null,
            settled: record?.settled === true,
          });
        }
      }
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return out.sort(
    (a, b) => a.date.getTime() - b.date.getTime() || b.amountCents - a.amountCents,
  );
}

/** Suma cobros: los saltados no cuentan; los fallidos cuentan aparte si se pide. */
export function sumOccurrences(
  occ: Occurrence[],
  opts: { includeFailed?: boolean } = {},
): number {
  return occ.reduce((sum, o) => {
    if (o.cancelledEnd) return sum;
    if (o.recordStatus === "skipped") return sum;
    if (o.recordStatus === "failed" && !opts.includeFailed) return sum;
    return sum + o.amountCents;
  }, 0);
}

export function nextCharge<S extends SubLike>(
  sub: S,
  from: Date,
  rates: Rates,
  priceChanges: PriceChangeLike[] = [],
  chargeRecords: ChargeRecordLike[] = [],
): Occurrence<S> | null {
  const end = new Date(from.getFullYear(), from.getMonth() + 25, from.getDate());
  return occurrencesBetween([sub], from, end, rates, priceChanges, chargeRecords)[0] ?? null;
}
