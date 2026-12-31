import { useEffect, useState } from "react";
import { convertCents } from "../engine";
import { sumOccurrences } from "../engine";
import type { Sub, Settings, Currency, PriceChange, AlertItem } from "../types";
import { COLORS, CATEGORY_COLORS, CYCLE_SHORT } from "../catalog";
import { FIELDS, annualDeltaVsStart, currentAmount, fmtFor, getRates, isPayerMe, originalAmount, startOfDay, daysInMonth, diffDays, parseDateKey, personalAmount, monthlyEquivalent, occurrencesBetween, relativeDay, shortDate, monthName, parseAmount, amountInput, decimalInput } from "../lib";
import { downloadAllIcs } from "../alerts";
import { api } from "../api";
import { useQueryClient } from "@tanstack/react-query";
import { ShareSummary } from "./ShareSummary";
import { SubIcon, SectionTitle } from "../ui";
import { getLocale, t, categoryLabel } from "../i18n";

export function Breakdown({ title, rows, fmt }: {
  title: string;
  rows: { label: string; cents: number; color: string; count: number }[];
  fmt: (n: number) => string;
}) {
  const total = rows.reduce((s, r) => s + r.cents, 0);
  return (
    <section aria-label={title} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
      <h3 className="font-extrabold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{t("Sin datos todavía.")}</p>
      ) : (
        <ul className="mt-4 space-y-3.5">
          {rows.map((row, idx) => {
            const pct = total > 0 ? Math.round((row.cents / total) * 100) : 0;
            return (
              <li key={row.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: row.color }} />
                    <span className="truncate">{categoryLabel(row.label)}</span>
                    <span className="shrink-0 text-xs font-medium text-[var(--dim)]">{row.count} {row.count === 1 ? t("servicio") : t("servicios")}</span>
                  </span>
                  <span className="shrink-0"><strong>{fmt(Math.round(row.cents))}</strong> <span className="text-[var(--dim)]">· {pct}%</span></span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  <div className="h-full rounded-full transition-all duration-700 ease-out"
                    style={{ width: `${Math.max(3, pct)}%`, background: row.color, transitionDelay: `${idx * 70}ms` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function AnalysisSection({ subs, active, inactive, alerts, today, settings, currency, fmt, priceChanges, onOpen, onAdd, onSaveSettings, savingSettings, onFlash, onMarkUsed }: {
  subs: Sub[]; active: Sub[]; inactive: Sub[]; alerts: AlertItem[]; today: Date;
  settings: Settings; currency: Currency; fmt: (n: number) => string;
  priceChanges: PriceChange[];
  onOpen: (sub: Sub) => void; onAdd: () => void;
  onSaveSettings: (s: Settings) => void; savingSettings: boolean;
  onFlash: (msg: string) => void; onMarkUsed: (sub: Sub) => void;
}) {
  const [selectedMonth, setSelectedMonth] = useState(0);
  const [budgetInput, setBudgetInput] = useState(
    settings.budgetCents !== null ? amountInput(settings.budgetCents) : "",
  );
  const [budgetError, setBudgetError] = useState("");
  const [pendingCurrency, setPendingCurrency] = useState<Currency | null>(null);
  const [paydayInput, setPaydayInput] = useState(settings.paydayDay ? String(settings.paydayDay) : "");
  const [emailInput, setEmailInput] = useState(settings.email);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const queryClient = useQueryClient();
  const [usdRateInput, setUsdRateInput] = useState(decimalInput(settings.usdRateMilli / 1000, 3));
  const [gbpRateInput, setGbpRateInput] = useState(decimalInput(settings.gbpRateMilli / 1000, 3));
  useEffect(() => { setPaydayInput(settings.paydayDay ? String(settings.paydayDay) : ""); }, [settings.paydayDay]);
  useEffect(() => { setEmailInput(settings.email); }, [settings.email]);
  useEffect(() => {
    setBudgetInput(settings.budgetCents !== null ? amountInput(settings.budgetCents) : "");
  }, [settings.budgetCents]);

  const monthlyEq = active.reduce((s, x) => s + monthlyEquivalent(x), 0);
  const pausedSaving = inactive.reduce((s, x) => s + monthlyEquivalent(x), 0);
  const forecast = Array.from({ length: 12 }, (_, i) => {
    const base = new Date(today.getFullYear(), today.getMonth() + i, 1);
    const end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
    const occ = occurrencesBetween(subs, base, end);
    return {
      y: base.getFullYear(), m: base.getMonth(),
      label: base.toLocaleDateString(getLocale(), { month: "short" }).replace(".", ""),
      cents: sumOccurrences(occ),
      count: occ.filter((o) => o.recordStatus !== "skipped" && o.recordStatus !== "failed").length,
    };
  });
  const forecastTotal = forecast.reduce((s, x) => s + x.cents, 0);
  const maxForecast = Math.max(1, ...forecast.map((x) => x.cents));
  const selected = forecast[selectedMonth] ?? forecast[0];

  const byCategory = (() => {
    const map = new Map<string, { cents: number; count: number }>();
    for (const sub of active) {
      const cur = map.get(sub.category) ?? { cents: 0, count: 0 };
      map.set(sub.category, { cents: cur.cents + monthlyEquivalent(sub), count: cur.count + 1 });
    }
    return [...map.entries()]
      .map(([label, v]) => ({ label, cents: v.cents, count: v.count, color: CATEGORY_COLORS[label] ?? "#8e8e9a" }))
      .sort((a, b) => b.cents - a.cents);
  })();
  const byPayment = (() => {
    const map = new Map<string, { cents: number; count: number }>();
    for (const sub of active) {
      const label = sub.paymentMethod.trim() || t("Sin método indicado");
      const cur = map.get(label) ?? { cents: 0, count: 0 };
      map.set(label, { cents: cur.cents + monthlyEquivalent(sub), count: cur.count + 1 });
    }
    return [...map.entries()]
      .map(([label, v], i) => ({ label, cents: v.cents, count: v.count, color: COLORS[i % COLORS.length] ?? "#0a84ff" }))
      .sort((a, b) => b.cents - a.cents);
  })();
  const top = [...active].sort((a, b) => monthlyEquivalent(b) - monthlyEquivalent(a)).slice(0, 5);
  const bigRenewals = occurrencesBetween(active, today, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 90))
    .filter((o) => o.amountCents >= 5000);
  const shared = active.filter((s) => s.splitCount > 1);
  const budget = settings.budgetCents;
  const budgetPct = budget && budget > 0 ? Math.round((monthlyEq / budget) * 100) : null;

  // Hasta la próxima nómina
  const nextPayday = (() => {
    if (!settings.paydayDay) return null;
    const dimNow = daysInMonth(today.getFullYear(), today.getMonth());
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), Math.min(settings.paydayDay, dimNow));
    if (thisMonth > startOfDay(today)) return thisMonth;
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return new Date(next.getFullYear(), next.getMonth(), Math.min(settings.paydayDay, daysInMonth(next.getFullYear(), next.getMonth())));
  })();
  const untilPayday = nextPayday
    ? occurrencesBetween(subs, today, new Date(nextPayday.getFullYear(), nextPayday.getMonth(), nextPayday.getDate() - 1))
    : [];
  const untilPaydayTotal = sumOccurrences(untilPayday);

  // Hogar compartido: quién debe a quién este mes (media mensual)
  const household = (() => {
    const owesMe = new Map<string, number>();
    const iOwe = new Map<string, number>();
    for (const sub of active) {
      if (sub.splitCount <= 1) continue;
      const totalMonthly = monthlyEquivalent({ ...sub, myShareCents: null, splitCount: 1 });
      const myMonthly = monthlyEquivalent(sub);
      const payer = sub.payerName.trim();
      const others = sub.sharedWith.split(",").map((x) => x.trim()).filter(Boolean);
      const isMe = isPayerMe(payer);
      if (isMe) {
        const rest = totalMonthly - myMonthly;
        const names = others.length > 0 ? others : [t("Los demás")];
        for (const name of names) owesMe.set(name, (owesMe.get(name) ?? 0) + rest / names.length);
      } else {
        iOwe.set(payer, (iOwe.get(payer) ?? 0) + myMonthly);
      }
    }
    return { owesMe: [...owesMe.entries()], iOwe: [...iOwe.entries()] };
  })();

  // Revisión «¿merece la pena?»: sin uso, duplicadas/parecidas y las más caras.
  const reviewCandidates = (() => {
    const out: { sub: Sub; reasons: string[]; savingMonthly: number; lastUsedDays: number | null }[] = [];
    const byCat = new Map<string, Sub[]>();
    for (const sub of active) byCat.set(sub.category, [...(byCat.get(sub.category) ?? []), sub]);
    const annualRank = [...active].sort((a, b) => monthlyEquivalent(b) - monthlyEquivalent(a));
    for (const sub of active) {
      const reasons: string[] = [];
      let strong = false;
      let urgent = false;
      const lastUsed = parseDateKey(sub.lastUsedOn);
      const lastUsedDays = lastUsed ? diffDays(today, lastUsed) : null;
      if (lastUsedDays === null) {
        strong = true;
        reasons.push(t("nunca has marcado que la uses"));
      } else if (lastUsedDays >= 90) {
        strong = true;
        reasons.push(t("sin marcar uso desde hace {0} meses", Math.floor(lastUsedDays / 30)));
      } else if (lastUsedDays >= 45) {
        strong = true;
        reasons.push(t("sin marcar uso desde hace {0} días", lastUsedDays));
      }
      const sameCat = (byCat.get(sub.category) ?? []).filter((x) => x.id !== sub.id);
      if (sameCat.length >= 1 && ["Streaming", "Música", "Juegos", "Software", "Nube", "Salud"].includes(sub.category)) {
        reasons.push(t("parecida a {0} ({1})", sameCat.slice(0, 2).map((x) => x.name).join(t(" y ")), categoryLabel(sub.category)));
      }
      if (annualRank.indexOf(sub) < 3 && monthlyEquivalent(sub) >= 1000) {
        reasons.push(t("de las más caras al año"));
      }
      const trial = parseDateKey(sub.trialEndsOn);
      if (trial && trial >= startOfDay(today)) { strong = true; urgent = true; reasons.push(t("aún estás en prueba gratuita")); }
      const rise = priceChanges.find((x) => x.subscriptionId === sub.id
        && x.newCents > x.oldCents && (parseDateKey(x.effectiveDate) ?? today) >= startOfDay(today));
      if (rise) { strong = true; urgent = true; reasons.push(t("va a subir de precio")); }
      // Solo es candidata si hay una señal de verdad, no solo por ser
      // cara ni por parecerse a otra (strong/urgent se marcan arriba,
      // sin mirar el texto ya traducido).
      const usedRecently = lastUsedDays !== null && lastUsedDays <= 7;
      if ((strong || reasons.length >= 2) && (!usedRecently || urgent)) {
        out.push({ sub, reasons, savingMonthly: monthlyEquivalent(sub), lastUsedDays });
      }
    }
    return out.sort((a, b) =>
      (b.lastUsedDays ?? 9999) - (a.lastUsedDays ?? 9999) || b.savingMonthly - a.savingMonthly,
    ).slice(0, 8);
  })();
  const reviewPotentialYearly = reviewCandidates.reduce((s, x) => s + x.savingMonthly * 12, 0);
  const neverUsed = active.filter((s) => !s.lastUsedOn).length;

  // Comparador mensual contra anual
  const annualCompare = active
    .filter((sub) => sub.cycle === "monthly" && sub.annualPriceCents !== null && sub.annualPriceCents > 0)
    .map((sub) => {
      const yearlyMonthly = personalAmount(sub) * 12;
      const annualShare = Math.round(convertCents(sub.annualPriceCents ?? 0, sub.currency, getRates()) / Math.max(1, sub.splitCount));
      return { sub, yearlyMonthly, annualShare, saving: yearlyMonthly - annualShare };
    })
    .sort((a, b) => b.saving - a.saving);

  // Lo que han subido (o bajado) los precios desde que empezaste cada una.
  const priceRises = active
    .map((sub) => ({
      sub,
      deltaYear: annualDeltaVsStart(sub),
      original: originalAmount(sub),
      changes: priceChanges.filter((x) => x.subscriptionId === sub.id).length,
    }))
    .filter((x) => x.changes > 0 && x.deltaYear !== 0)
    .sort((a, b) => b.deltaYear - a.deltaYear);
  const priceRisesTotalYear = priceRises.reduce((s, x) => s + x.deltaYear, 0);

  const saveBudget = () => {
    if (!budgetInput.trim()) {
      setBudgetError("");
      onSaveSettings({ ...settings, budgetCents: null });
      return;
    }
    const cents = parseAmount(budgetInput);
    if (Number.isNaN(cents) || cents <= 0) {
      setBudgetError(t("Pon un presupuesto mayor que 0, por ejemplo 60."));
      return;
    }
    setBudgetError("");
    onSaveSettings({ ...settings, budgetCents: cents });
  };

  if (subs.length === 0) {
    return (
      <div key="analysis-empty" className="anim-tab">
        <h1 className="px-1 pt-2 text-3xl font-extrabold tracking-tight">{t("Análisis")}</h1>
        <section className="mt-5 rounded-[28px] bg-[var(--surface)] p-6 text-center shadow-sm">
          <h2 className="text-xl font-extrabold">{t("Todavía no hay nada que analizar")}</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--dim)]">{t("Añade tu primera suscripción y aquí verás la previsión de 12 meses, el gasto por categoría y tu presupuesto.")}</p>
          <button type="button" onClick={onAdd} className="spring mt-5 rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-white">{t("Añadir suscripción")}</button>
        </section>
      </div>
    );
  }

  return (
    <div key="analysis" className="anim-tab space-y-4">
      <header className="px-1 pt-2">
        <h1 className="text-3xl font-extrabold tracking-tight">{t("Análisis")}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{t("Tu gasto real, la previsión y dónde puedes ahorrar.")}</p>
      </header>

      {alerts.length > 0 && (
        <section aria-label={t("Por qué hay un aviso en Análisis")} className="rounded-[28px] bg-[#ff375f]/12 p-5 shadow-sm">
          <h2 className="font-extrabold text-[#d61c4e]">
            {alerts.length === 1 ? t("Tienes 1 aviso") : t("Tienes {0} avisos", alerts.length)}
          </h2>
          <p className="mt-1 text-sm leading-relaxed">
            {t("El distintivo rojo «")}{alerts.length} {alerts.length === 1 ? t("aviso") : t("avisos")}{t("» de la barra inferior cuenta esto")}{alerts.length === 1 ? "" : "s"}:
          </p>
          <ul className="mt-2 space-y-1.5">
            {alerts.map((alert) => (
              <li key={alert.id}>
                <button type="button" onClick={() => onOpen(alert.sub)}
                  className="spring w-full rounded-2xl bg-[var(--surface)] px-4 py-2.5 text-left text-sm font-semibold"
                  aria-label={t("Ver ficha de {0}: {1}", alert.sub.name, alert.title)}>
                  {alert.title}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--dim)]">
            {t("Toca un aviso para abrir su ficha y decidir. Cuando deje de aplicar (pasa la fecha, marcas el uso o cancelas), el distintivo desaparece solo.")} </p>
        </section>
      )}

      <section aria-label={t("Indicadores")} className="grid grid-cols-2 gap-3">
        {[
          { label: t("Media mensual"), value: fmt(Math.round(monthlyEq)), detail: `${active.length} activas`, color: "#0a84ff" },
          { label: t("Previsión 12 meses"), value: fmt(forecastTotal), detail: t("12 meses completos desde este mes"), color: "#bf5af2" },
          { label: t("Coste anual estimado"), value: fmt(Math.round(monthlyEq * 12)), detail: "media mensual × 12", color: "#ff9f0a" },
          { label: t("Ahorro pausadas"), value: `${fmt(Math.round(pausedSaving))}/mes`, detail: t("{0} sin cobrar", inactive.length), color: "#30d158" },
        ].map((kpi, idx) => (
          <article key={kpi.label} className="anim-rise card-lift rounded-[26px] bg-[var(--surface)] p-4 shadow-sm" style={{ animationDelay: `${idx * 70}ms` }}>
            <span aria-hidden className="block h-1.5 w-9 rounded-full" style={{ background: kpi.color }} />
            <span className="mt-3 block truncate text-2xl font-extrabold tracking-tight">{kpi.value}</span>
            <span className="block text-sm font-semibold">{kpi.label}</span>
            <span className="block text-xs text-[var(--dim)]">{kpi.detail}</span>
          </article>
        ))}
      </section>

      <section aria-label={t("Qué significa cada cifra")} className="rounded-[28px] bg-[var(--surface)] p-5 text-sm leading-relaxed shadow-sm">
        <h2 className="font-extrabold">{t("¿Cuál es la cifra de verdad?")}</h2>
        <ul className="mt-2 space-y-1.5 text-[var(--dim)]">
          <li><strong className="text-[var(--text)]">{t("Previsión 12 meses")}</strong>  {t("suma 12 meses naturales completos empezando por este mes entero (incluido lo ya cobrado): es el dinero real que saldrá si no cambias nada.")}</li>
          <li><strong className="text-[var(--text)]">{t("Media mensual")}</strong>  {t("reparte cobros anuales y trimestrales entre los meses: sirve para comparar y para el presupuesto, no es lo que pagas cada mes.")}</li>
          <li><strong className="text-[var(--text)]">{t("Coste anual estimado")}</strong>  {t("es la media mensual × 12, una estimación.")}</li>
          <li>{t("En Inicio, la cifra grande es lo que")} <strong className="text-[var(--text)]">{t("queda por cobrar")}</strong>  {t("este mes.")}</li>
        </ul>
      </section>

      {alerts.length > 0 && (
        <section aria-label={t("Avisos")} className="rounded-[28px] bg-[#101018] p-5 text-white shadow-xl">
          <h2 className="text-lg font-extrabold">{t("Avisos (")}{alerts.length})</h2>
          <p className="mt-1 text-xs text-white/50">{t("Solo se ven al abrir la app. Para un aviso en el móvil, abre la ficha y añade el recordatorio a tu calendario.")}</p>
          <ul className="mt-3 space-y-1">
            {alerts.map((alert) => (
              <li key={alert.id}>
                <button type="button" onClick={() => onOpen(alert.sub)} className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-white/8"
                  aria-label={t("Ver ficha de {0}: {1}", alert.sub.name, alert.title)}>
                  <SubIcon sub={alert.sub} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-snug">{alert.title}</span>
                    <span className="block text-xs leading-snug text-white/55">{alert.detail}</span>
                  </span>
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${alert.tone === "red" ? "bg-[#ff375f]" : alert.tone === "amber" ? "bg-[#ff9f0a]" : alert.tone === "green" ? "bg-[#30d158]" : "bg-[#64d2ff]"}`} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label={t("Previsión de los próximos 12 meses")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-extrabold">{t("Previsión 12 meses")}</h2>
          <span className="text-sm font-bold text-[var(--accent)]">{fmt(forecastTotal)}</span>
        </div>
        {selected && (
          <p className="mt-1 text-sm text-[var(--dim)]" role="status">
            <strong className="text-[var(--text)]">{monthName(selected.y, selected.m)}</strong>: {fmt(selected.cents)}  {t("en")} {selected.count} {selected.count === 1 ? t("cobro") : t("cobros")}
            {selectedMonth === 0 ? t(" (mes completo, incluido lo ya cobrado)") : ""}
          </p>
        )}
        <div className="mt-5 flex h-40 items-end gap-1.5 sm:gap-2.5" role="group" aria-label={t("Gráfica mensual de previsión")}>
          {forecast.map((month, idx) => (
            <button key={`${month.y}-${month.m}`} type="button" onClick={() => setSelectedMonth(idx)}
              aria-label={t("{0}: {1}, {2} cobros", monthName(month.y, month.m), fmt(month.cents), month.count)}
              aria-pressed={selectedMonth === idx}
              className="spring flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
              <span className={`text-[10px] font-bold ${selectedMonth === idx ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
                {month.cents > 0 ? fmt(month.cents).replace(/\s/g, "") : ""}
              </span>
              <span aria-hidden className={`anim-bar w-full max-w-9 rounded-t-xl ${selectedMonth === idx ? "bg-gradient-to-t from-[#0a84ff] to-[#64d2ff]" : "bg-[var(--surface-2)]"}`}
                style={{ height: `${Math.max(4, (month.cents / maxForecast) * 72)}%`, animationDelay: `${idx * 45}ms` }} />
              <span className={`text-[11px] font-semibold capitalize ${selectedMonth === idx ? "text-[var(--text)]" : "text-[var(--dim)]"}`}>{month.label}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-[var(--dim)]">{t("Toca una barra para ver el detalle del mes")}</p>
      </section>

      <section aria-label={t("Presupuesto mensual")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-extrabold">{t("Presupuesto mensual")}</h2>
          {budgetPct !== null && (
            <span className={`rounded-full px-2.5 py-1 text-xs font-black ${budgetPct >= 100 ? "bg-[#ff375f]/14 text-[#ff375f]" : budgetPct >= 80 ? "bg-[#ff9f0a]/16 text-[#b25e00]" : "bg-[#30d158]/14 text-[#137a37]"}`}>
              {budgetPct}{t("% usado")} </span>
          )}
        </div>
        {budget !== null && budget > 0 ? (
          <>
            <p className="mt-2 text-sm text-[var(--dim)]">
              {t("Media de")} <strong className="text-[var(--text)]">{fmt(Math.round(monthlyEq))}</strong>  {t("sobre")} <strong className="text-[var(--text)]">{fmt(budget)}</strong>
              {monthlyEq <= budget
                ? <>  {t("· te quedan")} <strong className="text-[#137a37]">{fmt(Math.round(budget - monthlyEq))}</strong>  {t("de margen")}</>
                : <>  {t("· te pasas")} <strong className="text-[#ff375f]">{fmt(Math.round(monthlyEq - budget))}</strong></>}
            </p>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuenow={Math.min(100, budgetPct ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={t("Presupuesto mensual usado")}>
              <div className={`h-full rounded-full transition-all duration-700 ${(budgetPct ?? 0) >= 100 ? "bg-[#ff375f]" : (budgetPct ?? 0) >= 80 ? "bg-[#ff9f0a]" : "bg-gradient-to-r from-[#30d158] to-[#64d2ff]"}`}
                style={{ width: `${Math.min(100, budgetPct ?? 0)}%` }} />
            </div>
          </>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">{t("Fija un límite y la app te avisará visualmente cuando tu media mensual se acerque o lo supere.")}</p>
        )}
        <div className="mt-4 flex gap-2">
          <div className="flex-1">
            <label htmlFor="budget" className="sr-only">{t("Presupuesto mensual")}</label>
            <input id="budget" inputMode="decimal" value={budgetInput} onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="60" className="w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
          </div>
          <button type="button" onClick={saveBudget} disabled={savingSettings}
            className="spring rounded-2xl bg-[var(--accent)] px-5 font-bold text-white disabled:opacity-50">
            {savingSettings ? t("Guardando…") : budgetInput.trim() ? t("Guardar") : t("Quitar")}
          </button>
        </div>
        {budgetError && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff375f]">{budgetError}</p>}
        <div className="mt-5">
          <span className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">{t("Moneda")}</span>
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="group" aria-label={t("Moneda")}>
            {(["EUR", "USD", "GBP"] as Currency[]).map((c) => (
              <button key={c} type="button" aria-pressed={currency === c}
                onClick={() => { if (c !== currency) setPendingCurrency(c); }}
                className={`spring rounded-xl py-2.5 font-bold ${currency === c ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>
                {c === "EUR" ? "€ EUR" : c === "USD" ? "$ USD" : "£ GBP"}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            {t("Es tu")} <strong>{t("moneda principal")}</strong>{t(": cada suscripción puede estar en otra moneda y los totales se convierten con los tipos de cambio de abajo.")} </p>
          {pendingCurrency && (
            <div className="anim-rise mt-3 rounded-2xl bg-[#ff9f0a]/14 p-4" role="alert">
              <p className="text-sm font-semibold">
                {t("¿Cambiar tu moneda principal a")} {pendingCurrency}{t("? Los importes guardados no cambian; los totales se convertirán con los tipos de cambio.")} </p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white"
                  onClick={() => { onSaveSettings({ ...settings, currency: pendingCurrency }); setPendingCurrency(null); }}>
                  {t("Sí, cambiar moneda principal")} </button>
                <button type="button" className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold" onClick={() => setPendingCurrency(null)}>
                  {t("Mejor no")} </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Breakdown title={t("Gasto por categoría / mes")} rows={byCategory} fmt={fmt} />
        <Breakdown title={t("Gasto por método de pago / mes")} rows={byPayment} fmt={fmt} />
      </div>

      <section aria-label={t("Servicios más caros")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">{t("Los que más pesan cada mes")}</h2>
        <ul className="mt-3 space-y-1">
          {top.map((sub, idx) => (
            <li key={sub.id}>
              <button type="button" onClick={() => onOpen(sub)} className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[var(--surface-2)]"
                aria-label={t("Ver ficha de {0}, {1} al mes", sub.name, fmt(Math.round(monthlyEquivalent(sub))))}>
                <span className="w-5 text-center text-sm font-black text-[var(--dim)]">{idx + 1}</span>
                <SubIcon sub={sub} size={36} delay={idx * 60} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{sub.name}</span>
                  <span className="block text-xs text-[var(--dim)]">{categoryLabel(sub.category)} · {fmt(personalAmount(sub))} {CYCLE_SHORT[sub.cycle]}</span>
                </span>
                <span className="text-right">
                  <span className="block font-bold">{fmt(Math.round(monthlyEquivalent(sub)))}{t("/mes")}</span>
                  <span className="block text-[11px] text-[var(--dim)]">{monthlyEq > 0 ? t("{0}% del total", Math.round((monthlyEquivalent(sub) / monthlyEq) * 100)) : ""}</span>
                </span>
              </button>
            </li>
          ))}
          {top.length === 0 && <li className="py-3 text-sm text-[var(--dim)]">{t("No hay suscripciones activas.")}</li>}
        </ul>
      </section>


      <section aria-label={t("Hasta tu próxima nómina")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">{t("Hasta tu próxima nómina")}</h2>
        {nextPayday ? (
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            {t("Cobras el")} <strong className="text-[var(--text)]">{shortDate(nextPayday)}</strong> ({relativeDay(nextPayday, today)}{t("). Antes de ese día se cobrarán")} <strong className="text-[var(--text)]">{fmt(untilPaydayTotal)}</strong>  {t("en")} {untilPayday.length} {untilPayday.length === 1 ? t("cobro") : t("cobros")}
            {untilPayday.length > 0 ? <>: {untilPayday.slice(0, 5).map((o) => `${o.sub.name} ${fmt(o.amountCents)}`).join(" · ")}{untilPayday.length > 5 ? "…" : ""}</> : ""}.
            {budget !== null && budget > 0 && (
              untilPaydayTotal <= budget
                ? <>  {t("Vas dentro de tu presupuesto de")} {fmt(budget)}.</>
                : <>  {t("Ojo: supera tu presupuesto de")} {fmt(budget)}.</>
            )}
          </p>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">{t("Pon el día que cobras y verás cuánto se te va en suscripciones antes de la próxima nómina.")}</p>
        )}
        <div className="mt-4 flex gap-2">
          <div className="flex-1">
            <label htmlFor="payday" className="sr-only">{t("Día de nómina (1 a 31)")}</label>
            <input id="payday" type="number" inputMode="numeric" min={1} max={31} value={paydayInput}
              onChange={(e) => setPaydayInput(e.target.value)} placeholder={t("Día de nómina, ej.: 28")}
              className="w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
          </div>
          <button type="button" disabled={savingSettings}
            onClick={() => {
              const day = Number.parseInt(paydayInput, 10);
              onSaveSettings({ ...settings, paydayDay: Number.isInteger(day) && day >= 1 && day <= 31 ? day : null });
            }}
            className="spring rounded-2xl bg-[var(--accent)] px-5 font-bold text-white disabled:opacity-50">
            {t("Guardar")} </button>
        </div>
      </section>

      <ShareSummary active={active} balance={household} today={today} fmt={fmt} onFlash={onFlash} />

      {priceRises.length > 0 && (
        <section aria-label={t("Lo que han subido tus precios")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
          <h2 className="font-extrabold">{t("Lo que han subido tus precios")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {t("Comparado con el precio con el que empezaste cada una, hoy pagas")}{" "}
            <strong className={priceRisesTotalYear > 0 ? "text-[#d61c4e]" : "text-[#137a37]"}>
              {fmt(Math.abs(priceRisesTotalYear))} {priceRisesTotalYear > 0 ? t("más") : t("menos")}  {t("al año")} </strong>{" "}
            {t("entre todas (solo tu parte).")} </p>
          <ul className="mt-3 space-y-1">
            {priceRises.map(({ sub, deltaYear, original }) => (
              <li key={sub.id}>
                <button type="button" onClick={() => onOpen(sub)}
                  className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[var(--surface-2)]"
                  aria-label={t("Ver ficha de {0}: te cuesta {1} {2} al año que cuando empezaste", sub.name, fmt(Math.abs(deltaYear)), deltaYear > 0 ? t("más") : t("menos"))}>
                  <SubIcon sub={sub} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{sub.name}</span>
                    <span className="block text-xs text-[var(--dim)]">
                      {t("Empezaste en")} {fmtFor(sub.currency)(original)} {CYCLE_SHORT[sub.cycle]}  {t("y ahora son")} {fmtFor(sub.currency)(currentAmount(sub))}
                    </span>
                  </span>
                  <span className={`shrink-0 font-extrabold ${deltaYear > 0 ? "text-[#d61c4e]" : "text-[#137a37]"}`}>
                    {deltaYear > 0 ? "+" : "−"}{fmt(Math.abs(deltaYear))}{t("/año")} </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label={t("Revisión merece la pena")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="text-lg font-extrabold">{t("Revisión mensual: ¿merece la pena?")}</h2>
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          {t("Marca «lo he usado» cuando uses un servicio y aquí saldrán las candidatas a cancelar: las que llevas meses sin usar, las duplicadas o parecidas y las más caras al año.")} </p>
        <div className="mt-4 grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl bg-[#30d158]/12 px-3 py-3">
            <span className="block text-xl font-extrabold text-[#137a37]">{fmt(Math.round(pausedSaving * 12))}{t("/año")}</span>
            <span className="block text-xs font-semibold text-[var(--dim)]">
              {t("ya ahorrado con")} {inactive.length}  {t("pausadas/canceladas (")}{fmt(Math.round(pausedSaving))}{t("/mes)")} </span>
          </div>
          <div className="rounded-2xl bg-[#ff9f0a]/13 px-3 py-3">
            <span className="block text-xl font-extrabold text-[#b25e00]">{fmt(Math.round(reviewPotentialYearly))}{t("/año")}</span>
            <span className="block text-xs font-semibold text-[var(--dim)]">
              {t("ahorrarías cancelando las")} {reviewCandidates.length}  {t("candidatas de abajo")} </span>
          </div>
        </div>
        {neverUsed > 0 && active.length > 0 && (
          <p className="mt-3 rounded-2xl bg-[var(--surface-2)] px-4 py-2.5 text-sm font-semibold">
            {neverUsed}  {t("de")} {active.length}  {t("activas aún no tienen uso marcado. Toca «Lo he usado hoy» en las que sí uses y la revisión será de verdad.")} </p>
        )}
        {reviewCandidates.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">{t("Nada huele raro: todo se usa, sin duplicadas claras ni subidas a la vista. Buen trabajo.")}</p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {reviewCandidates.map(({ sub, reasons, savingMonthly, lastUsedDays }) => (
              <li key={sub.id} className="rounded-[22px] bg-[var(--surface-2)]/60 p-3.5">
                <div className="flex items-center gap-3">
                  <SubIcon sub={sub} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{sub.name}</span>
                    <span className="block text-xs leading-snug text-[var(--dim)]">
                      {reasons.join(" · ")}
                      {lastUsedDays !== null && lastUsedDays < 45 ? t(" · último uso hace {0} días", lastUsedDays) : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-extrabold text-[#137a37]">−{fmt(Math.round(savingMonthly * 12))}{t("/año")}</span>
                    <span className="block text-[11px] text-[var(--dim)]">{t("si la cancelas (")}{fmt(Math.round(savingMonthly))}{t("/mes)")}</span>
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => onMarkUsed(sub)}
                    disabled={lastUsedDays === 0}
                    className="spring rounded-xl bg-[#30d158]/18 py-2.5 text-sm font-bold text-[#137a37] disabled:opacity-50"
                    aria-label={t("Marcar que hoy has usado {0}", sub.name)}>
                    {lastUsedDays === 0 ? t("Usada hoy ✓") : t("Lo he usado hoy")}
                  </button>
                  <button type="button" onClick={() => onOpen(sub)}
                    className="spring rounded-xl bg-[var(--surface)] py-2.5 text-sm font-bold"
                    aria-label={t("Abrir la ficha de {0} para decidir", sub.name)}>
                    {t("Ver ficha y decidir")} </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {active.length > 0 && (
          <>
            <h3 className="mt-5 font-extrabold">{t("Uso registrado")}</h3>
            <ul className="mt-2 space-y-1">
              {[...active]
                .sort((a, b) => (a.lastUsedOn ?? "").localeCompare(b.lastUsedOn ?? ""))
                .map((sub) => {
                  const last = parseDateKey(sub.lastUsedOn);
                  const days = last ? diffDays(today, last) : null;
                  return (
                    <li key={sub.id} className="flex items-center gap-3 rounded-2xl px-2 py-1.5">
                      <SubIcon sub={sub} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{sub.name}</span>
                        <span className="block text-xs text-[var(--dim)]">
                          {days === null ? t("Sin uso marcado nunca")
                            : days === 0 ? t("Usada hoy")
                            : days === 1 ? t("Último uso ayer")
                            : t("Último uso hace {0} días ({1})", days, shortDate(last as Date))}
                          {" · "}{fmt(Math.round(monthlyEquivalent(sub) * 12))}{t("/año")} </span>
                      </span>
                      <button type="button" onClick={() => onMarkUsed(sub)} disabled={days === 0}
                        className="spring shrink-0 rounded-full bg-[#30d158]/16 px-3 py-1.5 text-xs font-bold text-[#137a37] disabled:opacity-50"
                        aria-label={t("Marcar uso de hoy de {0} en uso registrado", sub.name)}>
                        {days === 0 ? t("Hoy ✓") : t("Lo he usado")}
                      </button>
                    </li>
                  );
                })}
            </ul>
          </>
        )}
      </section>

      {annualCompare.length > 0 && (
        <section aria-label={t("Comparador mensual contra anual")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
          <h2 className="font-extrabold">{t("¿Mensual o anual?")}</h2>
          <ul className="mt-2 space-y-2 text-sm text-[var(--dim)]">
            {annualCompare.map(({ sub, yearlyMonthly, annualShare, saving }) => (
              <li key={sub.id}>
                <strong className="text-[var(--text)]">{sub.name}</strong>{t(": pagando cada mes son")} {fmt(yearlyMonthly)}{t("/año; el plan anual cuesta")} {fmt(annualShare)}{t("/año.")}{" "}
                {saving > 0
                  ? <strong className="text-[#137a37]">{t("Ahorrarías")} {fmt(saving)}  {t("al año con el anual.")}</strong>
                  : saving < 0
                    ? <strong className="text-[#d61c4e]">{t("El anual te saldría")} {fmt(-saving)}  {t("más caro.")}</strong>
                    : t("Sale igual.")}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--dim)]">{t("Pon el precio del plan anual en «Más opciones» al editar cada servicio mensual.")}</p>
        </section>
      )}

      <section aria-label={t("Avisos fuera de la app")} className="rounded-[28px] bg-[#101018] p-5 text-white shadow-xl">
        <h2 className="font-extrabold">{t("Avisos fuera de la app")}</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/60">
          {t("Los avisos de cobro llegan por correo a los miembros del hogar. Si activas el resumen de los lunes, cada lunes os llega solo un resumen de los cobros de la semana. Y con el botón de abajo puedes añadir recordatorios recurrentes al calendario de tu móvil.")} </p>
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3">
          <div className="min-w-0">
            <p className="font-bold">{t("Resumen automático los lunes")}</p>
            <p className="text-xs leading-relaxed text-white/55">
              {settings.weeklySummary
                ? t("Activado: cada lunes llega el resumen de la semana a los miembros del hogar.")
                : t("Apagado. Actívalo si quieres el resumen de la semana cada lunes.")}
            </p>
          </div>
          <button type="button" role="switch" aria-checked={settings.weeklySummary}
            aria-label={t("Resumen automático los lunes")}
            disabled={savingSettings}
            onClick={() => onSaveSettings({ ...settings, weeklySummary: !settings.weeklySummary })}
            className={`spring relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              settings.weeklySummary ? "bg-[#30d158]" : "bg-white/25"}`}>
            <span aria-hidden
              className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
                settings.weeklySummary ? "left-7" : "left-1"}`} />
          </button>
        </div>
        <div className="mt-4 grid gap-2 min-[480px]:grid-cols-2">
          <button type="button"
            onClick={() => {
              const n = downloadAllIcs(subs, today);
              onFlash(n > 0 ? t("{0} recordatorios recurrentes descargados: ábrelos para añadirlos a tu calendario", n) : t("No hay suscripciones activas que exportar"));
            }}
            className="spring rounded-2xl bg-[#30d158] px-4 py-3 font-bold text-[#0b2e16]"
            aria-label={t("Exportar todos los recordatorios recurrentes al calendario del móvil")}>
            {t("Recordatorios para mi calendario")} </button>
          <a
            href={`mailto:${encodeURIComponent(emailInput.trim())}?subject=${encodeURIComponent(t("Resumen semanal de suscripciones"))}&body=${encodeURIComponent(
              t("Media mensual: {0}\nPrevisión 12 meses: {1}\n\nPróximos cobros:\n{2}", fmt(Math.round(monthlyEq)), fmt(forecastTotal), occurrencesBetween(subs, today, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6)).map((o) => t("- {0}: {1} el {2}", o.sub.name, fmt(o.amountCents), shortDate(o.date))).join("\n") || t("- Ninguno esta semana")),
            )}`}
            className="spring flex items-center justify-center rounded-2xl bg-white/12 px-4 py-3 text-center font-bold"
            aria-label={t("Preparar un resumen manual por correo")}>
            {t("Resumen manual por correo")} </a>
        </div>
        <div className="mt-4 flex gap-2">
          <div className="flex-1">
            <label htmlFor="summary-email" className="sr-only">{t("Tu correo para el resumen semanal")}</label>
            <input id="summary-email" {...FIELDS.updateSettings.email} type="email" inputMode="email" value={emailInput}
              disabled={settings.isOwner === false}
              onChange={(e) => setEmailInput(e.target.value)} placeholder={t("tu@correo.es")}
              className="w-full rounded-2xl bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-white/40 focus:ring-2 focus:ring-[#64d2ff]" />
          </div>
          <button type="button" disabled={savingSettings || settings.isOwner === false}
            onClick={() => onSaveSettings({ ...settings, email: emailInput.trim() })}
            className="spring rounded-2xl bg-[var(--accent)] px-5 font-bold text-white disabled:opacity-50">
            {t("Guardar")} </button>
        </div>
        <p className="mt-2 text-xs text-white/45">
          {settings.isOwner === false
            ? t("El correo extra de avisos solo lo puede cambiar la persona que creó el hogar. Los avisos de cobro llegan a los miembros del hogar.")
            : settings.email
              ? t("Correo extra: {0}. Solo recibe el resumen de los lunes si está confirmado; los avisos de cobro van solo a los miembros del hogar.", settings.email)
              : t("Correo extra opcional: si lo pones y lo confirmas, también recibirá el resumen de los lunes. Los avisos de cobro van solo a los miembros del hogar.")}
        </p>
        {settings.email && settings.emailVerified === false && settings.isOwner !== false && (
          <div className="anim-rise mt-3 rounded-2xl bg-white/10 p-4">
            <p className="text-sm font-semibold text-white">
              {t("Falta confirmar ese correo: te hemos mandado un código de 6 números a")} {settings.email}{t(". Hasta que lo confirmes, el resumen de los lunes no se mandará a esa dirección (a los miembros del hogar sí les llega).")} </p>
            <div className="mt-3 flex gap-2">
              <label htmlFor="summary-email-code" className="sr-only">{t("Código de confirmación del correo")}</label>
              <input id="summary-email-code" type="text" inputMode="numeric" autoComplete="one-time-code"
                value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)}
                placeholder={t("Código de 6 números")} maxLength={6}
                className="min-w-0 flex-1 rounded-2xl bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-white/40 focus:ring-2 focus:ring-[#64d2ff]" />
              <button type="button" disabled={verifying}
                onClick={async () => {
                  setVerifyError("");
                  setVerifying(true);
                  try {
                    await api.verifySettingsEmail({ code: verifyCode.trim() });
                    setVerifyCode("");
                    onFlash(t("Correo confirmado: recibirá el resumen de los lunes"));
                    void queryClient.invalidateQueries();
                  } catch (e) {
                    setVerifyError(e instanceof Error ? e.message : t("No se ha podido confirmar."));
                  } finally {
                    setVerifying(false);
                  }
                }}
                className="spring shrink-0 rounded-2xl bg-[#30d158] px-5 py-3 font-bold text-[#0b2e16] disabled:opacity-50"
                aria-label={t("Confirmar el correo con el código")}>
                {verifying ? "…" : t("Confirmar")}
              </button>
            </div>
            {verifyError && <p role="alert" className="mt-2 text-sm font-semibold text-[#ffb3c2]">{verifyError}</p>}
            <p className="mt-2 text-xs text-white/45">
              {t("¿No te llega? Revisa el correo no deseado, o guarda el correo otra vez para recibir un código nuevo.")} </p>
          </div>
        )}
        {settings.email && settings.emailVerified && (
          <p className="mt-2 text-xs font-semibold text-[#7be495]">
            {t("Correo confirmado:")} {settings.email}  {t("recibirá también el resumen de los lunes.")} </p>
        )}
      </section>

      <section aria-label={t("Tipos de cambio")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">{t("Tipos de cambio")}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t("Para convertir suscripciones en dólares o libras a tu moneda principal (")}{currency}{t("). Ajústalos cuando quieras: 1 $ =")} {usdRateInput} € · 1 £ = {gbpRateInput} €.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="usd-rate" className="mb-1 block text-xs font-semibold text-[var(--dim)]">{t("1 dólar en euros")}</label>
            <input id="usd-rate" inputMode="decimal" value={usdRateInput} onChange={(e) => setUsdRateInput(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="gbp-rate" className="mb-1 block text-xs font-semibold text-[var(--dim)]">{t("1 libra en euros")}</label>
            <input id="gbp-rate" inputMode="decimal" value={gbpRateInput} onChange={(e) => setGbpRateInput(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
          </div>
        </div>
        <button type="button" disabled={savingSettings}
          onClick={() => {
            const usd = Math.round(parseFloat(usdRateInput.replace(",", ".")) * 1000);
            const gbp = Math.round(parseFloat(gbpRateInput.replace(",", ".")) * 1000);
            if (!(usd > 0) || !(gbp > 0)) { onFlash(t("Pon tipos de cambio válidos, por ejemplo 0,92")); return; }
            onSaveSettings({ ...settings, usdRateMilli: usd, gbpRateMilli: gbp });
          }}
          className="spring mt-3 w-full rounded-2xl bg-[var(--surface-2)] py-3 font-bold disabled:opacity-50">
          {t("Guardar tipos de cambio")} </button>
      </section>

      <section aria-label={t("Ideas para ahorrar")} className="space-y-2">
        <SectionTitle>{t("Para revisar")}</SectionTitle>
        {bigRenewals.length > 0 && (
          <article className="rounded-[26px] bg-[#ff9f0a]/13 p-4">
            <h3 className="font-bold">{t("Renovaciones grandes en 90 días")}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {bigRenewals.map((o) => `${o.sub.name} (${fmt(o.amountCents)}, ${shortDate(o.date)})`).join(" · ")}
            </p>
          </article>
        )}
        {byCategory[0] && (
          <article className="rounded-[26px] bg-[var(--surface)] p-4 shadow-sm">
            <h3 className="font-bold">{t("Tu mayor categoría es")} {categoryLabel(byCategory[0].label)}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">{fmt(Math.round(byCategory[0].cents))}{t("/mes entre")} {byCategory[0].count} {byCategory[0].count === 1 ? t("servicio") : t("servicios")}.</p>
          </article>
        )}
        {shared.length > 0 && (
          <article className="rounded-[26px] bg-[var(--surface)] p-4 shadow-sm">
            <h3 className="font-bold">{t("Compartes")} {shared.length} {shared.length === 1 ? t("servicio") : t("servicios")}</h3>
            <ul className="mt-1 space-y-1 text-sm text-[var(--dim)]">
              {shared.map((s) => (
                <li key={s.id}>
                  {s.name}{t(": total")} {fmt(s.amountCents)}{t(", tu parte")} {fmt(personalAmount(s))}
                  {s.payerName ? t(" · paga {0}", s.payerName) : ""}
                  {s.splitCount > 1 ? t(" · entre los demás, {0} cada uno", fmt(Math.round((s.amountCents - personalAmount(s)) / (s.splitCount - 1)))) : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-[var(--dim)]">{t("Los totales de la app cuentan solo tu parte.")}</p>
          </article>
        )}
        {inactive.length > 0 && (
          <article className="rounded-[26px] bg-[#30d158]/12 p-4">
            <h3 className="font-bold">{t("Ya estás ahorrando")} {fmt(Math.round(pausedSaving))}{t("/mes")}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">{t("Entre pausadas y canceladas:")} {inactive.map((s) => s.name).join(", ")}.</p>
          </article>
        )}
      </section>
    </div>
  );
}
