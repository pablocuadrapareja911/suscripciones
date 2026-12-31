// Presentación «bonita y sencilla» (capturas de Pablo, 2026-12-26):
// textos de la lista «Todas tus suscripciones», totales de las dos
// tarjetas y la decisión de volteo de hoja del calendario.
// Funciones puras, probadas en presentation.test.ts.
import type { Sub } from "./types";
import { WEEKDAYS } from "./catalog";
import { getLang, getLocale, t } from "./i18n";

const monthNameOf = (month: number) =>
  new Date(2026, month - 1, 1).toLocaleDateString(getLocale(), { month: "long" });

const dayText = (sub: Pick<Sub, "billingDay">) =>
  sub.billingDay >= 32 ? t("Último día") : t("Día {0}", sub.billingDay);
const dateText = (sub: Pick<Sub, "billingDay" | "billingMonth">) =>
  sub.billingMonth && sub.billingMonth >= 1 && sub.billingMonth <= 12
    ? t("{0} de {1}", sub.billingDay >= 32 ? t("Último día") : sub.billingDay, monthNameOf(sub.billingMonth))
    : dayText(sub);

/**
 * Línea pequeña bajo el nombre, como en la captura:
 * mensual «Día 4 de cada mes», anual «27 de enero · anual».
 */
export function billingSubtitle(
  sub: Pick<Sub, "cycle" | "billingDay" | "billingMonth" | "billingWeekday">,
): string {
  switch (sub.cycle) {
    case "monthly":
      return sub.billingDay >= 32
        ? t("Último día de cada mes")
        : t("Día {0} de cada mes", sub.billingDay);
    case "yearly":
      return `${dateText(sub)} · ${t("anual")}`;
    case "quarterly":
      return sub.billingMonth
        ? `${dateText(sub)} · ${t("trimestral")}`
        : t("{0} · cada 3 meses", dayText(sub));
    case "semiannual":
      return sub.billingMonth
        ? `${dateText(sub)} · ${t("semestral")}`
        : t("{0} · cada 6 meses", dayText(sub));
    case "bimonthly":
      return t("{0} · cada 2 meses", dayText(sub));
    case "fourweekly":
      return t("Cada 28 días");
    case "weekly": {
      const name = WEEKDAYS[(sub.billingWeekday ?? 1) - 1] ?? t("Lunes");
      return getLang() === "en" ? t("Cada {0}", name) : t("Cada {0}", name.toLowerCase());
    }
  }
}

/**
 * Línea pequeña bajo el importe: mensual «al mes» y el resto su
 * equivalente mensual («8,33 €/mes» en una anual de 99,99 €).
 */
export function amountSubLabel(
  sub: Pick<Sub, "cycle">,
  monthlyEquivalentCents: number,
  fmt: (cents: number) => string,
): string {
  if (sub.cycle === "monthly") return t("al mes");
  return `${fmt(Math.round(monthlyEquivalentCents))}${t("/mes")}`;
}

/**
 * Tarjetas «Media al mes» y «Al año»: el año es la media mensual ya
 * redondeada por 12, para que las dos tarjetas cuadren entre sí
 * (121,62 € × 12 = 1459,44 €, como en la captura).
 */
export function allSubsTotals(monthlyEquivalents: number[]): {
  monthlyCents: number;
  yearlyCents: number;
} {
  const monthlyCents = Math.round(
    monthlyEquivalents.reduce((sum, n) => sum + n, 0),
  );
  return { monthlyCents, yearlyCents: monthlyCents * 12 };
}

/**
 * Al soltar la hoja del calendario: ¿pasa de mes o vuelve con
 * muelle? Pasa si el arrastre supera una parte del ancho o si el
 * dedo iba rápido (flick), como en el vídeo de Rema.
 * Devuelve 1 (mes siguiente), -1 (anterior) o 0 (volver).
 */
export function pageTurnDecision(
  dragX: number,
  velocityX: number,
  width: number,
): 1 | -1 | 0 {
  const threshold = Math.max(52, Math.min(96, width * 0.2));
  if (dragX <= -threshold || (dragX < -18 && velocityX <= -0.45)) return 1;
  if (dragX >= threshold || (dragX > 18 && velocityX >= 0.45)) return -1;
  return 0;
}

/**
 * Origen desde el que se expande el día con varios cobros sobre el
 * calendario: el centro de su casilla, en porcentaje.
 */
export function expandedDayOrigin(
  day: number,
  blanks: number,
): { xPct: number; yPct: number; row: number; col: number } {
  const index = blanks + day - 1;
  const col = index % 7;
  const row = Math.floor(index / 7);
  return {
    col,
    row,
    xPct: Math.round(((col + 0.5) / 7) * 100),
    yPct: Math.min(88, 18 + row * 15),
  };
}
