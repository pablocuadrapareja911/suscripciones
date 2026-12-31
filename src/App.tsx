// SubCalendar: pantalla principal y navegación.
// El resto vive en módulos: types, catalog, lib (motor), alerts, csv, ui
// y sections/ (Análisis, Gestionar y las fichas).
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isEffectivelyActive, personalAmount as enginePersonal, sumOccurrences } from "./engine";
import { api, APP_VERSION } from "./api";
import { AnalysisSection } from "./sections/AnalysisSection";
import { ManageSection } from "./sections/ManageSection";
import { PresetPicker } from "./sections/PresetPicker";
import { BankImport } from "./sections/BankImport";
import { DetailSheet } from "./sections/DetailSheet";
import { SubscriptionSheet } from "./sections/SubscriptionSheet";
import type { Sub, Settings, Status, Tab, Preset, Occurrence, PriceChange, ChargeRecord, Attachment, Payload, SheetState } from "./types";
import { CYCLE_LABEL, CYCLE_SHORT } from "./catalog";
import { annualDeltaVsStart, fmtFor, configureEngine, getRates, getPriceChanges, isPayerMe, originalAmount, startOfDay, daysInMonth, diffDays, parseDateKey, dateKey, cancelledEndMarkersBetween, monthlyEquivalent, occurrencesBetween, nextCharge, relativeDay, shortDate, monthName, payloadFromSub } from "./lib";
import { BIG_CHARGE_WARN_DAYS, buildAlerts, downloadAllIcs, downloadReminderIcs, isBigCharge } from "./alerts";
import { expandedDayOrigin, pageTurnDecision } from "./presentation";
import { AnimatedMoney, SubIcon, Icon, Chevron, SectionTitle } from "./ui";
import { AccountSection, Avatar, useAuth } from "./auth";
import { useBodyScrollLock } from "./scroll-lock";
import {
  HOUSEHOLD_CHANGED_EVENT, mergeStartupSnapshot, ownerKeyFor,
  readStartupSnapshot, shouldFetchExtras, shouldFetchTrash,
  writeStartupSnapshot, type StartupSnapshot,
} from "./startup-cache";
import { getLocale, t, categoryLabel, getLang } from "./i18n";

export function App() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const today = useMemo(() => new Date(), []);
  const [tab, setTab] = useState<Tab>("home");
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState(today.getDate());
  const [sheet, setSheet] = useState<SheetState>(null);
  const [detail, setDetail] = useState<Sub | null>(null);
  const [sort, setSort] = useState<"date" | "amount">("date");
  const [period, setPeriod] = useState<"month" | "30d">("month");
  const [notice, setNotice] = useState<{ msg: string; undo?: () => void } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  // Hoja del calendario que sigue al dedo (vídeo de Rema): arrastre
  // con velocidad, sombra de página y al soltar voltea o vuelve con
  // muelle. Ratón y dedo, con Pointer Events.
  const [dragX, setDragX] = useState(0);
  const [draggingPage, setDraggingPage] = useState(false);
  const [turningPage, setTurningPage] = useState(false);
  const pageGesture = useRef<{
    pointerId: number; startX: number; startY: number;
    lastX: number; lastT: number; velocityX: number;
    locked: boolean; abandoned: boolean; width: number;
  } | null>(null);
  const suppressPageClickUntil = useRef(0);
  const pageTurnTimer = useRef<number | null>(null);
  // Día con varios cobros expandido sobre el calendario.
  const [expandedDay, setExpandedDay] = useState<number | null>(null);
  // Hoja vieja enrollándose al cambiar de mes (vídeo de Rema).
  const [rolling, setRolling] = useState<{ y: number; m: number; dir: 1 | -1; key: number } | null>(null);
  const rollTimer = useRef<number | null>(null);
  const startRoll = (fromY: number, fromM: number, dir: 1 | -1) => {
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    setRolling({ y: fromY, m: fromM, dir, key: Date.now() });
    rollTimer.current = window.setTimeout(() => setRolling(null), 920);
  };
  // Hoja de recordatorios de renovación (captura Renewly).
  const [remindersOpen, setRemindersOpen] = useState(false);
  // Con cualquier hoja abierta el fondo no se mueve (fallo del vídeo de Pablo).
  useBodyScrollLock(remindersOpen);
  const [reminderChoice, setReminderChoice] = useState(1);
  const [savingReminders, setSavingReminders] = useState(false);
  // En iPhone, la web añadida a pantalla de inicio puede reabrirse
  // con la versión antigua en memoria y no enterarse de la nueva.
  // Al abrir y al volver a primer plano se comprueba si el servidor
  // ya sirve otro paquete; si es así, se ofrece actualizar.
  const [updateAvailable, setUpdateAvailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const current = document.querySelector<HTMLScriptElement>('script[src*="assets/index-"]')?.src ?? "";
        const currentName = current.match(/assets\/index-[^"/]+\.js/)?.[0];
        if (!currentName) return;
        const res = await fetch(`./index.html?actualizacion=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const html = await res.text();
        const servedName = html.match(/assets\/index-[^"/]+\.js/)?.[0];
        if (!cancelled && servedName && servedName !== currentName) setUpdateAvailable(true);
      } catch { /* sin conexión: se sigue con esta versión */ }
    };
    // Diferida: no compite con los datos de Inicio al abrir; el
    // aviso de versión nueva puede esperar unos segundos.
    const firstCheck = window.setTimeout(() => { void check(); }, 3_000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    // pageshow al cargar es la apertura normal (ya va diferida);
    // solo interesa al volver de la caché de atrás/adelante.
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) void check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      window.clearTimeout(firstCheck);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // Arranque rápido: Inicio se pinta al instante con la última
  // copia guardada en este dispositivo y se actualiza sola cuando
  // llega lo nuevo. Las peticiones salen en paralelo con la
  // comprobación de sesión (auth.tsx ya no bloquea si hay sesión
  // conocida); papelera y extras no bloquean Inicio.
  const [cached, setCached] = useState<StartupSnapshot | null>(() =>
    readStartupSnapshot(window.localStorage, ownerKeyFor(user)));
  useEffect(() => {
    const onHouseholdChanged = () => setCached(null);
    window.addEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged);
    return () => window.removeEventListener(HOUSEHOLD_CHANGED_EVENT, onHouseholdChanged);
  }, []);
  const query = useQuery({ queryKey: ["subscriptions"], queryFn: () => api.listSubscriptions({}) });
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const extrasQuery = useQuery({
    queryKey: ["extras"],
    queryFn: () => api.listExtras({}),
    enabled: shouldFetchExtras({
      tab,
      detailOpen: detail !== null,
      homeDataSettled: query.isSuccess || query.isError,
    }),
  });
  const trashQuery = useQuery({
    queryKey: ["trash"],
    queryFn: () => api.listTrash({}),
    enabled: shouldFetchTrash(tab),
  });
  const offline = query.isError && cached !== null;
  const subs = query.data?.subscriptions ?? cached?.subs ?? [];
  const defaultSettings: Settings = {
    budgetCents: null, currency: "EUR", paydayDay: null, email: "",
    weeklySummary: false, usdRateMilli: 920, gbpRateMilli: 1170,
  };
  const settings: Settings = settingsQuery.data ?? cached?.settings ?? defaultSettings;
  const currency = settings.currency;
  const fmt = useMemo(() => fmtFor(currency), [currency, getLang()]); // getLang: el formato de moneda sigue al idioma
  const priceChanges: PriceChange[] = extrasQuery.data?.priceChanges
    ?? cached?.priceChanges ?? [];
  const chargeRecords: ChargeRecord[] = extrasQuery.data?.chargeRecords
    ?? cached?.chargeRecords ?? [];
  const attachments: Attachment[] = extrasQuery.data?.attachments ?? [];
  // Alimenta el motor único antes de cualquier cálculo de este render.
  configureEngine(
    { base: currency, usdRateMilli: settings.usdRateMilli, gbpRateMilli: settings.gbpRateMilli },
    priceChanges,
    chargeRecords,
  );
  const cachedRef = useRef(cached);
  cachedRef.current = cached;
  useEffect(() => {
    if (query.data && settingsQuery.data) {
      // Si extras aún no llegó (va diferido), la copia conserva los
      // extras anteriores en vez de guardar listas vacías.
      const snapshot = mergeStartupSnapshot(cachedRef.current, {
        subs: query.data.subscriptions,
        settings: settingsQuery.data,
        extras: extrasQuery.data ?? null,
        ownerKey: ownerKeyFor(user),
        now: Date.now(),
      });
      setCached(snapshot);
      writeStartupSnapshot(window.localStorage, snapshot);
    }
    // user solo aporta la dueña de la copia; no debe re-guardar al
    // refrescarse el perfil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data, settingsQuery.data, extrasQuery.data]);
  const active = subs.filter((s) => isEffectivelyActive(s, today));
  const inactive = subs.filter((s) => !isEffectivelyActive(s, today));
  const alerts = buildAlerts(subs, today, fmt);

  // Mantén la ficha abierta sincronizada si cambian los datos guardados.
  const detailSub = detail ? subs.find((s) => s.id === detail.id) ?? null : null;

  const isCurrentMonth = view.y === today.getFullYear() && view.m === today.getMonth();
  const chargesFor = (y: number, m: number) => {
    const map = new Map<number, Occurrence[]>();
    const monthStart = new Date(y, m, 1);
    const monthEnd = new Date(y, m + 1, 0);
    const monthOcc = occurrencesBetween(subs, monthStart, monthEnd);
    for (const occ of monthOcc) {
      map.set(occ.date.getDate(), [...(map.get(occ.date.getDate()) ?? []), occ]);
    }
    // Canceladas: su último día sigue saliendo marcado, sin sumar.
    for (const marker of cancelledEndMarkersBetween(subs, monthStart, monthEnd)) {
      const day = marker.date.getDate();
      const list = map.get(day) ?? [];
      if (!list.some((o) => o.sub.id === marker.sub.id)) map.set(day, [...list, marker]);
    }
    for (const list of map.values()) list.sort((a, b) => b.amountCents - a.amountCents);
    return map;
  };
  const chargesByDay = chargesFor(view.y, view.m);

  const { total, charged, remaining } = (() => {
    let t = 0, c = 0, r = 0;
    for (const list of chargesByDay.values()) {
      for (const occ of list) {
        if (occ.cancelledEnd || occ.recordStatus === "skipped" || occ.recordStatus === "failed") continue;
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
    ? t("Se cobrará en los próximos 30 días")
    : isCurrentMonth
      ? t("Queda por pagar este mes")
      : isPastMonth
        ? t("Cobrado en {0}", monthName(view.y, view.m).split(" ")[0]?.toLowerCase())
        : t("Se cobrará en {0}", monthName(view.y, view.m).split(" ")[0]?.toLowerCase());

  const moveMonth = (delta: 1 | -1) => {
    setExpandedDay(null);
    setPeriod("month");
    startRoll(view.y, view.m, delta);
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
    setSelectedDay(1);
  };
  const goToday = () => {
    setExpandedDay(null);
    const dir = view.y * 12 + view.m < today.getFullYear() * 12 + today.getMonth() ? 1 : -1;
    if (!isCurrentMonth) startRoll(view.y, view.m, dir);
    setView({ y: today.getFullYear(), m: today.getMonth() });
    setSelectedDay(today.getDate());
  };
  const onPagePointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pageTurnTimer.current) window.clearTimeout(pageTurnTimer.current);
    setTurningPage(false);
    pageGesture.current = {
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      lastX: e.clientX, lastT: e.timeStamp, velocityX: 0,
      locked: false, abandoned: false,
      width: e.currentTarget.getBoundingClientRect().width || 360,
    };
  };
  const onPagePointerMove = (e: PointerEvent<HTMLElement>) => {
    const g = pageGesture.current;
    if (!g || g.pointerId !== e.pointerId || g.abandoned) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.locked) {
      // Vertical claro: es scroll de la página, no tocar la hoja.
      if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.6) {
        g.abandoned = true;
        return;
      }
      if (Math.abs(dx) <= 6 || Math.abs(dx) < Math.abs(dy) * 0.8) return;
      g.locked = true;
      setDraggingPage(true);
      setExpandedDay(null);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura, el gesto sigue */ }
    }
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) g.velocityX = (e.clientX - g.lastX) / dt;
    g.lastX = e.clientX;
    g.lastT = e.timeStamp;
    // La hoja sigue al dedo con resistencia elástica al final.
    const limit = g.width * 0.72;
    const eased = Math.sign(dx) * limit * (1 - Math.exp(-Math.abs(dx) / limit));
    setDragX(eased);
  };
  const endPageGesture = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const g = pageGesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    pageGesture.current = null;
    if (!g.locked) return;
    setDraggingPage(false);
    suppressPageClickUntil.current = Date.now() + 350;
    const velocityX = e.timeStamp - g.lastT > 90 ? 0 : g.velocityX;
    const decision = cancelled ? 0 : pageTurnDecision(dragX, velocityX, g.width);
    if (decision === 0) {
      // Vuelve a su sitio con muelle (transición en el estilo).
      setDragX(0);
      return;
    }
    // La hoja termina de salir y entra el mes nuevo volteando.
    setTurningPage(true);
    setDragX(decision === 1 ? -g.width * 0.62 : g.width * 0.62);
    pageTurnTimer.current = window.setTimeout(() => {
      moveMonth(decision);
      setDragX(0);
      setTurningPage(false);
    }, 190);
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
      status === "cancelled"
        ? await api.updateSubscription({ id: sub.id, ...payloadFromSub(sub), status: "cancelled", active: false, endDate: dateKey(nextCharge(sub, today) ?? new Date(today.getFullYear(), today.getMonth() + 1, today.getDate())), statusEffectiveDate: dateKey(today) })
        : await api.setSubscriptionStatus({ id: sub.id, status, pauseUntil: pauseUntil ?? null, statusEffectiveDate: dateKey(today) }),
    onSuccess: (_data, vars) => {
      invalidate();
      const prev = vars.sub.status;
      flash(
        vars.status === "active" ? `${vars.sub.name} reactivada` : vars.status === "paused" ? (vars.pauseUntil ? t("{0} pausada hasta el {1}", vars.sub.name, shortDate(parseDateKey(vars.pauseUntil) ?? today)) : t("{0} pausada: no se cobrará", vars.sub.name)) : t("{0} marcada como cancelada (solo en esta app)", vars.sub.name),
        prev !== vars.status ? () => {
          void api.updateSubscription({ id: vars.sub.id, ...payloadFromSub(vars.sub), statusEffectiveDate: dateKey(today) }).then(() => { invalidate(); flash(t("Cambio deshecho")); });
        } : undefined,
      );
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo cambiar el estado")),
  });
  const cancelUntilMutation = useMutation({
    mutationFn: async ({ sub, until }: { sub: Sub; until: string }) =>
      await api.updateSubscription({ id: sub.id, ...payloadFromSub(sub), status: "cancelled", active: false, endDate: until, statusEffectiveDate: dateKey(today) }),
    onSuccess: (_data, vars) => {
      invalidate();
      flash(t("{0} cancelada, con acceso hasta el {1}", vars.sub.name, shortDate(parseDateKey(vars.until) ?? today)), () => {
        void api.updateSubscription({ id: vars.sub.id, ...payloadFromSub(vars.sub), statusEffectiveDate: dateKey(today) }).then(() => { invalidate(); flash(t("Cancelación deshecha")); });
      });
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo cancelar")),
  });
  const recreateMutation = useMutation({
    mutationFn: async (payload: Payload) => await api.createSubscription(payload),
    onSuccess: () => { invalidate(); flash(t("Suscripción recuperada")); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo recuperar")),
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
    onSuccess: () => { invalidate(); flash(t("Copia creada en pausa para que la revises")); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo duplicar")),
  });
  const settingsMutation = useMutation({
    mutationFn: async (nextSettings: Settings) => await api.updateSettings(nextSettings),
    onSuccess: () => { invalidate(); flash(t("Ajustes guardados")); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudieron guardar los ajustes")),
  });
  const importMutation = useMutation({
    mutationFn: async (rows: Payload[]) => await api.importSubscriptions({ subscriptions: rows }),
    onSuccess: (data) => { invalidate(); flash(`${data.imported} ${data.imported === 1 ? t("suscripción importada") : t("suscripciones importadas")}`); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo importar el archivo")),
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
      flash(vars.status === null ? t("Marca quitada") : vars.status === "paid" ? t("Cobro marcado como pagado") : vars.status === "failed" ? t("Cobro marcado como fallido") : t("Cobro marcado como saltado: no suma"));
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo marcar el cobro")),
  });
  const settlementMutation = useMutation({
    mutationFn: async (args: { sub: Sub; date: Date; settled: boolean; amountCents: number }) =>
      await api.setChargeSettlement({
        subscriptionId: args.sub.id, chargeDate: dateKey(args.date),
        settled: args.settled, amountCents: args.amountCents,
      }),
    onSuccess: (_d, vars) => {
      invalidate();
      flash(vars.settled
        ? isPayerMe(vars.sub.payerName) ? "Marcado: te lo han devuelto" : t("Bizum marcado como enviado")
        : t("Marca de Bizum quitada"));
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo marcar el Bizum")),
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
        ? t("Cambio de precio guardado: el pasado conserva el precio antiguo")
        : t("Precio guardado: {0}esto te cuesta {1} {2} al año que cuando empezaste ({3} entonces)", future ? t("desde el {0} ", shortDate(when)) : "", fmt(Math.abs(delta)), delta > 0 ? t("más") : t("menos"), fmtFor(vars.sub.currency)(originalAmount(vars.sub))));
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo guardar el precio")),
  });
  const markUsedMutation = useMutation({
    mutationFn: async (sub: Sub) =>
      await api.markUsed({ id: sub.id, lastUsedOn: dateKey(today) }),
    onSuccess: (_d, sub) => { invalidate(); flash(t("Marcado: hoy has usado {0}", sub.name)); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo marcar el uso")),
  });
  // Borrar desde el swipe de Gestionar: el mismo borrado que en la
  // ficha de edición (a la papelera, con Deshacer que la recrea).
  const deleteMutation = useMutation({
    mutationFn: async (sub: Sub) => await api.deleteSubscription({ id: sub.id }),
    onSuccess: (_data, sub) => {
      invalidate();
      flash(`${sub.name} borrada`, () => recreateMutation.mutate(payloadFromSub(sub)));
    },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo borrar. Inténtalo otra vez.")),
  });
  const restoreMutation = useMutation({
    mutationFn: async (id: number) => await api.restoreSubscription({ id }),
    onSuccess: () => { invalidate(); flash(t("Suscripción recuperada de la papelera")); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo recuperar")),
  });
  const purgeMutation = useMutation({
    mutationFn: async (id: number) => await api.purgeSubscription({ id }),
    onSuccess: () => { invalidate(); flash(t("Borrada para siempre")); },
    onError: (e) => flash(e instanceof Error ? e.message : t("No se pudo borrar")),
  });

  // Hoja de recordatorios: guarda «avisar X días antes» en todas
  // las activas (lo usa el correo del servidor y el calendario
  // exportado) y, si se pide, descarga los recordatorios .ics.
  // Sin prometer push: la web no puede mandarlos como una app de
  // la App Store, y la hoja lo dice tal cual.
  const saveReminders = async (download: boolean) => {
    if (savingReminders) return;
    setSavingReminders(true);
    try {
      const targets = active.filter((sub) => sub.reminderDays !== reminderChoice);
      await Promise.all(targets.map((sub) =>
        api.updateSubscription({ id: sub.id, ...payloadFromSub(sub), reminderDays: reminderChoice })));
      invalidate();
      const n = download ? downloadAllIcs(active, today, reminderChoice) : 0;
      setRemindersOpen(false);
      flash(download
        ? n > 0
          ? t("Aviso guardado y {0} recordatorios descargados: ábrelos para añadirlos a tu calendario", n)
          : t("Aviso guardado. Añade una suscripción activa para descargar recordatorios")
        : t("Te avisaremos {0} de cada renovación", reminderChoice === 0 ? t("el mismo día") : reminderChoice === 1 ? t("1 día antes") : t("{0} días antes", reminderChoice)));
    } catch {
      flash(t("No se pudo guardar el aviso. Inténtalo otra vez."));
    } finally {
      setSavingReminders(false);
    }
  };

  const openAdd = (preset?: Preset, presetDay?: number) =>
    setSheet({ mode: "add", presetDay: presetDay ?? null, preset });
  const selectedCharges = chargesByDay.get(selectedDay) ?? [];
  const selectedDate = new Date(view.y, view.m, selectedDay);
  const selectedTotal = sumOccurrences(selectedCharges);
  const blanks = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const progress = total > 0 ? Math.round((charged / total) * 100) : 0;
  const budgetPct = settings.budgetCents && settings.budgetCents > 0
    ? Math.round((monthlyEq / settings.budgetCents) * 100) : null;


  // Una hoja del calendario (cabecera + rejilla). La viva es
  // interactiva y sus iconos entran con pop; la vieja se dibuja
  // encima enrollándose al cambiar de mes, sin tocar nada.
  const renderSheet = (y: number, m: number, interactive: boolean) => {
    const charges = chargesFor(y, m);
    const blanks = (new Date(y, m, 1).getDay() + 6) % 7;
    const dim = daysInMonth(y, m);
    const isCur = y === today.getFullYear() && m === today.getMonth();
    return (
      <>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-2xl font-extrabold tracking-tight">
                  {monthName(y, m).split(" ")[0]}{" "}
                  <span className="font-bold text-[#9a9aa6]">{y}</span>
                </h2>
                <div className="flex items-center gap-1.5">
                  {interactive && !isCur && (
                    <button type="button" onClick={goToday} className="spring min-h-11 rounded-full bg-black/5 px-4 text-sm font-semibold text-[var(--accent)]">{t("Hoy")}</button>
                  )}
                  <button type="button" tabIndex={interactive ? undefined : -1} onClick={() => moveMonth(-1)} aria-label={t("Mes anterior")} className="spring flex h-11 w-11 items-center justify-center rounded-full bg-black/5"><Chevron dir="left" /></button>
                  <button type="button" tabIndex={interactive ? undefined : -1} onClick={() => moveMonth(1)} aria-label={t("Mes siguiente")} className="spring flex h-11 w-11 items-center justify-center rounded-full bg-black/5"><Chevron dir="right" /></button>
                </div>
              </div>

              {/* La hoja sigue al dedo: se desplaza, gira como papel
                  y se le nota la sombra; al soltar voltea de mes o
                  vuelve con muelle. */}
              <div className="relative">
                <div aria-hidden
                  className={`pointer-events-none absolute -inset-2 z-10 rounded-[24px] ${dragX < 0 ? "page-turn-shade" : "page-turn-shade-prev"}`}
                  style={{ opacity: Math.min(1, Math.abs(dragX) / 130) }} />
                <div className="mt-4 grid grid-cols-[repeat(7,minmax(0,1fr))] text-center text-[11px] font-bold uppercase tracking-wide text-[#9a9aa6]" aria-hidden>
                  {[t("Lun"), t("Mar"), t("Mié"), t("Jue"), t("Vie"), t("Sáb"), t("Dom")].map((d) => <span key={d} className="py-1">{d}</span>)}
                </div>
                <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-0.5 sm:gap-1">
                  {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
                  {Array.from({ length: dim }, (_, i) => i + 1).map((day) => {
                    const list = charges.get(day) ?? [];
                    const date = new Date(y, m, day);
                    const isToday = isCur && day === today.getDate();
                    const isPast = date < startOfDay(today);
                    const isSelected = interactive && day === selectedDay;
                    const dayTotal = sumOccurrences(list);
                    return (
                      <button key={day} type="button" tabIndex={interactive ? undefined : -1}
                        onClick={() => {
                          if (!interactive) return;
                          setSelectedDay(day);
                          // Día con varios cobros: se expande sobre
                          // el calendario, como en el vídeo de Rema.
                          setExpandedDay(day);
                        }}
                        aria-label={t("Día {0}{1}{2}", day, list.length ? `, ${list.map((o) => o.cancelledEnd ? t("{0} cancelada, último día", o.sub.name) : `${o.sub.name} ${fmt(o.amountCents)}`).join(", ")}` : t(", sin cobros"), isToday ? t(", hoy") : "")}
                        aria-pressed={isSelected}
                        aria-expanded={interactive && expandedDay === day}
                        className={`spring relative flex min-h-[72px] min-w-0 flex-col items-center gap-0.5 overflow-hidden rounded-2xl px-0.5 pb-1.5 pt-1.5 sm:min-h-[86px] ${isSelected ? "bg-[var(--accent)]/14 shadow-sm ring-2 ring-[var(--accent)]" : ""}`}>
                        {list.length > 0 ? (
                          <span className={`absolute left-1 top-1 z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-0.5 text-[10px] font-black ring-1 ring-black/5 ${isToday ? "today-ring bg-[var(--accent)] text-white" : "bg-white/90 text-[#6e6e7e]"}`}>{day}</span>
                        ) : (
                          <span className={`flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold ${isToday ? "today-ring bg-[var(--accent)] text-white" : isPast ? "text-[#b0b0ba]" : ""}`}>{day}</span>
                        )}
                        <span className="relative mt-0.5 flex h-[38px] items-center justify-center">
                          {list[0] && (
                            <SubIcon sub={list[0].sub} size={36} dimmed={isPast} pop={interactive}
                              delay={Math.min(460, 60 + (blanks + day) * 16)}
                              rot={((day * 37) % 15) - 7} />
                          )}
                          {list.length > 1 && (
                            <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#101018] px-0.5 text-[9px] font-black text-white ring-2 ring-[#fdfdf8]">
                              +{list.length - 1}
                            </span>
                          )}
                        </span>
                        {list.some((o) => o.cancelledEnd) && dayTotal === 0
                          ? <span className="max-w-full truncate text-[9px] font-black leading-none text-[#d61c4e]">{t("Cancelada")}</span>
                          : list.length > 0 && <span className={`max-w-full truncate text-[9px] font-bold leading-none ${isPast ? "text-[#b0b0ba]" : "text-[#6e6e7e]"}`}>{fmt(dayTotal)}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mt-2 text-center text-xs text-[#9a9aa6]">{t("Desliza para pasar la hoja · Toca un día para ver sus cobros")}</p>
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-40 bg-[var(--bg)]" style={{ height: "env(safe-area-inset-top)" }} />
      <main className="mx-auto w-full min-w-0 max-w-3xl px-3 pb-44 sm:px-6" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}>
        {updateAvailable && (
          <div role="status" className="anim-island fixed left-1/2 top-3 z-[61] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-center gap-3 rounded-full bg-[#0a84ff] px-5 py-3 text-center text-sm font-semibold text-white shadow-2xl">
            <span>{t("Hay una versión nueva de la app")}</span>
            <button type="button" className="spring shrink-0 font-extrabold underline"
              onClick={() => window.location.reload()}>
              {t("Actualizar")} </button>
          </div>
        )}
        {notice && (
          <div role="status" className="anim-island fixed left-1/2 top-3 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-center gap-3 rounded-full bg-[#101018] px-5 py-3 text-center text-sm font-semibold text-white shadow-2xl">
            <span>{notice.msg}</span>
            {notice.undo && (
              <button type="button" className="spring shrink-0 font-extrabold text-[#64d2ff]"
                onClick={() => { const u = notice.undo; setNotice(null); u?.(); }}>
                {t("Deshacer")} </button>
            )}
          </div>
        )}

        {offline && (
          <p role="status" className="anim-rise mb-3 rounded-full bg-[#ff9f0a]/18 px-4 py-2.5 text-center text-sm font-semibold">
            {t("Sin conexión: estás viendo la última copia guardada en este dispositivo. Los cambios necesitan conexión.")} </p>
        )}
        {tab === "home" && (
          <div key="home" className="anim-tab flex min-w-0 flex-col [&>*]:min-w-0">
            {/* Panel principal, como la captura Renewly: título
                centrado, campana y +, importe grande y debajo
                «Queda por pagar este mes», sobre crema. */}
            {/* Cabecera fija completa: al bajar no se corta ni asoma
                un trozo bajo el área segura del iPhone (Pablo, 1.0.8). */}
            <div className="sticky z-30 order-1 mb-3 rounded-[24px] bg-[#f7f1e8]/95 p-2 text-[#17172a] shadow-sm backdrop-blur" style={{ top: "calc(env(safe-area-inset-top) + 6px)" }}>
              <div className="grid grid-cols-[44px_1fr_auto] items-center gap-2">
                <button type="button" onClick={() => setTab("manage")}
                  className="spring flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm"
                  aria-label={t("Ver todas tus suscripciones")}>
                  <Icon path="M4 7h16M4 12h16M4 17h10" size={19} />
                </button>
                <h1 className="text-center text-lg font-extrabold tracking-tight">{t("SubCalendar")}</h1>
                <span className="flex items-center gap-2">
                  <button type="button" onClick={() => setRemindersOpen(true)}
                    className="spring relative flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm"
                    aria-label={t("Recordatorios de renovación")}>
                    <span className={remindersOpen ? "anim-bell" : ""}>
                      <Icon path="M6 16v-5a6 6 0 1 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0" size={20} />
                    </span>
                    <span aria-hidden className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#30d158] ring-2 ring-white" />
                  </button>
                  <button type="button" onClick={() => openAdd()}
                    className="spring flex h-11 w-11 items-center justify-center rounded-full bg-[#101018] text-white shadow-lg"
                    aria-label={t("Añadir suscripción")}>
                    <Icon path="M12 5v14M5 12h14" size={20} />
                  </button>
                </span>
              </div>

            </div>
            <section aria-label={t("Resumen")} className="anim-rise order-1 overflow-hidden rounded-[32px] bg-[#f7f1e8] p-4 text-[#17172a] shadow-sm sm:p-6">
              {next && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setDetail(next.sub)}
                    className="spring flex min-w-0 items-center gap-2 rounded-full bg-white py-1.5 pl-1.5 pr-3 text-left shadow-sm"
                    aria-label={t("Próximo cobro: {0}, {1}, {2}", next.sub.name, fmt(next.amountCents), relativeDay(next.date, today))}
                  >
                    <SubIcon sub={next.sub} size={26} />
                    <span className="min-w-0 text-xs leading-tight">
                      <span className="block max-w-36 truncate font-semibold">{next.sub.name}</span>
                      <span className="whitespace-nowrap text-[#7a7a8c]">{relativeDay(next.date, today)} · {fmt(next.amountCents)}</span>
                    </span>
                  </button>
                </div>
              )}

              <AnimatedMoney cents={headlineCents} currency={currency}
                className="mt-3 block text-center text-[56px] font-extrabold leading-none tracking-tight" />
              <p key={headlineLabel} className="anim-label mt-2 text-center text-[15px] font-medium text-[#7a7a8c]">{headlineLabel}</p>
              <p className="mt-1 text-center text-[11px] font-medium text-[#b0b0ba]">{t("Versión")} {APP_VERSION}</p>

              <div className="mt-5 flex justify-center">
                <div className="flex gap-1 rounded-full bg-white p-1 shadow-sm" role="group" aria-label={t("Periodo")}>
                  <button type="button" onClick={() => { setPeriod("month"); goToday(); }} aria-pressed={period === "month" && isCurrentMonth}
                    className={`spring rounded-full px-4 py-1.5 text-sm font-semibold ${period === "month" && isCurrentMonth ? "bg-[#101018] text-white shadow" : "text-[#7a7a8c]"}`}>
                    {t("Este mes")} </button>
                  <button type="button" onClick={() => setPeriod("30d")} aria-pressed={period === "30d"}
                    className={`spring rounded-full px-4 py-1.5 text-sm font-semibold ${period === "30d" ? "bg-[#101018] text-white shadow" : "text-[#7a7a8c]"}`}>
                    {t("Próximos 30 días")} </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2 text-center">
                {[
                  { label: t("Activas"), value: String(active.length) },
                  { label: t("Media al mes"), value: fmt(Math.round(monthlyEq)) },
                  { label: t("Al año"), value: fmt(Math.round(monthlyEq) * 12) },
                ].map((stat) => (
                  <div key={stat.label} className="min-w-0 rounded-[20px] bg-white px-1.5 py-3 shadow-sm">
                    <span className="block truncate text-[15px] font-extrabold sm:text-base">{stat.value}</span>
                    <span className="block text-[11px] font-medium text-[#7a7a8c]">{stat.label}</span>
                  </div>
                ))}
              </div>

              {period === "month" && total > 0 && (
                <>
                  <p className="mt-4 text-center text-sm text-[#7a7a8c]">
                    {t("Ya cobrado")} <strong className="text-[#17172a]">{fmt(charged)}</strong>  {t("de")} <strong className="text-[#17172a]">{fmt(total)}</strong>
                    {budgetPct !== null && (budgetPct >= 100
                      ? <> · <strong className="text-[#b25e00]">{t("media mensual sobre el presupuesto (")}{budgetPct}%)</strong></>
                      : <>  {t("· media mensual al")} <strong className="text-[#17172a]">{budgetPct}%</strong>  {t("del presupuesto")}</>)}
                  </p>
                  <div className="mx-auto mt-2 h-2 max-w-sm overflow-hidden rounded-full bg-black/[0.07]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={t("Parte del mes ya cobrada")}>
                    <div className="h-full rounded-full bg-gradient-to-r from-[#30d158] to-[#64d2ff] transition-all duration-700 ease-out" style={{ width: `${progress}%` }} />
                  </div>
                </>
              )}
              {period === "30d" && (
                <p className="mt-4 text-center text-sm text-[#7a7a8c]">{next30.length} {next30.length === 1 ? t("cobro") : t("cobros")}  {t("en los próximos 30 días")}</p>
              )}
            </section>

            {bigSoon.length > 0 && (
              <section aria-label={t("Cobros grandes en las próximas dos semanas")} className="order-4 mt-4 space-y-2">
                {bigSoon.map((occ) => {
                  const days = diffDays(occ.date, today);
                  return (
                    <article key={`${occ.sub.id}-${dateKey(occ.date)}`}
                      className="anim-alert relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#ff9f0a] to-[#ff375f] p-5 text-white shadow-xl">
                      <div className="flex items-start gap-3">
                        <SubIcon sub={occ.sub} size={48} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black uppercase tracking-wide text-white/85">
                            {t("Cobro grande")} {days === 0 ? t("hoy") : days === 1 ? t("mañana") : t("en {0} días", days)}
                          </p>
                          <h2 className="text-xl font-extrabold leading-snug">
                            {occ.sub.name}: {fmt(occ.amountCents)}
                            {occ.sub.splitCount > 1 ? t(" (tu parte)") : ""}
                          </h2>
                          <p className="mt-0.5 text-sm leading-snug text-white/85">
                            {t("Se cobra el")} {occ.date.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })}
                            {" "}({CYCLE_LABEL[occ.sub.cycle].toLowerCase()}).
                            {days >= 2 ? t(" Aún estás a tiempo de cancelarlo si no lo quieres.") : t(" Si no lo quieres, cancélalo ya.")}
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 grid gap-2 min-[480px]:grid-cols-2">
                        <button type="button" onClick={() => setDetail(occ.sub)}
                          className="spring rounded-2xl bg-white py-3 font-bold text-[#b25e00]"
                          aria-label={t("Ver la ficha de {0} y cómo cancelarla antes del cobro grande", occ.sub.name)}>
                          {t("Ver ficha y cómo cancelar")} </button>
                        <button type="button"
                          onClick={() => flash(downloadReminderIcs(occ.sub, today)
                            ? t("Recordatorio descargado: ábrelo para añadirlo a tu calendario")
                            : t("No se pudo crear el recordatorio"))}
                          className="spring rounded-2xl bg-black/25 py-3 font-bold text-white"
                          aria-label={t("Añadir un recordatorio en mi calendario antes del cobro de {0}", occ.sub.name)}>
                          {t("Recordármelo en mi calendario")} </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            <section aria-label={t("Esta semana se cobra")} className="anim-rise order-6 mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-extrabold">{t("Esta semana se cobra…")}</h2>
                <span className="text-lg font-extrabold text-[var(--accent)]">{fmt(weekTotal)}</span>
              </div>
              {weekOccurrences.length === 0 ? (
                <p className="mt-1 text-sm text-[var(--dim)]">{t("Nada en los próximos 7 días. Semana tranquila.")}</p>
              ) : (
                <ul className="mt-3 space-y-1">
                  {weekOccurrences.slice(0, 6).map((occ) => (
                    <li key={`${occ.sub.id}-${dateKey(occ.date)}`}>
                      <button type="button" onClick={() => setDetail(occ.sub)}
                        className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[var(--surface-2)]"
                        aria-label={t("Ver ficha de {0}, se cobra {1}, {2}", occ.sub.name, relativeDay(occ.date, today), fmt(occ.amountCents))}>
                        <SubIcon sub={occ.sub} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{occ.sub.name}</span>
                          <span className="block text-xs capitalize text-[var(--dim)]">
                            {relativeDay(occ.date, today)} · {occ.date.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })}
                          </span>
                        </span>
                        <span className="font-bold">{fmt(occ.amountCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {weekOccurrences.length > 6 && (
                <p className="mt-1 px-2 text-xs text-[var(--dim)]">{t("…y")} {weekOccurrences.length - 6}  {t("cobros más esta semana, en el calendario.")}</p>
              )}
            </section>

            {trialsSoon.length > 0 && (
              <section aria-label={t("Pruebas gratuitas que terminan")} className="order-5 mt-4 space-y-2">
                {trialsSoon.map(({ sub, trial }) => (
                  <button key={sub.id} type="button" onClick={() => setDetail(sub)}
                    className="spring anim-alert flex w-full items-center gap-3 rounded-[24px] bg-[#ff375f]/14 p-4 text-left shadow-sm"
                    aria-label={t("Aviso: la prueba gratuita de {0} termina {1}", sub.name, relativeDay(trial, today))}>
                    <SubIcon sub={sub} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-extrabold leading-snug">
                        {t("Ojo: la prueba gratuita de")} {sub.name}  {t("termina")} {relativeDay(trial, today)}
                      </span>
                      <span className="block text-sm leading-snug text-[var(--dim)]">
                        {t("Si no la cancelas antes, empezarán a cobrarte. Toca para ver cómo cancelarla.")} </span>
                    </span>
                    <Chevron dir="right" />
                  </button>
                ))}
              </section>
            )}

            <section aria-label={t("Encontrar suscripciones olvidadas")} className="order-10 mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <h2 className="font-extrabold">{t("¿Te falta alguna por apuntar?")}</h2>
              <p className="mb-3 mt-1 text-sm text-[var(--dim)]">{t("Sube tu extracto y te propongo las que se repiten cada mes.")}</p>
              <BankImport subs={subs} today={today} fmt={fmt} prominent
                onAddPreset={(preset, amountCents) => setSheet({ mode: "add", presetDay: null, preset, presetAmountCents: amountCents })} />
            </section>

            {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).length > 0 && (
              <section aria-label={t("Avisos importantes")} className="order-8 mt-4 space-y-2">
                <p className="px-1 text-xs text-[var(--dim)]">{t("Estos avisos solo se ven al abrir la app, no son notificaciones del móvil. En la ficha de cada servicio puedes añadir un recordatorio a tu calendario.")}</p>
                {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).slice(0, 3).map((alert) => (
                  <button key={alert.id} type="button" onClick={() => setDetail(alert.sub)}
                    className={`spring anim-alert flex w-full items-center gap-3 rounded-[24px] p-4 text-left shadow-sm ${
                      alert.tone === "red" ? "bg-[#ff375f]/12" : alert.tone === "amber" ? "bg-[#ff9f0a]/14" : alert.tone === "green" ? "bg-[#30d158]/12" : "bg-[#0a84ff]/12"
                    }`}
                    aria-label={t("Ver aviso: {0}", alert.title)}>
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
                    {t("Ver los")} {alerts.filter((a) => !a.id.startsWith("trial-") && !a.id.startsWith("big-")).length}  {t("avisos en Análisis")} </button>
                )}
              </section>
            )}

            {sharedActive.length > 0 && (
              <button type="button" onClick={() => setTab("analysis")}
                className="spring card-lift order-9 mt-4 flex w-full items-center gap-3 rounded-[28px] bg-[#101018] p-4 text-left text-white shadow-xl"
                aria-label={t("Ver el resumen compartido para enviar{0} en Análisis", sharedNames[0] ? ` a ${sharedNames[0]}` : "")}>
                <span className="flex -space-x-2">
                  {sharedActive.slice(0, 3).map((sub) => <SubIcon key={sub.id} sub={sub} size={36} />)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {t("Compartidas")}{sharedNames.length ? t(" con {0}", sharedNames.join(", ")) : ""}
                  </span>
                  <span className="block text-sm text-white/60">
                    {sharedBalanceMonthly > 0
                      ? t("Te deben {0}/mes de media", fmt(Math.round(sharedBalanceMonthly)))
                      : sharedBalanceMonthly < 0
                        ? t("Debes {0}/mes de media", fmt(Math.round(-sharedBalanceMonthly)))
                        : t("Estáis en paz este mes")}
                    {" · "}{t("resumen listo para enviar")} </span>
                </span>
                <Chevron dir="right" />
              </button>
            )}

            {/* Calendario */}
            <section aria-label={t("Calendario de cobros")} className="calendar-paper anim-rise relative order-2 mt-5 select-none rounded-b-[28px] rounded-t-lg p-4 pt-7 text-[#14141c] [perspective:1400px] [touch-action:pan-y] sm:p-5 sm:pt-8"
              style={{ animationDelay: "120ms" }}
              onPointerDown={onPagePointerDown}
              onPointerMove={onPagePointerMove}
              onPointerUp={(e) => endPageGesture(e, false)}
              onPointerCancel={(e) => endPageGesture(e, true)}
              onClickCapture={(e) => {
                if (Date.now() < suppressPageClickUntil.current) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}>
              <div aria-hidden className="absolute -top-3.5 left-0 right-0 flex justify-around px-5">
                {Array.from({ length: 11 }, (_, i) => (
                  <span key={i} className="calendar-ring block h-8 w-[9px] rounded-full" />
                ))}
              </div>
              <div className="relative">
              <div key={`${view.y}-${view.m}`}
                className="relative"
                style={{
                  transform: dragX !== 0
                    ? `translateX(${dragX * 0.62}px) rotateY(${Math.max(-16, Math.min(16, dragX * -0.055))}deg) rotateZ(${dragX * 0.006}deg) scale(${1 - Math.min(0.035, Math.abs(dragX) / 4200)})`
                    : undefined,
                  transformOrigin: dragX < 0 ? "left center" : "right center",
                  transition: draggingPage
                    ? "none"
                    : turningPage
                      ? "transform 0.19s ease-in, opacity 0.19s ease-in"
                      : "transform 0.46s cubic-bezier(0.34, 1.45, 0.64, 1), opacity 0.3s ease",
                  opacity: turningPage ? 0.25 : dragX !== 0 ? 1 - Math.min(0.16, Math.abs(dragX) / 900) : undefined,
                }}>
                {renderSheet(view.y, view.m, true)}
              </div>
              {rolling && (
                <>
                  <div key={`roll-${rolling.key}`} aria-hidden
                    className={`calendar-paper pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-b-[20px] ${rolling.dir === 1 ? "anim-roll-up" : "anim-roll-down"}`}>
                    <div className={rolling.dir === 1 ? "anim-roll-content-up" : "anim-roll-content-down"}>
                      {renderSheet(rolling.y, rolling.m, false)}
                    </div>
                    <div aria-hidden className="pointer-events-none absolute inset-0"
                      style={{ background: rolling.dir === 1
                        ? "linear-gradient(to top, rgba(60,45,20,0.28), rgba(60,45,20,0) 26%)"
                        : "linear-gradient(to bottom, rgba(60,45,20,0.28), rgba(60,45,20,0) 26%)" }} />
                  </div>
                  <div key={`cyl-${rolling.key}`} aria-hidden
                    className={`roll-cylinder pointer-events-none absolute -inset-x-1 z-40 ${rolling.dir === 1 ? "anim-roll-edge-up" : "anim-roll-edge-down"}`} />
                </>
              )}
              </div>

              {/* Día expandido sobre el calendario */}
              {expandedDay !== null && (() => {
                const list = chargesByDay.get(expandedDay) ?? [];
                const date = new Date(view.y, view.m, expandedDay);
                const origin = expandedDayOrigin(expandedDay, blanks);
                const isPast = date < startOfDay(today);
                return (
                  <div key={`expanded-${view.y}-${view.m}-${expandedDay}`}
                    role="group"
                    aria-label={t("{0} suscripciones el {1}", list.length, date.toLocaleDateString(getLocale(), { day: "numeric", month: "long" }))}
                    className="anim-day-expand absolute inset-x-3 top-24 z-20 flex max-h-[calc(100%-8.5rem)] flex-col overflow-hidden rounded-[26px] bg-[#101018]/97 p-4 text-white shadow-2xl backdrop-blur sm:inset-x-5"
                    style={{ transformOrigin: `${origin.xPct}% ${origin.yPct}%` }}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-extrabold leading-snug">
                          {list.length === 0 ? t("Sin cobros") : list.length === 1 ? t("1 suscripción") : t("{0} suscripciones", list.length)}
                          <span className="font-semibold text-white/55">
                            {" — "}{date.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })}
                          </span>
                        </h3>
                        <p className="text-sm font-bold text-white/70">
                          {list.every((o) => o.cancelledEnd) && list.length > 0
                            ? t("Sin cobro · último día")
                            : <>{fmt(sumOccurrences(list))}{isPast ? t(" · ya cobrado ✓") : ""}</>}
                        </p>
                      </div>
                      <button type="button" onClick={() => setExpandedDay(null)}
                        className="spring flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/12"
                        aria-label={t("Cerrar el día expandido")}>
                        <Icon path="M6 6l12 12M18 6L6 18" size={16} />
                      </button>
                    </div>
                    {list.length === 0 && (
                      <button type="button" onClick={() => { setExpandedDay(null); openAdd(undefined, expandedDay); }}
                        className="spring mt-3 rounded-2xl bg-white/12 py-3 font-bold">
                        {t("+ Añadir una suscripción este día")} </button>
                    )}
                    <ul className="mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                      {list.map((occ, idx) => (
                        <li key={`${occ.sub.id}-${idx}`} className="anim-rise" style={{ animationDelay: `${90 + idx * 60}ms` }}>
                          <button type="button" onClick={() => { setExpandedDay(null); setDetail(occ.sub); }}
                            className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-white/8"
                            aria-label={t("Ver ficha de {0}, {1}", occ.sub.name, fmt(occ.amountCents))}>
                            <SubIcon sub={occ.sub} size={36} dimmed={isPast} delay={idx * 60} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold">{occ.sub.name}</span>
                              {occ.sub.status === "cancelled" && (
                                <span className="block text-[11px] font-black text-[#ff8fab]">{occ.cancelledEnd ? t("CANCELADA · ÚLTIMO DÍA") : `CANCELADA${occ.sub.endDate ? t(" · acceso hasta el {0}", shortDate(parseDateKey(occ.sub.endDate) ?? today)) : ""}`}</span>
                              )}
                              {occ.sub.splitCount > 1 && (
                                <span className={`block text-[11px] font-black ${occ.settled ? "text-[#7be495]" : "text-[#ffcf87]"}`}>
                                  {occ.settled
                                    ? isPayerMe(occ.sub.payerName) ? t("PAGADO ✓") : t("BIZUM ENVIADO ✓")
                                    : isPayerMe(occ.sub.payerName) ? t("TE DEBEN TU PARTE") : t("BIZUM PENDIENTE A {0}", occ.sub.payerName.toUpperCase())}
                                </span>
                              )}
                            </span>
                            {!occ.cancelledEnd && <span className="font-bold">{fmt(occ.amountCents)}</span>}
                          </button>
                          {occ.sub.status !== "cancelled" ? (
                            <button type="button" onClick={() => { setExpandedDay(null); setDetail(occ.sub); }}
                              className="spring mb-1 ml-14 rounded-full bg-[#ff375f] px-3 py-1.5 text-xs font-bold text-white"
                              aria-label={t("Cancelar suscripción de {0}", occ.sub.name)}>
                              {t("Cancelar suscripción")} </button>
                          ) : (
                            <span className="mb-1 ml-14 inline-block rounded-full bg-[#ff375f]/25 px-3 py-1.5 text-xs font-black text-[#ff8fab]">{t("Ya está cancelada")}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
            </section>

            {/* Isla detalle del día */}
            <section key={`${view.y}-${view.m}-${selectedDay}`} aria-label={t("Cobros del {0}", selectedDay)}
              className="anim-island order-3 mt-4 overflow-hidden rounded-[28px] bg-[#101018] p-5 text-white shadow-xl">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-bold capitalize">
                  {selectedDate.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long" })}
                </h2>
                {selectedCharges.length > 0 && selectedTotal > 0 && <span className="text-lg font-extrabold">{fmt(selectedTotal)}</span>}
              </div>
              {selectedCharges.length === 0 ? (
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-sm text-white/60">{t("Sin cobros este día")}</p>
                  <button type="button" onClick={() => openAdd(undefined, selectedDay)} className="spring shrink-0 rounded-full bg-white/12 px-3.5 py-1.5 text-sm font-semibold">
                    {t("+ Añadir aquí")} </button>
                </div>
              ) : (
                <ul className="mt-3 space-y-1">
                  {selectedCharges.map((occ, idx) => (
                    <li key={`${occ.sub.id}-${idx}`} className="anim-rise" style={{ animationDelay: `${idx * 70}ms` }}>
                      <button type="button" onClick={() => setDetail(occ.sub)}
                        className="spring flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-white/8"
                        aria-label={t("Ver ficha de {0}, {1}", occ.sub.name, fmt(occ.amountCents))}>
                        <SubIcon sub={occ.sub} size={38} dimmed={selectedDate < startOfDay(today)} delay={idx * 70} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{occ.sub.name}</span>
                          <span className="block truncate text-xs text-white/55">
                            {occ.cancelledEnd
                              ? t("Ya está cancelada · último día")
                              : <>{categoryLabel(occ.sub.category)} · {CYCLE_LABEL[occ.sub.cycle]}
                            {selectedDate < startOfDay(today) ? t(" · ya cobrado") : selectedDate.getTime() === startOfDay(today).getTime() ? t(" · se cobra hoy") : ""}</>}
                            {occ.sub.paymentMethod ? ` · ${occ.sub.paymentMethod}` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          {!occ.cancelledEnd && <span className="block font-bold">{occ.sub.variableAmount ? "≈" : ""}{fmt(occ.amountCents)}</span>}
                          {occ.sub.splitCount > 1 && <span className="block text-[11px] text-white/50">{t("tu parte")}</span>}
                        </span>
                      </button>
                      {(selectedDate <= startOfDay(today) || occ.sub.splitCount > 1 || true) && (
                        <span className="flex flex-wrap items-center gap-1.5 px-2 pb-2">
                          {occ.sub.status === "cancelled" && (
                            <span className="rounded-full bg-[#ff375f]/25 px-2 py-0.5 text-[11px] font-black text-[#ff8fab]">
                              {occ.cancelledEnd ? t("CANCELADA · ÚLTIMO DÍA") : `CANCELADA${occ.sub.endDate ? t(" · ACCESO HASTA EL {0}", shortDate(parseDateKey(occ.sub.endDate) ?? today).toUpperCase()) : ""}`}
                            </span>
                          )}
                          {!occ.cancelledEnd && occ.sub.splitCount > 1 && (
                            <button type="button"
                              onClick={() => settlementMutation.mutate({ sub: occ.sub, date: occ.date, settled: !occ.settled, amountCents: occ.amountCents })}
                              aria-pressed={occ.settled}
                              aria-label={occ.settled ? t("Desmarcar el Bizum de {0}", occ.sub.name) : isPayerMe(occ.sub.payerName) ? t("Marcar que te han devuelto tu parte de {0}", occ.sub.name) : t("Marcar Bizum enviado a {0} por {1}", occ.sub.payerName, occ.sub.name)}
                              className={`spring rounded-full px-2.5 py-1 text-[11px] font-black ${occ.settled ? "bg-[#30d158]/25 text-[#7be495]" : "bg-[#ff9f0a]/25 text-[#ffcf87]"}`}>
                              {occ.settled
                                ? isPayerMe(occ.sub.payerName) ? t("PAGADO ✓") : t("BIZUM ENVIADO ✓")
                                : isPayerMe(occ.sub.payerName) ? t("TE DEBEN · TOCA AL COBRAR") : t("BIZUM PENDIENTE · TOCA AL ENVIAR")}
                            </button>
                          )}
                          {occ.sub.status !== "cancelled" ? (
                            <button type="button" onClick={() => setDetail(occ.sub)}
                              className="spring rounded-full bg-[#ff375f] px-2.5 py-1 text-[11px] font-black text-white"
                              aria-label={t("Cancelar suscripción de {0}", occ.sub.name)}>
                              {t("Cancelar suscripción")} </button>
                          ) : (
                            <span className="rounded-full bg-[#ff375f]/25 px-2.5 py-1 text-[11px] font-black text-[#ff8fab]">{t("Ya está cancelada")}</span>
                          )}
                          {occ.recordStatus && (
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                              occ.recordStatus === "paid" ? "bg-[#30d158]/25 text-[#7be495]"
                              : occ.recordStatus === "failed" ? "bg-[#ff375f]/25 text-[#ff8fab]"
                              : "bg-white/15 text-white/70"}`}>
                              {occ.recordStatus === "paid" ? t("PAGADO") : occ.recordStatus === "failed" ? t("FALLÓ") : t("SALTADO")}
                            </span>
                          )}
                          {!occ.cancelledEnd && selectedDate <= startOfDay(today) && ([
                            { st: "paid" as const, label: t("Pagado") },
                            { st: "failed" as const, label: t("Falló") },
                            { st: "skipped" as const, label: t("Saltado") },
                          ]).map((b) => (
                            <button key={b.st} type="button"
                              onClick={() => chargeRecordMutation.mutate({
                                sub: occ.sub, date: occ.date,
                                status: occ.recordStatus === b.st ? null : b.st,
                                amountCents: occ.amountCents,
                              })}
                              aria-pressed={occ.recordStatus === b.st}
                              aria-label={t("Marcar el cobro de {0} como {1}", occ.sub.name, b.label.toLowerCase())}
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

            {query.isPending && !cached ? (
              <p className="order-7 mt-8 text-center text-[var(--dim)]">{t("Cargando tus suscripciones…")}</p>
            ) : query.isError && !cached ? (
              <div className="order-7 mt-8 text-center">
                <p className="text-[var(--dim)]">{t("No se pudieron cargar las suscripciones.")}</p>
                <button type="button" onClick={() => query.refetch()} className="spring mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-white">{t("Reintentar")}</button>
              </div>
            ) : (
              <>
                <section aria-label={t("Próximos cobros")} className="anim-rise order-7 mt-6" style={{ animationDelay: "180ms" }}>
                  <SectionTitle action={
                    <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1" role="group" aria-label={t("Ordenar próximos cobros")}>
                      <button type="button" onClick={() => setSort("date")} aria-pressed={sort === "date"}
                        className={`spring rounded-full px-3 py-1 text-xs font-semibold ${sort === "date" ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>{t("Por fecha")}</button>
                      <button type="button" onClick={() => setSort("amount")} aria-pressed={sort === "amount"}
                        className={`spring rounded-full px-3 py-1 text-xs font-semibold ${sort === "amount" ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>{t("Por importe")}</button>
                    </div>
                  }>{t("Próximos")}</SectionTitle>
                  <ul className="mt-2 overflow-hidden rounded-[28px] bg-[var(--surface)] shadow-sm">
                    {displayedUpcoming.map((occ, idx) => (
                      <li key={`${occ.sub.id}-${dateKey(occ.date)}`} className={`anim-rise ${idx > 0 ? "border-t border-[var(--border)]" : ""}`} style={{ animationDelay: `${220 + idx * 55}ms` }}>
                        <button type="button" onClick={() => setDetail(occ.sub)}
                          className="spring flex w-full items-center gap-3 px-4 py-3 text-left"
                          aria-label={t("Ver ficha de {0}, próximo cobro {1}, {2}", occ.sub.name, relativeDay(occ.date, today), fmt(occ.amountCents))}>
                          <SubIcon sub={occ.sub} size={40} delay={idx * 50} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{occ.sub.name}</span>
                            <span className="block truncate text-xs capitalize text-[var(--dim)]">
                              {occ.date.toLocaleDateString(getLocale(), { weekday: "short", day: "numeric", month: "short" })} · {diffDays(occ.date, today) < 30 ? relativeDay(occ.date, today) : t("en {0} días", diffDays(occ.date, today))} · {categoryLabel(occ.sub.category)}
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
                        {period === "30d" ? t("Ningún cobro en los próximos 30 días.") : t("Todas tus suscripciones están pausadas o canceladas.")}
                      </li>
                    )}
                  </ul>
                </section>

                {inactive.length > 0 && (
                  <button type="button" onClick={() => setTab("manage")}
                    className="spring card-lift order-11 mt-4 flex w-full items-center gap-3 rounded-[28px] bg-[var(--surface)] p-4 text-left shadow-sm"
                    aria-label={t("Ver {0} {1} en Gestionar", inactive.length, inactive.length === 1 ? t("suscripción pausada o cancelada") : t("suscripciones pausadas o canceladas"))}>
                    <span className="flex -space-x-2">
                      {inactive.slice(0, 3).map((sub) => <SubIcon key={sub.id} sub={sub} size={34} dimmed />)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{inactive.length} {inactive.length === 1 ? t("pausada o cancelada") : t("pausadas o canceladas")}</span>
                      <span className="block text-sm text-[var(--dim)]">
                        {t("Te ahorras")} {fmt(Math.round(inactive.reduce((s, x) => s + monthlyEquivalent(x), 0)))}{t("/mes")} </span>
                    </span>
                    <Chevron dir="right" />
                  </button>
                )}
              </>
            )}
            {(query.data || cached) && subs.length === 0 && (
            <div key="onboarding" className="anim-tab order-[13] mt-4">
            <section aria-label={t("Empieza aquí")} className="relative overflow-hidden rounded-[32px] bg-[#101018] p-6 text-white shadow-2xl">
              <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#0a84ff]/35 blur-3xl" />
              <div aria-hidden className="absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-[#bf5af2]/30 blur-3xl" />
              <div className="relative">
                <h1 className="text-3xl font-extrabold tracking-tight">{t("Tus cobros, en un calendario")}</h1>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-white/65">
                  {t("Añade un servicio con su importe y el día que te lo cobran. Aparecerá en el calendario y sabrás cuánto te queda por pagar cada mes.")} </p>
                <ol className="mt-5 space-y-2.5 text-sm">
                  {[t("Toca un servicio de abajo (o añade otro)"), t("Pon el importe y el día de cobro: solo eso"), t("Mira el calendario y el total que queda por pagar")].map((step, i) => (
                    <li key={step} className="flex items-center gap-3">
                      <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/14 font-extrabold">{i + 1}</span>
                      <span className="text-white/85">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            <section aria-label={t("Servicios frecuentes")} className="mt-4 rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
              <h2 className="text-lg font-extrabold">{t("¿Cuál añades primero?")}</h2>
              <div className="mt-4">
                <BankImport subs={subs} today={today} fmt={fmt} prominent
                  onAddPreset={(preset, amountCents) => setSheet({ mode: "add", presetDay: null, preset, presetAmountCents: amountCents })} />
              </div>
              <p className="mb-3 mt-5 text-sm font-semibold text-[var(--dim)]">{t("O elige un servicio típico (ya trae su logo):")}</p>
              <PresetPicker onPick={(preset) => openAdd(preset)} fmt={fmt} />
              <p className="mt-2 text-xs text-[var(--dim)]">{t("Precios orientativos en España: revísalos al añadir, porque cambian según el plan.")}</p>
              <button type="button" onClick={() => openAdd()}
                className="spring mt-5 w-full rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/35"
                aria-label={t("Añadir otro servicio")}>
                {t("+ Añadir otro servicio")} </button>
              <button type="button" onClick={() => setTab("manage")} className="spring mt-3 w-full py-1 text-sm font-semibold text-[var(--accent)]">
                {t("O importa tus suscripciones desde un CSV")} </button>
              <p className="mt-3 text-center text-xs leading-relaxed text-[var(--dim)]">
                {t("Los avisos de cobro se ven dentro de la app; para que te avise el móvil, podrás añadir un recordatorio a tu calendario desde la ficha de cada servicio.")} </p>
            </section>
          </div>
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
            subs={subs} today={today} fmt={fmt} currency={currency}
            settings={settings}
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
      <nav aria-label={t("Secciones")} className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-safe">
        <div className="pointer-events-auto mb-3 flex max-w-full items-center gap-0.5 rounded-full bg-[#101018]/92 p-1.5 text-white shadow-2xl backdrop-blur-xl">
          {([
            { id: "home" as Tab, label: t("Inicio"), path: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9" },
            { id: "analysis" as Tab, label: t("Análisis"), path: "M5 20V10M12 20V4M19 20v-7" },
          ]).map((item) => (
            <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-pressed={tab === item.id}
              aria-label={item.id === "analysis" && alerts.length ? t("Análisis, {0} avisos", alerts.length) : item.label}
              className={`spring relative flex items-center gap-0.5 min-h-12 rounded-full px-2 py-3 text-xs font-semibold min-[520px]:gap-1.5 min-[520px]:px-3.5 min-[520px]:text-sm ${tab === item.id ? "bg-white text-[#101018]" : "text-white/65"}`}>
              <span className={tab === item.id ? "anim-nav-pop" : ""}><Icon path={item.path} size={16} /></span>
              <span>{item.label}</span>
              {item.id === "analysis" && alerts.length > 0 && (
                <span className="absolute -right-1 -top-2.5 flex h-5 items-center justify-center whitespace-nowrap rounded-full bg-[#ff375f] px-1.5 text-[10px] font-black text-white ring-2 ring-[#101018]">{alerts.length} {alerts.length === 1 ? t("aviso") : t("avisos")}</span>
              )}
            </button>
          ))}
          <button type="button" onClick={() => openAdd()} aria-label={t("Añadir suscripción")}
            className="spring mx-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-lg shadow-[#0a84ff]/45 min-[520px]:h-12 min-[520px]:w-12">
            <Icon path="M12 5v14M5 12h14" size={20} />
          </button>
          <button type="button" onClick={() => setTab("manage")} aria-pressed={tab === "manage"} aria-label={t("Gestionar")}
            className={`spring flex items-center gap-0.5 min-h-12 rounded-full px-2 py-3 text-xs font-semibold min-[520px]:gap-1.5 min-[520px]:px-3.5 min-[520px]:text-sm ${tab === "manage" ? "bg-white text-[#101018]" : "text-white/65"}`}>
            <span className={tab === "manage" ? "anim-nav-pop" : ""}><Icon path="M4 7h16M4 12h16M4 17h10" size={16} /></span>
            <span>{t("Gestionar")}</span>
          </button>
          <button type="button" onClick={() => setTab("account")} aria-pressed={tab === "account"} aria-label={t("Cuenta y hogar")}
            className={`spring flex min-h-12 items-center rounded-full p-1.5 ${tab === "account" ? "bg-white" : ""}`}>
            <Avatar name={user?.name ?? "?"} photoUrl={user?.photoUrl} size={32} />
          </button>
        </div>
      </nav>

      {remindersOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={t("Recordatorios de renovación")}>
          <button type="button" aria-label={t("Cerrar recordatorios")}
            className="sheet-backdrop anim-fade absolute inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={() => setRemindersOpen(false)} />
          <div className="sheet-panel anim-sheet relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[30px] bg-white p-6 pb-8 text-[#17172a] shadow-2xl sm:rounded-[30px]">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[22px] font-extrabold tracking-tight">{t("Recordatorios de renovación")}</h2>
              <button type="button" onClick={() => setRemindersOpen(false)}
                className="spring flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06]"
                aria-label={t("Cerrar")}>
                <Icon path="M6 6l12 12M18 6L6 18" size={16} />
              </button>
            </div>
            <p className="mt-3 text-[15px] leading-relaxed text-[#55556a]">
              {t("En iPhone, abre esta página en Safari, toca Compartir → «Añadir a pantalla de inicio» y entra desde su icono, como una app más.")} </p>
            <label htmlFor="reminder-choice" className="mb-1.5 mt-5 block text-sm font-bold">
              {t("Avísame")} </label>
            <select id="reminder-choice" value={reminderChoice}
              onChange={(e) => setReminderChoice(Number(e.target.value))}
              className="w-full appearance-none rounded-2xl border border-black/10 bg-white px-4 py-3.5 text-base font-semibold outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value={0}>{t("El mismo día")}</option>
              <option value={1}>{t("1 día antes")}</option>
              <option value={2}>{t("2 días antes")}</option>
              <option value={3}>{t("3 días antes")}</option>
              <option value={7}>{t("7 días antes")}</option>
            </select>
            <p className="mt-3 text-sm leading-relaxed text-[#7a7a8c]">
              {t("Se guarda para todas tus suscripciones activas. Ojo, tal cual: esta web")} <strong className="text-[#17172a]">{t("no puede mandarte notificaciones push")}</strong>  {t("como una app de la App Store. El aviso que seguro te llega es el de")} <strong className="text-[#17172a]">  {t("tu calendario")}</strong>  {t("al descargar los recordatorios de abajo; también queda guardado para el correo del servidor, pero con el remitente gratuito puede no llegar a todos los miembros del hogar.")} </p>
            <button type="button" disabled={savingReminders}
              onClick={() => void saveReminders(true)}
              className="spring mt-5 w-full rounded-full bg-[#101018] py-4 font-bold text-white shadow-lg disabled:opacity-50">
              {savingReminders ? t("Guardando…") : t("Guardar y descargar recordatorios")}
            </button>
            <button type="button" disabled={savingReminders}
              onClick={() => void saveReminders(false)}
              className="spring mt-2 w-full rounded-full bg-black/[0.06] py-3.5 font-bold disabled:opacity-50">
              {t("Solo guardar el aviso")} </button>
          </div>
        </div>
      )}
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
          onSettle={(date, settled, amountCents) => settlementMutation.mutate({ sub: detailSub, date, settled, amountCents })}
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
