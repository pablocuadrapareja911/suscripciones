// Pruebas de la lógica del gesto de arrastrar (swipe) en Gestionar.
// Ejecutar: bun test src/swipe.test.ts
import { describe, expect, test } from "bun:test";
import {
  SWIPE_ACTIONS_WIDTH, clampSwipeOffset, isHorizontalSwipe, swipeStaysOpen,
} from "./swipe";

describe("swipe: distinguir arrastre horizontal de scroll vertical", () => {
  test("arrastre claro a la izquierda se bloquea como horizontal", () => {
    expect(isHorizontalSwipe(-60, 8)).toBe(true);
    expect(isHorizontalSwipe(-60, -20)).toBe(true);
  });
  test("scroll vertical no se roba: manda la lista", () => {
    expect(isHorizontalSwipe(-12, 60)).toBe(false);
    expect(isHorizontalSwipe(4, -80)).toBe(false);
  });
  test("movimiento corto es un toque, no un arrastre", () => {
    expect(isHorizontalSwipe(-6, 1)).toBe(false);
    expect(isHorizontalSwipe(0, 0)).toBe(false);
  });
  test("diagonal ambigua no bloquea el gesto", () => {
    expect(isHorizontalSwipe(-30, 28)).toBe(false);
  });
});

describe("swipe: la tarjeta sigue al dedo sin salirse del recorrido", () => {
  test("desde cerrada sigue al dedo a la izquierda", () => {
    expect(clampSwipeOffset(0, -90)).toBe(-90);
  });
  test("no se abre más que el ancho de las acciones", () => {
    expect(clampSwipeOffset(0, -500)).toBe(-SWIPE_ACTIONS_WIDTH);
  });
  test("hacia la derecha no pasa de cerrada", () => {
    expect(clampSwipeOffset(0, 80)).toBe(0);
  });
  test("desde abierta, arrastrar a la derecha la va cerrando", () => {
    expect(clampSwipeOffset(-SWIPE_ACTIONS_WIDTH, 70)).toBe(-SWIPE_ACTIONS_WIDTH + 70);
    expect(clampSwipeOffset(-SWIPE_ACTIONS_WIDTH, 500)).toBe(0);
  });
});

describe("swipe: al soltar, abre o vuelve a su sitio", () => {
  test("arrastre corto vuelve a cerrarse", () => {
    expect(swipeStaysOpen(-30, 0)).toBe(false);
    expect(swipeStaysOpen(-80, 0)).toBe(false);
  });
  test("arrastre pasado el 40 % queda abierto", () => {
    expect(swipeStaysOpen(-90, 0)).toBe(true);
    expect(swipeStaysOpen(-SWIPE_ACTIONS_WIDTH, 0)).toBe(true);
  });
  test("latigazo a la izquierda abre aunque el arrastre sea corto", () => {
    expect(swipeStaysOpen(-40, -0.6)).toBe(true);
  });
  test("latigazo a la derecha cierra aunque estuviera abierta", () => {
    expect(swipeStaysOpen(-SWIPE_ACTIONS_WIDTH + 30, 0.6)).toBe(false);
  });
  test("un toque sin arrastre nunca abre", () => {
    expect(swipeStaysOpen(0, -1)).toBe(false);
  });
});
