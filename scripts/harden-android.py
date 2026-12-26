#!/usr/bin/env python3
"""Endurece y congela la carcasa nativa Android (patrón Home Stuff).

La APK 1.0.4 es la ÚLTIMA que Rocío instala: todo lo futuro llega
por actualización OTA del contenido web. Por eso esta carcasa lleva
ya todo lo nativo previsible, y este script lo inyecta en el
proyecto Android que Capacitor genera en CI (android/ no se guarda
en el repo):

- android:allowBackup="false": Android no restaura datos viejos al
  reinstalar (sospecha de pantallas negras en Home Stuff).
- debuggable false en el build type debug de build.gradle: nadie
  puede depurar la app instalada. NO se escribe android:debuggable
  en el manifiesto (el lint HardcodedDebugMode lo trata como error
  fatal); si el manifiesto trajera uno, se elimina.
- Permisos previsibles para funciones futuras sin otra APK: cámara
  y fotos/vídeos (avatar, adjuntos, guardar en galería), alarmas
  exactas (recordatorios de cobro a su hora) y notificaciones.
  Declarar un permiso no lo concede: Android lo pide al usuario la
  primera vez que una función OTA lo necesite.
- Enlaces profundos: esquema propio suscripciones:// y enlaces
  https de la web oficial, para que una invitación al hogar abra la
  app. Sin autoVerify: en github.io no se puede publicar el
  assetlinks.json de la raíz del dominio, así que Android puede
  ofrecer elegir entre la app y el navegador.

Los plugins nativos congelados están en package.json y los vigila
scripts/check-native-shell.mjs. Añadir un plugin o un permiso nuevo
después de la 1.0.4 obligaría a instalar otra APK: es el caso
excepcional documentado en el README, no el camino normal.

Uso: python3 scripts/harden-android.py android
"""
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "android")
manifest = root / "app/src/main/AndroidManifest.xml"
gradle = root / "app/build.gradle"

text = manifest.read_text()
text = re.sub(r'\s*android:debuggable="[^"]*"', "", text)
if 'android:allowBackup="' in text:
    text = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', text)
else:
    text = text.replace("<application", '<application\n        android:allowBackup="false"', 1)

# --- Carcasa congelada: permisos previsibles -------------------------
PERMISSIONS = [
    # Cámara y galería (avatar, adjuntos, guardar imagen resumen).
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    # Recordatorios de cobro a su hora exacta (notificaciones locales;
    # POST_NOTIFICATIONS ya lo declara el plugin, aquí queda explícito).
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />',
]
for permission in PERMISSIONS:
    name = re.search(r'android:name="([^"]+)"', permission).group(1)
    if f'android:name="{name}"' not in text:
        text = text.replace(
            "<application", f"    {permission}\n\n    <application", 1
        )

# --- Carcasa congelada: enlaces profundos ----------------------------
DEEP_LINKS = """
            <!-- Enlaces profundos (carcasa 1.0.4): invitación al hogar -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="suscripciones" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https"
                    android:host="pablocuadrapareja911.github.io"
                    android:pathPrefix="/suscripciones" />
            </intent-filter>
"""
if 'android:scheme="suscripciones"' not in text:
    # Dentro de la actividad principal (la primera </activity> es la
    # de MainActivity en el proyecto que genera Capacitor).
    assert "</activity>" in text, "manifiesto sin </activity>: no se pueden poner enlaces profundos"
    text = text.replace("</activity>", DEEP_LINKS + "        </activity>", 1)

manifest.write_text(text)
final = manifest.read_text()
assert 'android:allowBackup="false"' in final, "allowBackup no ha quedado en false"
assert "android:debuggable" not in final, "debuggable no debe ir en el manifiesto"
for permission in PERMISSIONS:
    name = re.search(r'android:name="([^"]+)"', permission).group(1)
    assert f'android:name="{name}"' in final, f"falta el permiso {name} en el manifiesto"
assert 'android:scheme="suscripciones"' in final, "falta el enlace profundo suscripciones://"
assert 'android:host="pablocuadrapareja911.github.io"' in final, "falta el enlace profundo https"

g = gradle.read_text()
if "debuggable false" not in g:
    # Dentro del bloque buildTypes { debug { ... } } generado por Capacitor.
    g, n = re.subn(r"(buildTypes\s*\{\s*debug\s*\{)", r"\1\n            debuggable false", g, count=1)
    if n == 0:
        # Sin bloque debug: se añade uno completo antes del cierre de android { }.
        g = g.rstrip() + "\n\nandroid {\n    buildTypes {\n        debug {\n            debuggable false\n        }\n    }\n}\n"
    gradle.write_text(g)
assert "debuggable false" in gradle.read_text(), "debuggable false no ha quedado en build.gradle"
print("Android endurecido y carcasa congelada: allowBackup=false, debuggable=false, "
      "permisos previsibles y enlaces profundos puestos")
