// CSV: exportar, importar y detectar suscripciones en un extracto bancario.
import type { Sub, Cycle, Status, Currency, Channel, Payload } from "./types";
import { CYCLE_LABEL, CHANNEL_LABEL, STATUS_LABEL } from "./catalog";
import { diffDays, dateKey, parseAmount } from "./lib";
import { categoryLabel, getLang, t } from "./i18n";

export const CSV_HEADERS = ["Nombre", "Importe", "Día", "Mes", "Día semana", "Periodicidad", "Categoría", "Método de pago", "Estado", "Color", "Nota", "Web", "Personas", "Aviso días", "Inicio", "Fin", "Fin prueba", "Quién paga", "Mi parte", "Moneda", "Variable", "Pausa hasta", "Permanencia hasta", "Canal", "Compartida con", "Precio anual", "Enlace cancelación", "Sin cobros desde", "Sin cobros hasta", "Logo", "Último uso"];
export const csvCell = (value: string | number) => {
  const s = String(value);
  return /[;",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Serializa con «;» y decimales con coma, como espera Excel en España. */
export function serializeCsv(rows: (string | number)[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
}
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob([serializeCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Cabeceras en el idioma elegido (la importación es por posición y
 * acepta las de los tres idiomas, ver parseImportCsv). */
export const csvHeaders = (): string[] => CSV_HEADERS.map((h) => t(h));
export const centsToCsv = (cents: number) =>
  (cents / 100).toFixed(2).replace(".", getLang() === "en" ? "." : ",");
export function subsToCsv(subs: Sub[]): string {
  return serializeCsv([
    csvHeaders(),
    ...subs.map((s) => [
      s.name, centsToCsv(s.amountCents), s.billingDay,
      s.billingMonth ?? "", s.billingWeekday ?? "", CYCLE_LABEL[s.cycle], categoryLabel(s.category),
      s.paymentMethod, STATUS_LABEL[s.status], s.color, s.notes, s.website,
      s.splitCount, s.reminderDays, s.startDate ?? "", s.endDate ?? "", s.trialEndsOn ?? "", s.payerName,
      s.myShareCents !== null ? centsToCsv(s.myShareCents) : "",
      s.currency, s.variableAmount ? t("Sí") : t("No"), s.pauseUntil ?? "", s.commitmentEnd ?? "",
      CHANNEL_LABEL[s.billingChannel], s.sharedWith,
      s.annualPriceCents !== null ? centsToCsv(s.annualPriceCents) : "",
      s.cancelUrl, s.inactiveFrom ?? "", s.inactiveUntil ?? "",
      // La imagen subida no cabe en un CSV: «custom» se importa como automático.
      s.logoKey ?? "", s.lastUsedOn ?? "",
    ]),
  ]);
}
export function exportSubs(subs: Sub[]) {
  const url = URL.createObjectURL(new Blob([subsToCsv(subs)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = t("suscripciones.csv");
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/**
 * Lee un CSV entero detectando su delimitador («;» en archivos españoles,
 * «,» en internacionales). Antes se partía por ambos a la vez y el importe
 * «12,99» de nuestro propio archivo exportado se rompía al reimportarlo.
 */
export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim()) ?? "";
  let semis = 0, commas = 0, inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ";") semis++;
    else if (!inQuotes && ch === ",") commas++;
  }
  const delimiter = semis >= commas ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  const pushCell = () => { row.push(cur.trim()); cur = ""; };
  const pushRow = () => { pushCell(); if (row.some((c) => c !== "")) rows.push(row); row = []; };
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i] ?? "";
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur.trim() === "") {
      quoted = true;
      cur = "";
    } else if (ch === delimiter) pushCell();
    else if (ch === "\n") pushRow();
    else if (ch !== "\r") cur += ch;
  }
  if (cur !== "" || row.length > 0) pushRow();
  return rows;
}
export function parseImportCsv(text: string): { rows: Payload[]; errors: number } {
  const lines = parseCsvRows(text);
  const cycleMap: Record<string, Cycle> = {
    semanal: "weekly", weekly: "weekly", mensual: "monthly", monthly: "monthly",
    "cada 2 meses": "bimonthly", bimestral: "bimonthly", bimonthly: "bimonthly",
    "cada 4 semanas": "fourweekly", fourweekly: "fourweekly",
    trimestral: "quarterly", quarterly: "quarterly", semestral: "semiannual",
    semiannual: "semiannual", anual: "yearly", yearly: "yearly",
    // Inglés y noruego (lo que exporta la app en esos idiomas)
    "every 2 months": "bimonthly", "every 4 weeks": "fourweekly",
    "hver uke": "weekly", ukentlig: "weekly", "hver måned": "monthly",
    månedlig: "monthly", "hver 2. måned": "bimonthly",
    "hver 4. uke": "fourweekly", kvartalsvis: "quarterly",
    halvårlig: "semiannual", årlig: "yearly",
  };
  const channelMap: Record<string, Channel> = {
    apple: "apple", "apple (app store)": "apple", "google play": "google", google: "google",
    paypal: "paypal", web: "web", "web del servicio": "web", otro: "other", other: "other",
    "service website": "web", "nettstedet til tjenesten": "web", annet: "other",
    website: "web", nettsted: "web",
  };
  const statusMap: Record<string, Status> = {
    activa: "active", activo: "active", active: "active", pausada: "paused",
    pausado: "paused", paused: "paused", cancelada: "cancelled", cancelado: "cancelled", cancelled: "cancelled",
    aktiv: "active", pauset: "paused", kansellert: "cancelled",
  };
  // Categorías exportadas en inglés/noruego vuelven a su nombre guardado.
  const categoryMap: Record<string, string> = {
    streaming: "Streaming", "strømming": "Streaming", music: "Música", musikk: "Música",
    games: "Juegos", spill: "Juegos", cloud: "Nube", sky: "Nube", software: "Software",
    programvare: "Software", health: "Salud", helse: "Salud", home: "Hogar", hjem: "Hogar",
    finance: "Finanzas", "økonomi": "Finanzas", transport: "Transporte",
    education: "Educación", utdanning: "Educación", phone: "Telefonía", telefoni: "Telefonía",
    other: "Otros", annet: "Otros",
  };
  const rows: Payload[] = [];
  let errors = 0;
  for (const c of lines) {
    const name = c[0] ?? "";
    if (!name || /^(nombre|name|navn)$/i.test(name)) continue;
    const amountCents = parseAmount(c[1] ?? "");
    const billingDay = Number(c[2]);
    if (Number.isNaN(amountCents) || amountCents < 0 || !Number.isInteger(billingDay) || billingDay < 1 || billingDay > 32) {
      errors++;
      continue;
    }
    const cycle = cycleMap[(c[5] ?? "mensual").toLowerCase()] ?? "monthly";
    const status = statusMap[(c[8] ?? "activa").toLowerCase()] ?? "active";
    const validDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const month = Number(c[3]);
    const weekday = Number(c[4]);
    const split = Number(c[12]);
    const reminder = Number(c[13]);
    rows.push({
      name: name.slice(0, 60), amountCents, billingDay,
      billingMonth: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
      billingWeekday: Number.isInteger(weekday) && weekday >= 1 && weekday <= 7 ? weekday : null,
      cycle, category: (categoryMap[(c[6] ?? "").toLowerCase()] ?? c[6] ?? "Otros").slice(0, 40) || "Otros", paymentMethod: (c[7] ?? "").slice(0, 60),
      status, active: status === "active",
      color: /^#[0-9a-fA-F]{6}$/.test(c[9] ?? "") ? (c[9] as string) : "#0a84ff",
      notes: (c[10] ?? "").slice(0, 300), website: (c[11] ?? "").slice(0, 300),
      splitCount: Number.isInteger(split) && split >= 1 && split <= 20 ? split : 1,
      reminderDays: Number.isInteger(reminder) && reminder >= 0 && reminder <= 30 ? reminder : 3,
      startDate: validDate(c[14]), endDate: validDate(c[15]), trialEndsOn: validDate(c[16]),
      payerName: (c[17] ?? "").slice(0, 60),
      myShareCents: c[18] && !Number.isNaN(parseAmount(c[18])) && parseAmount(c[18]) <= amountCents ? parseAmount(c[18]) : null,
      currency: (["EUR", "USD", "GBP"].includes((c[19] ?? "EUR").toUpperCase())
        ? (c[19] as string).toUpperCase() : "EUR") as Currency,
      variableAmount: /^(sí|si|yes|ja|true|1)$/i.test(c[20] ?? ""),
      amountMinCents: null, amountMaxCents: null,
      pauseUntil: validDate(c[21]), commitmentEnd: validDate(c[22]),
      billingChannel: channelMap[(c[23] ?? "web").toLowerCase()] ?? "web",
      sharedWith: (c[24] ?? "").slice(0, 200),
      annualPriceCents: c[25] && !Number.isNaN(parseAmount(c[25])) ? parseAmount(c[25]) : null,
      cancelUrl: (c[26] ?? "").slice(0, 300),
      anchorDate: null, priceEffectiveDate: null,
      inactiveFrom: validDate(c[27]), inactiveUntil: validDate(c[28]),
      statusEffectiveDate: null,
      logoKey: /^[a-z0-9-]{1,40}$/.test(c[29] ?? "") && c[29] !== "custom" ? (c[29] as string) : null,
      logoImageBase64: null, logoMimeType: null, logoSourceId: null,
      lastUsedOn: validDate(c[30]),
    });
    if (rows.length >= 100) break;
  }
  return { rows, errors };
}

export type BankCandidate = {
  name: string; amountCents: number; day: number; count: number;
  lastDate: string; cycle: Cycle; alreadyKnown: boolean;
};
export function parseBankStatement(text: string, existing: Sub[]): BankCandidate[] {
  const lines = parseCsvRows(text);
  type Charge = { concept: string; cents: number; date: Date };
  const charges: Charge[] = [];
  const parseBankDate = (v: string): Date | null => {
    const iso = v.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    const eu = v.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (eu) {
      const year = Number(eu[3]) < 100 ? 2000 + Number(eu[3]) : Number(eu[3]);
      return new Date(year, Number(eu[2]) - 1, Number(eu[1]));
    }
    return null;
  };
  for (const cells of lines) {
    let date: Date | null = null;
    let cents: number | null = null;
    let concept = "";
    for (const cell of cells) {
      const d = parseBankDate(cell);
      if (d && !date) { date = d; continue; }
      const amount = parseAmount(cell.replace(/^-/, ""));
      const isNegative = /^-/.test(cell.trim()) || /\d\s*-$/.test(cell.trim());
      if (!Number.isNaN(amount) && /\d/.test(cell) && /[.,]\d{2}\b/.test(cell) && cents === null) {
        // Solo cargos (negativos) si el extracto marca el signo; si no, se revisa luego.
        cents = isNegative ? amount : -amount;
        continue;
      }
      if (cell.length > concept.length && /[a-záéíóúñ]/i.test(cell)) concept = cell;
    }
    if (date && cents !== null && cents > 0 && concept) {
      charges.push({ concept, cents, date });
    }
  }
  const normalize = (t: string) => t.toLowerCase()
    .replace(/\d{4,}/g, " ").replace(/[^a-záéíóúñ ]/g, " ")
    .replace(/\b(recibo|pago|compra|tarjeta|cargo|adeudo|domiciliacion|domiciliación)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  const groups = new Map<string, Charge[]>();
  for (const charge of charges) {
    const key = normalize(charge.concept);
    if (key.length < 3) continue;
    groups.set(key, [...(groups.get(key) ?? []), charge]);
  }
  const candidates: BankCandidate[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());
    const amounts = sorted.map((c) => c.cents).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)] ?? 0;
    if (median <= 0) continue;
    // Importes parecidos (tolerancia 15%) = probable suscripción.
    const similar = sorted.filter((c) => Math.abs(c.cents - median) <= Math.max(100, median * 0.15));
    if (similar.length < 2) continue;
    const gaps: number[] = [];
    for (let i = 1; i < similar.length; i++) {
      const prev = similar[i - 1]; const cur = similar[i];
      if (prev && cur) gaps.push(diffDays(cur.date, prev.date));
    }
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 30;
    if (avgGap < 6 || avgGap > 400) continue;
    const cycle: Cycle = avgGap <= 10 ? "weekly" : avgGap <= 45 ? "monthly"
      : avgGap <= 75 ? "bimonthly" : avgGap <= 120 ? "quarterly"
      : avgGap <= 220 ? "semiannual" : "yearly";
    const last = similar[similar.length - 1];
    if (!last) continue;
    const pretty = key.replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 60);
    candidates.push({
      name: pretty,
      amountCents: median,
      day: last.date.getDate(),
      count: similar.length,
      lastDate: dateKey(last.date),
      cycle,
      alreadyKnown: existing.some((sub) => normalize(sub.name) === key
        || key.includes(normalize(sub.name)) || normalize(sub.name).includes(key)),
    });
  }
  return candidates.sort((a, b) => Number(a.alreadyKnown) - Number(b.alreadyKnown) || b.count - a.count);
}
