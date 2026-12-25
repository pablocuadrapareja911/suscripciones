# QA del cliente — 2026-12-24

Probado en local con Chromium sin ventana (390×844 y 360×740),
sirviendo `www/` en `http://127.0.0.1:4173/`.

## Build y código

- `bun install` + `bun ./build-client.mjs`: OK. `www/` con
  `index.html`, JS/CSS en `assets/`, `manifest.webmanifest`,
  `apple-touch-icon.png`, `favicon.png` e `icons/` (192, 512 y
  maskable). El bundle apunta a
  `https://suscripciones-server.onrender.com/actions` (comprobado
  en el JS) y baja a ES2019 para WebViews viejos.
- `bun run typecheck` (tsc estricto): sin errores.
- `bun run test`: 36 tests del motor/CSV/logos, todos en verde.
- Sin restos de `@hatch/space-sdk` ni del widget de Muse en `src/`
  (solo una mención en un comentario de `api.ts`).

## Sin servidor real (www/ de producción)

- La pantalla de acceso se ve completa: entrar, «He olvidado mi
  contraseña» y «Todavía no tengo cuenta: crear una». Cero errores
  de consola y cero errores de página.
- Cambiar a crear cuenta y a olvido de contraseña: OK.
- Intentar entrar sin servidor: mensaje claro «No se ha podido
  conectar con el servidor…», sin romperse.

## Contra un servidor de mentira (mismo contrato que el real)

Servidor local de prueba con las acciones reales (`register`,
`login`, `me`, `listHouseholds`, `getInviteCode`, `joinHousehold`,
`getCalendarLink`, suscripciones…) y una suscripción de ejemplo.
Flujo completo, todo OK:

1. Crear cuenta → entra y ve el calendario con Netflix.
2. «Cuenta»: perfil y correo, hogar con Pablo (tú, Dueño) y Rocío
   (Miembro), enlace ICS `…/ics/secreto-ics.ics`.
3. Crear código de invitación → código y enlace `?join=CÓDIGO`.
4. Acción que no existe en el servidor (renovar ICS a propósito sin
   implementar): mensaje «Esta parte todavía no está lista en el
   servidor…» y la pantalla sigue viva.
5. Unirse con código malo → error claro del servidor.
6. Cerrar sesión → vuelve a la pantalla de acceso.
7. Entrar con contraseña mala → «Correo o contraseña incorrectos».
8. «He olvidado mi contraseña» → pide el código, explica el correo
   y el plazo; con el código y contraseña nueva entra directo.
9. Recargar la página → la sesión se mantiene.
10. Barra inferior a 360 px de ancho: caben Inicio, Análisis, +,
    Gestionar y el avatar de Cuenta sin salirse.

Los únicos mensajes de consola en el flujo fueron los 400/401
esperados de las pruebas de error (gestionados por la app).

## No probado todavía

- Contra el servidor real desplegado (aún no está en Render).
- La APK en un Android real y la web añadida a pantalla de inicio
  en el iPhone de Pablo.
- El workflow de GitHub Actions (no hay repo creado todavía): está
  escrito y el YAML valida, pero no se ha ejecutado en GitHub.
- Subida de foto de perfil contra el servidor real (en local la
  foto se reduce a 512 px antes de subir; el registro la manda con
  `updateProfile` justo después de crear la cuenta).
