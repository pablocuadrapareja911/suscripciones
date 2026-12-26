// Calendario de suscripciones: pantalla principal y navegación.
// El resto vive en módulos: types, catalog, lib (motor), alerts, csv, ui
// y sections/ (Análisis, Gestionar y las fichas).
import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isEffectivelyActive, personalAmount as enginePersonal, sumOccurrences } from "./engine";
import { api } from "./api";
import { AnalysisSection } from "./sections/AnalysisSection";
import { ManageSection } from "./sections/ManageSection";
import { PresetPicker } from "./sections/PresetPicker";
import { BankImport } from "./sections/BankImport";
import { DetailSheet } from "./sections/DetailSheet";
import { SubscriptionSheet } from "./sections/SubscriptionSheet";
import type { Sub, Settings, Status, Tab, Preset, Occurrence, PriceChange, ChargeRecord, Attachment, Payload, SheetState } from "./types";
import { CYCLE_LABEL, CYCLE_SHORT } from "./catalog";
import { annualDeltaVsStart, fmtFor, configureEngine, getRates, getPriceChanges, isPayerMe, originalAmount, startOfDay, daysInMonth, diffDays, parseDateKey, dateKey, monthlyEquivalent, occurrencesBetween, nextCharge, relativeDay, shortDate, monthName, payloadFromSub } from "./lib";
import { BIG_CHARGE_WARN_DAYS, buildAlerts, downloadReminderIcs, isBigCharge } from "./alerts";
import { AnimatedMoney, SubIcon, Icon, Chevron, SectionTitle } from "./ui";
import { AccountSection, Avatar, useAuth } from "./auth";

export function App() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const today = useMemo(() => new Date(), []);
  const [tab, setTab] = useState<Tab>("home");
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selectedDay, setSelectedDay] = useState(today.getDate());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [detail, setDetail] = useState<Sub | null>(null);
  const [sort, setSort] = useState<"date" | "amount">("date");
  const [period, setPeriod] = useState<"month" | "30d">("month");
  const [notice, setNotice] = useState<{ msg: string; undo?: () => void } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  // Desplazamiento del dedo al pasar la hoja del calendario: la página
  // sigue al dedo y al soltar voltea o vuelve a su sitio con muelle.
  const [dragX, setDragX] = useState(0);

  const query = useQuery({ queryKey: ["subscriptions"], queryFn: () => api.listSubscriptions({}) });
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const extrasQuery = useQuery({ queryKey: ["extras"], queryFn: () => api.listExtras({}) });
  const trashQuery = useQuery({ queryKey: ["trash"], queryFn: () => api.listTrash({}) });
  // Modo sin conexión: última copia guardada en este dispositivo.
  type CachedData = {
    subs: Sub[]; settings: Settings;
    priceChanges?: PriceChange[]; chargeRecords?: ChargeRecord[];
  };
  const [cached, setCached] = useState<CachedData | null>(() => {
    try {
      const raw = window.localStorage.getItem("subs-cache-v2");
      return raw ? (JSON.parse(raw) as CachedData) : null;
    } catch { return null; }
  });
  const offline = query.isError && cached !== null;
  const subs = query.data?.subscriptions ?? (offline ? cached?.subs ?? [] : []);
  const defaultSettings: Settings = {
    budgetCents: null, currency: "EUR", paydayDay: null, email: "",
    weeklySummary: false, usdRateMilli: 920, gbpRateMilli: 1170,
  };
  const settings: Settings = settingsQuery.data ?? (offline ? cached?.settings ?? defaultSettings : defaultSettings);
  const currency = settings.currency;
  const fmt = useMemo(() => fmtFor(currency), [currency]);
  const priceChanges: PriceChange[] = extrasQuery.data?.priceChanges
    ?? (offline ? cached?.priceChanges ?? [] : []);
  const chargeRecords: ChargeRecord[] = extrasQuery.data?.chargeRecords
    ?? (offline ? cached?.chargeRecords ?? [] : []);
  const attachments: Attachment[] = extrasQuery.data?.attachments ?? [];
  // Alimenta el motor único antes de cualquier cálculo de este render.
  configureEngine(
    { base: currency, usdRateMilli: settings.usdRateMilli, gbpRateMilli: settings.gbpRateMilli },
    priceChanges,
    chargeRecords,
  );
  useEffect(() => {
    if (query.data && settingsQuery.data) {
      const snapshot: CachedData = {
        subs: query.data.subscriptions, settings: settingsQuery.data,
        priceChanges: extrasQuery.data?.priceChanges ?? [],
        chargeRecords: extrasQuery.data?.chargeRecords ?? [],
      };
      setCached(snapshot);
      try { window.localStorage.setItem("subs-cache-v2", JSON.stringify(snapshot)); } catch { /* sin espacio */ }
    }
  }, [query.data, settingsQuery.data, extrasQuery.data]);
  const active = subs.filter((s) => isEffectivelyActive(s, today));
  const inactive = subs.filter((s) => !isEffectivelyActive(s, today));
  const alerts = buildAlerts(subs, today, fmt);

  // Mantén la ficha abierta sincronizada si cambian los datos guardados.
  const detailSub = detail ? subs.find((s) => s.id === detail.id) ?? null : null;

  const isCurrentMonth = view.y === today.getFullYear() && view.m === today.getMonth();
  const chargesByDay = (() => {
    const map = new Map<number, Occurrence[]>();
    const monthStart = new Date(view.y, view.m, 1);
    const monthEnd = new Date(view.y, view.m + 1, 0);
    for (const occ of occurrencesBetween(subs, monthStart, monthEnd)) {
      map.set(occ.date.getDate(), [...(map.get(occ.date.getDate()) ?? []), occ]);
    }
    for (const list of map.values()) list.sort((a, b) => b.amountCents - a.amountCents);
    return map;
  })();

  const { total, charged, remaining } = (() => {
    let t = 0, c = 0, r = 0;
    for (const list of chargesByDay.values()) {
      for (const occ of list) {
        if (occ.recordStatus === "skipped" || occ.recordStatus === "failed") continue;
        t += occ.amountCents;
        if (occ.date < startOfDay(today)) c += occ.amountCents;
        else r += occ.amountCents;
      }
    }
    return { total: t, charged: c, remaining: r };
  })();

  const nextOccurrences = subs
    .map((sub) => {
      const date = nextCharge(sub, today);
      return date ? occurrencesBetween([sub], date, date)[0] ?? null : null;
    })
    .filter((x): x is Occurrence => x !== null && x.recordStatus !== "skipped")
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const next = nextOccurrences[0];
  const monthlyEq = active.reduce((sum, s) => sum + monthlyEquivalent(s), 0);
  const next30 = occurrencesBetween(
    subs, today, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 29),
  );
  const next30Total = sumOccurrences(next30);
  const weekOccurrences = occurrencesBetween(
    subs, today, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6),
  ).filter((o) => o.recordStatus !== "skipped" && o.recordStatus !== "failed");
  const weekTotal = sumOccurrences(weekOccurrences);
  const trialsSoon = active
    .map((sub) => ({ sub, trial: parseDateKey(sub.trialEndsOn) }))
    .filter((x): x is { sub: Sub; trial: Date } => x.trial !== null && diffDays(x.trial, today) >= 0 && diffDays(x.trial, today) <= 14)
    .sort((a, b) => a.trial.getTime() - b.trial.getTime());
  // Cobros grandes en las próximas dos semanas: aviso destacado, no
  // enterarte el lunes de esa semana de una renovación anual.
  const bigSoon = occurrencesBetween(
    subs, today,
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + BIG_CHARGE_WARN_DAYS),
  ).filter((o) => o.recordStatus !== "skipped" && o.recordStatus !== "failed"
    && isBigCharge(o.sub, o.amountCents));
  // Compartidas: para el resumen que se le envía a Rocío desde Análisis.
  const sharedActive = active.filter((s) => s.splitCount > 1);
  const sharedNames = [...new Set(sharedActive.flatMap((s) =>
    s.sharedWith.split(",").map((x) => x.trim()).filter(Boolean)))];
  const sharedBalanceMonthly = sharedActive.reduce((sum, s) => {
    const totalMonthly = monthlyEquivalent({ ...s, myShareCents: null, splitCount: 1 });
    const myMonthly = monthlyEquivalent(s);
    return sum + (isPayerMe(s.payerName) ? totalMonthly - myMonthly : -myMonthly);
  }, 0);
  const displayedUpcoming = [...(period === "30d" ? next30 : nextOccurrences)].sort((a, b) =>
    sort === "date" ? a.date.getTime() - b.date.getTime() : b.amountCents - a.amountCents,
  );
  const viewMonthIndex = view.y * 12 + view.m;
  const todayMonthIndex = today.getFullYear() * 12 + today.getMonth();
  const isPastMonth = viewMonthIndex < todayMonthIndex;
  const headlineCents = period === "30d" ? next30Total : isCurrentMonth ? remaining : total;
  const headlineLabel = period === "30d"
    ? "Se cobrará en los próximos 30 días"
    : isCurrentMonth
      ? "Queda por pagar este mes"
      : isPastMonth
        ? `Cobrado en ${monthName(view.y, view.m).split(" ")[0]?.toLowerCase()}`
        : `Se cobrará en ${monthName(view.y, view.m).split(" ")[0]?.toLowerCase()}`;

  const moveMonth = (delta: 1 | -1) => {
    setPeriod("month");
    setDirection(delta);
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
    setSelectedDay(1);
  };
  const goToday = () => {
    setDirection(view.y * 12 + view.m < today.getFullYear() * 12 + today.getMonth() ? 1 : -1);
    setView({ y: today.getFullYear(), m: today.getMonth() });
    setSelectedDay(today.getDate());
  };
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchMove = (e: TouchEvent) => {
    const start = touchStart.current;
    const t = e.touches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Solo si el gesto es claramente horizontal; si no, es scroll.
    if (Math.abs(dx) > Math.abs(dy) * 1.4 && Math.abs(dx) > 8) {
      setDragX(Math.max(-110, Math.min(110, dx)));
    } else if (dragX !== 0) {
      setDragX(0);
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    setDragX(0);
    if (!start) return;
    const dx = (e.changedTouches[0]?.clientX ?? start.x) - start.x;
    if (Math.abs(dx) > 55) moveMonth(dx < 0 ? 1 : -1);
  };

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["subscriptions"] });
    void queryClient.invalidateQueries({ queryKey: ["settings"] });
    void queryClient.invalidateQueries({ queryKey: ["extras"] });
    void queryClient.invalidateQueries({ queryKey: ["trash"] });
  };
  const flash = (msg: string, undo?: () => void) => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    setNotice({ msg, undo });
    noticeTimer.current = window.setTimeout(() => setNotice(null), undo ? 9000 : 4200);
  };

  const statusMutation = useMutation({
    mutationFn: async ({ sub, status, pauseUntil }: { sub: Sub; status: Status; pauseUntil?: string | null }) =>
      await api.setSubscriptionStatus({ id: sub.id, status, pauseUntil: pauseUntil ?? null, statusEffectiveDate: dateKey(today) }),
    onSuccess: (_data, vars) => {
      invalidate();
      const prev = vars.sub.status;
      flash(
        vars.status === "active" ? `${vars.sub.name} reactivada` : vars.status === "paused" ? (vars.pauseUntil ? `${vars.sub.name} pausada hasta el ${shortDate(parseDateKey(vars.pauseUntil) ?? today)}` : `${vars.sub.name} pausada: no se cobrará`) : `${vars.sub.name} marcada como cancelada (solo en esta app)`,
        prev !== vars.status ? () => {
          void api.setSubscriptionStatus({ id: vars.sub.id, status: prev, pauseUntil: vars.sub.pauseUntil, statusEffectiveDate: dateKey(today) }).then(() => { invalidate(); flash("Cambio deshecho"); });
        } : undefined,
      );
    },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo cambiar el estado"),
  });
  const cancelUntilMutation = useMutation({
    mutationFn: async ({ sub, until }: { sub: Sub; until: string }) =>
      await api.updateSubscription({ id: sub.id, ...payloadFromSub(sub), status: "cancelled", active: false, endDate: until, statusEffectiveDate: dateKey(today) }),
    onSuccess: (_data, vars) => {
      invalidate();
      flash(`${vars.sub.name} cancelada, con acceso hasta el ${shortDate(parseDateKey(vars.until) ?? today)}`, () => {
        void api.updateSubscription({ id: vars.sub.id, ...payloadFromSub(vars.sub), statusEffectiveDate: dateKey(today) }).then(() => { invalidate(); flash("Cancelación deshecha"); });
      });
    },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo cancelar"),
  });
  const recreateMutation = useMutation({
    mutationFn: async (payload: Payload) => await api.createSubscription(payload),
    onSuccess: () => { invalidate(); flash("Suscripción recuperada"); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo recuperar"),
  });
  const duplicateMutation = useMutation({
    mutationFn: async (sub: Sub) => await api.createSubscription({
      ...payloadFromSub(sub),
      name: `${sub.name} copia`.slice(0, 60),
      status: "paused",
      active: false,
      trialEndsOn: null,
      pauseUntil: null,
      inactiveFrom: null,
      inactiveUntil: null,
      statusEffectiveDate: dateKey(today),
      startDate: dateKey(today),
    }),
    onSuccess: () => { invalidate(); flash("Copia creada en pausa para que la revises"); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo duplicar"),
  });
  const settingsMutation = useMutation({
    mutationFn: async (nextSettings: Settings) => await api.updateSettings(nextSettings),
    onSuccess: () => { invalidate(); flash("Ajustes guardados"); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudieron guardar los ajustes"),
  });
  const importMutation = useMutation({
    mutationFn: async (rows: Payload[]) => await api.importSubscriptions({ subscriptions: rows }),
    onSuccess: (data) => { invalidate(); flash(`${data.imported} ${data.imported === 1 ? "suscripción importada" : "suscripciones importadas"}`); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo importar el archivo"),
  });

  const chargeRecordMutation = useMutation({
    mutationFn: async (args: { sub: Sub; date: Date; status: "paid" | "failed" | "skipped" | null; amountCents: number }) =>
      await api.setChargeRecord({
        subscriptionId: args.sub.id, chargeDate: dateKey(args.date),
        status: args.status,
        amountCents: enginePersonal(args.sub, { ...getRates(), base: args.sub.currency }, args.date, getPriceChanges()),
      }),
    onSuccess: (_d, vars) => {
      invalidate();
      flash(vars.status === null ? "Marca quitada" : vars.status === "paid" ? "Cobro marcado como pagado" : vars.status === "failed" ? "Cobro marcado como fallido" : "Cobro marcado como saltado: no suma");
    },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo marcar el cobro"),
  });
  const priceChangeMutation = useMutation({
    mutationFn: async (args: { sub: Sub; newCents: number; effectiveDate: string }) =>
      await api.addPriceChange({ subscriptionId: args.sub.id, newCents: args.newCents, effectiveDate: args.effectiveDate }),
    onSuccess: (_d, vars) => {
      invalidate();
      const delta = annualDeltaVsStart(vars.sub, vars.newCents);
      const when = parseDateKey(vars.effectiveDate);
      const future = when !== null && when > startOfDay(today);
      flash(delta === 0
        ? "Cambio de precio guardado: el pasado conserva el precio antiguo"
        : `Precio guardado: ${future ? `desde el ${shortDate(when)} ` : ""}esto te cuesta ${fmt(Math.abs(delta))} ${delta > 0 ? "más" : "menos"} al año que cuando empezaste (${fmtFor(vars.sub.currency)(originalAmount(vars.sub))} entonces)`);
    },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo guardar el precio"),
  });
  const markUsedMutation = useMutation({
    mutationFn: async (sub: Sub) =>
      await api.markUsed({ id: sub.id, lastUsedOn: dateKey(today) }),
    onSuccess: (_d, sub) => { invalidate(); flash(`Marcado: hoy has usado ${sub.name}`); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo marcar el uso"),
  });
  // Borrar desde el swipe de Gestionar: el mismo borrado que en la
  // ficha de edición (a la papelera, con Deshacer que la recrea).
  const deleteMutation = useMutation({
    mutationFn: async (sub: Sub) => await api.deleteSubscription({ id: sub.id }),
    onSuccess: (_data, sub) => {
      invalidate();
      flash(`${sub.name} borrada`, () => recreateMutation.mutate(payloadFromSub(sub)));
    },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo borrar. Inténtalo otra vez."),
  });
  const restoreMutation = useMutation({
    mutationFn: async (id: number) => await api.restoreSubscription({ id }),
    onSuccess: () => { invalidate(); flash("Suscripción recuperada de la papelera"); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo recuperar"),
  });
  const purgeMutation = useMutation({
    mutationFn: async (id: number) => await api.purgeSubscription({ id }),
    onSuccess: () => { invalidate(); flash("Borrada para siempre"); },
    onError: (e) => flash(e instanceof Error ? e.message : "No se pudo borrar"),
  });

  const openAdd = (preset?: Preset, presetDay?: number) =>
    setSheet({ mode: "add", presetDay: presetDay ?? null, preset });
  const selectedCharges = chargesByDay.get(selectedDay) ?? [];
  const selectedDate = new Date(view.y, view.m, selectedDay);
  const selectedTotal = sumOccurrences(selectedCharges);
  const blanks = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const dim = daysInMonth(view.y, view.m);
  const progress = total > 0 ? Math.round((charged / total) * 100) : 0;
  const budgetPct = settings.budgetCents && settings.budgetCents > 0
    ? Math.round((monthlyEq / settings.budgetCents) * 100) : null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-40 bg-[var(--bg)]" style={{ height: "env(safe-area-inset-top)" }} />
      <main className="mx-auto w-full max-w-3xl px-4 pb-44 pt-3 sm:px-6">
        {notice && (
          <div role="status" className="anim-island fixed left-1/2 top-3 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-center gap-3 rounded-full bg-[#101018] px-5 py-3 text-center text-sm font-semibold text-white shadow-2xl">
            <span>{notice.msg}</span>
            {notice.undo && (
              <button type="button" className="spring shrink-0 font-extrabold text-[#64d2ff]"
                onClick={() => { const u = notice.undo; setNotice(null); u?.(); }}>
                Deshacer
              </button>
            )}
          </div>
        )}

        {offline && (
          <p role="status" className="anim-rise mb-3 rounded-full bg-[#ff9f0a]/18 px-4 py-2.5 text-center text-sm font-semibold">
            Sin conexión: estás viendo la última copia guardada en este dispositivo. Los cambios necesitan conexión.
          </p>
        )}
        {tab === "home" && !query.isPending && (!query.isError || offline) && subs.length === 0 && (
          <div key="onboarding" className="anim-tab">
            <section aria-label="Empieza aquí" className="relative overflow-hidden rounded-[32px] bg-[#101018] p-6 text-white shadow-2xl">
              <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#0a84ff]/35 blur-3xl" />
              <div aria-hidden className="absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-[#bf5af2]/30 blur-3xl" />
              <div className="relative">
                <h1 className="text-3xl font-extrabold tracking-tight">Tus cobros, en un calendario</h1>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-white/65">
                  Añade un servicio con su importe y el día que te lo cobran. Aparecerá en el calendario y sabrás cuánto te queda por pagar cada mes.
                </p>
                <ol className="mt-5 space-y-2.5 text-sm">
                  {["Toca un servicio de abajo (o añade otro)", "Pon el importe y el día de cobro: solo eso", "Mira el calendario y el total que queda por pagar"].map((step, i) => (
                    <li key={step} className="flex items-center gap-3">
                      <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/14 font-extrabold">{i + 1}</span>
                      <span className="text-white/85">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            <section aria-label="Servicios frecuentes" className="mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <h2 className="text-lg font-extrabold">¿Cuál añades primero?</h2>
              <div className="mt-4">
                <BankImport subs={subs} today={today} fmt={fmt} prominent
                  onAddPreset={(preset, amountCents) => setSheet({ mode: "add", presetDay: null, preset, presetAmountCents: amountCents })} />
              </div>
              <p className="mb-3 mt-5 text-sm font-semibold text-[var(--dim)]">O elige un servicio típico (ya trae su logo):</p>
              <PresetPicker onPick={(preset) => openAdd(preset)} fmt={fmt} />
              <p className="mt-2 text-xs text-[var(--dim)]">Precios orientativos en España: revísalos al añadir, porque cambian según el plan.</p>
              <button type="button" onClick={() => openAdd()}
                className="spring mt-5 w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/35"
                aria-label="Añadir otro servicio">
                + Añadir otro servicio
              </button>
              <button type="button" onClick={() => setTab("manage")} className="spring mt-3 w-full py-1 text-sm font-semibold text-[var(--accent)]">
                O importa tus suscripciones desde un CSV
              </button>
              <p className="mt-3 text-center text-xs leading-relaxed text-[var(--dim)]">
                Los avisos de cobro se ven dentro de la app; para que te avise el móvil, podrás añadir un recordatorio a tu calendario desde la ficha de cada servicio.
              </p>
            </section>
          </div>
        )}

        {tab === "home" && (query.isPending || (query.isError && !offline) || subs.length > 0) && (
          <div key="home" className="anim-tab">
            {/* Panel principal */}
            <section aria-label="Resumen" className="relative overflow-hidden rounded-[32px] bg-[#101018] p-5 text-white shadow-2xl sm:p-6">
              <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#0a84ff]/35 blur-3xl" />
              <div aria-hidden className="absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-[#bf5af2]/30 blur-3xl" />
              <div className="relative">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="shrink-0 text-base font-semibold text-white/65">Suscripciones</h1>
                  {next && (
                    <button
                      type="button"
                      onClick={() => setDetail(next.sub)}
                      className="spring flex min-w-0 items-center gap-2 rounded-full bg-white/12 py-1.5 pl-1.5 pr-3 text-left backdrop-blur"
                      aria-label={`Próximo cobro: ${next.sub.name}, ${fmt(next.amountCents)}, ${relativeDay(next.date, today)}`}
                    >
                      <SubIcon sub={next.sub} size={26} />
                      <span className="min-w-0 text-xs leading-tight">
                        <span className="block max-w-32 truncate font-semibold">{next.sub.name}</span>
                        <span className="whitespace-nowrap text-white/60">{relativeDay(next.date, today)} · {fmt(next.amountCents)}</span>
                      </span>
                    </button>
                  )}
                </div>
                <p className="mt-4 text-sm font-medium text-white/60">{headlineLabel}</p>
                <AnimatedMoney cents={headlineCents} currency={currency} className="block whitespace-nowrap text-5xl font-extrabold tracking-tight sm:text-6xl" />

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <div className="flex gap-1 rounded-full bg-white/10 p-1" role="group" aria-label="Periodo">
                    <button type="button" onClick={() => { setPeriod("month"); goToday(); }} aria-pressed={period === "month" && isCurrentMonth}
                      className={`spring rounded-full px-3.5 py-1.5 text-sm font-semibold ${period === "month" && isCurrentMonth ? "bg-white text-[#101018] shadow" : "text-white/65"}`}>
                      Este mes
                    </button>
                    <button type="button" onClick={() => setPeriod("30d")} aria-pressed={period === "30d"}
                      className={`spring rounded-full px-3.5 py-1.5 text-sm font-semibold ${period === "30d" ? "bg-white text-[#101018] shadow" : "text-white/65"}`}>
                      Próximos 30 días
                    </button>
                  </div>
                  <button type="button" onClick={() => openAdd()}
                    className="spring ml-auto flex min-h-11 items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-lg shadow-[#0a84ff]/40"
                    aria-label="Añadir suscripción">
                    <Icon path="M12 5v14M5 12h14" size={16} /> Añadir
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: "Activas", value: String(active.length) },
                    { label: "Media mensual", value: fmt(Math.round(monthlyEq)) },
                    { label: "Al año", value: fmt(Math.round(monthlyEq * 12)) },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-2xl bg-white/8 px-2 py-2.5 backdrop-blur">
                      <span className="block truncate text-base font-extrabold">{stat.value}</span>
                      <span className="block text-[11px] font-medium text-white/55">{stat.label}</span>
                    </div>
                  ))}
                </div>

                <p className="mt-3 text-xs leading-relaxed text-white/50">
                  La cifra grande es lo que {period === "30d" ? "se cobrará en 30 días" : isPastMonth ? "se cobró ese mes" : isCurrentMonth ? "falta por cobrar este mes" : "se cobrará ese mes"}.
                  La «media mensual» reparte los cobros anuales y trimestrales entre los meses, para comparar.
                </p>
                {period === "month" && total > 0 && (
                  <>
                    <p className="mt-4 text-sm text-white/60">
                      Ya cobrado <strong className="text-white">{fmt(charged)}</strong> de <strong className="text-white">{fmt(total)}</strong>
                      {budgetPct !== null && (budgetPct >= 100
                        ? <> · <strong className="text-[#ff9f0a]">media mensual sobre el presupuesto ({budgetPct}%)</strong></>
                        : <> · media mensual al <strong className="text-white">{budgetPct}%</strong> del presupuesto</>)}
                    </p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/12" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Parte del mes ya cobrada">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#30d158] to-[#64d2ff] transition-all duration-700 ease-out" style={{ width: `${progress}%` }} />
                    </div>
                  </>
                )}
                {period === "30d" && (
                  <p className="mt-4 text-sm text-white/60">{next30.length} {next30.length === 1 ? "cobro" : "cobros"} en los próximos 30 días</p>
                )}
              </div>
            </section>

            {bigSoon.length > 0 && (
              <section aria-label="Cobros grandes en las próximas dos semanas" className="mt-4 space-y-2">
                {bigSoon.map((occ) => {
                  const days = diffDays(occ.date, today);
                  return (
                    <article key={`${occ.sub.id}-${dateKey(occ.date)}`}
                      className="anim-alert relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#ff9f0a] to-[#ff375f] p-5 text-white shadow-xl">
                      <div className="flex items-start gap-3">
                        <SubIcon sub={occ.sub} size={48} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black uppercase tracking-wide text-white/85">
                            Cobro grande {days === 0 ? "hoy" : days === 1 ? "mañana" : `en ${days} días`}
                          </p>
                          <h2 className="text-xl font-extrabold leading-snug">
                            {occ.sub.name}: {fmt(occ.amountCents)}
                            {occ.sub.splitCount > 1 ? " (tu parte)" : ""}
                          </h2>
                          <p className="mt-0.5 text-sm leading-snug text-white/85">
                            Se cobra el {occ.date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
                            {" "}({CYCLE_LABEL[occ.sub.cycle].toLowerCase()}).
                            {days >= 2 ? " Aún estás a tiempo de cancelarlo si no lo quieres." : " Si no lo quieres, cancélalo ya."}
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 grid gap-2 min-[480px]:grid-cols-2">
                        <button type="button" onClick={() => setDetail(occ.sub)}
                          className="spring rounded-2xl bg-white py-3 font-bold text-[#b25e00]"
                          aria-label={`Ver la ficha de ${occ.sub.name} y cómo cancelarla antes del cobro grande`}>
                          Ver ficha y cómo cancelar
                        </button>
                        <button type="button"
                          onClick={() => flash(downloadReminderIcs(occ.sub, today)
                            ? "Recordatorio descargado: ábrelo para añadirlo a tu calendario"
                            : "No se pudo crear el recordatorio")}
                          className="spring rounded-2xl bg-black/25 py-3 font-bold text-white"
                          aria-label={`Añadir un recordatorio en mi calendario antes del cobro de ${occ.sub.name}`}>
                          Recordármelo en mi calendario
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            <section aria-label="Esta semana se cobra" className="anim-rise mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-extrabold">Esta semana se cobra…</h2>
                <span className="text-lg font-extrabold text-[var(--accent)]">{fmt(weekTotal)}</span>
              </div>
              {weekOccurrences.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--dim)]">Nada en los próximos 7 días. Semana tranquila.</p>
              ) : (
                <ul className="mt-3 space-y-1">
                  {weekOccurrences.slice(0, 6).map((occ) => (
                    <li key={`${occ.sub.id}-${dateKey(occ.date)}`}>
                      <button type="button" onClick={() => setDetail(occ.sub)}
                        className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[var(--surface-2)]"
                        aria-label={`Ver ficha de ${occ.sub.name}, se cobra ${relativeDay(occ.date, today)}, ${fmt(occ.amountCents)}`}>
                        <SubIcon sub={occ.sub} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{occ.sub.name}</span>
                          <span className="block text-xs capitalize text-[var(--dim)]">
                            {relativeDay(occ.date, today)} · {occ.date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
                          </span>
                        </span>
                        <span className="font-bold">{fmt(occ.amountCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {weekOccurrences.length > 6 && (
                <p className="mt-1 px-2 text-xs text-[var(--dim)]">…y {weekOccurrences.length - 6} cobros más esta semana, en el calendario.</p>
              )}
            </section>

            {trialsSoon.length > 0 && (
              <section aria-label="Pruebas gratuitas que terminan" className="mt-4 space-y-2">
                {trialsSoon.map(({ sub, trial }) => (
                  <button key={sub.id} type="button" onClick={() => setDetail(sub)}
                    className="spring anim-alert flex w-full items-center gap-3 rounded-[24px] bg-[#ff375f]/14 p-4 text-left shadow-sm"
                    aria-label={`Aviso: la prueba gratuita de ${sub.name} termina ${relativeDay(trial, today)}`}>
                    <SubIcon sub={sub} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-extrabold leading-snug">
                        Ojo: la prueba gratuita de {sub.name} termina {relativeDay(trial, today)}
                      </span>
                      <span className="block text-sm leading-snug text-[var(--dim)]">
                        Si no la cancelas antes, empezarán a cobrarte. Toca para ver cómo cancelarla.
                      </span>
                    </span>
                    <Chevron dir="right" />
                  </button>
                ))}
              </section>
            )}

            <section aria-label="Encontrar suscripciones olvidadas" className="mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <h2 className="font-extrabold">¿Te falta alguna por apuntar?</h2>
              <p className="mb-3 mt-1 text-sm text-[var(--dim)]">Sube tu extracto y te propongo las que se repiten cada mes.</p>
              <BankImport subs={subs} today={today} fmt={fmt} prominent
                onAddPreset={(preset, amountCents) => setSheet({ mode: "add", presetDay: null, preset, presetAmountCents: amountCents })} />
            </section>

            {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).length > 0 && (
              <section aria-label="Avisos importantes" className="mt-4 space-y-2">
                <p className="px-1 text-xs text-[var(--dim)]">Estos avisos solo se ven al abrir la app, no son notificaciones del móvil. En la ficha de cada servicio puedes añadir un recordatorio a tu calendario.</p>
                {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).slice(0, 3).map((alert) => (
                  <button key={alert.id} type="button" onClick={() => setDetail(alert.sub)}
                    className={`spring anim-alert flex w-full items-center gap-3 rounded-[24px] p-4 text-left shadow-sm ${
                      alert.tone === "red" ? "bg-[#ff375f]/12" : alert.tone === "amber" ? "bg-[#ff9f0a]/14" : alert.tone === "green" ? "bg-[#30d158]/12" : "bg-[#0a84ff]/12"
                    }`}
                    aria-label={`Ver aviso: ${alert.title}`}>
                    <SubIcon sub={alert.sub} size={38} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold leading-snug">{alert.title}</span>
                      <span className="block text-sm leading-snug text-[var(--dim)]">{alert.detail}</span>
                    </span>
                    <Chevron dir="right" />
                  </button>
                ))}
                {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).length > 3 && (
                  <button type="button" onClick={() => setTab("analysis")} className="spring w-full py-1 text-sm font-semibold text-[var(--accent)]">
                    Ver los {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).length} avisos en Análisis
                  </button>
                )}
              </section>
            )}

            {sharedActive.length > 0 && (
              <button type="button" onClick={() => setTab("analysis")}
                className="spring card-lift mt-4 flex w-full items-center gap-3 rounded-[28px] bg-[#101018] p-4 text-left text-white shadow-xl"
                aria-label={`Ver el resumen compartido para enviar${sharedNames[0] ? ` a ${sharedNames[0]}` : ""} en Análisis`}>
                <span className="flex -space-x-2">
                  {sharedActive.slice(0, 3).map((sub) => <SubIcon key={sub.id} sub={sub} size={36} />)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    Compartidas{sharedNames.length ? ` con ${sharedNames.join(", ")}` : ""}
                  </span>
                  <span className="block text-sm text-white/60">
                    {sharedBalanceMonthly > 0
                      ? `Te deben ${fmt(Math.round(sharedBalanceMonthly))}/mes de media`
                      : sharedBalanceMonthly < 0
                        ? `Debes ${fmt(Math.round(-sharedBalanceMonthly))}/mes de media`
                        : "Estáis en paz este mes"}
                    {" · "}resumen listo para enviar
                  </span>
                </span>
                <Chevron dir="right" />
              </button>
            )}

            {/* Calendario */}
            <section aria-label="Calendario de cobros" className="calendar-paper relative mt-5 rounded-b-[28px] rounded-t-lg p-4 pt-7 text-[#14141c] [perspective:1400px] sm:p-5 sm:pt-8">
              <div aria-hidden className="absolute -top-3 left-0 right-0 flex justify-around px-6">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className="block h-7 w-3.5 rounded-full border-[3px] border-[#b9b9c4] bg-transparent shadow-sm" />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-2xl font-extrabold tracking-tight">{monthName(view.y, view.m)}</h2>
                <div className="flex items-center gap-1.5">
                  {!isCurrentMonth && (
                    <button type="button" onClick={goToday} className="spring min-h-11 rounded-full bg-black/5 px-4 text-sm font-semibold text-[var(--accent)]">Hoy</button>
                  )}
                  <button type="button" onClick={() => moveMonth(-1)} aria-label="Mes anterior" className="spring flex h-11 w-11 items-center justify-center rounded-full bg-black/5"><Chevron dir="left" /></button>
                  <button type="button" onClick={() => moveMonth(1)} aria-label="Mes siguiente" className="spring flex h-11 w-11 items-center justify-center rounded-full bg-black/5"><Chevron dir="right" /></button>
                </div>
              </div>

              <div key={`${view.y}-${view.m}`}
                className={`${direction === 1 ? "anim-month-next" : "anim-month-prev"} [touch-action:pan-y]`}
                style={{
                  transform: dragX !== 0
                    ? `translateX(${dragX * 0.38}px) rotateY(${dragX * -0.045}deg)`
                    : undefined,
                  transition: dragX !== 0 ? "none" : "transform 0.38s cubic-bezier(0.32, 0.72, 0, 1)",
                  opacity: dragX !== 0 ? 1 - Math.min(0.22, Math.abs(dragX) / 420) : undefined,
                }}
                onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
                <div className="mt-4 grid grid-cols-7 text-center text-xs font-bold uppercase tracking-wide text-[#9a9aa6]" aria-hidden>
                  {["L", "M", "X", "J", "V", "S", "D"].map((d, i) => <span key={i} className="py-1">{d}</span>)}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
                  {Array.from({ length: dim }, (_, i) => i + 1).map((day) => {
                    const list = chargesByDay.get(day) ?? [];
                    const date = new Date(view.y, view.m, day);
                    const isToday = isCurrentMonth && day === today.getDate();
                    const isPast = date < startOfDay(today);
                    const isSelected = day === selectedDay;
                    const dayTotal = sumOccurrences(list);
                    return (
                      <button key={day} type="button" onClick={() => setSelectedDay(day)}
                        aria-label={`Día ${day}${list.length ? `, ${list.length} ${list.length === 1 ? "cobro" : "cobros"} por ${fmt(dayTotal)}` : ", sin cobros"}${isToday ? ", hoy" : ""}`}
                        aria-pressed={isSelected}
                        className={`spring flex min-h-[70px] flex-col items-center gap-1 rounded-2xl px-0.5 pb-1.5 pt-1.5 sm:min-h-[84px] ${isSelected ? "bg-[var(--accent)]/14 ring-2 ring-[var(--accent)]" : ""}`}>
                        <span className={`flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold ${isToday ? "today-ring bg-[var(--accent)] text-white" : isPast ? "text-[#b0b0ba]" : ""}`}>{day}</span>
                        <span className="flex flex-wrap items-center justify-center gap-0.5">
                          {list.slice(0, 3).map((occ, idx) => (
                            <SubIcon key={`${occ.sub.id}-${idx}`} sub={occ.sub} size={20} dimmed={isPast} delay={idx * 70} />
                          ))}
                          {list.length > 3 && <span className="text-[10px] font-bold text-[#9a9aa6]">+{list.length - 3}</span>}
                        </span>
                        {list.length > 0 && <span className={`text-[9px] font-bold leading-none ${isPast ? "text-[#b0b0ba]" : "text-[#6e6e7e]"}`}>{fmt(dayTotal)}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mt-2 text-center text-xs text-[#9a9aa6]">Desliza para pasar la hoja · Toca un día para ver sus cobros</p>
            </section>

            {/* Isla detalle del día */}
            <section key={`${view.y}-${view.m}-${selectedDay}`} aria-label={`Cobros del ${selectedDay}`}
              className="anim-island mt-4 overflow-hidden rounded-[28px] bg-[#101018] p-5 text-white shadow-xl">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-bold capitalize">
                  {selectedDate.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
                </h2>
                {selectedCharges.length > 0 && <span className="text-lg font-extrabold">{fmt(selectedTotal)}</span>}
              </div>
              {selectedCharges.length === 0 ? (
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-sm text-white/60">Sin cobros este día</p>
                  <button type="button" onClick={() => openAdd(undefined, selectedDay)} className="spring shrink-0 rounded-full bg-white/12 px-3.5 py-1.5 text-sm font-semibold">
                    + Añadir aquí
                  </button>
                </div>
              ) : (
                <ul className="mt-3 space-y-1">
                  {selectedCharges.map((occ, idx) => (
                    <li key={`${occ.sub.id}-${idx}`} className="anim-rise" style={{ animationDelay: `${idx * 70}ms` }}>
                      <button type="button" onClick={() => setDetail(occ.sub)}
                        className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-white/8"
                        aria-label={`Ver ficha de ${occ.sub.name}, ${fmt(occ.amountCents)}`}>
                        <SubIcon sub={occ.sub} size={38} dimmed={selectedDate < startOfDay(today)} delay={idx * 70} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{occ.sub.name}</span>
                          <span className="block truncate text-xs text-white/55">
                            {occ.sub.category} · {CYCLE_LABEL[occ.sub.cycle]}
                            {selectedDate < startOfDay(today) ? " · ya cobrado" : selectedDate.getTime() === startOfDay(today).getTime() ? " · se cobra hoy" : ""}
                            {occ.sub.paymentMethod ? ` · ${occ.sub.paymentMethod}` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block font-bold">{occ.sub.variableAmount ? "≈" : ""}{fmt(occ.amountCents)}</span>
                          {occ.sub.splitCount > 1 && <span className="block text-[11px] text-white/50">tu parte</span>}
                        </span>
                      </button>
                      {selectedDate <= startOfDay(today) && (
                        <span className="flex flex-wrap items-center gap-1.5 px-2 pb-2">
                          {occ.recordStatus && (
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                              occ.recordStatus === "paid" ? "bg-[#30d158]/25 text-[#7be495]"
                              : occ.recordStatus === "failed" ? "bg-[#ff375f]/25 text-[#ff8fab]"
                              : "bg-white/15 text-white/70"}`}>
                              {occ.recordStatus === "paid" ? "PAGADO" : occ.recordStatus === "failed" ? "FALLÓ" : "SALTADO"}
                            </span>
                          )}
                          {([
                            { st: "paid" as const, label: "Pagado" },
                            { st: "failed" as const, label: "Falló" },
                            { st: "skipped" as const, label: "Saltado" },
                          ]).map((b) => (
                            <button key={b.st} type="button"
                              onClick={() => chargeRecordMutation.mutate({
                                sub: occ.sub, date: occ.date,
                                status: occ.recordStatus === b.st ? null : b.st,
                                amountCents: occ.amountCents,
                              })}
                              aria-pressed={occ.recordStatus === b.st}
                              aria-label={`Marcar el cobro de ${occ.sub.name} como ${b.label.toLowerCase()}`}
                              className={`spring rounded-full px-2.5 py-1 text-[11px] font-bold ${occ.recordStatus === b.st ? "bg-white text-[#101018]" : "bg-white/12 text-white/75"}`}>
                              {b.label}
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {query.isPending ? (
              <p className="mt-8 text-center text-[var(--dim)]">Cargando tus suscripciones…</p>
            ) : query.isError ? (
              <div className="mt-8 text-center">
                <p className="text-[var(--dim)]">No se pudieron cargar las suscripciones.</p>
                <button type="button" onClick={() => query.refetch()} className="spring mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-white">Reintentar</button>
              </div>
            ) : subs.length === 0 ? (
              <section className="anim-rise mt-6 rounded-[28px] bg-[var(--surface)] p-6 text-center shadow-sm">
                <h2 className="text-xl font-extrabold">Aún no hay suscripciones</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--dim)]">
                  Añade tus servicios y aparecerán en el calendario el día que te cobran, con avisos, presupuesto y análisis de gasto.
                </p>
                <div className="mt-5 text-left">
                  <PresetPicker onPick={(preset) => openAdd(preset)} fmt={fmt} />
                </div>
                <button type="button" onClick={() => setTab("manage")} className="spring mt-5 text-sm font-semibold text-[var(--accent)]">
                  O importa un archivo CSV desde Gestionar
                </button>
              </section>
            ) : (
              <>
                <section aria-label="Próximos cobros" className="mt-6">
                  <SectionTitle action={
                    <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1" role="group" aria-label="Ordenar próximos cobros">
                      <button type="button" onClick={() => setSort("date")} aria-pressed={sort === "date"}
                        className={`spring rounded-full px-3 py-1 text-xs font-semibold ${sort === "date" ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>Por fecha</button>
                      <button type="button" onClick={() => setSort("amount")} aria-pressed={sort === "amount"}
                        className={`spring rounded-full px-3 py-1 text-xs font-semibold ${sort === "amount" ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>Por importe</button>
                    </div>
                  }>Próximos</SectionTitle>
                  <ul className="mt-2 overflow-hidden rounded-[28px] bg-[var(--surface)] shadow-sm">
                    {displayedUpcoming.map((occ, idx) => (
                      <li key={`${occ.sub.id}-${dateKey(occ.date)}`} className={idx > 0 ? "border-t border-[var(--border)]" : ""}>
                        <button type="button" onClick={() => setDetail(occ.sub)}
                          className="spring flex w-full items-center gap-3 px-4 py-3 text-left"
                          aria-label={`Ver ficha de ${occ.sub.name}, próximo cobro ${relativeDay(occ.date, today)}, ${fmt(occ.amountCents)}`}>
                          <SubIcon sub={occ.sub} size={40} delay={idx * 50} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{occ.sub.name}</span>
                            <span className="block truncate text-xs capitalize text-[var(--dim)]">
                              {occ.date.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })} · {diffDays(occ.date, today) < 30 ? relativeDay(occ.date, today) : `en ${diffDays(occ.date, today)} días`} · {occ.sub.category}
                            </span>
                          </span>
                          <span className="text-right">
                            <span className="block font-bold">{fmt(occ.amountCents)}</span>
                            <span className="block text-[11px] text-[var(--dim)]">{CYCLE_SHORT[occ.sub.cycle]}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {displayedUpcoming.length === 0 && (
                      <li className="px-4 py-5 text-center text-sm text-[var(--dim)]">
                        {period === "30d" ? "Ningún cobro en los próximos 30 días." : "Todas tus suscripciones están pausadas o canceladas."}
                      </li>
                    )}
                  </ul>
                </section>

                {inactive.length > 0 && (
                  <button type="button" onClick={() => setTab("manage")}
                    className="spring card-lift mt-4 flex w-full items-center gap-3 rounded-[28px] bg-[var(--surface)] p-4 text-left shadow-sm"
                    aria-label={`Ver ${inactive.length} ${inactive.length === 1 ? "suscripción pausada o cancelada" : "suscripciones pausadas o canceladas"} en Gestionar`}>
                    <span className="flex -space-x-2">
                      {inactive.slice(0, 3).map((sub) => <SubIcon key={sub.id} sub={sub} size={34} dimmed />)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{inactive.length} {inactive.length === 1 ? "pausada o cancelada" : "pausadas o canceladas"}</span>
                      <span className="block text-sm text-[var(--dim)]">
                        Te ahorras {fmt(Math.round(inactive.reduce((s, x) => s + monthlyEquivalent(x), 0)))}/mes
                      </span>
                    </span>
                    <Chevron dir="right" />
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {tab === "analysis" && (
          <AnalysisSection
            subs={subs} active={active} inactive={inactive} alerts={alerts} today={today}
            settings={settings} currency={currency} fmt={fmt}
            priceChanges={priceChanges}
            onOpen={setDetail} onAdd={() => openAdd()}
            onSaveSettings={(s) => settingsMutation.mutate(s)}
            savingSettings={settingsMutation.isPending}
            onFlash={flash} onMarkUsed={(sub) => markUsedMutation.mutate(sub)}
          />
        )}
        {tab === "manage" && (
          <ManageSection
            subs={subs} today={today} fmt={fmt}
            trash={trashQuery.data?.trash ?? []}
            onOpen={setDetail} onAdd={() => openAdd()}
            onStatus={(sub, status) => statusMutation.mutate({ sub, status })}
            onCancelUntil={(sub, until) => cancelUntilMutation.mutate({ sub, until })}
            onDelete={(sub) => deleteMutation.mutate(sub)}
            busy={statusMutation.isPending || cancelUntilMutation.isPending || deleteMutation.isPending}
            onImport={async (rows) => { await importMutation.mutateAsync(rows); }}
            importing={importMutation.isPending}
            onRestore={(id) => restoreMutation.mutate(id)}
            onPurge={(id) => purgeMutation.mutate(id)}
            onFlash={flash}
            onInvalidate={invalidate}
            onAddPreset={(preset, amountCents) => setSheet({ mode: "add", presetDay: null, preset, presetAmountCents: amountCents })}
          />
        )}
        {tab === "account" && <AccountSection onFlash={flash} />}
      </main>

      {/* Navegación flotante tipo isla dinámica */}
      <nav aria-label="Secciones" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-safe">
        <div className="pointer-events-auto mb-3 flex max-w-full items-center gap-0.5 rounded-full bg-[#101018]/92 p-1.5 text-white shadow-2xl backdrop-blur-xl">
          {([
            { id: "home" as Tab, label: "Inicio", path: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9" },
            { id: "analysis" as Tab, label: "Análisis", path: "M5 20V10M12 20V4M19 20v-7" },
          ]).map((item) => (
            <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-pressed={tab === item.id}
              aria-label={item.id === "analysis" && alerts.length ? `Análisis, ${alerts.length} avisos` : item.label}
              className={`spring relative flex items-center gap-0.5 min-h-12 rounded-full px-2 py-3 text-xs font-semibold min-[420px]:gap-1.5 min-[420px]:px-3.5 min-[420px]:text-sm ${tab === item.id ? "bg-white text-[#101018]" : "text-white/65"}`}>
              <span className={tab === item.id ? "anim-nav-pop" : ""}><Icon path={item.path} size={16} /></span>
              <span>{item.label}</span>
              {item.id === "analysis" && alerts.length > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff375f] px-1 text-[11px] font-black text-white">{alerts.length}</span>
              )}
            </button>
          ))}
          <button type="button" onClick={() => openAdd()} aria-label="Añadir suscripción"
            className="spring mx-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-lg shadow-[#0a84ff]/45 min-[420px]:h-12 min-[420px]:w-12">
            <Icon path="M12 5v14M5 12h14" size={20} />
          </button>
          <button type="button" onClick={() => setTab("manage")} aria-pressed={tab === "manage"} aria-label="Gestionar"
            className={`spring flex items-center gap-0.5 min-h-12 rounded-full px-2 py-3 text-xs font-semibold min-[420px]:gap-1.5 min-[420px]:px-3.5 min-[420px]:text-sm ${tab === "manage" ? "bg-white text-[#101018]" : "text-white/65"}`}>
            <span className={tab === "manage" ? "anim-nav-pop" : ""}><Icon path="M4 7h16M4 12h16M4 17h10" size={16} /></span>
            <span>Gestionar</span>
          </button>
          <button type="button" onClick={() => setTab("account")} aria-pressed={tab === "account"} aria-label="Cuenta y hogar"
            className={`spring flex min-h-12 items-center rounded-full p-1.5 ${tab === "account" ? "bg-white" : ""}`}>
            <Avatar name={user?.name ?? "?"} photoUrl={user?.photoUrl} size={32} />
          </button>
        </div>
      </nav>

      {detailSub && !sheet && (
        <DetailSheet
          sub={detailSub} today={today} fmt={fmt} currency={currency}
          priceChanges={priceChanges.filter((x) => x.subscriptionId === detailSub.id)}
          chargeRecords={chargeRecords.filter((x) => x.subscriptionId === detailSub.id)}
          attachments={attachments.filter((x) => x.subscriptionId === detailSub.id)}
          onClose={() => setDetail(null)}
          onEdit={() => setSheet({ mode: "edit", sub: detailSub })}
          onStatus={(status, pauseUntil) => statusMutation.mutate({ sub: detailSub, status, pauseUntil })}
          onCancelUntil={(until) => cancelUntilMutation.mutate({ sub: detailSub, until })}
          onDuplicate={() => duplicateMutation.mutate(detailSub)}
          onMarkCharge={(date, status, amountCents) => chargeRecordMutation.mutate({ sub: detailSub, date, status, amountCents })}
          onPriceChange={(newCents, effectiveDate) => priceChangeMutation.mutate({ sub: detailSub, newCents, effectiveDate })}
          onMarkUsed={() => markUsedMutation.mutate(detailSub)}
          onFlash={flash}
          onInvalidate={invalidate}
          busy={statusMutation.isPending || duplicateMutation.isPending || cancelUntilMutation.isPending}
        />
      )}
      {sheet && (
        <SubscriptionSheet
          key={sheet.mode === "edit" ? `edit-${sheet.sub.id}` : `add-${sheet.preset?.name ?? "blank"}-${sheet.presetAmountCents ?? ""}`}
          sheet={sheet} currency={currency} existing={subs}
          onClose={() => setSheet(null)}
          onSaved={(msg, deleted) => { invalidate(); setSheet(null); flash(msg, deleted ? () => recreateMutation.mutate(deleted) : undefined); }}
        />
      )}
    </div>
  );
}
