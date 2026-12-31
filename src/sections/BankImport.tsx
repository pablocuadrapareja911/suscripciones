import { useRef, useState } from "react";
import { CYCLE_SHORT } from "../catalog";
import { parseBankStatement, type BankCandidate } from "../csv";
import { parseDateKey, shortDate } from "../lib";
import type { Preset, Sub } from "../types";
import { t } from "../i18n";

/**
 * Detector de suscripciones desde el extracto bancario CSV.
 * El archivo se lee solo en este dispositivo: no se sube a ningún sitio.
 */
export function BankImport({ subs, today, fmt, onAddPreset, prominent = false }: {
  subs: Sub[];
  today: Date;
  fmt: (n: number) => string;
  onAddPreset: (preset: Preset, amountCents: number) => void;
  prominent?: boolean;
}) {
  const [candidates, setCandidates] = useState<BankCandidate[] | null>(null);
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <button type="button"
        onClick={() => fileRef.current?.click()}
        className={prominent
          ? "spring w-full rounded-2xl bg-[#bf5af2] px-4 py-4 text-left font-bold text-white shadow-lg shadow-[#bf5af2]/35"
          : "spring w-full rounded-2xl bg-[#bf5af2]/14 px-4 py-3 font-bold text-[#7d2ae8]"}
        aria-label={t("Sube tu extracto bancario en CSV y te propongo tus suscripciones")}>
        {prominent ? (
          <>
            <span className="block text-base">{t("Sube tu extracto y te propongo tus suscripciones")}</span>
            <span className="mt-0.5 block text-sm font-medium text-white/80">
              {t("Detecto los cargos que se repiten cada mes. Se lee solo en tu dispositivo: no se sube a ningún sitio y nunca te pediré las claves de tu banco.")} </span>
          </>
        ) : t("Buscar olvidadas en mi banco")}
      </button>
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
        aria-label={t("Extracto bancario en CSV")}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            const found = parseBankStatement(await file.text(), subs);
            setCandidates(found);
            setMsg(found.length === 0
              ? t("No detecté cargos repetidos parecidos a una suscripción en ese extracto. Prueba con un CSV de varios meses (descárgalo desde la web o app de tu banco).")
              : "");
          } catch {
            setMsg(t("No se pudo leer ese archivo. Tiene que ser el extracto en formato CSV."));
          }
        }} />
      {!prominent && (
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
          {t("El extracto se lee solo en tu dispositivo para detectar cargos repetidos: no se sube a ningún sitio y nunca te pediremos las claves de tu banco. Descárgalo en CSV desde la web o app de tu banco.")} </p>
      )}
      {msg && <p role="status" className="mt-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-sm font-semibold">{msg}</p>}
      {candidates && candidates.length > 0 && (
        <div className="anim-rise mt-4 rounded-[22px] bg-[#bf5af2]/10 p-4" role="group" aria-label={t("Posibles suscripciones olvidadas")}>
          <h3 className="font-extrabold">{t("Cargos repetidos en tu extracto")}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t("Te propongo estas")} {candidates.filter((c) => !c.alreadyKnown).length}  {t("que aún no tienes. Revisa cada una: nada se añade sin que tú lo confirmes.")} </p>
          <ul className="mt-3 space-y-2">
            {candidates.map((cand) => (
              <li key={`${cand.name}-${cand.amountCents}`} className="flex items-center gap-3 rounded-2xl bg-[var(--surface)] px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{cand.name}</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {fmt(cand.amountCents)} {CYCLE_SHORT[cand.cycle]}  {t("· visto")} {cand.count}  {t("veces · último el")} {shortDate(parseDateKey(cand.lastDate) ?? today)}
                    {cand.alreadyKnown ? t(" · ya lo tienes en la app") : ""}
                  </span>
                </span>
                {!cand.alreadyKnown && (
                  <button type="button"
                    onClick={() => onAddPreset(
                      { name: cand.name, color: "#bf5af2", category: "Otros", cycleHint: cand.cycle },
                      cand.amountCents,
                    )}
                    className="spring shrink-0 rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-bold text-white"
                    aria-label={t("Añadir {0} como suscripción", cand.name)}>
                    {t("Añadir")} </button>
                )}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setCandidates(null)} className="spring mt-3 text-sm font-semibold text-[var(--dim)]">
            {t("Cerrar sin añadir nada")} </button>
        </div>
      )}
    </div>
  );
}
