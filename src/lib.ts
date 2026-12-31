// Formato, fechas y acceso al motor único de cálculo (engine.ts).
import {
  amountAtDate as engineAmountAtDate,
  annualDeltaVsStartCents as engineAnnualDelta,
  cancelledEndMarkersBetween as engineCancelledEnds,
  cancelledLastDay as engineCancelledLastDay,
  chargesPerYear as engineChargesPerYear,
  originalAmountCents as engineOriginal,
  dateKey as engineDateKey,
  daysInMonth as engineDaysInMonth,
  diffDays as engineDiffDays,
  monthlyEquivalent as engineMonthly,
  nextCharge as engineNext,
  occurrencesBetween as engineOccurrences,
  parseDateKey as engineParseDateKey,
  personalAmount as enginePersonal,
  startOfDay as engineStartOfDay,
  type ChargeRecordLike,
  type PriceChangeLike,
  type Rates,
} from "./engine";
import { WEEKDAYS } from "./catalog";
import { getLang, getLocale, t } from "./i18n";
import type { Currency, Occurrence, Payload, Sub } from "./types";

// Atributos de los campos de texto (antes los generaba el SDK de Muse
// desde el esquema del servidor; aquí van escritos a mano con los
// mismos límites que valida el servidor).
export const FIELDS = {
  createSubscription: {
    name: { name: "name", maxLength: 60, autoComplete: "off" },
    paymentMethod: { name: "paymentMethod", maxLength: 60, autoComplete: "off" },
    payerName: { name: "payerName", maxLength: 60, autoComplete: "off" },
    sharedWith: { name: "sharedWith", maxLength: 200, autoComplete: "off" },
    cancelUrl: { name: "cancelUrl", maxLength: 300, autoComplete: "off" },
    website: { name: "website", maxLength: 300, autoComplete: "off" },
    notes: { name: "notes", maxLength: 300 },
  },
  updateSettings: {
    email: { name: "email", maxLength: 120, autoComplete: "email" },
  },
} as const;

export const fmtFor = (currency: Currency) => {
  const nf = new Intl.NumberFormat(getLocale(), { style: "currency", currency });
  return (cents: number) => nf.format(cents / 100);
};

// Contexto del motor único (engine.ts): moneda base, tipos de cambio,
// historial de precios y cobros marcados. App lo actualiza en cada render
// con configureEngine(); como las cifras se recalculan siempre (sin
// memorizar), nunca quedan viejas al cambiar moneda o precios.
let RATES: Rates = { base: "EUR", usdRateMilli: 920, gbpRateMilli: 1170 };
let PRICE_CHANGES: PriceChangeLike[] = [];
let CHARGE_RECORDS: ChargeRecordLike[] = [];
export const configureEngine = (rates: Rates, priceChanges: PriceChangeLike[], chargeRecords: ChargeRecordLike[]) => {
  RATES = rates;
  PRICE_CHANGES = priceChanges;
  CHARGE_RECORDS = chargeRecords;
};
export const getRates = () => RATES;
export const getPriceChanges = () => PRICE_CHANGES;
export const getChargeRecords = () => CHARGE_RECORDS;

export const startOfDay = engineStartOfDay;
export const daysInMonth = engineDaysInMonth;
export const diffDays = engineDiffDays;
export const parseDateKey = engineParseDateKey;
export const dateKey = engineDateKey;
export const personalAmount = (sub: Sub, date?: Date) => enginePersonal(sub, RATES, date, PRICE_CHANGES);
export const chargesPerYear = engineChargesPerYear;
/** Importe total vigente hoy según el historial (sin contar subidas futuras). */
export const currentAmount = (sub: Sub) => engineAmountAtDate(sub, new Date(), PRICE_CHANGES);
/** Precio total con el que empezó (primer precio del historial). */
export const originalAmount = (sub: Sub) => engineOriginal(sub, PRICE_CHANGES);
/** €/año de más (o de menos) que cuando empezaste, tu parte, moneda base. */
export const annualDeltaVsStart = (sub: Sub, currentTotalCents?: number) =>
  engineAnnualDelta(sub, RATES, PRICE_CHANGES, new Date(), currentTotalCents);
/** ¿El «quién paga» eres tú? Vacío = pagas tú. */
export const isPayerMe = (payerName: string) =>
  !payerName.trim() || /^(yo|pablo|me)$/i.test(payerName.trim());
export const monthlyEquivalent = (sub: Sub) => engineMonthly(sub, RATES, PRICE_CHANGES);
export const occurrencesBetween = (subs: Sub[], from: Date, to: Date): Occurrence[] =>
  engineOccurrences(subs, from, to, RATES, PRICE_CHANGES, CHARGE_RECORDS);
/** Marcadores de último día de canceladas para el calendario (no suman). */
export const cancelledEndMarkersBetween = (subs: Sub[], from: Date, to: Date): Occurrence[] =>
  engineCancelledEnds(subs, from, to);
export const cancelledLastDay = (sub: Sub): Date | null => engineCancelledLastDay(sub);
export const nextCharge = (sub: Sub, from: Date): Date | null =>
  engineNext(sub, from, RATES, PRICE_CHANGES, CHARGE_RECORDS)?.date ?? null;
export const billingDayLabel = (sub: Sub) =>
  sub.cycle === "weekly"
    ? WEEKDAYS[(sub.billingWeekday ?? 1) - 1] ?? ""
    : sub.cycle === "fourweekly"
      ? t("cada 28 días")
      : sub.billingDay >= 32
        ? t("último día del mes")
        : t("día {0}", sub.billingDay);

export function relativeDay(date: Date, today: Date): string {
  const diff = diffDays(date, today);
  if (diff < 0) return diff === -1 ? t("ayer") : t("hace {0} días", -diff);
  if (diff === 0) return t("hoy");
  if (diff === 1) return t("mañana");
  if (diff < 30) return t("en {0} días", diff);
  return date.toLocaleDateString(getLocale(), { day: "numeric", month: "short" });
}
export const longDate = (d: Date) => d.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = (d: Date) => d.toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
export const monthName = (y: number, m: number) => {
  const s = new Date(y, m, 1).toLocaleDateString(getLocale(), { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const parseAmount = (value: string): number => {
  // Vale en los tres idiomas: «12,99» y «1.299,99» (es/no) y
  // «12.99» y «1,299.99» (en). Si hay coma y punto, el último es
  // el separador decimal y el otro es de miles.
  const clean = value.replace(/[\s  ]/g, "").replace(/[€$£]/g, "");
  let normalized = clean;
  if (clean.includes(",") && clean.includes(".")) {
    normalized = clean.lastIndexOf(",") > clean.lastIndexOf(".")
      ? clean.replace(/\./g, "").replace(",", ".")
      : clean.replace(/,/g, "");
  } else if (clean.includes(",")) {
    normalized = clean.replace(",", ".");
  }
  return Math.round(parseFloat(normalized) * 100);
};
/** Número para un campo de texto, con el decimal del idioma (12,99 / 12.99). */
export const decimalInput = (value: number, digits = 2): string =>
  value.toFixed(digits).replace(".", getLang() === "en" ? "." : ",");
/** Importe en céntimos para un campo de texto, según el idioma. */
export const amountInput = (cents: number): string => decimalInput(cents / 100, 2);
export const payloadFromSub = (sub: Sub): Payload => ({
  name: sub.name, amountCents: sub.amountCents, billingDay: sub.billingDay,
  billingMonth: sub.billingMonth, billingWeekday: sub.billingWeekday, cycle: sub.cycle,
  color: sub.color, notes: sub.notes, active: sub.status === "active", category: sub.category,
  paymentMethod: sub.paymentMethod, reminderDays: sub.reminderDays, trialEndsOn: sub.trialEndsOn,
  startDate: sub.startDate, endDate: sub.endDate, website: sub.website,
  splitCount: sub.splitCount, payerName: sub.payerName, myShareCents: sub.myShareCents, status: sub.status,
  variableAmount: sub.variableAmount, amountMinCents: sub.amountMinCents, amountMaxCents: sub.amountMaxCents,
  pauseUntil: sub.pauseUntil, commitmentEnd: sub.commitmentEnd, cancelUrl: sub.cancelUrl,
  billingChannel: sub.billingChannel, currency: sub.currency, annualPriceCents: sub.annualPriceCents,
  sharedWith: sub.sharedWith, anchorDate: sub.anchorDate, priceEffectiveDate: null,
  inactiveFrom: sub.inactiveFrom, inactiveUntil: sub.inactiveUntil, statusEffectiveDate: null,
  logoKey: sub.logoKey, logoImageBase64: null, logoMimeType: null,
  logoSourceId: sub.logoKey === "custom" ? sub.id : null,
  lastUsedOn: sub.lastUsedOn,
});
