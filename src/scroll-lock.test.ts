// Caso de Pablo (vídeo, Android, 1.0.4): hoja «Nueva suscripción»
// abierta y al deslizar se movía el fondo. El bloqueo debe fijar el
// fondo donde estaba, aguantar hojas encadenadas y devolver el
// scroll exacto al cerrar la última.
import { describe, expect, test } from "bun:test";
import { createScrollLock, type ScrollLockEnv } from "./scroll-lock";

function fakeEnv(scrollY = 640) {
  const calls: Array<[number, number]> = [];
  const env: ScrollLockEnv = {
    body: { style: {} },
    documentElement: { style: {}, clientWidth: 400 },
    innerWidth: 400,
    scrollY,
    scrollTo: (x, y) => { calls.push([x, y]); env.scrollY = y; },
  };
  return { env, calls };
}

describe("bloqueo de scroll del fondo", () => {
  test("al abrir la hoja el fondo queda fijo en su sitio", () => {
    const { env } = fakeEnv(640);
    const lock = createScrollLock(() => env);
    lock();
    expect(env.body.style.position).toBe("fixed");
    expect(env.body.style.top).toBe("-640px");
    expect(env.body.style.overflow).toBe("hidden");
    expect(env.documentElement.style.overflow).toBe("hidden");
  });

  test("al cerrar, el fondo vuelve exactamente a donde estaba", () => {
    const { env, calls } = fakeEnv(640);
    const lock = createScrollLock(() => env);
    const unlock = lock();
    env.scrollY = 0; // el navegador pone el scroll a 0 al fijar el body
    unlock();
    expect(calls).toEqual([[0, 640]]);
    expect(env.body.style.position).toBe("");
    expect(env.body.style.top).toBe("");
    expect(env.documentElement.style.overflow).toBe("");
  });

  test("hojas encadenadas: cerrar una no suelta el fondo", () => {
    const { env, calls } = fakeEnv(300);
    const lock = createScrollLock(() => env);
    const unlockDetail = lock();
    const unlockEdit = lock();
    unlockDetail();
    expect(env.body.style.position).toBe("fixed");
    expect(calls).toEqual([]);
    unlockEdit();
    expect(calls).toEqual([[0, 300]]);
  });

  test("desbloquear dos veces no rompe ni mueve el fondo", () => {
    const { env, calls } = fakeEnv(120);
    const lock = createScrollLock(() => env);
    const unlock = lock();
    unlock();
    unlock();
    expect(calls).toEqual([[0, 120]]);
  });

  test("reabrir guarda la posición nueva, no la vieja", () => {
    const { env, calls } = fakeEnv(100);
    const lock = createScrollLock(() => env);
    lock()();
    env.scrollY = 900;
    lock()();
    expect(calls).toEqual([[0, 100], [0, 900]]);
  });
});
