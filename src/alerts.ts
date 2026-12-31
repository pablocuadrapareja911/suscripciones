// Avisos dentro de la app y recordatorios para el calendario del móvil (.ics).
import { convertCents } from "./engine";
import type { Sub, AlertItem } from "./types";
import { CYCLE_SHORT } from "./catalog";
import { getRates, getPriceChanges, getChargeRecords, startOfDay, diffDays, parseDateKey, dateKey, personalAmount, nextCharge, relativeDay, shortDate } from "./lib";
import { t } from "./i18n";

export const icsStamp = (d: Date) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
export const icsEscape = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
export function icsEvent(sub: Sub, today: Date, reminderDaysOverride?: number): string[] | null {
  const trial = parseDateKey(sub.trialEndsOn);
  const target = trial && trial >= startOfDay(today) ? trial : nextCharge(sub, today);
  if (!target) return null;
  const isTrial = Boolean(trial && trial >= startOfDay(today));
  const nextDay = new Date(target.getFullYear(), target.getMonth(), target.getDate() + 1);
  const reminder = reminderDaysOverride ?? sub.reminderDays;
  const alarmDays = isTrial ? Math.max(1, reminder) : Math.max(0, reminder);
  const title = isTrial ? t("Termina la prueba gratuita de {0}", sub.name) : t("Se cobra {0}", sub.name);
  const rrule = isTrial ? null : {
    weekly: "RRULE:FREQ=WEEKLY",
    monthly: "RRULE:FREQ=MONTHLY",
    bimonthly: "RRULE:FREQ=MONTHLY;INTERVAL=2",
    fourweekly: "RRULE:FREQ=DAILY;INTERVAL=28",
    quarterly: "RRULE:FREQ=MONTHLY;INTERVAL=3",
    semiannual: "RRULE:FREQ=MONTHLY;INTERVAL=6",
    yearly: "RRULE:FREQ=YEARLY",
  }[sub.cycle];
  const lines = [
    "BEGIN:VEVENT", `UID:${sub.id}-${icsStamp(target)}@suscripciones`,
    `DTSTAMP:${icsStamp(today)}T090000`, `DTSTART;VALUE=DATE:${icsStamp(target)}`,
    `DTEND;VALUE=DATE:${icsStamp(nextDay)}`,
    ...(rrule ? [rrule] : []),
    `SUMMARY:${icsEscape(title)}`,
    `DESCRIPTION:${icsEscape(isTrial ? t("Cancélala antes si no quieres que te cobren.") : t("Cobro de suscripción registrado en SubCalendar. Se repite solo; si cambias el día o el importe, vuelve a exportarlo."))}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(title)}`,
    alarmDays === 0 ? "TRIGGER:-PT9H" : `TRIGGER:-P${alarmDays}D`,
    "END:VALARM", "END:VEVENT",
  ];
  return lines;
}
export function downloadIcs(filename: string, events: string[][]) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SubCalendar//ES",
    ...events.flat(), "END:VCALENDAR",
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadReminderIcs(sub: Sub, today: Date) {
  const event = icsEvent(sub, today);
  if (!event) return false;
  downloadIcs(`recordatorio-${sub.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`, [event]);
  return true;
}
export function downloadAllIcs(subs: Sub[], today: Date, reminderDaysOverride?: number): number {
  const events = subs
    .filter((sub) => sub.status === "active")
    .map((sub) => icsEvent(sub, today, reminderDaysOverride))
    .filter((e): e is string[] => e !== null);
  if (events.length > 0) downloadIcs("suscripciones-recordatorios.ics", events);
  return events.length;
}

/**
 * Cobro grande: tu parte llega a 50 €, o es una renovación de las que
 * vienen pocas veces al año (trimestral o más espaciada) de 30 € o más.
 * Esos merecen aviso destacado dos semanas antes, no enterarte el lunes.
 */
export const BIG_CHARGE_CENTS = 5000;
export const BIG_RENEWAL_CENTS = 3000;
export const BIG_CHARGE_WARN_DAYS = 14;
export function isBigCharge(sub: Sub, personalCents: number): boolean {
  if (personalCents >= BIG_CHARGE_CENTS) return true;
  const spaced = sub.cycle === "quarterly" || sub.cycle === "semiannual" || sub.cycle === "yearly";
  return spaced && personalCents >= BIG_RENEWAL_CENTS;
}

export function buildAlerts(subs: Sub[], today: Date, fmt: (n: number) => string): AlertItem[] {
  const alerts: AlertItem[] = [];
  for (const sub of subs) {
    if (sub.status === "cancelled") {
      const until = parseDateKey(sub.endDate);
      if (until && until >= startOfDay(today)) {
        alerts.push({
          id: `valid-${sub.id}`, sub, date: until, tone: "green",
          title: t("{0} sigue disponible hasta el {1}", sub.name, shortDate(until)),
          detail: t("Está cancelada: no se renovará, pero conservas el acceso ya pagado."),
        });
      }
      continue;
    }
    if (sub.status === "paused") {
      const until = parseDateKey(sub.pauseUntil);
      if (until) {
        const d = diffDays(until, today);
        if (d >= 0 && d <= 14) {
          alerts.push({
            id: `pause-${sub.id}`, sub, date: until, tone: d <= 3 ? "amber" : "blue",
            title: t("{0} vuelve de la pausa {1}", sub.name, relativeDay(until, today)),
            detail: t("A partir de ahí se cobrará otra vez: {0} {1}.", fmt(personalAmount(sub)), CYCLE_SHORT[sub.cycle]),
          });
        }
      }
      continue;
    }
    if (sub.status !== "active") continue;
    // Subida de precio programada
    for (const change of getPriceChanges()) {
      if (change.subscriptionId !== sub.id) continue;
      const eff = parseDateKey(change.effectiveDate);
      if (!eff) continue;
      const d = diffDays(eff, today);
      if (d >= 0 && d <= 60 && change.newCents !== change.oldCents) {
        const diff = convertCents(change.newCents - change.oldCents, sub.currency, getRates());
        alerts.push({
          id: `price-${change.subscriptionId}-${change.effectiveDate}`, sub, date: eff,
          tone: change.newCents > change.oldCents ? "amber" : "green",
          title: change.newCents > change.oldCents
            ? t("{0} sube de precio {1}", sub.name, relativeDay(eff, today))
            : t("{0} baja de precio {1}", sub.name, relativeDay(eff, today)),
          detail: t("De {0} a {1} {2} ({3}{4} por cobro).", fmt(convertCents(change.oldCents, sub.currency, getRates())), fmt(convertCents(change.newCents, sub.currency, getRates())), CYCLE_SHORT[sub.cycle], diff > 0 ? "+" : "", fmt(diff)),
        });
      }
    }
    // Fin de permanencia
    const commitment = parseDateKey(sub.commitmentEnd);
    if (commitment) {
      const d = diffDays(commitment, today);
      if (d >= 0 && d <= 30) {
        alerts.push({
          id: `commit-${sub.id}`, sub, date: commitment, tone: "green",
          title: t("La permanencia de {0} termina {1}", sub.name, relativeDay(commitment, today)),
          detail: t("Desde ese día puedes cancelarla sin penalización."),
        });
      }
    }
    // Cobro fallido reciente
    for (const record of getChargeRecords()) {
      if (record.subscriptionId !== sub.id || record.status !== "failed") continue;
      const when = parseDateKey(record.chargeDate);
      if (!when) continue;
      const d = diffDays(today, when);
      if (d >= 0 && d <= 30) {
        alerts.push({
          id: `failed-${sub.id}-${record.chargeDate}`, sub, date: when, tone: "red",
          title: t("El cobro de {0} falló {1}", sub.name, relativeDay(when, today)),
          detail: t("Revisa el método de pago: el servicio podría cortarte el acceso o reintentarlo."),
        });
      }
    }
    const trial = parseDateKey(sub.trialEndsOn);
    if (trial) {
      const d = diffDays(trial, today);
      if (d >= 0 && d <= 14) {
        alerts.push({
          id: `trial-${sub.id}`, sub, date: trial, tone: d <= 3 ? "red" : "amber",
          title: t("La prueba de {0} termina {1}", sub.name, relativeDay(trial, today)),
          detail: t("Después se cobrarán {0} {1} si no la cancelas.", fmt(personalAmount(sub)), CYCLE_SHORT[sub.cycle]),
        });
      }
    }
    const next = nextCharge(sub, today);
    if (next) {
      const d = diffDays(next, today);
      const amount = personalAmount(sub, next);
      if (d <= BIG_CHARGE_WARN_DAYS && isBigCharge(sub, amount)) {
        // Cobro grande: aviso destacado desde dos semanas antes, y manda
        // sobre el aviso normal de cobro para no duplicar.
        alerts.push({
          id: `big-${sub.id}-${dateKey(next)}`, sub, date: next, tone: d <= 3 ? "red" : "amber",
          title: t("Cobro grande {0}: {1}", relativeDay(next, today), sub.name),
          detail: t("{0} el {1}{2}. Si no lo quieres, cancélalo antes de ese día.", fmt(amount), shortDate(next), sub.splitCount > 1 ? t(" (tu parte)") : ""),
        });
      } else if (d <= Math.max(0, sub.reminderDays)) {
        alerts.push({
          id: `charge-${sub.id}-${dateKey(next)}`, sub, date: next, tone: d === 0 ? "red" : "blue",
          title: t("{0} se cobra {1}", sub.name, relativeDay(next, today)),
          detail: `${fmt(amount)}${sub.paymentMethod ? ` · ${sub.paymentMethod}` : ""}${sub.splitCount > 1 ? t(" · tu parte de {0}", fmt(sub.amountCents)) : ""}`,
        });
      }
    }
    const end = parseDateKey(sub.endDate);
    if (end) {
      const d = diffDays(end, today);
      if (d >= 0 && d <= 30) {
        alerts.push({
          id: `end-${sub.id}`, sub, date: end, tone: "green",
          title: t("{0} termina {1}", sub.name, relativeDay(end, today)),
          detail: t("Último día registrado: {0}.", shortDate(end)),
        });
      }
    }
  }
  return alerts.sort((a, b) => a.date.getTime() - b.date.getTime());
}
