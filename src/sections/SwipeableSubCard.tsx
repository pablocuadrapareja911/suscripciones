// Tarjeta de suscripción en Gestionar con gesto de arrastrar a la
// izquierda (swipe, como Subsigo 2.0): revela Pausar/Reanudar,
// Cancelar y Borrar. Táctil y ratón con Pointer Events y
// touch-action: pan-y, así el scroll vertical de la lista sigue
// siendo scroll y solo el arrastre horizontal mueve la tarjeta.
//
// Las acciones son EXACTAMENTE las que ya tenía la app, sin
// semántica nueva:
// - Pausar/Reanudar: el mismo onStatus del botón ⏸ de la tarjeta
//   (pausa sin fecha; la fecha se sigue eligiendo en la ficha).
// - Cancelar: la misma confirmación de la ficha, con su aviso
//   honesto de que solo se apunta en esta app y las mismas dos
//   salidas (conservar el acceso hasta una fecha o cancelar ya).
// - Borrar: la misma confirmación de la ficha de edición
//   («Sí, borrarla (podrás deshacer)») y el mismo borrado a la
//   papelera con Deshacer.
//
// Sin gesto también se llega: las acciones son botones de verdad y
// al recibir el foco de teclado la tarjeta se abre sola.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Status, Sub } from "../types";
import { CHANNEL_LABEL, CYCLE_SHORT, STATUS_LABEL } from "../catalog";
import {
  dateKey, monthlyEquivalent, nextCharge, parseDateKey, personalAmount,
  relativeDay, shortDate, startOfDay,
} from "../lib";
import { SubIcon, Icon } from "../ui";
import {
  SWIPE_ACTIONS_WIDTH, SWIPE_LOCK_PX, clampSwipeOffset, isHorizontalSwipe,
  swipeStaysOpen,
} from "../swipe";

export type SwipeConfirm = "cancel" | "delete" | null;

type Gesture = {
  pointerId: number;
  startX: number;
  startY: number;
  baseOffset: number;
  locked: boolean;
  abandoned: boolean;
  lastX: number;
  lastT: number;
  velocityX: number;
};

export function SwipeableSubCard({ sub, today, fmt, idx, open, confirm, busy, onOpenChange, onConfirmChange, onOpenDetail, onStatus, onCancelUntil, onDelete }: {
  sub: Sub; today: Date; fmt: (n: number) => string; idx: number;
  open: boolean; confirm: SwipeConfirm; busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmChange: (confirm: SwipeConfirm) => void;
  onOpenDetail: () => void;
  onStatus: (status: Status) => void;
  onCancelUntil: (until: string) => void;
  onDelete: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [paidUntil, setPaidUntil] = useState("");
  const gesture = useRef<Gesture | null>(null);
  const offsetRef = useRef(0);
  const suppressClickUntil = useRef(0);
  const detailBtnRef = useRef<HTMLButtonElement>(null);

  const applyOffset = (next: number) => {
    offsetRef.current = next;
    setOffset(next);
  };

  // Apertura/cierre desde fuera (otra tarjeta, tocar fuera, foco de
  // teclado): la tarjeta se mueve con su transición. Mientras el
  // dedo/ratón manda, no se le lleva la contraria.
  useEffect(() => {
    if (!gesture.current?.locked) applyOffset(open ? -SWIPE_ACTIONS_WIDTH : 0);
  }, [open]);

  // La fecha de «tengo pagado hasta» arranca como en la ficha: el
  // próximo cobro, o dentro de un mes si no hay próximo.
  useEffect(() => {
    if (confirm === "cancel") {
      setPaidUntil(dateKey(nextCharge(sub, today)
        ?? new Date(today.getFullYear(), today.getMonth() + 1, today.getDate())));
    }
  }, [confirm, sub, today]);

  const closeAndRefocus = () => {
    onOpenChange(false);
    onConfirmChange(null);
    detailBtnRef.current?.focus();
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    gesture.current = {
      pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY,
      baseOffset: offsetRef.current,
      locked: false, abandoned: false,
      lastX: e.clientX, lastT: e.timeStamp, velocityX: 0,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId || g.abandoned) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.locked) {
      // Vertical claro: es scroll de la lista, no tocar nada más.
      if (Math.abs(dy) > SWIPE_LOCK_PX && Math.abs(dy) >= Math.abs(dx)) {
        g.abandoned = true;
        return;
      }
      if (!isHorizontalSwipe(dx, dy)) return;
      g.locked = true;
      setDragging(true);
      // Capturar solo al bloquear el gesto: un toque normal sigue
      // llegando a los botones de la tarjeta tal cual.
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura, el gesto sigue */ }
      // Al empezar a abrir esta, la anterior se cierra (una a la vez).
      onOpenChange(true);
    }
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) g.velocityX = (e.clientX - g.lastX) / dt;
    g.lastX = e.clientX;
    g.lastT = e.timeStamp;
    applyOffset(clampSwipeOffset(g.baseOffset, dx));
  };

  const endGesture = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.locked) {
      const velocityX = e.timeStamp - g.lastT > 80 ? 0 : g.velocityX;
      const staysOpen = !cancelled && swipeStaysOpen(offsetRef.current, velocityX);
      setDragging(false);
      applyOffset(staysOpen ? -SWIPE_ACTIONS_WIDTH : 0);
      onOpenChange(staysOpen);
      // El clic que sigue al arrastre no debe abrir la ficha.
      suppressClickUntil.current = Date.now() + 350;
      return;
    }
    // Toque normal sobre una tarjeta abierta: la cierra, sin abrir
    // la ficha (como en iOS). Si fue scroll, el navegador cancela
    // el gesto y no se toca nada.
    if (!cancelled && open && Math.abs(e.clientX - g.startX) <= SWIPE_LOCK_PX
      && Math.abs(e.clientY - g.startY) <= SWIPE_LOCK_PX) {
      onOpenChange(false);
      suppressClickUntil.current = Date.now() + 350;
    }
  };

  const nextDate = nextCharge(sub, today);
  const pauseLabel = sub.status === "active" ? "Pausar" : "Reanudar";
  const actionCls = "flex flex-1 flex-col items-center justify-center gap-1 px-1 text-xs font-bold text-white disabled:opacity-60";

  return (
    <li data-sub-card={sub.id} className="anim-rise" style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}
      onKeyDown={(e) => { if (e.key === "Escape" && (open || confirm)) closeAndRefocus(); }}>
      <div className="relative overflow-hidden rounded-[26px] bg-[var(--surface)] shadow-sm">
        {/* Tarjeta (primer plano): se desplaza y destapa las acciones. */}
        <div
          className={`relative z-10 flex touch-pan-y select-none items-center gap-2 rounded-[26px] bg-[var(--surface)] p-3 ${dragging ? "" : "swipe-card"} ${open || dragging ? "shadow-[0_0_24px_rgba(10,10,30,0.16)]" : ""}`}
          style={{ transform: `translateX(${offset}px)` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endGesture(e, false)}
          onPointerCancel={(e) => endGesture(e, true)}
          onClickCapture={(e) => {
            if (Date.now() < suppressClickUntil.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          <button type="button" ref={detailBtnRef} onClick={onOpenDetail} className="spring flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 py-1 text-left"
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
            onClick={() => onStatus(sub.status === "active" ? "paused" : "active")}
            aria-label={sub.status === "active" ? `Pausar ${sub.name}` : `Reactivar ${sub.name}`}
            className={`spring flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${sub.status === "active" ? "bg-[#ff9f0a]/15 text-[#b25e00]" : "bg-[#30d158]/15 text-[#137a37]"}`}>
            <Icon path={sub.status === "active" ? "M9 5v14M15 5v14" : "M8 5v14l11-7z"} size={18} />
          </button>
        </div>

        {/* Acciones reveladas: botones de verdad, también con teclado
            (al recibir el foco, la tarjeta se abre sola). */}
        <div className="absolute inset-y-0 right-0 flex" style={{ width: SWIPE_ACTIONS_WIDTH }}
          role="group" aria-label={`Acciones de ${sub.name}`}>
          <button type="button" disabled={busy}
            onFocus={() => { if (!open) onOpenChange(true); }}
            onClick={(e) => {
              onStatus(sub.status === "active" ? "paused" : "active");
              onOpenChange(false);
              if (e.currentTarget === document.activeElement) detailBtnRef.current?.focus();
            }}
            aria-label={`${pauseLabel} ${sub.name}`}
            className={`${actionCls} ${sub.status === "active" ? "bg-[#ff9f0a]" : "bg-[#30d158]"}`}>
            <Icon path={sub.status === "active" ? "M9 5v14M15 5v14" : "M8 5v14l11-7z"} size={20} />
            {pauseLabel}
          </button>
          {sub.status !== "cancelled" ? (
            <button type="button" disabled={busy}
              onFocus={() => { if (!open) onOpenChange(true); }}
              onClick={() => onConfirmChange("cancel")}
              aria-label={`Cancelar ${sub.name}`}
              className={`${actionCls} bg-[#5e5ce6]`}>
              <Icon path="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.6 5.6l12.8 12.8" size={20} />
              Cancelar
            </button>
          ) : (
            <button type="button" disabled
              aria-label={`${sub.name} ya está cancelada`}
              className={`${actionCls} bg-[#5e5ce6]`}>
              <Icon path="M5 12.5l4.5 4.5L19 7.5" size={20} />
              Cancelada
            </button>
          )}
          <button type="button" disabled={busy}
            onFocus={() => { if (!open) onOpenChange(true); }}
            onClick={() => onConfirmChange("delete")}
            aria-label={`Borrar ${sub.name}`}
            className={`${actionCls} bg-[#ff375f]`}>
            <Icon path="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6" size={20} />
            Borrar
          </button>
        </div>
      </div>

      {confirm === "cancel" && sub.status !== "cancelled" && (
        <div className="anim-rise mt-2 rounded-[22px] bg-[#ff375f]/10 p-4" role="group" aria-label={`Cancelar ${sub.name}`}>
          <h3 className="font-extrabold">¿Cómo la cancelas?</h3>
          <p role="alert" className="mt-2 rounded-2xl bg-[#ff375f]/14 px-4 py-3 text-sm font-semibold leading-relaxed">
            Ojo: esto <strong>solo se apunta en esta app</strong>. Para que dejen de cobrarte tienes que
            cancelarla en {sub.name} ({CHANNEL_LABEL[sub.billingChannel]}). Abre su ficha y toca «Cómo cancelar esto» para ver los pasos.
          </p>
          {sub.commitmentEnd && (parseDateKey(sub.commitmentEnd) ?? today) > startOfDay(today) && (
            <p className="mt-2 rounded-2xl bg-[#ff9f0a]/16 px-4 py-3 text-sm font-semibold">
              Tienes permanencia hasta el {shortDate(parseDateKey(sub.commitmentEnd) ?? today)}: cancelar antes puede tener penalización.
            </p>
          )}
          <p className="mt-2 text-sm text-[var(--dim)]">Si ya pagaste un periodo, conserva el acceso hasta esa fecha y la app te lo recordará. Podrás deshacerlo.</p>
          <label htmlFor={`paid-until-${sub.id}`} className="mb-1.5 mt-3 block text-sm font-semibold text-[var(--dim)]">Tengo pagado hasta</label>
          <input id={`paid-until-${sub.id}`} type="date" value={paidUntil} min={dateKey(today)} onChange={(e) => setPaidUntil(e.target.value)}
            className="w-full rounded-2xl bg-[var(--surface)] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--accent)]" />
          <div className="mt-3 grid gap-2">
            <button type="button" disabled={busy || !paidUntil}
              onClick={() => { onCancelUntil(paidUntil); onConfirmChange(null); }}
              className="spring rounded-2xl bg-[#ff375f] py-3 font-bold text-white disabled:opacity-40">
              Cancelar conservando el acceso hasta esa fecha
            </button>
            <button type="button" disabled={busy}
              onClick={() => { onStatus("cancelled"); onConfirmChange(null); }}
              className="spring rounded-2xl bg-[var(--surface)] py-3 font-bold disabled:opacity-40">
              Cancelar ya, sin acceso
            </button>
            <button type="button" autoFocus onClick={() => { onConfirmChange(null); detailBtnRef.current?.focus(); }}
              className="spring py-1 text-sm font-semibold text-[var(--dim)]">
              Mejor no cancelarla
            </button>
          </div>
        </div>
      )}

      {confirm === "delete" && (
        <div className="anim-rise mt-2 rounded-[22px] bg-[#ff375f]/10 p-4" role="group" aria-label={`Borrar ${sub.name}`}>
          <h3 className="font-extrabold">¿Borrar {sub.name}?</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Se va a la papelera, donde se guarda 30 días por si te arrepientes, y al borrarla podrás deshacerlo.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy}
              onClick={() => { onDelete(); onConfirmChange(null); }}
              className="spring flex-1 rounded-2xl bg-[#ff375f] py-3.5 font-bold text-white disabled:opacity-50">
              Sí, borrarla (podrás deshacer)
            </button>
            <button type="button" autoFocus
              onClick={() => { onConfirmChange(null); detailBtnRef.current?.focus(); }}
              className="spring flex-1 rounded-2xl bg-[var(--surface)] py-3.5 font-bold">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
