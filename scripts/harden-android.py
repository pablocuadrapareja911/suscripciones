#!/usr/bin/env python3
"""Endurece el proyecto Android generado por Capacitor (patrón Home Stuff).

- android:allowBackup="false": Android no restaura datos viejos al
  reinstalar (sospecha de pantallas negras en Home Stuff).
- debuggable false en el build type debug de build.gradle: nadie puede
  depurar la app instalada. NO se escribe android:debuggable en el
  manifiesto (el lint HardcodedDebugMode lo trata como error fatal);
  si el manifiesto trajera uno, se elimina.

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
manifest.write_text(text)
assert 'android:allowBackup="false"' in manifest.read_text(), "allowBackup no ha quedado en false"
assert "android:debuggable" not in manifest.read_text(), "debuggable no debe ir en el manifiesto"

g = gradle.read_text()
if "debuggable false" not in g:
    # Dentro del bloque buildTypes { debug { ... } } generado por Capacitor.
    g, n = re.subn(r"(buildTypes\s*\{\s*debug\s*\{)", r"\1\n            debuggable false", g, count=1)
    if n == 0:
        # Sin bloque debug: se añade uno completo antes del cierre de android { }.
        g = g.rstrip() + "\n\nandroid {\n    buildTypes {\n        debug {\n            debuggable false\n        }\n    }\n}\n"
    gradle.write_text(g)
assert "debuggable false" in gradle.read_text(), "debuggable false no ha quedado en build.gradle"
print("Android endurecido: allowBackup=false, debuggable=false")
