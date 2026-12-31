// Piezas visuales compartidas.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Currency } from "./types";
import { fmtFor } from "./lib";
import { LANGS, getLang, onLangChange, setLang, t } from "./i18n";
import { resolveLogo, type LogoDef } from "./logos";

export function AnimatedMoney({ cents, currency, className }: { cents: number; currency: Currency; className?: string }) {
  const fmt = fmtFor(currency);
  // Rodillo de dígitos como en el vídeo de Rema: cada cifra gira en
  // vertical hasta su valor, la coma y el símbolo quedan fijos y no
  // se cuentan todos los importes intermedios. Al abrir parte de 0.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setShown(cents));
    return () => window.cancelAnimationFrame(id);
  }, [cents]);
  const text = fmt(shown);
  const chars = [...text];
  const digitTotal = chars.filter((c) => /\d/.test(c)).length;
  let digitSeen = 0;
  return (
    <span className={className} role="text" aria-label={fmt(cents)}
      style={{ fontVariantNumeric: "tabular-nums" }}>
      {chars.map((c, i) => {
        if (!/\d/.test(c)) return <span key={i} aria-hidden>{c}</span>;
        digitSeen += 1;
        const fromRight = digitTotal - digitSeen;
        return (
          <span key={i} aria-hidden className="digit-window">
            <span className="digit-col"
              style={{
                transform: `translateY(-${Number(c)}em)`,
                transitionDelay: `${fromRight * 45}ms`,
              }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                <span key={d} className="digit-cell">{d}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Baldosa con el pictograma de un logo integrado. */
export function LogoTile({ logo, size = 34 }: { logo: LogoDef; size?: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center overflow-hidden"
      style={{ width: size, height: size, borderRadius: size * 0.3, background: logo.bg }}>
      <svg viewBox="0 0 24 24" width={size * 0.86} height={size * 0.86} aria-hidden>{logo.glyph}</svg>
    </span>
  );
}

export function SubIcon({ sub, size = 34, dimmed = false, delay = 0, rot = 0, pop = true }: {
  sub: { name: string; color: string; logoKey?: string | null; logoUrl?: string | null };
  size?: number; dimmed?: boolean; delay?: number; rot?: number; pop?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const words = sub.name.trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1
    ? `${words[0]?.charAt(0) ?? ""}${words[1]?.charAt(0) ?? ""}`
    : (words[0] ?? "?").slice(0, 2)).toUpperCase() || "?";
  const logo = resolveLogo(sub.name, sub.logoKey);
  const customUrl = sub.logoKey === "custom" && sub.logoUrl && !imgFailed ? sub.logoUrl : null;
  const shadowColor = logo?.color ?? sub.color;
  return (
    <span
      aria-hidden
      className={`${pop ? "anim-pop " : ""}relative inline-flex shrink-0 items-center justify-center font-bold text-white`}
      style={{
        width: size, height: size, borderRadius: size * 0.3,
        background: customUrl ? "var(--surface-2)" : logo ? logo.bg : `linear-gradient(145deg, ${sub.color}, ${sub.color}bb)`,
        fontSize: size * (initials.length > 1 ? 0.34 : 0.46), letterSpacing: "-0.02em", opacity: dimmed ? 0.62 : 1,
        boxShadow: dimmed ? "none" : `0 4px 12px ${shadowColor}55`,
        animationDelay: `${delay}ms`,
        "--pop-rot": `${rot}deg`,
      } as CSSProperties}
    >
      {customUrl ? (
        <img src={customUrl} alt="" className="h-full w-full object-cover"
          style={{ borderRadius: size * 0.3 }}
          onError={() => setImgFailed(true)} draggable={false} />
      ) : logo ? (
        <svg viewBox="0 0 24 24" width={size * 0.86} height={size * 0.86} aria-hidden>{logo.glyph}</svg>
      ) : initials}
      {dimmed && (
        <span className="anim-check absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#30d158] text-[8px] font-black leading-none text-white ring-2 ring-white">✓</span>
      )}
    </span>
  );
}

export const Icon = ({ path, size = 20 }: { path: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={path} />
  </svg>
);
export const Chevron = ({ dir }: { dir: "left" | "right" }) => (
  <Icon path={dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
);

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <h2 className="text-lg font-extrabold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

/** Selector de idioma: español, inglés o noruego. Se guarda en el
 * dispositivo y repinta toda la app en el acto (ver i18n.ts). */
export function LanguagePicker({ compact = false }: { compact?: boolean }) {
  const [, setTick] = useState(0);
  useEffect(() => onLangChange(() => setTick((n) => n + 1)), []);
  const lang = getLang();
  return (
    <div>
      {!compact && (
        <>
          <span className="mb-1.5 block text-sm font-bold">{t("Idioma")}</span>
          <p className="mb-2 text-xs leading-relaxed text-[var(--dim)]">
            {t("El idioma de la app en este dispositivo. Tus datos y tus cuentas no cambian.")}
          </p>
        </>
      )}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-2)] p-1" role="group" aria-label={t("Idioma")}>
        {LANGS.map((l) => (
          <button key={l.code} type="button" aria-pressed={lang === l.code} lang={l.code === "no" ? "nb" : l.code}
            onClick={() => setLang(l.code)}
            className={`spring rounded-xl py-2.5 text-sm font-bold ${lang === l.code ? "bg-[var(--surface)] shadow" : "text-[var(--dim)]"}`}>
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
