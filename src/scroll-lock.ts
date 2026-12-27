// Bloqueo del scroll del fondo mientras una hoja/modal está abierto.
//
// Fallo de Pablo (vídeo, Android, 1.0.4): con «Nueva suscripción»
// abierta (Max, 5,49 €, día 28), al deslizar el dedo sobre la hoja
// se movía también la parte de atrás. Causa: ninguna hoja bloqueaba
// el scroll de la página; cuando el contenido de la hoja no puede
// desplazar más (o no necesita desplazar), el gesto se encadena al
// fondo (scroll chaining) y la página se mueve detrás.
//
// Arreglo de raíz para todas las hojas: mientras haya una abierta,
// el fondo queda fijo en su sitio (position: fixed con top
// negativo, lo único que iOS Safari respeta de verdad) y al cerrar
// la última se restaura el scroll exacto de antes. La hoja sigue
// desplazando su propio contenido (overflow-y: auto +
// overscroll-behavior: contain en .sheet-panel, theme.css).
import { useEffect } from "react";

type StyleLike = Record<string, string>;

export interface ScrollLockEnv {
  body: { style: StyleLike };
  documentElement: { style: StyleLike; clientWidth: number };
  innerWidth: number;
  scrollY: number;
  scrollTo: (x: number, y: number) => void;
}

const BODY_PROPS = ["position", "top", "left", "right", "width", "overflow", "paddingRight"] as const;

export function createScrollLock(getEnv: () => ScrollLockEnv) {
  let count = 0;
  let saved: { scrollY: number; body: Record<string, string>; htmlOverflow: string } | null = null;

  return function lock(): () => void {
    count += 1;
    if (count === 1) {
      const env = getEnv();
      const body: Record<string, string> = {};
      for (const prop of BODY_PROPS) body[prop] = env.body.style[prop] ?? "";
      saved = { scrollY: env.scrollY, body, htmlOverflow: env.documentElement.style.overflow ?? "" };
      // Compensar la barra de scroll (ordenador) para que el fondo
      // no dé un salto lateral al fijarlo.
      const scrollbar = Math.max(0, env.innerWidth - env.documentElement.clientWidth);
      env.body.style.position = "fixed";
      env.body.style.top = `-${saved.scrollY}px`;
      env.body.style.left = "0";
      env.body.style.right = "0";
      env.body.style.width = "100%";
      env.body.style.overflow = "hidden";
      if (scrollbar > 0) env.body.style.paddingRight = `${scrollbar}px`;
      env.documentElement.style.overflow = "hidden";
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      count = Math.max(0, count - 1);
      if (count > 0 || !saved) return;
      const env = getEnv();
      for (const prop of BODY_PROPS) env.body.style[prop] = saved.body[prop] ?? "";
      env.documentElement.style.overflow = saved.htmlOverflow;
      const { scrollY } = saved;
      saved = null;
      // El fondo vuelve exactamente a donde estaba antes de abrir.
      env.scrollTo(0, scrollY);
    };
  };
}

const lockBodyScroll = createScrollLock(() => ({
  body: document.body as unknown as { style: StyleLike },
  documentElement: document.documentElement as unknown as { style: StyleLike; clientWidth: number },
  innerWidth: window.innerWidth,
  scrollY: window.scrollY,
  scrollTo: (x, y) => window.scrollTo(x, y),
}));

/** Mientras `active`, el fondo no se mueve. Úsalo en cada hoja/modal. */
export function useBodyScrollLock(active = true): void {
  useEffect(() => {
    if (!active) return;
    return lockBodyScroll();
  }, [active]);
}
