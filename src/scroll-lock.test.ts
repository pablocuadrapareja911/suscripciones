// Casos de Pablo:
// 1. Vídeo Android 1.0.4: hoja «Nueva suscripción» abierta y al
//    deslizar se movía el fondo. El gesto fuera de la hoja, o
//    dentro cuando la hoja ya no puede desplazar más, se bloquea.
// 2. iPhone 1.0.5: en Inicio, deslizar hacia arriba rebotaba de
//    vuelta abajo. La causa fue fijar el body (position: fixed);
//    el bloqueo ya no toca body/html, solo intercepta el gesto
//    mientras la hoja está abierta.
import { describe, expect, test } from "bun:test";
import { gestureShouldBeBlocked } from "./scroll-lock";

const panel = (scrollTop: number, scrollHeight = 1000, clientHeight = 600) =>
  ({ scrollTop, scrollHeight, clientHeight });

describe("bloqueo de scroll del fondo", () => {
  test("fuera de la hoja (fondo oscuro) el gesto siempre se bloquea", () => {
    expect(gestureShouldBeBlocked(null, 40)).toBe(true);
    expect(gestureShouldBeBlocked(null, -40)).toBe(true);
  });

  test("dentro de la hoja se deja desplazar su contenido", () => {
    expect(gestureShouldBeBlocked(panel(0), 40)).toBe(false); // bajar contenido
    expect(gestureShouldBeBlocked(panel(400), -40)).toBe(false); // subir contenido
  });

  test("al llegar al final de la hoja el gesto no se encadena al fondo", () => {
    expect(gestureShouldBeBlocked(panel(400), 40)).toBe(true); // ya abajo del todo
    expect(gestureShouldBeBlocked(panel(0), -40)).toBe(true); // ya arriba del todo
  });

  test("hoja sin nada que desplazar: el gesto se bloquea (vídeo de Pablo)", () => {
    const fits = panel(0, 500, 600);
    expect(gestureShouldBeBlocked(fits, 40)).toBe(true);
    expect(gestureShouldBeBlocked(fits, -40)).toBe(true);
  });
});
