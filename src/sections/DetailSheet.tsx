import { useRef, useState } from "react";
import { api, fileToBase64 } from "../api";
import { convertCents } from "../engine";
import type { Sub, Status, Currency, PriceChange, ChargeRecord, Attachment } from "../types";
import { CYCLE_LABEL, CYCLE_SHORT, CHANNEL_LABEL, CANCEL_STEPS, STATUS_LABEL } from "../catalog";
import { annualDeltaVsStart, currentAmount, fmtFor, getRates, isPayerMe, originalAmount, startOfDay, diffDays, parseDateKey, dateKey, personalAmount, monthlyEquivalent, occurrencesBetween, nextCharge, cancelledLastDay, billingDayLabel, relativeDay, longDate, shortDate, parseAmount, amountInput } from "../lib";
import { downloadReminderIcs } from "../alerts";
import { SubIcon, Icon, Chevron } from "../ui";
import { useBodyScrollLock } from "../scroll-lock";
import { getLocale, t, categoryLabel, translateServerMessage } from "../i18n";

export function DetailSheet({ sub, today, fmt, currency, priceChanges, chargeRecords, attachments, onClose, onEdit, onStatus, onCancelUntil, onDuplicate, onMarkCharge, onSettle, onPriceChange, onMarkUsed, onFlash, onInvalidate, busy }: {
  sub: Sub; today: Date; fmt: (n: number) => string; currency: Currency;
  priceChanges: PriceChange[]; chargeRecords: ChargeRecord[]; attachments: Attachment[];
  onClose: () => void; onEdit: () => void;
  onStatus: (s: Status, pauseUntil?: string | null) => void;
  onCancelUntil: (until: string) => void;
  onDuplicate: () => void;
  onMarkCharge: (date: Date, status: "paid" | "failed" | "skipped" | null, amountCents: number) => void;
  onSettle: (date: Date, settled: boolean, amountCents: number) => void;
  onPriceChange: (newCents: number, effectiveDate: string) => void;
  onMarkUsed: () => void;
  onFlash: (msg: string) => void; onInvalidate: () => void;
  busy: boolean;
}) {
  useBodyScrollLock();
  const [cancelling, setCancelling] = useState(false);
  const [paidUntil, setPaidUntil] = useState("");
  const [icsDone, setIcsDone] = useState(false);
  const [showCancelHelp, setShowCancelHelp] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [pauseUntilInput, setPauseUntilInput] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newPriceDate, setNewPriceDate] = useState("");
  const [attachKind, setAttachKind] = useState<"recibo" | "cancelacion" | "otro">("recibo");
  const [uploading, setUploading] = useState(false);
  const attachRef = useRef<HTMLInputElement>(null);
  const subFmt = fmtFor(sub.currency);
  const recentCharges = occurrencesBetween(
    [{ ...sub, status: "active" as Status, pauseUntil: null }],
    new Date(today.getFullYear(), today.getMonth() - 6, today.getDate()),
    today,
  ).slice(-6).reverse();
  const recordFor = (date: Date) => chargeRecords.find((r) => r.chargeDate === dateKey(date));
  const nextDate = nextCharge(sub, today);
  const trial = parseDateKey(sub.trialEndsOn);
  const rows: { label: string; value: string }[] = [
    { label: t("Estado"), value: STATUS_LABEL[sub.status] },
    { label: t("Categoría"), value: categoryLabel(sub.category) },
    { label: t("Periodicidad"), value: `${CYCLE_LABEL[sub.cycle]} · ${billingDayLabel(sub)}` },
    { label: t("Dónde se cobra"), value: CHANNEL_LABEL[sub.billingChannel] },
    { label: t("Próximo cobro"), value: nextDate ? `${longDate(nextDate)} (${relativeDay(nextDate, today)})` : t("Sin próximos cobros") },
    { label: t("Media mensual"), value: fmt(Math.round(monthlyEquivalent(sub))) },
    { label: t("Coste anual estimado"), value: fmt(Math.round(monthlyEquivalent(sub) * 12)) },
    { label: t("Método de pago"), value: sub.paymentMethod || t("Sin indicar") },
    { label: t("Aviso en la app"), value: t("{0} (no es notificación)", sub.reminderDays === 0 ? t("El mismo día") : t("{0} {1} antes", sub.reminderDays, sub.reminderDays === 1 ? t("día") : t("días"))) },
  ];
  if (sub.splitCount > 1 || sub.myShareCents !== null) {
    rows.push({ label: t("Compartida"), value: t("Total {0} · tu parte {1}", fmt(sub.amountCents), fmt(personalAmount(sub))) });
    if (sub.splitCount > 1) rows.push({ label: t("Cada una de las demás"), value: fmt(Math.round((sub.amountCents - personalAmount(sub)) / (sub.splitCount - 1))) });
    if (sub.payerName) rows.push({ label: t("Quién paga"), value: sub.payerName });
  }
  if (sub.status === "cancelled") {
    const until = cancelledLastDay(sub);
    if (until && until >= startOfDay(today)) rows.push({ label: t("Último día"), value: shortDate(until) });
  }
  if (trial) rows.push({ label: t("Fin de la prueba"), value: `${shortDate(trial)} (${relativeDay(trial, today)})` });
  if (sub.startDate) rows.push({ label: t("Inicio"), value: shortDate(parseDateKey(sub.startDate) ?? today) });
  if (sub.endDate) rows.push({ label: t("Fin"), value: shortDate(parseDateKey(sub.endDate) ?? today) });
  if (sub.variableAmount) {
    rows.push({
      label: t("Importe variable"),
      value: sub.amountMinCents !== null && sub.amountMaxCents !== null
        ? t("Entre {0} y {1} (estimación {2})", subFmt(sub.amountMinCents), subFmt(sub.amountMaxCents), subFmt(sub.amountCents))
        : t("Estimación {0} por cobro", subFmt(sub.amountCents)),
    });
  }
  if (sub.currency !== currency) {
    rows.push({ label: t("Moneda"), value: `${subFmt(sub.amountCents)} ≈ ${fmt(personalAmount({ ...sub, splitCount: 1, myShareCents: null }))}` });
  }
  if (sub.status === "paused" && sub.pauseUntil) {
    rows.push({ label: t("Pausada hasta"), value: shortDate(parseDateKey(sub.pauseUntil) ?? today) });
  }
  if (sub.commitmentEnd) {
    const end = parseDateKey(sub.commitmentEnd);
    rows.push({
      label: t("Permanencia hasta"),
      value: end && end >= startOfDay(today) ? `${shortDate(end)} (${relativeDay(end, today)})` : t("{0} (ya terminó)", shortDate(end ?? today)),
    });
  }
  if (sub.sharedWith) rows.push({ label: t("Compartida con"), value: sub.sharedWith });
  if (sub.cycle === "monthly" && sub.annualPriceCents) {
    const yearly = personalAmount(sub) * 12;
    const annual = Math.round(convertCents(sub.annualPriceCents, sub.currency, getRates()) / Math.max(1, sub.splitCount));
    rows.push({
      label: t("Mensual o anual"),
      value: yearly > annual
        ? t("Anual ahorra {0}/año", fmt(yearly - annual))
        : yearly < annual ? t("Mensual ahorra {0}/año", fmt(annual - yearly)) : t("Sale igual"),
    });
  }
  const lastUsed = parseDateKey(sub.lastUsedOn);
  rows.push({
    label: t("Último uso"),
    value: lastUsed
      ? diffDays(today, lastUsed) === 0 ? t("Hoy") : `${shortDate(lastUsed)} (${relativeDay(lastUsed, today)})`
      : t("Sin marcar todavía"),
  });
  if (sub.notes) rows.push({ label: t("Nota"), value: sub.notes });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={t("Ficha de {0}", sub.name)}>
      <button type="button" aria-label={t("Cerrar ficha")} onClick={onClose} className="sheet-backdrop anim-fade absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div className="sheet-panel anim-sheet relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-[var(--surface)] p-5 pb-safe sm:rounded-[32px]">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--border)] sm:hidden" aria-hidden />
        <div className="relative overflow-hidden rounded-[26px] p-5 text-white" style={{ background: `linear-gradient(140deg, ${sub.color}, #101018 130%)` }}>
          <div className="flex items-start gap-3">
            <SubIcon sub={sub} size={54} dimmed={sub.status !== "active"} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-2xl font-extrabold tracking-tight">{sub.name}</h2>
              <p className="text-sm text-white/75">{categoryLabel(sub.category)} · {STATUS_LABEL[sub.status]}</p>
            </div>
            <button type="button" onClick={onClose} aria-label={t("Cerrar")} className="spring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/18 text-lg font-bold">✕</button>
          </div>
          <p className="mt-5 text-4xl font-extrabold tracking-tight">{fmt(personalAmount(sub))}</p>
          <p className="text-sm text-white/75">
            {CYCLE_SHORT[sub.cycle]}{sub.splitCount > 1 ? t(" · tu parte de {0}", fmt(sub.amountCents)) : ""}
            {nextDate ? t(" · próximo {0}", relativeDay(nextDate, today)) : ""}
          </p>
        </div>

        {sub.status === "cancelled" && (
          <p role="status" className="mt-4 rounded-[22px] bg-[#ff375f]/12 px-4 py-3.5 font-bold text-[#d61c4e]">
            {t("Ya está cancelada")}{cancelledLastDay(sub) && cancelledLastDay(sub)! >= startOfDay(today)
              ? t(" · último día el {0}", cancelledLastDay(sub)!.toLocaleDateString(getLocale(), { day: "numeric", month: "long" }))
              : t(" · ya no se cobra")}
          </p>
        )}

        {sub.status !== "cancelled" && (
          <button type="button" disabled={busy}
            onClick={() => { setCancelling(true); setPaidUntil(dateKey(nextCharge(sub, today) ?? new Date(today.getFullYear(), today.getMonth() + 1, today.getDate()))); }}
            className="spring mt-4 w-full rounded-2xl bg-[#ff375f] py-3.5 font-bold text-white shadow-lg shadow-[#ff375f]/30 disabled:opacity-50"
            aria-label={t("Cancelar suscripción de {0}", sub.name)}>
            {t("Cancelar suscripción")} </button>
        )}

        {sub.splitCount > 1 && (() => {
          const payerMe = isPayerMe(sub.payerName);
          const myPart = personalAmount(sub);
          const owed = Math.round(myPart * (sub.splitCount - 1));
          const settleCharges = [
            ...(nextDate ? [{ date: nextDate, amountCents: myPart }] : []),
            ...recentCharges.map((o) => ({ date: o.date, amountCents: o.amountCents })),
          ].filter((c, i, all) => all.findIndex((x) => dateKey(x.date) === dateKey(c.date)) === i);
          return (
            <section aria-label={t("Compartida y Bizum")} className="mt-4 rounded-[26px] bg-[#0a84ff]/10 p-4">
              <h3 className="font-extrabold">{t("Compartida entre")} {sub.splitCount}</h3>
              <p className="mt-1 text-sm leading-relaxed">
                {payerMe
                  ? <>{t("Pagas tú")}{sub.sharedWith ? <>  {t("· con")} {sub.sharedWith}</> : null}{t(". Tu parte es")} <strong>{fmt(myPart)}</strong>  {t("y te deben")} <strong>{fmt(owed)}</strong>  {t("en cada cobro.")}</>
                  : <>{t("Paga")} <strong>{sub.payerName}</strong>{t(". Tu parte es")} <strong>{fmt(myPart)}</strong>{t(": eso es lo que le envías por Bizum en cada cobro.")}</>}
              </p>
              <ul className="mt-3 space-y-2">
                {settleCharges.map((c) => {
                  const settled = recordFor(c.date)?.settled === true;
                  const isNext = nextDate !== null && dateKey(c.date) === dateKey(nextDate);
                  return (
                    <li key={dateKey(c.date)} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-28 flex-1 text-sm">
                        <strong className="capitalize">{c.date.toLocaleDateString(getLocale(), { day: "numeric", month: "short" })}</strong>
                        {isNext ? t(" · próximo") : ""} · {fmt(payerMe ? owed : myPart)}
                      </span>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${settled ? "bg-[#30d158]/20 text-[#137a37]" : "bg-[#ff9f0a]/20 text-[#b25e00]"}`}>
                        {settled ? (payerMe ? t("PAGADO ✓") : t("BIZUM ENVIADO ✓")) : (payerMe ? t("TE DEBEN {0}", fmt(owed)) : t("BIZUM PENDIENTE"))}
                      </span>
                      <button type="button" aria-pressed={settled}
                        onClick={() => onSettle(c.date, !settled, c.amountCents)}
                        aria-label={settled
                          ? t("Desmarcar el Bizum del {0}", shortDate(c.date))
                          : payerMe ? t("Marcar que te han devuelto los {0} del {1}", fmt(owed), shortDate(c.date)) : t("Marcar Bizum enviado a {0} del {1}", sub.payerName, shortDate(c.date))}
                        className={`spring rounded-full px-3 py-1.5 text-xs font-bold ${settled ? "bg-[var(--surface)] text-[var(--dim)]" : "bg-[#0a84ff] text-white"}`}>
                        {settled ? t("Desmarcar") : payerMe ? t("Me lo han devuelto") : t("Bizum enviado")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })()}

        <dl className="mt-4 divide-y divide-[var(--border)] rounded-[26px] bg-[var(--surface-2)]/55 px-4">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4 py-3">
              <dt className="shrink-0 text-sm font-semibold text-[var(--dim)]">{row.label}</dt>
              <dd className="text-right text-sm font-bold">{row.value}</dd>
            </div>
          ))}
        </dl>

        <button type="button" onClick={onMarkUsed}
          disabled={sub.lastUsedOn === dateKey(today)}
          className="spring mt-4 w-full rounded-2xl bg-[#30d158]/16 py-3.5 font-bold text-[#137a37] disabled:opacity-60"
          aria-label={t("Marcar que hoy has usado {0}", sub.name)}>
          {sub.lastUsedOn === dateKey(today) ? t("Usada hoy ✓") : t("Lo he usado hoy")}
        </button>
        <p className="mt-1.5 text-center text-xs text-[var(--dim)]">
          {t("Sirve para la revisión «¿merece la pena?» de Análisis: si llevas meses sin marcarla, saldrá como candidata a cancelar.")} </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={onEdit} className="spring rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/30" aria-label={t("Editar {0}", sub.name)}>
            {t("Editar")} </button>
          {sub.status === "active" ? (
            <button type="button" onClick={() => setPausing((v) => !v)} disabled={busy} aria-expanded={pausing} className="spring rounded-2xl bg-[#ff9f0a]/16 py-3.5 font-bold text-[#b25e00] disabled:opacity-50" aria-label={t("Pausar {0}", sub.name)}>
              {t("Pausar…")} </button>
          ) : (
            <button type="button" onClick={() => onStatus("active")} disabled={busy} className="spring rounded-2xl bg-[#30d158]/16 py-3.5 font-bold text-[#137a37] disabled:opacity-50" aria-label={t("Reactivar {0}", sub.name)}>
              {t("Reactivar")} </button>
          )}
          <button type="button" onClick={onDuplicate} disabled={busy} className="spring rounded-2xl bg-[var(--surface-2)] py-3.5 font-bold disabled:opacity-50" aria-label={t("Duplicar {0} en pausa", sub.name)}>
            {t("Duplicar en pausa")} </button>
          {sub.status !== "cancelled" ? (
            <button type="button" onClick={() => { setCancelling(true); setPaidUntil(dateKey(nextCharge(sub, today) ?? new Date(today.getFullYear(), today.getMonth() + 1, today.getDate()))); }} disabled={busy} className="spring rounded-2xl bg-[#ff375f]/12 py-3.5 font-bold text-[#d61c4e] disabled:opacity-50" aria-label={t("Cancelar {0}", sub.name)}>
              {t("Cancelar…")} </button>
          ) : (
            <button type="button" onClick={() => onStatus("paused")} disabled={busy} className="spring rounded-2xl bg-[var(--surface-2)] py-3.5 font-bold disabled:opacity-50" aria-label={t("Pasar {0} a pausada", sub.name)}>
              {t("Pasar a pausada")} </button>
          )}
        </div>
        {pausing && sub.status === "active" && (
          <div className="anim-rise mt-3 rounded-[22px] bg-[#ff9f0a]/12 p-4" role="group" aria-label={t("Pausar {0}", sub.name)}>
            <h3 className="font-extrabold">{t("¿Hasta cuándo la pausas?")}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("Con fecha, la app te avisará antes de que vuelva y los cobros se reanudarán solos en el calendario. Recuerda pausarla también en el servicio si este lo permite.")} </p>
            <label htmlFor="pause-until" className="mb-1.5 mt-3 block text-sm font-semibold text-[var(--dim)]">{t("Vuelve el")}</label>
            <input id="pause-until" type="date" value={pauseUntilInput} min={dateKey(today)}
              onChange={(e) => setPauseUntilInput(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            <div className="mt-3 grid gap-2">
              <button type="button" disabled={busy || !pauseUntilInput}
                onClick={() => { onStatus("paused", pauseUntilInput); setPausing(false); }}
                className="spring rounded-2xl bg-[#ff9f0a] py-3 font-bold text-white disabled:opacity-40">
                {t("Pausar hasta esa fecha")} </button>
              <button type="button" disabled={busy}
                onClick={() => { onStatus("paused", null); setPausing(false); }}
                className="spring rounded-2xl bg-[var(--surface)] py-3 font-bold disabled:opacity-40">
                {t("Pausar sin fecha")} </button>
            </div>
          </div>
        )}
        {cancelling && sub.status !== "cancelled" && (
          <div className="anim-rise mt-3 rounded-[22px] bg-[#ff375f]/10 p-4" role="group" aria-label={t("Cancelar {0}", sub.name)}>
            <h3 className="font-extrabold">{t("¿Cómo la cancelas?")}</h3>
            <p role="alert" className="mt-2 rounded-2xl bg-[#ff375f]/14 px-4 py-3 text-sm font-semibold leading-relaxed">
              {t("Ojo: esto")} <strong>{t("solo se apunta en esta app")}</strong>{t(". Para que dejen de cobrarte tienes que cancelarla en")} {sub.name} ({CHANNEL_LABEL[sub.billingChannel]}{t("). Toca «Cómo cancelar esto» más abajo y sigue los pasos.")} </p>
            {sub.commitmentEnd && (parseDateKey(sub.commitmentEnd) ?? today) > startOfDay(today) && (
              <p className="mt-2 rounded-2xl bg-[#ff9f0a]/16 px-4 py-3 text-sm font-semibold">
                {t("Tienes permanencia hasta el")} {shortDate(parseDateKey(sub.commitmentEnd) ?? today)}{t(": cancelar antes puede tener penalización.")} </p>
            )}
            <p className="mt-2 text-sm text-[var(--dim)]">{t("Si ya pagaste un periodo, conserva el acceso hasta esa fecha y la app te lo recordará. Podrás deshacerlo.")}</p>
            <label htmlFor="paid-until" className="mb-1.5 mt-3 block text-sm font-semibold text-[var(--dim)]">{t("Tengo pagado hasta")}</label>
            <input id="paid-until" type="date" value={paidUntil} min={dateKey(today)} onChange={(e) => setPaidUntil(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            <div className="mt-3 grid gap-2">
              <button type="button" disabled={busy || !paidUntil} onClick={() => { onCancelUntil(paidUntil); setCancelling(false); }}
                className="spring rounded-2xl bg-[#ff375f] py-3 font-bold text-white disabled:opacity-40">
                {t("Cancelar conservando el acceso hasta esa fecha")} </button>
              <button type="button" disabled={busy} onClick={() => { onStatus("cancelled"); setCancelling(false); }}
                className="spring rounded-2xl bg-[var(--surface)] py-3 font-bold disabled:opacity-40">
                {t("Cancelar ya, sin acceso")} </button>
              <button type="button" onClick={() => setCancelling(false)} className="spring py-1 text-sm font-semibold text-[var(--dim)]">
                {t("Mejor no cancelarla")} </button>
            </div>
          </div>
        )}
        {(nextDate || (trial && trial >= startOfDay(today))) && sub.status === "active" && (
          <button type="button" onClick={() => setIcsDone(downloadReminderIcs(sub, today))}
            className="spring mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#30d158]/16 py-3.5 font-bold text-[#137a37]"
            aria-label={t("Añadir recordatorio de {0} a mi calendario", sub.name)}>
            {icsDone ? t("Recordatorio descargado: ábrelo para añadirlo") : trial && trial >= startOfDay(today) ? t("Recordarme en mi calendario antes de que acabe la prueba") : t("Añadir recordatorio a mi calendario")}
          </button>
        )}

        <button type="button" onClick={() => setShowCancelHelp((v) => !v)} aria-expanded={showCancelHelp}
          className="spring mt-2 flex w-full items-center justify-between rounded-2xl bg-[#ff375f]/12 px-4 py-3.5 text-left font-bold text-[#d61c4e]"
          aria-label={t("Cómo cancelar {0} de verdad", sub.name)}>
          <span>{t("Cómo cancelar esto de verdad")}</span>
          <span aria-hidden className={`transition-transform ${showCancelHelp ? "rotate-90" : ""}`}><Chevron dir="right" /></span>
        </button>
        {showCancelHelp && (
          <div className="anim-rise mt-2 rounded-[22px] bg-[#ff375f]/8 p-4">
            <p className="text-sm font-semibold">{t("Se cobra por:")} {CHANNEL_LABEL[sub.billingChannel]}{t(". Pasos:")}</p>
            <ol className="mt-2 space-y-2 text-sm leading-relaxed">
              {CANCEL_STEPS[sub.billingChannel].map((step, i) => (
                <li key={step} className="flex gap-2.5">
                  <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ff375f] text-xs font-black text-white">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            {(sub.cancelUrl || sub.website) && (
              <a href={sub.cancelUrl || sub.website} target="_blank" rel="noreferrer"
                className="spring mt-3 flex items-center justify-center gap-2 rounded-2xl bg-[#ff375f] py-3 font-bold text-white"
                aria-label={t("Ir a cancelar {0} en su web", sub.name)}>
                {sub.cancelUrl ? t("Ir a la página de cancelación") : t("Ir a la web del servicio")} <Icon path="M7 17 17 7M9 7h8v8" size={16} />
              </a>
            )}
            <p className="mt-2 text-xs text-[var(--dim)]">
              {t("Cuando lo hayas cancelado allí, márcala aquí como cancelada y adjunta la prueba más abajo.")} </p>
          </div>
        )}

        <section aria-label={t("Historial de precios")} className="mt-4 rounded-[26px] bg-[var(--surface-2)]/55 p-4">
          <h3 className="font-extrabold">{t("Historial de precios")}</h3>
          {priceChanges.length > 0 && annualDeltaVsStart(sub) !== 0 && (
            <p role="status" className={`mt-2 rounded-2xl px-4 py-3 text-sm font-semibold leading-relaxed ${
              annualDeltaVsStart(sub) > 0 ? "bg-[#ff375f]/12 text-[#d61c4e]" : "bg-[#30d158]/14 text-[#137a37]"}`}>
              {t("Esto te cuesta")} {fmt(Math.abs(annualDeltaVsStart(sub)))} {annualDeltaVsStart(sub) > 0 ? t("más") : t("menos")}  {t("al año que cuando empezaste (")}{subFmt(originalAmount(sub))} {CYCLE_SHORT[sub.cycle]}  {t("entonces,")} {" "}{subFmt(currentAmount(sub))}  {t("ahora")}{sub.splitCount > 1 ? t(", contando solo tu parte") : ""}).
            </p>
          )}
          {priceChanges.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--dim)]">{t("Sin cambios registrados: siempre ha costado")} {subFmt(sub.amountCents)}.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm">
              {[...priceChanges].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)).map((change) => {
                const eff = parseDateKey(change.effectiveDate);
                const future = eff !== null && eff > startOfDay(today);
                return (
                  <li key={change.id} className="flex items-baseline justify-between gap-3">
                    <span>
                      {subFmt(change.oldCents)} → <strong>{subFmt(change.newCents)}</strong>
                      {future && <span className="ml-2 rounded-full bg-[#ff9f0a]/20 px-2 py-0.5 text-[11px] font-black text-[#b25e00]">{t("FUTURO")}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-[var(--dim)]">{t("desde el")} {shortDate(eff ?? today)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-[var(--dim)]">{t("Los meses pasados conservan el precio que tenían: subir el precio no reescribe el pasado.")}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="new-price" className="mb-1 block text-xs font-semibold text-[var(--dim)]">{t("Nuevo precio (")}{sub.currency === "EUR" ? "€" : sub.currency === "USD" ? "$" : "£"})</label>
              <input id="new-price" inputMode="decimal" value={newPrice} onChange={(e) => setNewPrice(e.target.value)}
                placeholder={amountInput(sub.amountCents)}
                className="w-full rounded-2xl bg-[var(--surface)] px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            </div>
            <div>
              <label htmlFor="new-price-date" className="mb-1 block text-xs font-semibold text-[var(--dim)]">{t("Desde el día")}</label>
              <input id="new-price-date" type="date" value={newPriceDate} onChange={(e) => setNewPriceDate(e.target.value)}
                className="w-full rounded-2xl bg-[var(--surface)] px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            </div>
          </div>
          {newPrice.trim() && !Number.isNaN(parseAmount(newPrice)) && parseAmount(newPrice) >= 0
            && parseAmount(newPrice) !== currentAmount(sub) && (
            <p role="status" className="anim-rise mt-2 rounded-2xl bg-[#ff9f0a]/14 px-4 py-2.5 text-sm font-semibold leading-relaxed">
              {t("Con")} {subFmt(parseAmount(newPrice))} {CYCLE_SHORT[sub.cycle]}  {t("te costará")}{" "}
              {fmt(Math.abs(annualDeltaVsStart(sub, parseAmount(newPrice))))}{" "}
              {annualDeltaVsStart(sub, parseAmount(newPrice)) > 0 ? t("más") : t("menos")}  {t("al año que cuando empezaste (")}{subFmt(originalAmount(sub))}  {t("entonces).")} </p>
          )}
          <button type="button"
            onClick={() => {
              const cents = parseAmount(newPrice);
              if (!newPrice.trim() || Number.isNaN(cents) || cents < 0) { onFlash(t("Pon el nuevo precio, por ejemplo 14,99")); return; }
              onPriceChange(cents, newPriceDate || dateKey(today));
              setNewPrice(""); setNewPriceDate("");
            }}
            className="spring mt-2 w-full rounded-2xl bg-[var(--surface)] py-2.5 font-bold"
            aria-label={t("Guardar cambio de precio de {0}", sub.name)}>
            {t("Guardar cambio de precio")} </button>
        </section>

        {recentCharges.length > 0 && (
          <section aria-label={t("Cobros recientes")} className="mt-4 rounded-[26px] bg-[var(--surface-2)]/55 p-4">
            <h3 className="font-extrabold">{t("Cobros recientes")}</h3>
            <p className="mt-1 text-xs text-[var(--dim)]">{t("Marca cómo fue cada cobro: los saltados y fallidos no suman a los totales.")}</p>
            <ul className="mt-3 space-y-2.5">
              {recentCharges.map((occ) => {
                const record = recordFor(occ.date);
                return (
                  <li key={dateKey(occ.date)} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-28 flex-1 text-sm">
                      <strong className="capitalize">{occ.date.toLocaleDateString(getLocale(), { day: "numeric", month: "short" })}</strong>
                      {" · "}{fmt(occ.amountCents)}
                    </span>
                    {([
                      { st: "paid" as const, label: t("Pagado") },
                      { st: "failed" as const, label: t("Falló") },
                      { st: "skipped" as const, label: t("Saltado") },
                    ]).map((b) => (
                      <button key={b.st} type="button"
                        onClick={() => onMarkCharge(occ.date, record?.status === b.st ? null : b.st, occ.amountCents)}
                        aria-pressed={record?.status === b.st}
                        aria-label={t("Marcar cobro del {0} como {1}", shortDate(occ.date), b.label.toLowerCase())}
                        className={`spring rounded-full px-3 py-1.5 text-xs font-bold ${
                          record?.status === b.st
                            ? b.st === "paid" ? "bg-[#30d158] text-white" : b.st === "failed" ? "bg-[#ff375f] text-white" : "bg-[#101018] text-white"
                            : "bg-[var(--surface)] text-[var(--dim)]"}`}>
                        {b.label}
                      </button>
                    ))}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section aria-label={t("Adjuntos")} className="mt-4 rounded-[26px] bg-[var(--surface-2)]/55 p-4">
          <h3 className="font-extrabold">{t("Recibos y pruebas")}</h3>
          {attachments.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--dim)]">{t("Adjunta recibos o la prueba de cancelación (foto o PDF, hasta 10 MB).")}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {attachments.map((att) => (
                <li key={att.id} className="flex items-center gap-2 rounded-2xl bg-[var(--surface)] px-3 py-2.5">
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black ${
                    att.kind === "cancelacion" ? "bg-[#ff375f]/14 text-[#d61c4e]" : "bg-[#0a84ff]/12 text-[#0a6ed1]"}`}>
                    {att.kind === "cancelacion" ? t("CANCELACIÓN") : att.kind === "recibo" ? t("RECIBO") : t("OTRO")}
                  </span>
                  <a href={att.url} target="_blank" rel="noreferrer"
                    className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--accent)]"
                    aria-label={t("Abrir adjunto {0}", att.fileName)}>
                    {att.fileName}
                  </a>
                  <button type="button" aria-label={t("Borrar adjunto {0}", att.fileName)}
                    onClick={async () => {
                      try { await api.deleteAttachment({ id: att.id }); onInvalidate(); onFlash(t("Adjunto borrado")); }
                      catch { onFlash(t("No se pudo borrar el adjunto")); }
                    }}
                    className="spring flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ff375f]/12 font-bold text-[#d61c4e]">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <label htmlFor="attach-kind" className="sr-only">{t("Tipo de adjunto")}</label>
            <select id="attach-kind" value={attachKind}
              onChange={(e) => setAttachKind(e.target.value as typeof attachKind)}
              className="rounded-2xl bg-[var(--surface)] px-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value="recibo">{t("Recibo")}</option>
              <option value="cancelacion">{t("Prueba de cancelación")}</option>
              <option value="otro">{t("Otro")}</option>
            </select>
            <button type="button" disabled={uploading} onClick={() => attachRef.current?.click()}
              className="spring flex-1 rounded-2xl bg-[var(--surface)] py-2.5 font-bold disabled:opacity-50"
              aria-label={t("Adjuntar archivo a {0}", sub.name)}>
              {uploading ? t("Subiendo…") : t("+ Adjuntar archivo")}
            </button>
          </div>
          <input ref={attachRef} type="file" accept="image/*,application/pdf" className="hidden"
            aria-label={t("Archivo para adjuntar")}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 10_000_000) { onFlash(t("El archivo es demasiado grande (máximo 10 MB)")); return; }
              setUploading(true);
              try {
                const { dataBase64, mimeType } = await fileToBase64(file);
                const uploaded = await api.uploadAttachment({
                  subscriptionId: sub.id, kind: attachKind,
                  fileName: file.name, mimeType, dataBase64,
                });
                onInvalidate();
                // D8: aviso si el hogar se acerca al tope de espacio.
                onFlash(uploaded.quotaWarning ? translateServerMessage(uploaded.quotaWarning) : t("Adjunto guardado"));
              } catch (e) {
                onFlash(e instanceof Error ? e.message : t("No se pudo subir el adjunto"));
              } finally {
                setUploading(false);
              }
            }} />
        </section>

        {sub.website && (
          <a href={sub.website} target="_blank" rel="noreferrer"
            className="spring mt-2 flex items-center justify-center gap-2 rounded-2xl bg-[#101018] py-3.5 font-bold text-white"
            aria-label={t("Abrir la web de {0} en una pestaña nueva", sub.name)}>
            {t("Abrir web del servicio")} <Icon path="M7 17 17 7M9 7h8v8" size={17} />
          </a>
        )}
      </div>
    </div>
  );
}
