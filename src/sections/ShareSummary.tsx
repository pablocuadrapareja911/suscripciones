// Resumen compartible de las suscripciones compartidas: tarjeta para ver,
// texto listo para pegar (WhatsApp…) e imagen PNG para enviar.
// Dentro de Muse no hay cuentas para otra persona: esto es lo honesto,
// un resumen bonito que Pablo envía él mismo.
import { useState } from "react";
import type { Sub } from "../types";
import { CYCLE_SHORT } from "../catalog";
import {
  isPayerMe, monthlyEquivalent, nextCharge, personalAmount,
  relativeDay, shortDate,
} from "../lib";
import { SubIcon } from "../ui";
import { t } from "../i18n";

export type HouseholdBalance = {
  owesMe: [string, number][];
  iOwe: [string, number][];
};

type SharedRow = {
  sub: Sub;
  total: number;
  mine: number;
  otherEach: number;
  others: string;
  payerLabel: string;
  next: Date | null;
};

export function sharedRows(active: Sub[], today: Date): SharedRow[] {
  return active
    .filter((s) => s.splitCount > 1)
    .map((sub) => {
      const total = personalAmount({ ...sub, myShareCents: null, splitCount: 1 });
      const mine = personalAmount(sub);
      return {
        sub,
        total,
        mine,
        otherEach: Math.round((total - mine) / Math.max(1, sub.splitCount - 1)),
        others: sub.sharedWith.trim() || t("la otra persona"),
        payerLabel: isPayerMe(sub.payerName) ? t("pago yo") : `paga ${sub.payerName.trim()}`,
        next: nextCharge(sub, today),
      };
    })
    .sort((a, b) => monthlyEquivalent(b.sub) - monthlyEquivalent(a.sub));
}

export function shareSummaryText(
  rows: SharedRow[],
  balance: HouseholdBalance,
  today: Date,
  fmt: (n: number) => string,
): string {
  const lines: string[] = [
    t("Nuestras suscripciones compartidas ({0})", shortDate(today)),
    "",
  ];
  for (const row of rows) {
    lines.push(
      t("• {0}: {1} {2} · mi parte {3} · {4}: {5} · {6}", row.sub.name, fmt(row.total), CYCLE_SHORT[row.sub.cycle], fmt(row.mine), row.others, fmt(row.otherEach), row.payerLabel) +
      (row.next ? t(" · próximo cobro {0}", shortDate(row.next)) : ""),
    );
  }
  const monthlyMine = rows.reduce((s, r) => s + monthlyEquivalent(r.sub), 0);
  lines.push("", t("Mi parte, de media: {0}/mes.", fmt(Math.round(monthlyMine))));
  for (const [name, cents] of balance.owesMe) {
    lines.push(t("Este mes {0} me debe {1}.", name, fmt(Math.round(cents))));
  }
  for (const [name, cents] of balance.iOwe) {
    lines.push(t("Este mes le debo {0} a {1}.", fmt(Math.round(cents)), name));
  }
  lines.push("", t("Resumen de mi SubCalendar."));
  return lines.join("\n");
}

/** Dibuja la tarjeta como imagen PNG (1080 px de ancho) y la descarga. */
function downloadSummaryImage(
  rows: SharedRow[],
  balance: HouseholdBalance,
  today: Date,
  fmt: (n: number) => string,
): boolean {
  const W = 1080;
  const rowH = 168;
  const balanceLines = balance.owesMe.length + balance.iOwe.length;
  const H = 340 + rows.length * rowH + Math.max(1, balanceLines) * 64 + 190;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) return false;

  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };
  const truncate = (text: string, maxWidth: number) => {
    if (g.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && g.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    return `${out}…`;
  };

  // Fondo oscuro con resplandores, como el panel principal de la app.
  g.fillStyle = "#101018";
  g.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(16,16,24,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(W - 80, 40, 520, "rgba(10,132,255,0.40)");
  glow(120, H - 60, 460, "rgba(191,90,242,0.32)");

  const font = (weight: number, size: number) =>
    `${weight} ${size}px -apple-system, "SF Pro Rounded", system-ui, sans-serif`;
  g.fillStyle = "#ffffff";
  g.font = font(800, 58);
  g.fillText(t("Suscripciones compartidas"), 72, 128);
  g.fillStyle = "rgba(255,255,255,0.62)";
  g.font = font(500, 36);
  g.fillText(shortDate(today), 72, 188);

  let y = 252;
  for (const row of rows) {
    roundRect(56, y, W - 112, rowH - 24, 40);
    g.fillStyle = "rgba(255,255,255,0.09)";
    g.fill();
    // Baldosa con el color del servicio y su inicial.
    roundRect(88, y + 32, 80, 80, 24);
    g.fillStyle = row.sub.color;
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = font(800, 40);
    g.textAlign = "center";
    g.fillText((row.sub.name.trim().charAt(0) || "?").toUpperCase(), 128, y + 86);
    g.textAlign = "left";
    g.font = font(700, 42);
    g.fillText(truncate(row.sub.name, 560), 196, y + 66);
    g.fillStyle = "rgba(255,255,255,0.62)";
    g.font = font(500, 33);
    g.fillText(
      truncate(
        t("Mi parte {0} · {1} {2} · {3}", fmt(row.mine), row.others, fmt(row.otherEach), row.payerLabel),
        700,
      ),
      196, y + 116,
    );
    g.fillStyle = "#ffffff";
    g.font = font(800, 44);
    g.textAlign = "right";
    g.fillText(fmt(row.total), W - 96, y + 66);
    g.fillStyle = "rgba(255,255,255,0.62)";
    g.font = font(500, 31);
    g.fillText(CYCLE_SHORT[row.sub.cycle], W - 96, y + 112);
    g.textAlign = "left";
    y += rowH;
  }

  y += 26;
  const monthlyMine = rows.reduce((s, r) => s + monthlyEquivalent(r.sub), 0);
  g.fillStyle = "#ffffff";
  g.font = font(700, 40);
  g.fillText(t("Mi parte, de media: {0}/mes", fmt(Math.round(monthlyMine))), 72, y);
  y += 64;
  g.font = font(600, 38);
  for (const [name, cents] of balance.owesMe) {
    g.fillStyle = "#7be495";
    g.fillText(truncate(t("Este mes {0} me debe {1}", name, fmt(Math.round(cents))), W - 144), 72, y);
    y += 64;
  }
  for (const [name, cents] of balance.iOwe) {
    g.fillStyle = "#ffb340";
    g.fillText(truncate(t("Este mes le debo {0} a {1}", fmt(Math.round(cents)), name), W - 144), 72, y);
    y += 64;
  }
  g.fillStyle = "rgba(255,255,255,0.45)";
  g.font = font(500, 30);
  g.fillText(t("Resumen de mi SubCalendar"), 72, H - 64);

  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = "suscripciones-compartidas.png";
  a.click();
  return true;
}

export function ShareSummary({ active, balance, today, fmt, onFlash }: {
  active: Sub[];
  balance: HouseholdBalance;
  today: Date;
  fmt: (n: number) => string;
  onFlash: (msg: string) => void;
}) {
  const [showText, setShowText] = useState(false);
  const rows = sharedRows(active, today);

  if (rows.length === 0) {
    return (
      <section aria-label={t("Resumen para compartir")} className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <h2 className="font-extrabold">{t("Resumen para compartir con Rocío")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
          {t("Aquí dentro no puede entrar otra persona con su cuenta, así que lo que sí puedes hacer es enviarle un resumen bonito de lo compartido y quién debe a quién.")} </p>
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
          {t("Para que salga, edita una suscripción compartida y en «Más opciones» pon entre cuántas personas va, quién paga y con quién la compartes (por ejemplo, Rocío).")} </p>
      </section>
    );
  }

  const text = shareSummaryText(rows, balance, today, fmt);
  const monthlyMine = rows.reduce((s, r) => s + monthlyEquivalent(r.sub), 0);

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onFlash(t("Resumen copiado: pégalo en WhatsApp o donde quieras"));
    } catch {
      setShowText(true);
      onFlash(t("No se pudo copiar solo: copia el texto de abajo a mano"));
    }
  };

  return (
    <section aria-label={t("Resumen para compartir")} className="overflow-hidden rounded-[28px] bg-[#101018] p-5 text-white shadow-xl">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-extrabold">{t("Para enviar a Rocío")}</h2>
        <span className="shrink-0 text-sm font-semibold text-white/55">{shortDate(today)}</span>
      </div>
      <p className="mt-1 text-sm text-white/60">
        {t("Lo compartido y quién debe a quién, listo para enviar. Ella no entra en la app: le llega este resumen y nada más.")} </p>
      <ul className="mt-4 space-y-2">
        {rows.map((row) => (
          <li key={row.sub.id} className="flex items-center gap-3 rounded-[22px] bg-white/9 px-3.5 py-3">
            <SubIcon sub={row.sub} size={42} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{row.sub.name}</span>
              <span className="block text-xs leading-snug text-white/60">
                {t("Mi parte")} {fmt(row.mine)} · {row.others} {fmt(row.otherEach)} · {row.payerLabel}
                {row.next ? t(" · próximo cobro {0}", relativeDay(row.next, today)) : ""}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-extrabold">{fmt(row.total)}</span>
              <span className="block text-[11px] text-white/55">{CYCLE_SHORT[row.sub.cycle]}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-white/70">
        {t("Mi parte, de media:")} <strong className="text-white">{fmt(Math.round(monthlyMine))}{t("/mes")}</strong>
      </p>
      {(balance.owesMe.length > 0 || balance.iOwe.length > 0) && (
        <ul className="mt-1.5 space-y-1 text-sm font-semibold">
          {balance.owesMe.map(([name, cents]) => (
            <li key={`me-${name}`} className="text-[#7be495]">{t("Este mes")} {name}  {t("me debe")} {fmt(Math.round(cents))}</li>
          ))}
          {balance.iOwe.map(([name, cents]) => (
            <li key={`owe-${name}`} className="text-[#ffb340]">{t("Este mes le debo")} {fmt(Math.round(cents))}  {t("a")} {name}</li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-2 min-[480px]:grid-cols-2">
        <button type="button" onClick={() => void copyText()}
          className="spring rounded-2xl bg-[var(--accent)] py-3.5 font-bold text-white shadow-lg shadow-[#0a84ff]/35"
          aria-label={t("Copiar el resumen como texto para enviarlo")}>
          {t("Copiar texto para enviar")} </button>
        <button type="button"
          onClick={() => onFlash(downloadSummaryImage(rows, balance, today, fmt)
            ? t("Imagen descargada: envíasela a Rocío por WhatsApp")
            : t("No se pudo crear la imagen en este dispositivo"))}
          className="spring rounded-2xl bg-white/14 py-3.5 font-bold"
          aria-label={t("Descargar el resumen como imagen para enviarla")}>
          {t("Descargar como imagen")} </button>
      </div>
      <button type="button" onClick={() => setShowText((v) => !v)} aria-expanded={showText}
        className="spring mt-2 w-full py-1.5 text-sm font-semibold text-white/65">
        {showText ? t("Ocultar el texto") : t("Ver el texto que se copia")}
      </button>
      {showText && (
        <pre className="anim-rise mt-1 whitespace-pre-wrap rounded-2xl bg-white/8 p-4 text-sm leading-relaxed text-white/85">{text}</pre>
      )}
    </section>
  );
}
