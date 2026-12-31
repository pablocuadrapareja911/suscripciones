import { useState } from "react";
import { PRESETS } from "../catalog";
import type { Preset } from "../types";
import { SubIcon } from "../ui";
import { t, categoryLabel, presetNameLabel } from "../i18n";

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Catálogo amplio de servicios típicos, con buscador y filtro por categoría. */
export function PresetPicker({ onPick, fmt, initial = 18, compact = false }: {
  onPick: (preset: Preset) => void;
  fmt: (n: number) => string;
  initial?: number;
  /** Sin filtro de categorías: para el alta rápida dentro de la ficha. */
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas");
  const [showAll, setShowAll] = useState(false);
  const categories = ["Todas", ...new Set(PRESETS.map((p) => p.category))];
  const filtered = PRESETS.filter((p) =>
    (category === "Todas" || p.category === category)
    && (!query.trim() || norm(`${p.name} ${presetNameLabel(p.name)} ${p.category} ${categoryLabel(p.category)}`).includes(norm(query.trim()))),
  );
  const visible = showAll || query.trim() || category !== "Todas"
    ? filtered
    : filtered.slice(0, initial);
  return (
    <div>
      <label htmlFor="preset-search" className="sr-only">{t("Buscar un servicio típico")}</label>
      <input
        id="preset-search" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder={t("Busca entre {0} servicios: Filmin, Endesa, Steam…", PRESETS.length)}
        className="w-full rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]"
      />
      {!compact && (
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("Filtrar servicios por categoría")}>
        {categories.map((c) => (
          <button key={c} type="button" onClick={() => setCategory(c)} aria-pressed={category === c}
            className={`spring rounded-full px-3 py-1.5 text-xs font-bold ${category === c ? "bg-[#101018] text-white" : "bg-[var(--surface-2)] text-[var(--dim)]"}`}>
            {categoryLabel(c)}
          </button>
        ))}
      </div>
      )}
      {visible.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--dim)]">
          {t("Ningún servicio típico se llama así. Añádelo como «otro servicio» y, si quieres, súbele su logo.")} </p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {visible.map((preset) => (
            <button key={preset.name} type="button" onClick={() => onPick(preset)} data-preset={preset.name}
              className="spring flex items-center gap-2 rounded-full bg-[var(--surface-2)] py-2 pl-2 pr-4 text-sm font-semibold"
              aria-label={t("Añadir {0}", presetNameLabel(preset.name))}>
              <SubIcon sub={{ name: preset.name, color: preset.color, logoKey: preset.logo ?? null }} size={28} />
              {presetNameLabel(preset.name)}
              {preset.priceCents !== undefined && (
                <span className="text-xs font-medium text-[var(--dim)]">≈{fmt(preset.priceCents)}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {!showAll && !query.trim() && category === "Todas" && filtered.length > initial && (
        <button type="button" onClick={() => setShowAll(true)}
          className="spring mt-4 w-full rounded-2xl bg-[var(--surface-2)] py-3 text-sm font-bold">
          {t("Ver los")} {PRESETS.length}  {t("servicios típicos")} </button>
      )}
      {showAll && (
        <button type="button" onClick={() => setShowAll(false)}
          className="spring mt-4 w-full py-1 text-sm font-semibold text-[var(--dim)]">
          {t("Ver solo los más frecuentes")} </button>
      )}
    </div>
  );
}
