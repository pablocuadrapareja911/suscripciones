// Piezas visuales compartidas.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Currency } from "./types";
import { fmtFor } from "./lib";
import { resolveLogo, type LogoDef } from "./logos";

export function AnimatedMoney({ cents, currency, className }: { cents: number; currency: Currency; className?: string }) {
  const fmt = fmtFor(currency);
  const [shown, setShown] = useState(cents);
  const prev = useRef(cents);
  useEffect(() => {
    const from = prev.current;
    prev.current = cents;
    if (from === cents || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(cents);
      return;
    }
    let t0: number | null = null;
    let raf = 0;
    const tick = (t: number) => {
      if (t0 === null) t0 = t;
      const p = Math.max(0, Math.min(1, (t - t0) / 760));
      const eased = 1 - Math.pow(1 - p, 4);
      setShown(Math.round(from + (cents - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents]);
  return <span className={className} style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(shown)}</span>;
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

export function SubIcon({ sub, size = 34, dimmed = false, delay = 0 }: {
  sub: { name: string; color: string; logoKey?: string | null; logoUrl?: string | null };
  size?: number; dimmed?: boolean; delay?: number;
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
      className="anim-pop relative inline-flex shrink-0 items-center justify-center font-bold text-white"
      style={{
        width: size, height: size, borderRadius: size * 0.3,
        background: customUrl ? "var(--surface-2)" : logo ? logo.bg : `linear-gradient(145deg, ${sub.color}, ${sub.color}bb)`,
        fontSize: size * (initials.length > 1 ? 0.34 : 0.46), letterSpacing: "-0.02em", opacity: dimmed ? 0.62 : 1,
        boxShadow: dimmed ? "none" : `0 4px 12px ${shadowColor}55`,
        animationDelay: `${delay}ms`,
      }}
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
