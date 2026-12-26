import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { api } from "../api";
import type { Currency, Sub, Settings, Cycle, Status, Preset, PriceChange, ChargeRecord, Payload, TrashItem } from "../types";
import { CYCLE_SHORT } from "../catalog";
import { dateKey, personalAmount, monthlyEquivalent, nextCharge } from "../lib";
import { downloadAllIcs } from "../alerts";
import { AnimatedMoney, SubIcon, Icon } from "../ui";
import { allSubsTotals } from "../presentation";
import { isEffectivelyActive } from "../engine";
import { CSV_HEADERS, downloadCsv, exportSubs, parseImportCsv } from "../csv";
import { BankImport } from "./BankImport";
import { SwipeableSubCard, type SwipeConfirm } from "./SwipeableSubCard";

export function ManageSection({ subs, today, fmt, currency, settings, trash, onOpen, onAdd, onStatus, onCancelUntil, onDelete, busy, onImport, importing, onRestore, onPurge, onFlash, onAddPreset, onInvalidate }: {
  subs: Sub[]; today: Date; fmt: (n: number) => string; currency: Currency;
  settings: Settings;
  trash: TrashItem[];
  onOpen: (sub: Sub) => void; onAdd: () => void;
  onStatus: (sub: Sub, status: Status) => void;
  onCancelUntil: (sub: Sub, until: string) => void;
  onDelete: (sub: Sub) => void;
  busy: boolean;
  onImport: (rows: Payload[]) => Promise<void>; importing: boolean;
  onRestore: (id: number) => void; onPurge: (id: number) => void;
  onFlash: (msg: string) => void;
  onAddPreset: (preset: Preset, amountCents: number) => void;
  onInvalidate: () => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState<"next" | "amount" | "monthly" | "name">("name");
  const [importMsg, setImportMsg] = useState("");
  const [pendingImport, setPendingImport] = useState<{ rows: Payload[]; errors: number; fileName: string } | null>(null);
  const [backupMsg, setBackupMsg] = useState("");
  const [askAttachments, setAskAttachments] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState<unknown>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  // Swipe: solo una tarjeta abierta (o con confirmación) a la vez.
  const [openCardId, setOpenCardId] = useState<number | null>(null);
  const [confirmCard, setConfirmCard] = useState<{ id: number; kind: Exclude<SwipeConfirm, null> } | null>(null);
  useEffect(() => {
    if (openCardId === null && confirmCard === null) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest?.("[data-sub-card]");
      const cardId = card ? Number(card.getAttribute("data-sub-card")) : null;
      if (cardId !== openCardId && cardId !== confirmCard?.id) {
        setOpenCardId(null);
        setConfirmCard(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [openCardId, confirmCard]);
  const categories = [...new Set(subs.map((s) => s.category))].sort();
  const counts = {
    all: subs.length,
    active: subs.filter((s) => s.status === "active").length,
    paused: subs.filter((s) => s.status === "paused").length,
    cancelled: subs.filter((s) => s.status === "cancelled").length,
  };

  // Tarjetas de la captura: media al mes y al año de las activas.
  const totals = allSubsTotals(
    subs.filter((sub) => isEffectivelyActive(sub, today)).map((sub) => monthlyEquivalent(sub)),
  );

  const visible = (() => {
    const q = search.trim().toLowerCase();
    const filtered = subs.filter((s) =>
      (statusFilter === "all" || s.status === statusFilter) &&
      (categoryFilter === "all" || s.category === categoryFilter) &&
      (!q || [s.name, s.category, s.paymentMethod, s.notes].join(" ").toLowerCase().includes(q)),
    );
    return filtered.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "es");
      if (sort === "amount") return personalAmount(b) - personalAmount(a);
      if (sort === "monthly") return monthlyEquivalent(b) - monthlyEquivalent(a);
      const da = nextCharge(a, today)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const db = nextCharge(b, today)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  })();

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const { rows, errors } = parseImportCsv(await file.text());
      if (rows.length === 0) {
        setPendingImport(null);
        setImportMsg("No encontré filas válidas. Usa la plantilla CSV para ver el formato.");
        return;
      }
      setImportMsg("");
      setPendingImport({ rows, errors, fileName: file.name });
    } catch {
      setImportMsg("No se pudo leer ese archivo.");
    }
  };
  const dupKey = (name: string, amountCents: number, billingDay: number, cycle: Cycle) =>
    `${name.trim().toLowerCase()}|${amountCents}|${billingDay}|${cycle}`;
  const existingKeys = new Set(
    subs.map((sub) => dupKey(sub.name, sub.amountCents, sub.billingDay, sub.cycle)),
  );
  const pendingRows = (() => {
    if (!pendingImport) return [];
    const seen = new Set<string>();
    return pendingImport.rows.map((row) => {
      const key = dupKey(row.name, row.amountCents, row.billingDay, row.cycle);
      const duplicate = existingKeys.has(key) || seen.has(key);
      seen.add(key);
      return { row, duplicate };
    });
  })();
  const newRows = pendingRows.filter((x) => !x.duplicate).map((x) => x.row);
  const confirmImport = async (rows: Payload[]) => {
    try {
      await onImport(rows);
      setImportMsg(`Importadas ${rows.length} ${rows.length === 1 ? "suscripción" : "suscripciones"}.`);
      setPendingImport(null);
    } catch {
      setImportMsg("No se pudo importar. Revisa el archivo e inténtalo otra vez.");
    }
  };

  return (
    <div key="manage" className="anim-tab space-y-4">
      {/* «Todas tus suscripciones», como la captura de Pablo: fondo
          crema, dos tarjetas blancas y lista limpia agrupada. */}
      <div className="-mx-1 min-w-0 overflow-hidden rounded-[32px] bg-[#f6efe6] p-3 text-[#1b1b2f] shadow-sm sm:p-4">
      <header className="px-1 pt-1">
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 flex-1 truncate text-[25px] font-extrabold leading-tight tracking-tight">Todas tus suscripciones</h1>
          <button type="button" onClick={onAdd} className="spring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#101018] text-white shadow-lg" aria-label="Añadir suscripción">
            <Icon path="M12 5v14M5 12h14" size={20} />
          </button>
        </div>
        <p className="mt-0.5 text-sm text-[#7a7a8c]">{counts.all} servicios · {counts.active} activos · {counts.paused} pausados · {counts.cancelled} cancelados</p>
      </header>

      <div className="mt-4 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3" aria-label="Resumen de gasto">
        <div className="min-w-0 rounded-[24px] bg-white p-4 shadow-sm">
          <span className="block text-sm text-[#7a7a8c]">Media al mes</span>
          <AnimatedMoney cents={totals.monthlyCents} currency={currency}
            className="mt-1 block whitespace-nowrap text-[24px] font-extrabold leading-none tracking-tight min-[420px]:text-[27px]" />
        </div>
        <div className="min-w-0 rounded-[24px] bg-white p-4 shadow-sm">
          <span className="block text-sm text-[#7a7a8c]">Al año</span>
          <AnimatedMoney cents={totals.yearlyCents} currency={currency}
            className="mt-1 block whitespace-nowrap text-[24px] font-extrabold leading-none tracking-tight min-[420px]:text-[27px]" />
        </div>
      </div>

      <details className="group mt-3">
        <summary className="spring flex cursor-pointer list-none items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-[#55556a] shadow-sm [&::-webkit-details-marker]:hidden">
          <Icon path="M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM20 20l-3.8-3.8" size={16} />
          Buscar y filtrar
        </summary>
      <section aria-label="Buscar y filtrar" className="mt-3">
        <label htmlFor="manage-search" className="sr-only">Buscar suscripciones</label>
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--dim)]"><Icon path="M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM20 20l-3.8-3.8" size={19} /></span>
          <input id="manage-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, categoría, pago o nota…"
            className="w-full rounded-full bg-white py-3 pl-11 pr-4 text-base shadow-sm outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
          {([
            { id: "all" as const, label: `Todas (${counts.all})` },
            { id: "active" as const, label: `Activas (${counts.active})` },
            { id: "paused" as const, label: `Pausadas (${counts.paused})` },
            { id: "cancelled" as const, label: `Canceladas (${counts.cancelled})` },
          ]).map((f) => (
            <button key={f.id} type="button" onClick={() => setStatusFilter(f.id)} aria-pressed={statusFilter === f.id}
              className={`spring rounded-full px-3.5 py-1.5 text-sm font-semibold shadow-sm ${statusFilter === f.id ? "bg-[#101018] text-white" : "bg-white text-[#7a7a8c]"}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="manage-category" className="mb-1 block text-xs font-semibold text-[#7a7a8c]">Categoría</label>
            <select id="manage-category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-2xl bg-white px-3 py-2.5 shadow-sm outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value="all">Todas</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="manage-sort" className="mb-1 block text-xs font-semibold text-[#7a7a8c]">Ordenar por</label>
            <select id="manage-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}
              className="w-full rounded-2xl bg-white px-3 py-2.5 shadow-sm outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value="next">Próximo cobro</option>
              <option value="monthly">Coste mensual</option>
              <option value="amount">Importe del cobro</option>
              <option value="name">Nombre</option>
            </select>
          </div>
        </div>
      </section>
      </details>

      <section aria-label="Lista de suscripciones" className="mt-4">
        {visible.length === 0 ? (
          <div className="rounded-[26px] bg-white p-6 text-center shadow-sm">
            <h2 className="font-extrabold">{subs.length === 0 ? "Aún no hay suscripciones" : "Nada coincide con ese filtro"}</h2>
            <p className="mt-1 text-sm text-[#7a7a8c]">{subs.length === 0 ? "Añade la primera o importa un CSV." : "Prueba con otra búsqueda o quita los filtros."}</p>
            {subs.length > 0 && (
              <button type="button" onClick={() => { setSearch(""); setStatusFilter("all"); setCategoryFilter("all"); }}
                className="spring mt-4 rounded-full bg-[#f6efe6] px-4 py-2 text-sm font-bold">Quitar filtros</button>
            )}
          </div>
        ) : (
          <>
            <p className="mb-2 px-1 text-xs text-[#7a7a8c]">
              Desliza una suscripción a la izquierda para pausarla, cancelarla o borrarla.
            </p>
            <ul className="divide-y divide-black/[0.06] overflow-hidden rounded-[26px] bg-white shadow-sm">
              {visible.map((sub, idx) => (
                <SwipeableSubCard
                  key={sub.id}
                  sub={sub} today={today} fmt={fmt} idx={idx}
                  open={openCardId === sub.id}
                  confirm={confirmCard?.id === sub.id ? confirmCard.kind : null}
                  busy={busy}
                  onOpenChange={(open) => {
                    if (open) { setOpenCardId(sub.id); setConfirmCard(null); }
                    else if (openCardId === sub.id) setOpenCardId(null);
                  }}
                  onConfirmChange={(kind) => {
                    if (kind) { setConfirmCard({ id: sub.id, kind }); setOpenCardId(null); }
                    else if (confirmCard?.id === sub.id) setConfirmCard(null);
                  }}
                  onOpenDetail={() => onOpen(sub)}
                  onStatus={(status) => onStatus(sub, status)}
                  onCancelUntil={(until) => onCancelUntil(sub, until)}
                  onDelete={() => onDelete(sub)}
                />
              ))}
            </ul>
          </>
        )}
      </section>
      </div>

      <section aria-label="Importar y exportar" className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">Importar y exportar</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">Guarda una copia en CSV o trae tus suscripciones desde una hoja de cálculo con la plantilla.</p>
        <div className="mt-4 grid grid-cols-1 gap-2 min-[480px]:grid-cols-3">
          <button type="button" onClick={() => exportSubs(subs)} disabled={subs.length === 0}
            className="spring rounded-2xl bg-[#101018] px-4 py-3 font-bold text-white disabled:opacity-40" aria-label="Exportar suscripciones a CSV">
            Exportar CSV
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={importing}
            className="spring rounded-2xl bg-[var(--accent)] px-4 py-3 font-bold text-white disabled:opacity-50" aria-label="Importar suscripciones desde CSV">
            {importing ? "Importando…" : "Importar CSV"}
          </button>
          <button type="button" aria-label="Descargar plantilla CSV"
            onClick={() => downloadCsv("plantilla-suscripciones.csv", [CSV_HEADERS, ["Netflix", "12,99", 15, "", "", "Mensual", "Streaming", "Tarjeta", "Activa", "#e50914", "Plan estándar", "", 1, 3, "", "", "", "", "", "EUR", "No", "", "", "Web", "", "", "", "", "", "netflix"]])}
            className="spring rounded-2xl bg-[var(--surface-2)] px-4 py-3 font-bold">
            Plantilla
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onFile} className="hidden" aria-label="Archivo CSV para importar" />
        {importMsg && <p role="status" className="mt-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-sm font-semibold">{importMsg}</p>}
        <div className="mt-3 grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
          <button type="button" aria-label="Exportar todos los recordatorios recurrentes"
            onClick={() => {
              const n = downloadAllIcs(subs, today);
              onFlash(n > 0 ? `${n} recordatorios recurrentes descargados` : "No hay suscripciones activas");
            }}
            className="spring rounded-2xl bg-[#30d158]/16 px-4 py-3 font-bold text-[#137a37]">
            Recordatorios para mi calendario
          </button>
        </div>
        <div className="mt-3">
          <BankImport subs={subs} today={today} fmt={fmt} onAddPreset={onAddPreset} />
        </div>
        {pendingImport && (
          <div className="anim-rise mt-4 rounded-[22px] bg-[var(--surface-2)] p-4" role="group" aria-label="Vista previa de la importación">
            <h3 className="font-extrabold">Antes de importar: {pendingImport.fileName}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {pendingImport.rows.length} filas válidas
              {pendingRows.some((x) => x.duplicate) ? ` · ${pendingRows.filter((x) => x.duplicate).length} parecen duplicadas de las que ya tienes (mismo nombre, importe y día)` : " · ninguna parece duplicada"}
              {pendingImport.errors > 0 ? ` · ${pendingImport.errors} filas no válidas se saltarán` : ""}.
              Todavía no se ha importado nada.
            </p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {pendingRows.slice(0, 8).map(({ row, duplicate }, i) => (
                <li key={`${row.name}-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface)] px-3 py-2">
                  <span className="min-w-0 truncate font-semibold">{row.name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-[var(--dim)]">
                    {duplicate && <span className="rounded-full bg-[#ff9f0a]/18 px-2 py-0.5 text-[11px] font-black text-[#b25e00]">DUPLICADA</span>}
                    {fmt(row.amountCents)} · día {row.billingDay}
                  </span>
                </li>
              ))}
              {pendingRows.length > 8 && <li className="px-1 text-xs text-[var(--dim)]">…y {pendingRows.length - 8} más</li>}
            </ul>
            <div className="mt-4 grid gap-2 min-[480px]:grid-cols-3">
              <button type="button" disabled={importing || newRows.length === 0} onClick={() => void confirmImport(newRows)}
                className="spring rounded-2xl bg-[var(--accent)] px-3 py-3 font-bold text-white disabled:opacity-40">
                Importar solo las nuevas ({newRows.length})
              </button>
              <button type="button" disabled={importing} onClick={() => void confirmImport(pendingImport.rows)}
                className="spring rounded-2xl bg-[#101018] px-3 py-3 font-bold text-white disabled:opacity-40">
                Importar todas ({pendingImport.rows.length})
              </button>
              <button type="button" disabled={importing} onClick={() => setPendingImport(null)}
                className="spring rounded-2xl bg-[var(--surface)] px-3 py-3 font-bold disabled:opacity-40">
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      <section aria-label="Copia de seguridad" className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">Copia de seguridad</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Guarda todo (suscripciones con sus logos, ajustes, historial de precios y
          cobros marcados) en un archivo y restáuralo cuando quieras, por ejemplo en
          otro móvil. Al descargar te preguntamos si quieres también los adjuntos
          (recibos y pruebas): con adjuntos el archivo puede pesar mucho más.
        </p>
        {typeof settings.storageUsedBytes === "number" && (
          <div className="mt-4 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
            <p className="text-sm font-semibold">
              Espacio de archivos del hogar:{" "}
              {(settings.storageUsedBytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB
              de {(settings.storageMaxBytes ?? 200 * 1024 * 1024) / 1024 / 1024} MB
              {typeof settings.attachmentCount === "number"
                ? ` · ${settings.attachmentCount} de ${settings.attachmentMaxCount ?? 200} adjuntos`
                : ""}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface)]" aria-hidden>
              <div
                className={`h-full rounded-full ${
                  settings.storageUsedBytes >= (settings.storageMaxBytes ?? 1) * 0.9
                    ? "bg-[#ff375f]" : "bg-[#30d158]"}`}
                style={{
                  width: `${Math.min(100, Math.max(1,
                    (settings.storageUsedBytes / (settings.storageMaxBytes ?? 1)) * 100))}%`,
                }}
              />
            </div>
            {(settings.storageUsedBytes >= (settings.storageMaxBytes ?? 1) * 0.9 ||
              (settings.attachmentCount ?? 0) >= (settings.attachmentMaxCount ?? 200) * 0.9) && (
              <p role="alert" className="mt-2 text-sm font-semibold text-[#b3123f]">
                Este hogar está casi sin espacio para archivos. Borra adjuntos viejos
                para poder seguir subiendo.
              </p>
            )}
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
          <button type="button" aria-label="Descargar copia de seguridad completa"
            disabled={downloadingBackup}
            onClick={() => setAskAttachments(true)}
            className="spring rounded-2xl bg-[#101018] px-4 py-3 font-bold text-white disabled:opacity-50">
            Descargar copia completa
          </button>
          <button type="button" aria-label="Restaurar copia de seguridad"
            disabled={settings.isOwner === false}
            onClick={() => backupRef.current?.click()}
            className="spring rounded-2xl bg-[var(--surface-2)] px-4 py-3 font-bold disabled:opacity-50">
            Restaurar copia…
          </button>
        </div>
        {settings.isOwner === false && (
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            Solo la persona que creó el hogar puede restaurar una copia, porque
            sustituye todos los datos del hogar.
          </p>
        )}
        {askAttachments && (
          <div className="anim-rise mt-4 rounded-[22px] bg-[var(--surface-2)] p-4" role="group"
            aria-label="¿Descargar la copia con adjuntos?">
            <p className="text-sm font-semibold">
              ¿Con adjuntos? Los logos van siempre. Con adjuntos (recibos y pruebas)
              la copia es completa, pero el archivo puede pesar mucho.
            </p>
            <div className="mt-3 grid gap-2 min-[480px]:grid-cols-3">
              {[
                { label: "Con adjuntos", value: true },
                { label: "Sin adjuntos", value: false },
              ].map((opt) => (
                <button key={opt.label} type="button" disabled={downloadingBackup}
                  className="spring rounded-xl bg-[#101018] py-2.5 font-bold text-white disabled:opacity-50"
                  aria-label={`Descargar copia ${opt.value ? "con" : "sin"} adjuntos`}
                  onClick={async () => {
                    setDownloadingBackup(true);
                    try {
                      const { backup, attachmentCount } = await api.exportBackup({
                        includeAttachments: opt.value,
                      });
                      const url = URL.createObjectURL(
                        new Blob([backup], { type: "application/json" }));
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `copia-suscripciones-${dateKey(today)}.json`;
                      a.click();
                      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                      setAskAttachments(false);
                      setBackupMsg(opt.value
                        ? `Copia descargada con ${attachmentCount ?? 0} adjuntos y los logos. Guárdala donde guardes tus cosas importantes.`
                        : "Copia descargada sin adjuntos (los logos sí van). Guárdala donde guardes tus cosas importantes.");
                    } catch (e) {
                      setBackupMsg(e instanceof Error ? e.message : "No se pudo crear la copia.");
                    } finally {
                      setDownloadingBackup(false);
                    }
                  }}>
                  {downloadingBackup ? "Preparando…" : opt.label}
                </button>
              ))}
              <button type="button" disabled={downloadingBackup}
                onClick={() => setAskAttachments(false)}
                className="spring rounded-xl bg-[var(--surface)] py-2.5 font-bold disabled:opacity-50">
                Mejor no
              </button>
            </div>
          </div>
        )}
        <input ref={backupRef} type="file" accept=".json,application/json" className="hidden"
          aria-label="Archivo de copia de seguridad"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 19_000_000) {
              setBackupMsg("Esa copia es demasiado grande para restaurarla de una vez (más de 19 MB). Descárgala sin adjuntos o borra adjuntos viejos y vuelve a descargarla.");
              return;
            }
            try {
              const parsed: unknown = JSON.parse(await file.text());
              setConfirmRestore(parsed);
              setBackupMsg("");
            } catch {
              setBackupMsg("Ese archivo no es una copia válida.");
            }
          }} />
        {backupMsg && <p role="status" className="mt-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-sm font-semibold">{backupMsg}</p>}
        {confirmRestore !== null && (
          <div className="anim-rise mt-4 rounded-[22px] bg-[#ff9f0a]/14 p-4" role="alert">
            <p className="text-sm font-semibold">
              Restaurar sustituye <strong>todos</strong> los datos actuales por los de la copia
              ({Array.isArray((confirmRestore as { subscriptions?: unknown }).subscriptions)
                ? `${((confirmRestore as { subscriptions: unknown[] }).subscriptions).length} suscripciones`
                : "sin suscripciones"}
              {Array.isArray((confirmRestore as { attachments?: unknown }).attachments)
                ? ` y ${((confirmRestore as { attachments: unknown[] }).attachments).length} adjuntos`
                : ", sin adjuntos en la copia: se conservan los que ya tenga el hogar"}
              ). ¿Seguro?
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white"
                onClick={async () => {
                  try {
                    const data = confirmRestore as {
                      settings: Settings; subscriptions: Sub[];
                      priceChanges?: PriceChange[]; chargeRecords?: ChargeRecord[];
                      attachments?: import("../types").BackupAttachment[];
                      version?: number;
                    };
                    const result = await api.restoreBackup({
                      settings: data.settings,
                      subscriptions: data.subscriptions,
                      priceChanges: data.priceChanges ?? [],
                      chargeRecords: data.chargeRecords ?? [],
                      ...(Array.isArray(data.attachments)
                        ? { attachments: data.attachments } : {}),
                      ...(typeof data.version === "number"
                        ? { version: data.version } : {}),
                    });
                    setConfirmRestore(null);
                    setBackupMsg(
                      `Copia restaurada: ${result.restored} suscripciones` +
                      (result.attachmentsRestored
                        ? ` y ${result.attachmentsRestored} adjuntos.` : "."));
                    onFlash("Copia de seguridad restaurada");
                    onInvalidate();
                  } catch (e) {
                    setBackupMsg(e instanceof Error ? e.message : "No se pudo restaurar esa copia. No se ha tocado nada.");
                  }
                }}>
                Sí, restaurar
              </button>
              <button type="button" className="spring flex-1 rounded-xl bg-[var(--surface)] py-2.5 font-bold"
                onClick={() => setConfirmRestore(null)}>
                Mejor no
              </button>
            </div>
          </div>
        )}
      </section>

      {trash.length > 0 && (
        <section aria-label="Papelera" className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
          <h2 className="font-extrabold">Papelera ({trash.length})</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">Lo borrado se guarda 30 días por si te arrepientes.</p>
          <ul className="mt-3 space-y-2">
            {trash.map(({ subscription: sub, daysLeft }) => (
              <li key={sub.id} className="flex items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-3 py-2.5">
                <SubIcon sub={sub} size={36} dimmed />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{sub.name}</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {fmt(personalAmount(sub))} {CYCLE_SHORT[sub.cycle]} · se borra para siempre en {daysLeft} {daysLeft === 1 ? "día" : "días"}
                  </span>
                </span>
                <button type="button" onClick={() => onRestore(sub.id)}
                  className="spring shrink-0 rounded-full bg-[#30d158]/18 px-3.5 py-2 text-sm font-bold text-[#137a37]"
                  aria-label={`Recuperar ${sub.name} de la papelera`}>
                  Recuperar
                </button>
                <button type="button" onClick={() => onPurge(sub.id)}
                  className="spring shrink-0 rounded-full bg-[#ff375f]/12 px-3.5 py-2 text-sm font-bold text-[#d61c4e]"
                  aria-label={`Borrar ${sub.name} para siempre`}>
                  Borrar ya
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
