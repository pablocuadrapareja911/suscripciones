// Pruebas del núcleo OTA: solo origen oficial, nunca bajar de
// versión, vuelta atrás sin bucle y aviso cuando toca APK nueva.

import { describe, expect, test } from "bun:test";
import {
  compareVersions,
  decideOta,
  OTA_BLOCKED_KEY,
  OTA_PENDING_KEY,
  parseOtaManifest,
  reconcileOtaBoot,
  runOtaCheck,
  type OtaDeps,
  type OtaStorage,
} from "./ota";

const CHECKSUM = "a".repeat(64);
const manifestRaw = (over: Record<string, unknown> = {}) => ({
  version: "1.0.5",
  bundleUrl:
    "https://pablocuadrapareja911.github.io/suscripciones/ota/suscripciones-1.0.5.zip",
  checksum: CHECKSUM,
  minNativeVersion: "1.0.4",
  requiresNativeUpdate: false,
  apkUrl:
    "https://github.com/pablocuadrapareja911/suscripciones/releases/download/v1.0.5/app-debug.apk",
  releaseUrl:
    "https://github.com/pablocuadrapareja911/suscripciones/releases/tag/v1.0.5",
  ...over,
});
const manifest = () => parseOtaManifest(manifestRaw())!;

const memStorage = (initial: Record<string, string> = {}) => {
  const map = new Map(Object.entries(initial));
  const storage: OtaStorage = {
    get: (k) => map.get(k) ?? null,
    set: (k, v) => { if (v) map.set(k, v); else map.delete(k); },
  };
  return { map, storage };
};

describe("compareVersions", () => {
  test("ordena N.N.N y rechaza lo que no lo es", () => {
    expect(compareVersions("1.0.4", "1.0.5")).toBe(-1);
    expect(compareVersions("1.1.0", "1.0.9")).toBe(1);
    expect(compareVersions("1.0.4", "1.0.4")).toBe(0);
    expect(compareVersions("builtin", "1.0.4")).toBeNull();
    expect(compareVersions("1.0", "1.0.4")).toBeNull();
  });
});

describe("parseOtaManifest", () => {
  test("acepta el manifiesto oficial", () => {
    const m = manifest();
    expect(m.version).toBe("1.0.5");
    expect(m.checksum).toBe(CHECKSUM);
  });
  test("rechaza paquete de otro origen o con otro nombre", () => {
    expect(parseOtaManifest(manifestRaw({
      bundleUrl: "https://ejemplo.com/suscripciones-1.0.5.zip",
    }))).toBeNull();
    expect(parseOtaManifest(manifestRaw({
      bundleUrl:
        "https://pablocuadrapareja911.github.io/suscripciones/ota/otro.zip",
    }))).toBeNull();
    expect(parseOtaManifest(manifestRaw({
      bundleUrl:
        "http://pablocuadrapareja911.github.io/suscripciones/ota/suscripciones-1.0.5.zip",
    }))).toBeNull();
  });
  test("rechaza checksum que no es SHA-256 hex y URLs de APK ajenas", () => {
    expect(parseOtaManifest(manifestRaw({ checksum: "abc" }))).toBeNull();
    expect(parseOtaManifest(manifestRaw({ checksum: "A".repeat(64) }))).toBeNull();
    expect(parseOtaManifest(manifestRaw({
      apkUrl: "https://ejemplo.com/app-debug.apk",
    }))).toBeNull();
  });
});

describe("decideOta", () => {
  const base = { bundleVersion: "1.0.4", nativeVersion: "1.0.4", blockedVersion: null };
  test("versión nueva compatible: descargar", () => {
    expect(decideOta({ manifest: manifest(), ...base }).kind).toBe("download");
  });
  test("nunca bajar ni reaplicar la misma", () => {
    expect(decideOta({ manifest: manifest(), ...base, bundleVersion: "1.0.5" }).kind)
      .toBe("up-to-date");
    expect(decideOta({ manifest: manifest(), ...base, bundleVersion: "1.0.6" }).kind)
      .toBe("up-to-date");
  });
  test("APK demasiado vieja o cambio nativo: aviso, no descarga", () => {
    const vieja = parseOtaManifest(manifestRaw({ minNativeVersion: "1.0.5" }))!;
    expect(decideOta({ manifest: vieja, ...base }).kind).toBe("native-update");
    const nativa = parseOtaManifest(manifestRaw({ requiresNativeUpdate: true }))!;
    expect(decideOta({ manifest: nativa, ...base }).kind).toBe("native-update");
  });
  test("versión que ya falló al arrancar: bloqueada, sin bucle", () => {
    expect(decideOta({ manifest: manifest(), ...base, blockedVersion: "1.0.5" }).kind)
      .toBe("blocked");
  });
});

describe("reconcileOtaBoot", () => {
  test("paquete pendiente que arrancó: se limpia todo", () => {
    const { map, storage } = memStorage({ [OTA_PENDING_KEY]: "1.0.5" });
    expect(reconcileOtaBoot(storage, "1.0.5").blockedVersion).toBeNull();
    expect(map.size).toBe(0);
  });
  test("vuelta atrás (corre el viejo): la nueva queda bloqueada", () => {
    const { storage } = memStorage({ [OTA_PENDING_KEY]: "1.0.5" });
    expect(reconcileOtaBoot(storage, "1.0.4").blockedVersion).toBe("1.0.5");
  });
});

describe("runOtaCheck", () => {
  const deps = (over: Partial<OtaDeps> = {}): OtaDeps & { calls: string[] } => {
    const calls: string[] = [];
    const { storage } = memStorage({ "suscripciones-session-token": "token-real" });
    return {
      calls,
      fetchManifest: async () => manifestRaw(),
      current: async () => ({ bundleVersion: "1.0.4", nativeVersion: "1.0.4" }),
      download: async (m) => { calls.push(`download:${m.version}`); return { id: "b1" }; },
      set: async (id) => { calls.push(`set:${id}`); },
      next: async (id) => { calls.push(`next:${id}`); },
      storage,
      now: () => 0,
      ...over,
    };
  };

  test("actualiza sola y no toca la sesión guardada", async () => {
    const d = deps();
    const res = await runOtaCheck(d);
    expect(res.kind).toBe("applied");
    expect(d.calls).toEqual(["download:1.0.5", "set:b1"]);
    expect(d.storage.get("suscripciones-session-token")).toBe("token-real");
    expect(d.storage.get(OTA_PENDING_KEY)).toBe("1.0.5");
  });

  test("descarga lenta: se deja para el próximo arranque", async () => {
    let t = 0;
    const d = deps({
      now: () => t,
      download: async () => { t = 60_000; return { id: "b1" }; },
    });
    const res = await runOtaCheck(d);
    expect(res.kind).toBe("deferred");
    expect(d.calls).toEqual(["next:b1"]);
  });

  test("checksum malo en el plugin: no se aplica nada", async () => {
    const d = deps({
      download: async () => { throw new Error("checksum mismatch"); },
    });
    const res = await runOtaCheck(d);
    expect(res.kind).toBe("error");
    expect(d.calls).toEqual([]);
    expect(d.storage.get(OTA_PENDING_KEY)).toBeNull();
  });

  test("sin red o manifiesto raro: la app sigue como estaba", async () => {
    expect((await runOtaCheck(deps({
      fetchManifest: async () => { throw new Error("sin red"); },
    }))).kind).toBe("error");
    expect((await runOtaCheck(deps({
      fetchManifest: async () => ({ version: "9.9.9" }),
    }))).kind).toBe("invalid-manifest");
  });

  test("tras una vuelta atrás no se reintenta la misma versión", async () => {
    const { storage } = memStorage({
      [OTA_PENDING_KEY]: "1.0.5",
      "suscripciones-session-token": "token-real",
    });
    const d = deps({ storage });
    const res = await runOtaCheck(d);
    expect(res.kind).toBe("blocked");
    expect(d.calls).toEqual([]);
    expect(storage.get(OTA_BLOCKED_KEY)).toBe("1.0.5");
    expect(storage.get("suscripciones-session-token")).toBe("token-real");
  });
});
