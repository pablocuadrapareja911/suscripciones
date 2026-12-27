import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import type { Sub, Cycle, Status, Currency, Channel, Payload, SheetState } from "../types";
import { COLORS, CATEGORIES, CYCLE_LABEL, CYCLE_SHORT, CHANNEL_LABEL, STATUS_LABEL, WEEKDAYS } from "../catalog";
import { PresetPicker } from "./PresetPicker";
import { FIELDS, annualDeltaVsStart, fmtFor, originalAmount, parseDateKey, dateKey, personalAmount, nextCharge, longDate, shortDate, parseAmount, payloadFromSub } from "../lib";
import { SubIcon, LogoTile, Chevron } from "../ui";
import { useBodyScrollLock } from "../scroll-lock";
import { LOGOS, logoById, matchLogo } from "../logos";

export function SubscriptionSheet({ sheet, currency, existing, onClose, onSaved }: {
  sheet: Exclude<SheetState, null>;
  currency: Currency;
  existing: Sub[];
  onClose: () => void;
  onSaved: (msg: string, deleted?: Payload) => void;
}) {
  useBodyScrollLock();
  const editing = sheet.mode === "edit" ? sheet.sub : null;
  const preset = sheet.mode === "add" ? sheet.preset : undefined;
  const presetDay = sheet.mode === "add" ? sheet.presetDay : null;
  const presetAmount = sheet.mode === "add" ? sheet.presetAmountCents : undefined;
  const fmt = fmtFor(currency);
  // Borrador: lo escrito no se pierde al cerrar (solo al añadir).
  const draft = (() => {
    if (editing || preset) return null;
    try {
      const raw = window.localStorage.getItem("sub-draft-v2");
      return raw ? (JSON.parse(raw) as Record<string, string>) : null;
    } catch { return null; }
  })();
  const [name, setName] = useState(editing?.name ?? preset?.name ?? draft?.name ?? "");
  const [amount, setAmount] = useState(editing
    ? (editing.amountCents / 100).toFixed(2).replace(".", ",")
    : presetAmount !== undefined
      ? (presetAmount / 100).toFixed(2).replace(".", ",")
      : preset?.priceCents !== undefined
        ? (preset.priceCents / 100).toFixed(2).replace(".", ",")
        : draft?.amount ?? "");
  const [day, setDay] = useState(editing ? String(editing.billingDay) : presetDay !== null ? String(presetDay) : draft?.day ?? "");
  const [weekday, setWeekday] = useState(editing?.billingWeekday ?? 1);
  const [cycle, setCycle] = useState<Cycle>(editing?.cycle ?? preset?.cycleHint ?? (draft?.cycle as Cycle | undefined) ?? "monthly");
  const [month, setMonth] = useState(editing?.billingMonth ?? new Date().getMonth() + 1);
  const [color, setColor] = useState(editing?.color ?? preset?.color ?? COLORS[2] ?? "#0a84ff");
  // Logo: null = automático por nombre, "none" = iniciales,
  // otro valor = logo de la galería, "custom" = imagen subida.
  const [logoKey, setLogoKey] = useState<string | null>(editing?.logoKey ?? preset?.logo ?? null);
  const [logoImage, setLogoImage] = useState<{ dataBase64: string; preview: string } | null>(null);
  const [showLogos, setShowLogos] = useState(false);
  const [logoQuery, setLogoQuery] = useState("");
  const [lastUsedOn, setLastUsedOn] = useState(editing?.lastUsedOn ?? "");
  const logoFileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState(editing?.category ?? preset?.category ?? "Otros");
  const [paymentMethod, setPaymentMethod] = useState(editing?.paymentMethod ?? "");
  const [reminderDays, setReminderDays] = useState(editing?.reminderDays ?? 3);
  const [trialEndsOn, setTrialEndsOn] = useState(editing?.trialEndsOn ?? "");
  const [startDate, setStartDate] = useState(editing?.startDate ?? "");
  const [endDate, setEndDate] = useState(editing?.endDate ?? "");
  const [website, setWebsite] = useState(editing?.website ?? "");
  const [splitCount, setSplitCount] = useState(editing?.splitCount ?? 1);
  const [payerName, setPayerName] = useState(editing?.payerName ?? "");
  const [myShare, setMyShare] = useState(
    editing?.myShareCents !== null && editing?.myShareCents !== undefined
      ? (editing.myShareCents / 100).toFixed(2).replace(".", ",") : "",
  );
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [status, setStatus] = useState<Status>(editing?.status ?? "active");
  const [variableAmount, setVariableAmount] = useState(editing?.variableAmount ?? preset?.variable ?? false);
  const [amountMin, setAmountMin] = useState(editing?.amountMinCents != null ? (editing.amountMinCents / 100).toFixed(2).replace(".", ",") : "");
  const [amountMax, setAmountMax] = useState(editing?.amountMaxCents != null ? (editing.amountMaxCents / 100).toFixed(2).replace(".", ",") : "");
  const [pauseUntil, setPauseUntil] = useState(editing?.pauseUntil ?? "");
  const [commitmentEnd, setCommitmentEnd] = useState(editing?.commitmentEnd ?? "");
  const [cancelUrl, setCancelUrl] = useState(editing?.cancelUrl ?? "");
  const [billingChannel, setBillingChannel] = useState<Channel>(editing?.billingChannel ?? preset?.channel ?? "web");
  const [subCurrency, setSubCurrency] = useState<Currency>(editing?.currency ?? currency);
  const [annualPrice, setAnnualPrice] = useState(editing?.annualPriceCents != null ? (editing.annualPriceCents / 100).toFixed(2).replace(".", ",") : "");
  const [sharedWith, setSharedWith] = useState(editing?.sharedWith ?? "");
  const [anchorDate, setAnchorDate] = useState(editing?.anchorDate ?? "");
  const [priceEffectiveDate, setPriceEffectiveDate] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [showMore, setShowMore] = useState(Boolean(editing));
  // Alta de un toque: solo Mensual/Anual a la vista; el resto, plegado.
  const [showAllCycles, setShowAllCycles] = useState(
    Boolean(editing) || (cycle !== "monthly" && cycle !== "yearly"),
  );
  const amountRef = useRef<HTMLInputElement>(null);
  const dayRef = useRef<HTMLInputElement>(null);
  // Al elegir un servicio típico, el foco va directo a lo único que falta:
  // el importe si no trae precio orientativo, o el día si ya lo trae.
  const focusNextField = (hasPrice: boolean) => {
    window.setTimeout(() => {
      const target = hasPrice && cycle !== "weekly" && cycle !== "fourweekly"
        ? dayRef.current : amountRef.current;
      target?.focus();
      target?.select();
    }, 380);
  };
  useEffect(() => {
    if (preset) focusNextField(presetAmount !== undefined || preset.priceCents !== undefined);
    // Solo al abrir la ficha con un servicio ya elegido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const duplicate = !editing && name.trim()
    ? existing.find((sub) => sub.name.trim().toLowerCase() === name.trim().toLowerCase())
    : undefined;
  useEffect(() => {
    if (editing) return;
    try {
      if (name.trim() || amount.trim() || day.trim()) {
        window.localStorage.setItem("sub-draft-v2", JSON.stringify({ name, amount, day, cycle }));
      }
    } catch { /* sin espacio */ }
  }, [editing, name, amount, day, cycle]);

  // Imagen propia como logo: se recorta a cuadrado y se reduce a 256px
  // en el propio dispositivo, así pesa poco y se ve nítida en la baldosa.
  const handleLogoFile = async (file: File) => {
    if (!file.type.startsWith("image/")) { setError("Ese archivo no es una imagen. Elige una foto o un logo en PNG o JPG."); return; }
    if (file.size > 10_000_000) { setError("La imagen es demasiado grande (máximo 10 MB)."); return; }
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("bad image"));
        img.src = url;
      });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      if (side < 16) throw new Error("too small");
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) throw new Error("no canvas");
      ctx2d.drawImage(
        img,
        (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
        0, 0, 256, 256,
      );
      URL.revokeObjectURL(url);
      const preview = canvas.toDataURL("image/png");
      setLogoImage({ dataBase64: preview.split(",")[1] ?? "", preview });
      setLogoKey("custom");
      setShowLogos(false);
      setError("");
    } catch {
      setError("No se pudo leer esa imagen. Prueba con un PNG o JPG.");
    }
  };

  const save = useMutation({
    mutationFn: async (payload: Payload) => (editing
      ? await api.updateSubscription({ id: editing.id, ...payload })
      : await api.createSubscription(payload)),
    onSuccess: () => {
      try { window.localStorage.removeItem("sub-draft-v2"); } catch { /* nada */ }
      onSaved(editing ? "Cambios guardados" : `${name.trim()} añadida al calendario`);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "No se pudo guardar. Inténtalo otra vez."),
  });
  const remove = useMutation({
    mutationFn: async () => { if (editing) await api.deleteSubscription({ id: editing.id }); },
    onSuccess: () => { if (editing) onSaved(`${editing.name} borrada`, payloadFromSub(editing)); },
    onError: (e) => setError(e instanceof Error ? e.message : "No se pudo borrar. Inténtalo otra vez."),
  });

  const dayNum = Number.parseInt(day, 10);
  const submit = () => {
    const cents = parseAmount(amount);
    const shareCents = myShare.trim() ? parseAmount(myShare) : null;
    if (!name.trim()) { setError("Falta el nombre del servicio."); return; }
    if (!amount.trim() || Number.isNaN(cents) || cents < 0) { setError("Falta el importe, por ejemplo 12,99."); return; }
    if (cycle !== "weekly" && cycle !== "fourweekly" && (!day.trim() || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 32)) {
      setError("Falta el día de cobro: ¿qué día del mes te lo cobran? Pon un número del 1 al 31, o 32 para el último día.");
      return;
    }
    if (duplicate && !confirmDuplicate) {
      setError(`Ya tienes «${duplicate.name}» en la app. Si es otra distinta, toca otra vez «Añadir al calendario» para confirmar.`);
      setConfirmDuplicate(true);
      return;
    }
    if (/^\d{12,19}$/.test(paymentMethod.replace(/[\s-]/g, ""))) {
      setError("No guardes el número de tarjeta: pon solo un alias, por ejemplo «Tarjeta principal».");
      setShowMore(true);
      return;
    }
    if (shareCents !== null && (Number.isNaN(shareCents) || shareCents < 0 || shareCents > cents)) {
      setError("Tu parte no puede ser mayor que el importe total.");
      setShowMore(true);
      return;
    }
    if (startDate && endDate && endDate < startDate) { setError("La fecha de fin va antes que la de inicio."); setShowMore(true); return; }
    if (website.trim() && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(website.trim())) {
      setError("La web debe empezar por https:// o http://, o déjala vacía.");
      setShowMore(true);
      return;
    }
    setError("");
    save.mutate({
      name: name.trim(), amountCents: cents,
      billingDay: cycle === "weekly" || cycle === "fourweekly" ? 1 : dayNum,
      billingMonth: cycle === "monthly" || cycle === "weekly" || cycle === "fourweekly" ? null : month,
      billingWeekday: cycle === "weekly" ? weekday : null,
      cycle, color, notes: notes.trim(), active: status === "active",
      category, paymentMethod: paymentMethod.trim(), reminderDays,
      trialEndsOn: trialEndsOn || null, startDate: startDate || null, endDate: endDate || null,
      website: website.trim(), splitCount, payerName: payerName.trim(),
      myShareCents: shareCents, status,
      variableAmount,
      amountMinCents: variableAmount && amountMin.trim() ? parseAmount(amountMin) : null,
      amountMaxCents: variableAmount && amountMax.trim() ? parseAmount(amountMax) : null,
      pauseUntil: status === "paused" && pauseUntil ? pauseUntil : null,
      commitmentEnd: commitmentEnd || null,
      cancelUrl: cancelUrl.trim(), billingChannel, currency: subCurrency,
      annualPriceCents: annualPrice.trim() ? parseAmount(annualPrice) : null,
      sharedWith: sharedWith.trim(),
      anchorDate: cycle === "fourweekly" ? (anchorDate || startDate || dateKey(new Date())) : null,
      priceEffectiveDate: editing && cents !== editing.amountCents && priceEffectiveDate ? priceEffectiveDate : null,
      inactiveFrom: editing?.inactiveFrom ?? null,
      inactiveUntil: editing?.inactiveUntil ?? null,
      statusEffectiveDate: dateKey(new Date()),
      logoKey,
      logoImageBase64: logoKey === "custom" ? logoImage?.dataBase64 ?? null : null,
      logoMimeType: logoKey === "custom" && logoImage ? "image/png" : null,
      logoSourceId: null,
      lastUsedOn: lastUsedOn || null,
    });
  };

  const amountCentsPreview = parseAmount(amount);
  const sharePreview = myShare.trim() ? parseAmount(myShare) : null;
  const previewSub: Sub = {
    id: editing?.id ?? 0, name: name || "?", amountCents: Number.isNaN(amountCentsPreview) ? 0 : amountCentsPreview,
    billingDay: Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 31 ? dayNum : 1,
    billingMonth: month, billingWeekday: weekday, cycle, color, notes,
    active: status === "active", category, paymentMethod, reminderDays,
    trialEndsOn: trialEndsOn || null, startDate: startDate || null, endDate: endDate || null,
    website, splitCount, payerName: payerName.trim(),
    myShareCents: sharePreview !== null && !Number.isNaN(sharePreview) ? sharePreview : null, status,
    variableAmount, amountMinCents: null, amountMaxCents: null,
    pauseUntil: pauseUntil || null, commitmentEnd: commitmentEnd || null,
    cancelUrl, billingChannel, currency: subCurrency,
    annualPriceCents: annualPrice.trim() ? parseAmount(annualPrice) : null,
    sharedWith, anchorDate: anchorDate || null,
    inactiveFrom: editing?.inactiveFrom ?? null,
    inactiveUntil: editing?.inactiveUntil ?? null,
    logoKey, lastUsedOn: lastUsedOn || null,
    logoUrl: logoImage?.preview ?? (logoKey === "custom" ? editing?.logoUrl ?? null : null),
  };
  const autoLogo = matchLogo(name);
  const chosenLogo = logoById(logoKey);
  const logoLabel = logoKey === "custom" ? "Tu imagen"
    : chosenLogo ? chosenLogo.label
    : logoKey === "none" ? "Iniciales"
    : autoLogo ? `${autoLogo.label} (automático)` : "Iniciales (automático)";
  const logoHint = logoKey === "custom" ? "Imagen subida por ti"
    : chosenLogo ? "Logo elegido de la galería"
    : logoKey === "none" ? "Sin logo, solo las iniciales con tu color"
    : autoLogo ? "Reconocido por el nombre del servicio"
    : "Si escribes un servicio conocido, su logo sale solo";
  const basicReady = Boolean(name.trim()) && !Number.isNaN(amountCentsPreview) && amount.trim() !== ""
    && (cycle === "weekly" || cycle === "fourweekly" || (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 32));
  const nextPreview = basicReady ? nextCharge({ ...previewSub, status: "active" }, new Date()) : null;
  const inputCls = "w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]";
  const labelCls = "mb-1.5 block text-sm font-semibold text-[var(--dim)]";
  const currencySymbol = subCurrency === "EUR" ? "€" : subCurrency === "USD" ? "$" : "£";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={editing ? `Editar ${editing.name}` : "Añadir suscripción"}>
      <button type="button" aria-label="Cerrar" onClick={onClose} className="sheet-backdrop anim-fade absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div className="sheet-panel anim-sheet relative max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-[var(--surface)] p-5 pb-safe sm:rounded-[32px]">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--border)] sm:hidden" aria-hidden />
        <div className="flex items-center gap-3">
          <SubIcon sub={previewSub} size={48} dimmed={status !== "active"} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-extrabold">{editing ? "Editar suscripción" : "Nueva suscripción"}</h2>
            <p className="truncate text-sm text-[var(--dim)]">
              {editing ? `${category} · ${CYCLE_LABEL[cycle].toLowerCase()}` : "Servicio, importe y día. Nada más."}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="spring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-lg font-bold">✕</button>
        </div>

        {!editing && !name.trim() && (
          <div className="mt-4" aria-label="Servicios frecuentes">
            <PresetPicker fmt={fmt} initial={6} compact onPick={(p) => {
              setName(p.name); setColor(p.color); setCategory(p.category);
              setLogoKey(p.logo ?? null); setLogoImage(null);
              if (p.priceCents !== undefined) setAmount((p.priceCents / 100).toFixed(2).replace(".", ","));
              if (p.channel) setBillingChannel(p.channel);
              if (p.variable) setVariableAmount(true);
              if (p.cycleHint) setCycle(p.cycleHint);
              focusNextField(p.priceCents !== undefined);
            }} />
          </div>
        )}

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="sub-name" className={labelCls}>Nombre</label>
            <input id="sub-name" {...FIELDS.createSubscription.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="Netflix, gimnasio, iCloud…" className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sub-amount" className={labelCls}>Importe total ({currencySymbol})</label>
              <input id="sub-amount" ref={amountRef} inputMode="decimal" enterKeyHint="next" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12,99" className={inputCls} />
            </div>
            {cycle === "weekly" ? (
              <div>
                <label htmlFor="sub-weekday" className={labelCls}>Día de la semana</label>
                <select id="sub-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className={inputCls}>
                  {WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                </select>
              </div>
            ) : cycle === "fourweekly" ? (
              <div>
                <label htmlFor="sub-anchor" className={labelCls}>Primer cobro (cada 28 días)</label>
                <input id="sub-anchor" type="date" value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value)} className={inputCls} />
              </div>
            ) : (
              <div>
                <label htmlFor="sub-day" className={labelCls}>Día de cobro (1–31)</label>
                <input id="sub-day" ref={dayRef} type="number" inputMode="numeric" enterKeyHint="done" min={1} max={32} value={day}
                  onChange={(e) => setDay(e.target.value)} placeholder="Ej.: 15" className={inputCls} />
                <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Días frecuentes de cobro">
                  {[
                    { label: `Hoy (${new Date().getDate()})`, value: String(new Date().getDate()) },
                    { label: "Día 1", value: "1" },
                    { label: "Día 15", value: "15" },
                    { label: "Último día", value: "32" },
                  ].map((chip) => (
                    <button key={chip.label} type="button" onClick={() => setDay(chip.value)} aria-pressed={day === chip.value}
                      aria-label={`Cobro el ${chip.label.toLowerCase()}`}
                      className={`spring rounded-full px-3 py-1.5 text-xs font-bold ${day === chip.value ? "bg-[#101018] text-white" : "bg-[var(--surface-2)] text-[var(--dim)]"}`}>
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {preset && preset.priceCents !== undefined && !editing && (
            <p className="-mt-1 text-xs text-[var(--dim)]">Precio orientativo de {preset.name} en España: ajústalo a lo que pagas tú.</p>
          )}
          {editing && amount.trim() && !Number.isNaN(amountCentsPreview)
            && amountCentsPreview !== editing.amountCents && (
            <p role="status" className="anim-rise -mt-1 rounded-2xl bg-[#ff9f0a]/14 px-4 py-2.5 text-sm font-semibold leading-relaxed">
              Con este precio te costará {fmt(Math.abs(annualDeltaVsStart(editing, amountCentsPreview)))}{" "}
              {annualDeltaVsStart(editing, amountCentsPreview) > 0 ? "más" : "menos"} al año que cuando empezaste
              ({fmtFor(editing.currency)(originalAmount(editing))} {CYCLE_SHORT[editing.cycle]} entonces).
              El cambio queda guardado en el historial, sin reescribir el pasado.
            </p>
          )}
          {duplicate && (
            <p role="alert" className="-mt-1 rounded-2xl bg-[#ff9f0a]/15 px-4 py-2.5 text-sm font-semibold">
              Ojo: ya tienes «{duplicate.name}» ({fmt(personalAmount(duplicate))} {CYCLE_SHORT[duplicate.cycle]}). Añádela solo si es otra distinta.
            </p>
          )}
          {presetDay !== null && cycle !== "weekly" && (
            <p className="-mt-1 text-xs text-[var(--dim)]">Día {presetDay} porque tocaste ese día en el calendario. Cámbialo si te cobran otro día.</p>
          )}
          <div>
            <span className={labelCls}>Se cobra</span>
            {!showAllCycles ? (
              <div className="flex gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="group" aria-label="Periodicidad">
                {(["monthly", "yearly"] as Cycle[]).map((c) => (
                  <button key={c} type="button" onClick={() => setCycle(c)} aria-pressed={cycle === c}
                    className={`spring flex-1 rounded-xl px-2 py-3 text-sm font-bold ${cycle === c ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>
                    {CYCLE_LABEL[c]}
                  </button>
                ))}
                <button type="button" onClick={() => setShowAllCycles(true)} aria-expanded={showAllCycles}
                  className="spring flex-1 rounded-xl px-2 py-3 text-sm font-semibold text-[var(--dim)]"
                  aria-label="Otra periodicidad: semanal, trimestral…">
                  Otra…
                </button>
              </div>
            ) : (
              <div className="anim-rise flex flex-wrap gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="group" aria-label="Periodicidad">
                {(Object.keys(CYCLE_LABEL) as Cycle[]).map((c) => (
                  <button key={c} type="button" onClick={() => setCycle(c)} aria-pressed={cycle === c}
                    className={`spring flex-1 whitespace-nowrap rounded-xl px-2 py-2.5 text-sm font-semibold ${cycle === c ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>
                    {CYCLE_LABEL[c]}
                  </button>
                ))}
              </div>
            )}
          </div>
          {cycle !== "monthly" && cycle !== "weekly" && cycle !== "fourweekly" && (
            <div className="anim-rise">
              <label htmlFor="sub-month" className={labelCls}>{cycle === "yearly" ? "Mes del cobro anual" : "Mes de referencia"}</label>
              <select id="sub-month" value={month} onChange={(e) => setMonth(Number(e.target.value))} className={inputCls}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {new Date(2026, i, 1).toLocaleDateString("es-ES", { month: "long" })}
                  </option>
                ))}
              </select>
            </div>
          )}

          {basicReady && (
            <p role="status" className="anim-rise rounded-2xl bg-[#0a84ff]/10 px-4 py-3 text-sm leading-relaxed">
              Así quedará: <strong>{name.trim()}</strong>, {variableAmount ? "≈" : ""}{fmt(personalAmount(previewSub))} {CYCLE_SHORT[cycle]}
              {cycle === "weekly" ? ` los ${WEEKDAYS[weekday - 1]?.toLowerCase()}` : cycle === "fourweekly" ? " cada 28 días" : dayNum >= 32 ? " el último día del mes" : ` el día ${dayNum}`}
              {splitCount > 1 || sharePreview !== null ? ` (tu parte de ${fmt(amountCentsPreview)})` : ""}
              {nextPreview ? <>. Próximo cobro: <strong>{longDate(nextPreview)}</strong></> : ""}.
            </p>
          )}

          <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}
            className="spring flex w-full items-center justify-between rounded-2xl bg-[var(--surface-2)] px-4 py-3.5 text-left font-bold">
            <span>Más opciones <span className="font-medium text-[var(--dim)]">(opcional: logo, compartida, prueba gratuita…)</span></span>
            <span aria-hidden className={`transition-transform ${showMore ? "rotate-90" : ""}`}><Chevron dir="right" /></span>
          </button>

          {showMore && (
            <div className="anim-rise space-y-5">
              <fieldset className="space-y-4">
                <legend className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Servicio</legend>
            <div>
              <span className={labelCls}>Logo</span>
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--surface-2)] p-3">
                <SubIcon sub={previewSub} size={46} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{logoLabel}</p>
                  <p className="text-xs leading-snug text-[var(--dim)]">{logoHint}</p>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setShowLogos((v) => !v)} aria-expanded={showLogos}
                  className="spring rounded-2xl bg-[var(--surface-2)] py-2.5 text-sm font-bold"
                  aria-label="Elegir un logo de la galería">
                  {showLogos ? "Cerrar galería" : "Elegir logo"}
                </button>
                <button type="button" onClick={() => logoFileRef.current?.click()}
                  className="spring rounded-2xl bg-[var(--surface-2)] py-2.5 text-sm font-bold"
                  aria-label="Subir una imagen como logo">
                  Subir imagen
                </button>
              </div>
              <input ref={logoFileRef} type="file" accept="image/*" className="hidden"
                aria-label="Imagen para el logo"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleLogoFile(file);
                }} />
              {showLogos && (
                <div className="anim-rise mt-2 max-h-80 overflow-y-auto rounded-2xl bg-[var(--surface-2)]/60 p-2"
                  role="group" aria-label="Galería de logos">
                  <label htmlFor="logo-search" className="sr-only">Buscar un logo</label>
                  <input id="logo-search" value={logoQuery} onChange={(e) => setLogoQuery(e.target.value)}
                    placeholder="Busca un logo: Steam, Endesa, Calm…"
                    className="mb-2 w-full rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
                  <div className="grid grid-cols-4 gap-1 min-[480px]:grid-cols-5">
                    <button type="button" aria-pressed={logoKey === null}
                      onClick={() => { setLogoKey(null); setLogoImage(null); }}
                      className={`spring flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 ${logoKey === null ? "bg-[var(--surface)] shadow ring-2 ring-[var(--accent)]" : ""}`}
                      aria-label="Logo automático según el nombre">
                      <SubIcon sub={{ name: name || "?", color, logoKey: null }} size={42} />
                      <span className="w-full truncate text-center text-[11px] font-semibold">Automático</span>
                    </button>
                    <button type="button" aria-pressed={logoKey === "none"}
                      onClick={() => { setLogoKey("none"); setLogoImage(null); }}
                      className={`spring flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 ${logoKey === "none" ? "bg-[var(--surface)] shadow ring-2 ring-[var(--accent)]" : ""}`}
                      aria-label="Sin logo, solo iniciales">
                      <SubIcon sub={{ name: name || "Ab", color, logoKey: "none" }} size={42} />
                      <span className="w-full truncate text-center text-[11px] font-semibold">Iniciales</span>
                    </button>
                    {LOGOS.filter((logo) => !logoQuery.trim()
                      || `${logo.label} ${logo.aliases.join(" ")}`.toLowerCase()
                        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                        .includes(logoQuery.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")))
                      .map((logo) => (
                      <button key={logo.id} type="button" aria-pressed={logoKey === logo.id}
                        onClick={() => { setLogoKey(logo.id); setLogoImage(null); setColor(logo.color); }}
                        className={`spring flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 ${logoKey === logo.id ? "bg-[var(--surface)] shadow ring-2 ring-[var(--accent)]" : ""}`}
                        aria-label={`Usar el logo de ${logo.label}`}>
                        <LogoTile logo={logo} size={42} />
                        <span className="w-full truncate text-center text-[11px] font-semibold">{logo.label}</span>
                      </button>
                    ))}
                  </div>
                  <p className="px-2 pb-1 pt-2 text-xs text-[var(--dim)]">
                    ¿No está el tuyo? Sube una imagen con «Subir imagen» y se guardará con esta suscripción.
                  </p>
                </div>
              )}
            </div>
                <div>
                  <label htmlFor="sub-category" className={labelCls}>Categoría</label>
                  <select id="sub-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    {!CATEGORIES.includes(category) && <option value={category}>{category}</option>}
                  </select>
                </div>
                <div>
                  <span className={labelCls}>Color en el calendario</span>
                  <div className="flex flex-wrap gap-2.5" role="group" aria-label="Color">
                    {COLORS.map((c) => (
                      <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
                        className="spring h-10 w-10 rounded-full"
                        style={{ background: c, boxShadow: color === c ? `0 0 0 3px var(--surface), 0 0 0 6px ${c}` : "none" }} />
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="sub-payment" className={labelCls}>Método de pago (solo un alias)</label>
                  <input id="sub-payment" {...FIELDS.createSubscription.paymentMethod} value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)} placeholder="Tarjeta principal, PayPal…" list="payment-methods" className={inputCls} />
                  <datalist id="payment-methods">
                    {["Tarjeta principal", "Cuenta bancaria", "PayPal", "Bizum", "Apple Pay", "Google Pay"].map((m) => <option key={m} value={m} />)}
                  </datalist>
                  <p className="mt-1.5 text-xs text-[var(--dim)]">Nunca pongas el número de la tarjeta: la app lo rechaza. Solo un alias para reconocerla.</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sub-channel" className={labelCls}>Dónde se cobra</label>
                    <select id="sub-channel" value={billingChannel}
                      onChange={(e) => setBillingChannel(e.target.value as Channel)} className={inputCls}>
                      {(Object.keys(CHANNEL_LABEL) as Channel[]).map((ch) => (
                        <option key={ch} value={ch}>{CHANNEL_LABEL[ch]}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sub-currency" className={labelCls}>Moneda del importe</label>
                    <select id="sub-currency" value={subCurrency}
                      onChange={(e) => setSubCurrency(e.target.value as Currency)} className={inputCls}>
                      <option value="EUR">€ Euros</option>
                      <option value="USD">$ Dólares</option>
                      <option value="GBP">£ Libras</option>
                    </select>
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--surface-2)] px-4 py-3">
                  <label htmlFor="sub-variable" className="flex items-center justify-between gap-3 font-semibold">
                    <span>Importe variable
                      <span className="block text-xs font-medium text-[var(--dim)]">Luz, agua, móvil… El importe de arriba es tu estimación.</span>
                    </span>
                    <input id="sub-variable" type="checkbox" checked={variableAmount}
                      onChange={(e) => setVariableAmount(e.target.checked)}
                      className="h-6 w-6 shrink-0 accent-[#0a84ff]" />
                  </label>
                  {variableAmount && (
                    <div className="anim-rise mt-3 grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="sub-amount-min" className={labelCls}>Suele ser desde ({currencySymbol})</label>
                        <input id="sub-amount-min" inputMode="decimal" value={amountMin}
                          onChange={(e) => setAmountMin(e.target.value)} placeholder="30" className={inputCls} />
                      </div>
                      <div>
                        <label htmlFor="sub-amount-max" className={labelCls}>Hasta ({currencySymbol})</label>
                        <input id="sub-amount-max" inputMode="decimal" value={amountMax}
                          onChange={(e) => setAmountMax(e.target.value)} placeholder="80" className={inputCls} />
                      </div>
                    </div>
                  )}
                </div>
                {cycle === "monthly" && (
                  <div>
                    <label htmlFor="sub-annual" className={labelCls}>Precio del plan anual ({currencySymbol}, opcional)</label>
                    <input id="sub-annual" inputMode="decimal" value={annualPrice}
                      onChange={(e) => setAnnualPrice(e.target.value)} placeholder="Para comparar mensual contra anual" className={inputCls} />
                  </div>
                )}
                {editing && amount.trim() && parseAmount(amount) !== editing.amountCents && (
                  <div className="anim-rise rounded-2xl bg-[#ff9f0a]/12 px-4 py-3">
                    <label htmlFor="sub-price-date" className="mb-1.5 block text-sm font-semibold">
                      El precio cambia: ¿desde cuándo?
                    </label>
                    <input id="sub-price-date" type="date" value={priceEffectiveDate}
                      onChange={(e) => setPriceEffectiveDate(e.target.value)} className={inputCls} />
                    <p className="mt-1.5 text-xs text-[var(--dim)]">
                      Vacío = desde hoy. Los meses anteriores conservan el precio antiguo en el calendario y los totales.
                    </p>
                  </div>
                )}
              </fieldset>

              <fieldset className="space-y-4">
                <legend className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Compartida</legend>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
                  <span>
                    <span className="block font-semibold">Entre cuántas personas</span>
                    <span className="block text-xs text-[var(--dim)]">
                      {splitCount === 1 ? "La pagas tú entera" : `A partes iguales serían ${Number.isNaN(amountCentsPreview) ? "—" : fmt(Math.round(amountCentsPreview / splitCount))} cada uno`}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <button type="button" onClick={() => setSplitCount((v) => Math.max(1, v - 1))} aria-label="Una persona menos"
                      className="spring flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-xl font-bold">−</button>
                    <span className="w-8 text-center text-lg font-extrabold" aria-label={`${splitCount} personas`}>{splitCount}</span>
                    <button type="button" onClick={() => setSplitCount((v) => Math.min(20, v + 1))} aria-label="Una persona más"
                      className="spring flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-xl font-bold">+</button>
                  </span>
                </div>
                {splitCount > 1 && (
                  <div className="anim-rise grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                    <div>
                      <label htmlFor="sub-payer" className={labelCls}>Quién paga</label>
                      <input id="sub-payer" {...FIELDS.createSubscription.payerName} value={payerName}
                        onChange={(e) => setPayerName(e.target.value)} placeholder="Ej.: yo, Rocío…" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="sub-my-share" className={labelCls}>Mi parte exacta ({currencySymbol}, opcional)</label>
                      <input id="sub-my-share" inputMode="decimal" value={myShare}
                        onChange={(e) => setMyShare(e.target.value)} placeholder="Vacío = a partes iguales" className={inputCls} />
                    </div>
                    <div className="min-[480px]:col-span-2">
                      <label htmlFor="sub-shared-with" className={labelCls}>Compartida con (nombres separados por comas)</label>
                      <input id="sub-shared-with" {...FIELDS.createSubscription.sharedWith} value={sharedWith}
                        onChange={(e) => setSharedWith(e.target.value)} placeholder="Ej.: Rocío" className={inputCls} />
                    </div>
                    {!Number.isNaN(amountCentsPreview) && amountCentsPreview > 0 && (
                      <p className="text-sm text-[var(--dim)] min-[480px]:col-span-2">
                        Tu parte: <strong className="text-[var(--text)]">{fmt(personalAmount(previewSub))}</strong>
                        {" · "}cada una de las demás: <strong className="text-[var(--text)]">{fmt(Math.round((amountCentsPreview - personalAmount(previewSub)) / (splitCount - 1)))}</strong>
                        {payerName.trim() ? <> · paga <strong className="text-[var(--text)]">{payerName.trim()}</strong></> : ""}
                      </p>
                    )}
                  </div>
                )}
              </fieldset>

              <fieldset className="space-y-4">
                <legend className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Aviso y fechas</legend>
                <div>
                  <label htmlFor="sub-reminder" className={labelCls}>Aviso dentro de la app</label>
                  <select id="sub-reminder" value={reminderDays} onChange={(e) => setReminderDays(Number(e.target.value))} className={inputCls}>
                    <option value={0}>El mismo día</option>
                    <option value={1}>1 día antes</option>
                    <option value={3}>3 días antes</option>
                    <option value={7}>7 días antes</option>
                    <option value={14}>14 días antes</option>
                  </select>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)]">
                    Ojo: esto <strong>no es una notificación del móvil</strong>. Solo verás el aviso si abres la app.
                    Para que te avise el móvil, guarda la suscripción y añade el recordatorio a tu calendario desde su ficha.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
                  <div>
                    <label htmlFor="sub-trial" className={labelCls}>Fin de prueba gratuita</label>
                    <input id="sub-trial" type="date" value={trialEndsOn} onChange={(e) => setTrialEndsOn(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor="sub-start" className={labelCls}>Fecha de inicio</label>
                    <input id="sub-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor="sub-end" className={labelCls}>Fecha de fin</label>
                    <input id="sub-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
                  </div>
                </div>
                {trialEndsOn && (
                  <p role="alert" className="rounded-2xl bg-[#ff9f0a]/15 px-4 py-3 text-sm leading-relaxed">
                    La prueba termina el <strong>{shortDate(parseDateKey(trialEndsOn) ?? new Date())}</strong> y después te cobrarán
                    {amount.trim() && !Number.isNaN(amountCentsPreview) ? <> <strong>{fmt(amountCentsPreview)}</strong></> : " el importe"} si no cancelas.
                    La app no te avisará fuera de ella: al guardarla, añade el recordatorio a tu calendario desde la ficha.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                  <div>
                    <label htmlFor="sub-commitment" className={labelCls}>Permanencia hasta</label>
                    <input id="sub-commitment" type="date" value={commitmentEnd}
                      onChange={(e) => setCommitmentEnd(e.target.value)} className={inputCls} />
                  </div>
                  {status === "paused" && (
                    <div className="anim-rise">
                      <label htmlFor="sub-pause-until" className={labelCls}>Pausada hasta (vuelve el)</label>
                      <input id="sub-pause-until" type="date" value={pauseUntil}
                        onChange={(e) => setPauseUntil(e.target.value)} className={inputCls} />
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="sub-last-used" className={labelCls}>Último uso (para la revisión ¿merece la pena?)</label>
                  <div className="flex gap-2">
                    <input id="sub-last-used" type="date" value={lastUsedOn}
                      onChange={(e) => setLastUsedOn(e.target.value)} className={inputCls} />
                    <button type="button" onClick={() => setLastUsedOn(dateKey(new Date()))}
                      className="spring shrink-0 rounded-2xl bg-[#30d158]/16 px-4 font-bold text-[#137a37]">
                      Hoy
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="sub-cancel-url" className={labelCls}>Enlace de cancelación (opcional)</label>
                  <input id="sub-cancel-url" {...FIELDS.createSubscription.cancelUrl} type="url" inputMode="url" value={cancelUrl}
                    onChange={(e) => setCancelUrl(e.target.value)} placeholder="https://…/cancelar" className={inputCls} />
                </div>
                <div>
                  <label htmlFor="sub-website" className={labelCls}>Web del servicio (opcional)</label>
                  <input id="sub-website" {...FIELDS.createSubscription.website} type="url" inputMode="url" value={website}
                    onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" className={inputCls} />
                </div>
                <div>
                  <label htmlFor="sub-notes" className={labelCls}>Nota (opcional)</label>
                  <textarea id="sub-notes" {...FIELDS.createSubscription.notes} value={notes} onChange={(e) => setNotes(e.target.value)}
                    placeholder="Plan familiar, compartido con…, renovar solo si…" rows={2} className={`${inputCls} resize-none`} />
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Estado</legend>
                <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="group" aria-label="Estado">
                  {(Object.keys(STATUS_LABEL) as Status[]).map((st) => (
                    <button key={st} type="button" onClick={() => setStatus(st)} aria-pressed={status === st}
                      className={`spring rounded-xl py-2.5 text-sm font-bold ${status === st ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>
                      {STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--dim)]">
                  {status === "active" ? "Aparece en el calendario y suma a los totales." : status === "paused" ? "Se guarda sin cobrar ni sumar hasta que la reactives." : "Queda registrada como cancelada y no suma."}
                </p>
              </fieldset>
            </div>
          )}

          {/* Guardar siempre visible abajo: alta en segundos sin hacer scroll. */}
          <div className="sticky bottom-0 -mx-5 bg-[var(--surface)]/95 px-5 pb-1 pt-3 backdrop-blur">
            {error && <p role="alert" className="anim-rise mb-2.5 rounded-2xl bg-[#ff375f]/12 px-4 py-3 text-sm font-semibold text-[#ff375f]">{error}</p>}
            <button type="button" onClick={submit} disabled={save.isPending}
              className="spring w-full rounded-2xl bg-[var(--accent)] py-4 text-lg font-bold text-white shadow-lg shadow-[#0a84ff]/35 disabled:opacity-50">
              {save.isPending ? "Guardando…"
                : editing ? "Guardar cambios"
                : basicReady ? `Añadir · ${fmt(personalAmount(previewSub))} ${CYCLE_SHORT[cycle]}`
                : "Añadir al calendario"}
            </button>
            {!editing && !basicReady && (
              <p className="mt-1.5 text-center text-xs text-[var(--dim)]">
                {!name.trim() ? "Elige un servicio de arriba o escribe su nombre"
                  : !amount.trim() || Number.isNaN(amountCentsPreview) ? "Falta el importe"
                  : "Falta el día de cobro"}
              </p>
            )}
          </div>

          {editing && (
            confirmDelete ? (
              <div className="anim-rise flex gap-2">
                <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} className="spring flex-1 rounded-2xl bg-[#ff375f] py-3.5 font-bold text-white disabled:opacity-50">
                  Sí, borrarla (podrás deshacer)
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="spring flex-1 rounded-2xl bg-[var(--surface-2)] py-3.5 font-bold">Cancelar</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="spring w-full rounded-2xl py-3 font-semibold text-[#ff375f]">
                Borrar suscripción
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
