// Lógica pura del gesto de arrastrar una tarjeta a la izquierda
// (swipe) en la lista de Gestionar: revela Pausar/Reanudar,
// Cancelar y Borrar. Sin DOM ni React, para poder probarla con
// bun test (src/swipe.test.ts). El componente que la usa es
// sections/SwipeableSubCard.tsx.

/** Ancho que ocupan las tres acciones reveladas (3 × 68 px). */
export const SWIPE_ACTIONS_WIDTH = 204;

/** Desplazamiento mínimo para que el gesto se considere horizontal. */
export const SWIPE_LOCK_PX = 10;

/**
 * ¿El movimiento es un arrastre horizontal y no scroll vertical?
 * Tiene que pasar el umbral y ser claramente más horizontal que
 * vertical; si no, manda el scroll de la lista (touch-action: pan-y).
 */
export function isHorizontalSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > SWIPE_LOCK_PX && Math.abs(dx) > Math.abs(dy) * 1.2;
}

/**
 * Desplazamiento de la tarjeta mientras se arrastra: sigue al dedo
 * desde donde estaba (cerrada en 0 o abierta en -ancho) y nunca se
 * sale del recorrido [−ancho, 0], ni hacia la derecha ni de más.
 */
export function clampSwipeOffset(baseOffset: number, dx: number): number {
  return Math.max(-SWIPE_ACTIONS_WIDTH, Math.min(0, baseOffset + dx));
}

/**
 * Al soltar, ¿la tarjeta queda abierta o vuelve a su sitio?
 * Abierta si se arrastró más del 40 % del recorrido o con un
 * latigazo claro a la izquierda; cerrada si el latigazo es a la
 * derecha o el arrastre se quedó corto.
 */
export function swipeStaysOpen(offset: number, velocityX: number): boolean {
  if (velocityX <= -0.35) return offset < -SWIPE_LOCK_PX;
  if (velocityX >= 0.35) return false;
  return offset < -SWIPE_ACTIONS_WIDTH * 0.4;
}
