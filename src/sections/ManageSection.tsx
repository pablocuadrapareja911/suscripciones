import { useRef, useState, type ChangeEvent } from "react";
import { api } from "../api";
import type { Sub, Settings, Cycle, Status, Preset, PriceChange, ChargeRecord, Payload, TrashItem } from "../types";
import { CYCLE_SHORT, STATUS_LABEL } from "../catalog";
import { startOfDay, parseDateKey, dateKey, personalAmount, monthlyEquivalent, nextCharge, relativeDay, shortDate } from "../lib";
import { downloadAllIcs } from "../alerts";
import { SubIcon, Icon } from "../ui";
import { CSV_HEADERS, downloadCsv, exportSubs, parseImportCsv } from "../csv";
import { BankImport } from "./BankImport";

export function ManageSection({ subs, today, fmt, trash, onOpen, onAdd, onStatus, onImport, importing, onRestore, onPurge, onFlash, onAddPreset, onInvalidate }: {
  subs: Sub[]; today: Date; fmt: (n: number) => string;
  trash: TrashItem[];
  onOpen: (sub: Sub) => void; onAdd: () => void;
  onStatus: (sub: Sub, status: Status) => void;
  onImport: (rows: Payload[]) => Promise<void>; importing: boolean;
  onRestore: (id: number) => void; onPurge: (id: number) => void;
  onFlash: (msg: string) => void;
  onAddPreset: (preset: Preset, amountCents: number) => void;
  onInvalidate: () => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState<"next" | "amount" | "monthly" | "name">("next");
  const [importMsg, setImportMsg] = useState("");
  const [pendingImport, setPendingImport] = useState<{ rows: Payload[]; errors: number; fileName: string } | null>(null);
  const [backupMsg, setBackupMsg] = useState("");
  const [confirmRestore, setConfirmRestore] = useState<unknown>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const categories = [...new Set(subs.map((s) => s.category))].sort();
  const counts = {
    all: subs.length,
    active: subs.filter((s) => s.status === "active").length,
    paused: subs.filter((s) => s.status === "paused").length,
    cancelled: subs.filter((s) => s.status === "cancelled").length,
  };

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
      <header className="flex items-start justify-between gap-3 px-1 pt-2">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Gestionar</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{counts.all} servicios · {counts.active} activos · {counts.paused} pausados · {counts.cancelled} cancelados</p>
        </div>
        <button type="button" onClick={onAdd} className="spring flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-lg shadow-[#0a84ff]/35" aria-label="Añadir suscripción">
          <Icon path="M12 5v14M5 12h14" size={16} /> Añadir
        </button>
      </header>

      <section aria-label="Buscar y filtrar" className="rounded-[28px] bg-[var(--surface)] p-4 shadow-sm">
        <label htmlFor="manage-search" className="sr-only">Buscar suscripciones</label>
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--dim)]"><Icon path="M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM20 20l-3.8-3.8" size={19} /></span>
          <input id="manage-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, categoría, pago o nota…"
            className="w-full rounded-2xl bg-[var(--surface-2)] py-3 pl-11 pr-4 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
          {([
            { id: "all" as const, label: `Todas (${counts.all})` },
            { id: "active" as const, label: `Activas (${counts.active})` },
            { id: "paused" as const, label: `Pausadas (${counts.paused})` },
            { id: "cancelled" as const, label: `Canceladas (${counts.cancelled})` },
          ]).map((f) => (
            <button key={f.id} type="button" onClick={() => setStatusFilter(f.id)} aria-pressed={statusFilter === f.id}
              className={`spring rounded-full px-3.5 py-1.5 text-sm font-semibold ${statusFilter === f.id ? "bg-[#101018] text-white" : "bg-[var(--surface-2)] text-[var(--dim)]"}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="manage-category" className="mb-1 block text-xs font-semibold text-[var(--dim)]">Categoría</label>
            <select id="manage-category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface-2)] px-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value="all">Todas</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="manage-sort" className="mb-1 block text-xs font-semibold text-[var(--dim)]">Ordenar por</label>
            <select id="manage-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}
              className="w-full rounded-2xl bg-[var(--surface-2)] px-3 py-2.5 outline-none focus:ring-2 focus:ring-[var(--accent)]">
              <option value="next">Próximo cobro</option>
              <option value="monthly">Coste mensual</option>
              <option value="amount">Importe del cobro</option>
              <option value="name">Nombre</option>
            </select>
          </div>
        </div>
      </section>

      <section aria-label="Lista de suscripciones">
        {visible.length === 0 ? (
          <div className="rounded-[28px] bg-[var(--surface)] p-6 text-center shadow-sm">
            <h2 className="font-extrabold">{subs.length === 0 ? "Aún no hay suscripciones" : "Nada coincide con ese filtro"}</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">{subs.length === 0 ? "Añade la primera o importa un CSV." : "Prueba con otra búsqueda o quita los filtros."}</p>
            {subs.length > 0 && (
              <button type="button" onClick={() => { setSearch(""); setStatusFilter("all"); setCategoryFilter("all"); }}
                className="spring mt-4 rounded-full bg-[var(--surface-2)] px-4 py-2 text-sm font-bold">Quitar filtros</button>
            )}
          </div>
        ) : (
          <ul className="space-y-2.5">
            {visible.map((sub, idx) => {
              const nextDate = nextCharge(sub, today);
              return (
                <li key={sub.id} className="anim-rise card-lift flex items-center gap-2 rounded-[26px] bg-[var(--surface)] p-3 shadow-sm" style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}>
                  <button type="button" onClick={() => onOpen(sub)} className="spring flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 py-1 text-left"
                    aria-label={`Ver ficha de ${sub.name}, ${STATUS_LABEL[sub.status].toLowerCase()}, ${fmt(personalAmount(sub))} ${CYCLE_SHORT[sub.cycle]}`}>
                    <SubIcon sub={sub} size={44} dimmed={sub.status !== "active"} delay={idx * 40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{sub.name}</span>
                      <span className="block truncate text-xs text-[var(--dim)]">
                        <span className={`font-bold ${sub.status === "active" ? "text-[#137a37]" : sub.status === "paused" ? "text-[#b25e00]" : "text-[#d61c4e]"}`}>{STATUS_LABEL[sub.status]}</span>
                        {" · "}{sub.category}{sub.paymentMethod ? ` · ${sub.paymentMethod}` : ""} · {nextDate ? `próximo ${relativeDay(nextDate, today)}` : sub.status === "cancelled" && sub.endDate && parseDateKey(sub.endDate) && (parseDateKey(sub.endDate) as Date) >= startOfDay(today) ? `con acceso hasta el ${shortDate(parseDateKey(sub.endDate) as Date)}` : "sin próximos cobros"}{sub.payerName ? ` · paga ${sub.payerName}` : ""}
                      </span>
                      <span className="block text-xs font-semibold text-[var(--dim)]">{fmt(Math.round(monthlyEquivalent(sub)))}/mes de media</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-extrabold">{fmt(personalAmount(sub))}</span>
                      <span className="block text-[11px] text-[var(--dim)]">{CYCLE_SHORT[sub.cycle]}</span>
                    </span>
                  </button>
                  <button type="button"
                    onClick={() => onStatus(sub, sub.status === "active" ? "paused" : "active")}
                    aria-label={sub.status === "active" ? `Pausar ${sub.name}` : `Reactivar ${sub.name}`}
                    className={`spring flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${sub.status === "active" ? "bg-[#ff9f0a]/15 text-[#b25e00]" : "bg-[#30d158]/15 text-[#137a37]"}`}>
                    <Icon path={sub.status === "active" ? "M9 5v14M15 5v14" : "M8 5v14l11-7z"} size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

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
          Guarda todo (suscripciones, ajustes, historial de precios y cobros marcados) en un archivo
          y restáuralo cuando quieras, por ejemplo en otro móvil. Los adjuntos no van en la copia:
          al restaurar se conservan los de las suscripciones que sigan en la copia.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
          <button type="button" aria-label="Descargar copia de seguridad completa"
            onClick={async () => {
              try {
                const { backup } = await api.exportBackup({});
                const url = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
                const a = document.createElement("a");
                a.href = url;
                a.download = `copia-suscripciones-${dateKey(today)}.json`;
                a.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                setBackupMsg("Copia descargada. Guárdala donde guardes tus cosas importantes.");
              } catch {
                setBackupMsg("No se pudo crear la copia.");
              }
            }}
            className="spring rounded-2xl bg-[#101018] px-4 py-3 font-bold text-white">
            Descargar copia completa
          </button>
          <button type="button" aria-label="Restaurar copia de seguridad"
            onClick={() => backupRef.current?.click()}
            className="spring rounded-2xl bg-[var(--surface-2)] px-4 py-3 font-bold">
            Restaurar copia…
          </button>
        </div>
        <input ref={backupRef} type="file" accept=".json,application/json" className="hidden"
          aria-label="Archivo de copia de seguridad"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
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
                : "sin suscripciones"}). ¿Seguro?
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="spring flex-1 rounded-xl bg-[#101018] py-2.5 font-bold text-white"
                onClick={async () => {
                  try {
                    const data = confirmRestore as {
                      settings: Settings; subscriptions: Sub[];
                      priceChanges?: PriceChange[]; chargeRecords?: ChargeRecord[];
                    };
                    const result = await api.restoreBackup({
                      settings: data.settings,
                      subscriptions: data.subscriptions,
                      priceChanges: data.priceChanges ?? [],
                      chargeRecords: data.chargeRecords ?? [],
                    });
                    setConfirmRestore(null);
                    setBackupMsg(`Copia restaurada: ${result.restored} suscripciones.`);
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
