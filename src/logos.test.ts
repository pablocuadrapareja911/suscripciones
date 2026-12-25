// Pruebas del logo automático por nombre.
// Ejecutar: bun test client/src/logos.test.ts
import { describe, expect, test } from "bun:test";
import { LOGOS, logoById, matchLogo, resolveLogo } from "./logos";
import { PRESETS } from "./catalog";

describe("logo automático por nombre", () => {
  test("los servicios típicos se reconocen tal cual", () => {
    expect(matchLogo("Netflix")?.id).toBe("netflix");
    expect(matchLogo("Spotify")?.id).toBe("spotify");
    expect(matchLogo("Disney+")?.id).toBe("disney");
    expect(matchLogo("iCloud+")?.id).toBe("icloud");
    expect(matchLogo("Movistar Plus+")?.id).toBe("movistar");
    expect(matchLogo("Claude")?.id).toBe("claude");
  });

  test("con apellido del plan también", () => {
    expect(matchLogo("Netflix Premium")?.id).toBe("netflix");
    expect(matchLogo("Spotify familiar")?.id).toBe("spotify");
    expect(matchLogo("YouTube Premium")?.id).toBe("youtube");
    expect(matchLogo("HBO Max")?.id).toBe("max");
    expect(matchLogo("PS Plus Extra")?.id).toBe("playstation");
    expect(matchLogo("Claude Pro")?.id).toBe("claude");
    expect(matchLogo("Anthropic")?.id).toBe("claude");
  });

  test("el alias más largo manda entre marcas parecidas", () => {
    expect(matchLogo("Apple Music")?.id).toBe("applemusic");
    expect(matchLogo("Apple TV+")?.id).toBe("appletv");
    expect(matchLogo("Amazon Prime Video")?.id).toBe("prime");
  });

  test("la tanda amplia de España se reconoce y no se pisa entre marcas", () => {
    expect(matchLogo("Filmin")?.id).toBe("filmin");
    expect(matchLogo("SkyShowtime")?.id).toBe("skyshowtime");
    expect(matchLogo("Apple One")?.id).toBe("appleone");
    expect(matchLogo("Movistar")?.id).toBe("movistar-tel");
    expect(matchLogo("Movistar Plus+")?.id).toBe("movistar");
    expect(matchLogo("Movistar Prosegur")?.id).toBe("prosegur");
    expect(matchLogo("Amazon")?.id).toBe("amazon");
    expect(matchLogo("Amazon Music")?.id).toBe("amazonmusic");
    expect(matchLogo("Amazon Prime")?.id).toBe("prime");
    expect(matchLogo("Game Pass")?.id).toBe("gamepass");
    expect(matchLogo("Xbox")?.id).toBe("xbox");
    expect(matchLogo("Endesa")?.id).toBe("endesa");
    expect(matchLogo("Basic-Fit")?.id).toBe("basicfit");
    expect(matchLogo("Gympass")?.id).toBe("wellhub");
    expect(matchLogo("X Premium")?.id).toBe("xpremium");
    expect(matchLogo("HBO")?.id).toBe("hbo");
    expect(matchLogo("HBO Max")?.id).toBe("max");
    expect(matchLogo("CaixaBank")?.id).toBe("caixabank");
    expect(matchLogo("RTVE Play")?.id).toBe("rtveplay");
  });

  test("sin marca conocida no inventa logo", () => {
    expect(matchLogo("Gimnasio del barrio")?.id).toBe("gimnasio");
    expect(matchLogo("Alquiler trastero")).toBeNull();
    expect(matchLogo("")).toBeNull();
  });

  test("cada servicio típico trae un logo que existe y no hay id repetidos", () => {
    const ids = LOGOS.map((logo) => logo.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of PRESETS) {
      expect(preset.logo).toBeTruthy();
      expect(logoById(preset.logo)).not.toBeNull();
    }
  });

  test("la elección guardada manda sobre el nombre", () => {
    expect(resolveLogo("Netflix", "none")).toBeNull();
    expect(resolveLogo("Netflix", "spotify")?.id).toBe("spotify");
    expect(resolveLogo("Netflix", "custom")).toBeNull();
    expect(resolveLogo("Netflix", null)?.id).toBe("netflix");
    expect(resolveLogo("Lo que sea", "logo-que-ya-no-existe")).toBeNull();
  });
});
