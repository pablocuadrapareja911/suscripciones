// Presentación «bonita y sencilla» (capturas de Pablo, 2026-12-26):
// textos de la lista «Todas tus suscripciones», totales de las dos
// tarjetas y la decisión de volteo de hoja del calendario.
// Funciones puras, probadas en presentation.test.ts.
import type { Sub } from "./types";
import { WEEKDAYS } from "./catalog";

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const dayText = (sub: Pick<Sub, "billingDay">) =>
  sub.billingDay >= 32 ? "Último día" : `Día ${sub.billingDay}`;
const dateText = (sub: Pick<Sub, "billingDay" | "billingMonth">) =>
  sub.billingMonth && sub.billingMonth >= 1 && sub.billingMonth <= 12
    ? `${sub.billingDay >= 32 ? "Último día" : sub.billingDay} de ${MONTHS[sub.billingMonth - 1]}`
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
        ? "Último día de cada mes"
        : `Día ${sub.billingDay} de cada mes`;
    case "yearly":
      return `${dateText(sub)} · anual`;
    case "quarterly":
      return sub.billingMonth
        ? `${dateText(sub)} · trimestral`
        : `${dayText(sub)} · cada 3 meses`;
    case "semiannual":
      return sub.billingMonth
        ? `${dateText(sub)} · semestral`
        : `${dayText(sub)} · cada 6 meses`;
    case "bimonthly":
      return `${dayText(sub)} · cada 2 meses`;
    case "fourweekly":
      return "Cada 28 días";
    case "weekly": {
      const name = WEEKDAYS[(sub.billingWeekday ?? 1) - 1] ?? "Lunes";
      return `Cada ${name.toLowerCase()}`;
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
  if (sub.cycle === "monthly") return "al mes";
  return `${fmt(Math.round(monthlyEquivalentCents))}/mes`;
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
