# SubCalendar — app y web

SubCalendar es la app de Pablo para ver sus suscripciones y próximos cobros en un
calendario, como app Android y como web, **siempre la misma versión**
(patrón Home Stuff): un solo código React se compila a `www/` y esa
misma `www/` va dentro de la APK y a la web de GitHub Pages. En el
iPhone se usa la web añadida a la pantalla de inicio.

- **Cliente** (esta carpeta): React + Tailwind, compilado con Bun.
  Viene del artefacto de Muse «Calendario de suscripciones» (nombre anterior de SubCalendar), ya sin
  el SDK de Muse: habla con el servidor propio por
  `POST {action, args}` a `https://suscripciones-server.onrender.com/actions`.
- **Nombre**: SubCalendar desde la 1.0.12 (antes «Calendario de
  suscripciones»). Los repos, la URL de la web
  (`github.io/suscripciones`), el servidor y el OTA se quedan como
  están a propósito, para que la actualización llegue sola sin
  reinstalar nada.
- **Assets viejos**: la www/ de GitHub acumula assets de versiones
  anteriores; `scripts/make-ota.mjs` los poda del paquete OTA
  (solo entran los referenciados) y `scripts/prune-www.mjs` hace
  lo mismo en disco. Ojo: la app de Muse en GitHub no tiene
  permiso de workflows, así que `.github/workflows/build-apk.yml`
  no se puede subir desde aquí (403) hasta que Pablo le dé ese
  permiso; por eso el título de la Release 1.0.12 aún dice
  «Suscripciones» aunque la app ya es SubCalendar.
- **Servidor**: carpeta hermana `../server/` (Bun en Render, gratis).
  Cuentas, hogar compartido, suscripciones, enlace ICS y avisos.
- **Cuentas**: entrar, crear cuenta (nombre, correo, contraseña y
  foto opcional) y «He olvidado mi contraseña» (código por correo).
  Dentro, en «Cuenta» (el avatar de la barra de abajo): tu perfil,
  tu hogar con sus miembros, el código de invitación para compartir
  con Rocío, unirte con un código y el enlace secreto ICS para que
  tus cobros salgan en el calendario del iPhone o de Google.

## Cómo instala Pablo la app

### Android (APK)

1. Entra en las **Releases** del repositorio de GitHub y descarga
   `app-debug.apk` de la versión más nueva.
2. Ábrela en el móvil y acepta instalarla (Android puede pedir
   permiso para instalar desde el navegador: acéptalo solo para
   esta descarga).
3. Crea tu cuenta o entra con la tuya. Para las versiones siguientes
   basta descargar la APK nueva e instalarla encima, sin desinstalar:
   tu sesión y tus datos se quedan.

### iPhone (web en pantalla de inicio)

1. Abre la web de GitHub Pages en **Safari** (tiene que ser Safari,
   no Chrome).
2. Toca el botón de compartir (el cuadrado con la flecha) y luego
   **«Añadir a pantalla de inicio»**.
3. Queda un icono como una app más, a pantalla completa. Entra con
   tu cuenta una vez y se queda guardada.

En el ordenador también funciona la web tal cual, en cualquier
navegador.

### Compartir con Rocío

En «Cuenta» → «Tu hogar» → «Crear código de invitación» y compártele
el código o el enlace. Ella crea su cuenta (o entra con la suya) y
en su «Cuenta» → «Unirse a otro hogar» escribe el código. Desde
entonces veis las mismas suscripciones.

### Cobros en el calendario del móvil

En «Cuenta» → «Tus cobros en el calendario del móvil» está tu enlace
secreto. En iPhone toca «Añadir a mi calendario»; en Google Calendar
(ordenador) ve a Otros calendarios → + → Desde URL y pega el enlace.
Se actualiza solo. No compartas ese enlace: quien lo tenga ve tus
cobros. Si se filtra, crea uno nuevo desde la misma pantalla.

## Cómo se publica una versión nueva

Todo gratis y mecánico, como Home Stuff. **Servidor primero, app y
web juntas o ninguna.**

1. Si cambia el servidor: desplegarlo en Render y comprobar
   `GET /health` (versión, acciones y huella) antes de tocar la app.
2. Subir la versión en `package.json` (por ejemplo `1.0.0` → `1.0.1`).
   Una versión ya publicada no se sustituye nunca: el workflow lo
   impide.
3. Push a `main`. El workflow `.github/workflows/build-apk.yml`
   comprueba tipos y tests, construye `www/`, hace la APK firmada,
   publica la web en GitHub Pages y crea la Release con la APK,
   todo en ese orden. Si algo falla, no sale nada a medias; si falla
   solo la Release, se reintenta con «Re-run failed jobs» en esa
   misma ejecución, sin subir el número.
4. Probar con el caso real (el móvil de Pablo y el de Rocío) antes
   de darla por buena.

La APK se firma con el keystore guardado como secreto de GitHub
(`ANDROID_KEYSTORE_B64` y `ANDROID_KEYSTORE_PASSWORD`, alias
`suscripciones`). **Guarda una copia de ese keystore fuera del repo**
(como el de Home Stuff): si se pierde, ninguna versión futura podrá
instalarse encima de la anterior.

### La 1.0.4 es la última APK que se instala (OTA para siempre)

Desde la 1.0.4 la app Android se actualiza sola al abrirla: mira el
manifiesto oficial (`ota.json` en la web de GitHub Pages), descarga
el paquete web nuevo de esa misma carpeta oficial, el plugin nativo
verifica su SHA-256 y lo aplica sin tocar la sesión ni los datos
locales. Si el paquete nuevo no arranca, vuelve solo al anterior y
esa versión no se reintenta. Todo gratis y sin servidor de nadie:
el paquete lo genera el workflow (`scripts/make-ota.mjs`) y se
publica junto a la web, en la misma ejecución.

La parte nativa queda **congelada como carcasa estable** en la
1.0.4, con todo lo previsible ya dentro para no necesitar otra APK:
actualización OTA con vuelta atrás, cámara y fotos, notificaciones
locales con alarmas exactas (recordatorios de cobro), enlaces
profundos (`suscripciones://` y enlaces https de la web oficial),
compartir, navegador interno, portapapeles, archivos (guardar
CSV/ICS/copias), vibración, barra de estado, splash, teclado, red,
dispositivo, almacenamiento nativo, toast, menús y diálogos
nativos, y los permisos correspondientes declarados (Android los
pide al usuario cuando una función los necesite por primera vez).
Pantallas, funciones, animaciones y logos dentro de la app son
código web: llegan por OTA. El JS de esos plugins también puede
llegar por OTA en la versión que los use; lo que tenía que estar en
la APK es su parte nativa, y ya está.

`scripts/check-native-shell.mjs` vigila la carcasa en CI: si alguien
cambia un plugin nativo, el `appId` o la APK mínima
(`ota.config.json`, siempre `1.0.4` con `requiresNativeUpdate:
false`), la publicación falla en voz alta antes de salir.

**Único caso excepcional que rompería esto:** una función futura
que necesite código nativo que no está en la carcasa (por ejemplo
notificaciones push de servidor con Firebase, huella/biometría,
NFC o Bluetooth, o un Android futuro que exija recompilar). Solo
entonces habría que instalar una APK nueva una vez: se pondría
`requiresNativeUpdate: true` y `minNativeVersion` igual a esa
versión en `ota.config.json`, se actualizaría la lista congelada a
propósito, y la app avisaría dentro con botón a la Release (Android
no permite instalar una APK en silencio fuera de Play: habrá que
tocar «Instalar» esa única vez). Para todo lo demás, nunca más.

## Desarrollo local

```bash
bun install
bun ./build-client.mjs     # genera www/ apuntando a producción
bun run typecheck
bun run test
```

Para probar contra un servidor local hay que permitirlo a propósito
(ese `www/` no se publica):

```bash
SERVER_URL=http://127.0.0.1:8791/actions ALLOW_NONPROD_SERVER=1 bun ./build-client.mjs
```

El servidor al que apunta la app se fija al compilar (`SERVER_URL`);
por defecto es `https://suscripciones-server.onrender.com/actions`.
El token de sesión se guarda en el dispositivo (`localStorage`) y
viaja en cada petición como `args.sessionToken` y como cabecera
`Authorization: Bearer`.

## Contrato con el servidor (acciones que usa el cliente)

- Cuenta: `register {name,email,password}` (la foto se sube justo
  después con `updateProfile {name,avatarImageBase64,avatarMimeType}`),
  `login {email,password,totpCode?}` (puede responder
  `{needsTwoFactor:true}`), `logout`, `me`,
  `requestPasswordReset {email}`, `resetPassword {email,code,newPassword}`.
  Respuestas de sesión: `{sessionToken, user:{id,name,email,avatarUrl},
  households, activeHouseholdId}`.
- Hogar: `listHouseholds`, `getInviteCode {rotate?}` → `{code}`,
  `joinHousehold {code}`, `leaveHousehold {householdId}`.
- Calendario: `getCalendarLink {rotate?}` → `{token,url}` con la URL
  `…/ics/<token>.ics`.
- Suscripciones: las 19 de siempre (`listSubscriptions`,
  `createSubscription`, `updateSubscription`, `setSubscriptionStatus`,
  `markUsed`, `deleteSubscription`, `listTrash`, `restoreSubscription`,
  `purgeSubscription`, `importSubscriptions`, `listExtras`,
  `setChargeRecord`, `addPriceChange`, `uploadAttachment`,
  `deleteAttachment`, `getSettings`, `updateSettings`, `exportBackup`,
  `restoreBackup`), con los mismos campos que en el artefacto.

Si alguna acción todavía no existe en el servidor, la pantalla lo
dice en claro («Esta parte todavía no está lista en el servidor…»)
y la app no se rompe. Para hogar/calendario el cliente también
acepta los nombres previstos al principio (`getHousehold`,
`createInvite`, `getIcsToken`, `rotateIcsToken`) como reserva.

## Qué falta (a 2026-12-24)

- Crear el repositorio de GitHub del cliente, activar GitHub Pages
  (origen: GitHub Actions) y meter los secretos del keystore.
  Sin eso no hay APK ni web publicadas: el workflow está listo pero
  no se ha ejecutado en GitHub.
- Desplegar el servidor en Render con su base de datos y comprobar
  `/health` antes de publicar la app. Hasta entonces la app enseña
  la pantalla de acceso y, al intentar entrar, avisa de que no se
  ha podido conectar.
- Configurar el correo (Resend) en el servidor para que lleguen los
  códigos de recuperación de contraseña; sin eso la app lo avisa.
- Probar en los móviles reales de Pablo (iPhone) y Rocío (Android)
  en cuanto esté publicado.
