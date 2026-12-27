// Bloqueo del scroll del fondo mientras una hoja/modal está abierto.
//
// Fallo de Pablo (vídeo, Android, 1.0.4): con «Nueva suscripción»
// abierta (Max, 5,49 €, día 28), al deslizar el dedo sobre la hoja
// se movía también la parte de atrás. Causa: ninguna hoja bloqueaba
// el scroll de la página; cuando el contenido de la hoja no puede
// desplazar más (o no necesita desplazar), el gesto se encadena al
// fondo (scroll chaining) y la página se mueve detrás.
//
// Primera solución (1.0.5): body con position: fixed + overflow
// hidden en html. En el iPhone de Pablo (web en pantalla de
// inicio) eso rompió el scroll de Inicio: al deslizar hacia arriba
// la página se movía un poco y rebotaba de vuelta abajo, sin dejar
// bajar al calendario completo. iOS no suelta bien ese bloqueo.
//
// Solución 1.0.6: no tocar los estilos de body/html. Mientras una
// hoja está abierta se intercepta el gesto (touchmove/rueda): fuera
// de la hoja se bloquea siempre, y dentro solo se deja pasar si la
// hoja aún puede desplazar su contenido en ese sentido. Sumado a
// overscroll-behavior: contain en .sheet-panel y touch-action: none
// en el fondo oscuro (theme.css), el fondo no se mueve y al cerrar
// la página sigue desplazando como siempre, también en iOS.
import { useEffect } from "react";

export interface PanelScroll {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * ¿Hay que bloquear este gesto? `deltaY` positivo = el contenido
 * quiere bajar (dedo hacia arriba / rueda hacia abajo).
 * Sin hoja bajo el dedo: bloquear. Con hoja: dejar pasar solo si
 * la hoja puede seguir desplazando en ese sentido.
 */
export function gestureShouldBeBlocked(panel: PanelScroll | null, deltaY: number): boolean {
  if (!panel) return true;
  if (deltaY > 0) return panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;
  if (deltaY < 0) return panel.scrollTop <= 0;
  return true;
}

let openSheets = 0;
let lastTouchY: number | null = null;

function panelOf(target: EventTarget | null): PanelScroll | null {
  if (!(target instanceof Element)) return null;
  const panel = target.closest(".sheet-panel");
  if (!panel) return null;
  return {
    scrollTop: panel.scrollTop,
    scrollHeight: panel.scrollHeight,
    clientHeight: panel.clientHeight,
  };
}

function onTouchStart(e: TouchEvent) {
  lastTouchY = e.touches[0]?.clientY ?? null;
}

function onTouchMove(e: TouchEvent) {
  const y = e.touches[0]?.clientY;
  if (y === undefined || lastTouchY === null) return;
  const deltaY = lastTouchY - y; // dedo hacia arriba: contenido baja
  lastTouchY = y;
  if (gestureShouldBeBlocked(panelOf(e.target), deltaY)) e.preventDefault();
}

function onWheel(e: WheelEvent) {
  if (gestureShouldBeBlocked(panelOf(e.target), e.deltaY)) e.preventDefault();
}

function attach() {
  document.addEventListener("touchstart", onTouchStart, { passive: true });
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  document.addEventListener("wheel", onWheel, { passive: false });
}

function detach() {
  document.removeEventListener("touchstart", onTouchStart);
  document.removeEventListener("touchmove", onTouchMove);
  document.removeEventListener("wheel", onWheel);
  lastTouchY = null;
}

/** Mientras `active`, el fondo no se mueve. Úsalo en cada hoja/modal. */
export function useBodyScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return;
    openSheets += 1;
    if (openSheets === 1) attach();
    return () => {
      openSheets = Math.max(0, openSheets - 1);
      if (openSheets === 0) detach();
    };
  }, [active]);
}
