// Catálogo: colores, categorías, etiquetas y servicios frecuentes.
import type { Cycle, Status, Preset, Channel } from "./types";
import { t } from "./i18n";

export const COLORS = [
  "#e50914", "#1db954", "#0a84ff", "#bf5af2", "#ff9f0a",
  "#ff375f", "#64d2ff", "#30d158", "#ffd60a", "#5e5ce6",
];

export const CATEGORIES = [
  "Streaming", "Música", "Juegos", "Nube", "Software", "Salud", "Hogar",
  "Finanzas", "Transporte", "Educación", "Telefonía", "Otros",
];
export const CATEGORY_COLORS: Record<string, string> = {
  Streaming: "#e50914", Música: "#1db954", Juegos: "#5e5ce6", Nube: "#64d2ff",
  Software: "#0a84ff", Salud: "#30d158", Hogar: "#ff9f0a", Finanzas: "#ffd60a",
  Transporte: "#ff375f", Educación: "#bf5af2", Telefonía: "#64d2ff", Otros: "#8e8e9a",
};
// Las etiquetas se traducen al leerlas (Proxy), no al cargar el
// módulo: así cambian en el acto al elegir otro idioma sin recargar.
// Las claves y los valores guardados (categorías, nombres) no se tocan.
const translated = <K extends string>(base: Record<K, string>): Record<K, string> =>
  new Proxy(base, {
    get: (obj, prop) =>
      typeof prop === "string" && prop in obj ? t(obj[prop as K]) : Reflect.get(obj, prop),
  });
export const CYCLE_LABEL: Record<Cycle, string> = translated({
  weekly: "Semanal", monthly: "Mensual", bimonthly: "Cada 2 meses", fourweekly: "Cada 4 semanas",
  quarterly: "Trimestral", semiannual: "Semestral", yearly: "Anual",
});
export const CYCLE_SHORT: Record<Cycle, string> = translated({
  weekly: "cada semana", monthly: "cada mes", bimonthly: "cada 2 meses", fourweekly: "cada 4 semanas",
  quarterly: "cada 3 meses", semiannual: "cada 6 meses", yearly: "cada año",
});
export const CHANNEL_LABEL: Record<Channel, string> = translated({
  apple: "Apple (App Store)", google: "Google Play", paypal: "PayPal", web: "Web del servicio", other: "Otro",
});
const CANCEL_STEPS_ES: Record<Channel, string[]> = {
  apple: [
    "En el iPhone o iPad, abre Ajustes y toca tu nombre arriba del todo.",
    "Entra en «Suscripciones» y elige este servicio.",
    "Toca «Cancelar suscripción» y confirma. Seguirás teniendo acceso hasta la fecha que indique Apple.",
  ],
  google: [
    "Abre Google Play y toca tu foto de perfil.",
    "Entra en «Pagos y suscripciones» → «Suscripciones» y elige este servicio.",
    "Toca «Cancelar suscripción», elige un motivo y confirma.",
  ],
  paypal: [
    "Entra en PayPal (web o app) y ve a Configuración (la rueda dentada).",
    "En «Pagos», abre «Pagos automáticos» y elige este servicio.",
    "Toca «Cancelar» y confirma. Si el servicio también tiene cuenta propia, cancela también allí.",
  ],
  web: [
    "Entra en la web del servicio con tu cuenta (botón de abajo si la guardaste).",
    "Busca tu perfil o «Mi cuenta» y dentro, «Suscripción», «Plan» o «Facturación».",
    "Elige cancelar y sigue hasta el final: a veces ofrecen descuentos antes de confirmar. Guarda la pantalla o el correo de confirmación.",
  ],
  other: [
    "Revisa dónde lo contrataste: tienda del móvil, PayPal, tu banco o la web del servicio.",
    "Cancela desde ese mismo sitio; borrar la app del móvil no cancela nada.",
    "Guarda la confirmación de cancelación como adjunto en esta ficha.",
  ],
};
export const CANCEL_STEPS: Record<Channel, string[]> = new Proxy(CANCEL_STEPS_ES, {
  get: (obj, prop) =>
    typeof prop === "string" && prop in obj
      ? obj[prop as Channel].map((step) => t(step))
      : Reflect.get(obj, prop),
});
export const STATUS_LABEL: Record<Status, string> = translated({ active: "Activa", paused: "Pausada", cancelled: "Cancelada" });
const WEEKDAYS_ES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const WEEKDAYS: string[] = new Proxy(WEEKDAYS_ES, {
  get: (obj, prop) => {
    const v = Reflect.get(obj, prop);
    return typeof v === "string" && /^\d+$/.test(String(prop)) ? t(v) : v;
  },
});

export const PRESETS: Preset[] = [
  { name: "Netflix", logo: "netflix", color: "#e50914", category: "Streaming", priceCents: 1399 },
  { name: "Spotify", logo: "spotify", color: "#1db954", category: "Música", priceCents: 1199 },
  { name: "Disney+", logo: "disney", color: "#1f80e0", category: "Streaming", priceCents: 899 },
  { name: "YouTube Premium", logo: "youtube", color: "#ff0033", category: "Streaming", priceCents: 1399 },
  { name: "Amazon Prime", logo: "prime", color: "#00a8e1", category: "Streaming", priceCents: 499 },
  { name: "Max", logo: "max", color: "#002be7", category: "Streaming", priceCents: 999 },
  { name: "Movistar Plus+", logo: "movistar", color: "#019df4", category: "Streaming", priceCents: 999 },
  { name: "Filmin", logo: "filmin", color: "#00b2a9", category: "Streaming", priceCents: 799 },
  { name: "Atresplayer", logo: "atresplayer", color: "#e4007c", category: "Streaming", priceCents: 499 },
  { name: "DAZN", logo: "dazn", color: "#14141c", category: "Streaming", priceCents: 2999 },
  { name: "Apple TV+", logo: "appletv", color: "#14141c", category: "Streaming", priceCents: 999, channel: "apple" },
  { name: "Apple Music", logo: "applemusic", color: "#fa2d48", category: "Música", priceCents: 1099, channel: "apple" },
  { name: "iCloud+", logo: "icloud", color: "#0a84ff", category: "Nube", priceCents: 299, channel: "apple" },
  { name: "Google One", logo: "googleone", color: "#4285f4", category: "Nube", priceCents: 199, channel: "google" },
  { name: "PlayStation Plus", logo: "playstation", color: "#0070d1", category: "Juegos", priceCents: 899 },
  { name: "Xbox Game Pass", logo: "xbox", color: "#107c10", category: "Juegos", priceCents: 1799 },
  { name: "Nintendo Switch Online", logo: "nintendo", color: "#e60012", category: "Juegos", priceCents: 399 },
  { name: "ChatGPT", logo: "chatgpt", color: "#10a37f", category: "Software", priceCents: 2300 },
  { name: "Claude", logo: "claude", color: "#d97757", category: "Software" },
  { name: "Notion", logo: "notion", color: "#14141c", category: "Software", priceCents: 1000 },
  { name: "Microsoft 365", logo: "microsoft365", color: "#00a4ef", category: "Software", priceCents: 1000 },
  { name: "Canva", logo: "canva", color: "#7d2ae8", category: "Software", priceCents: 1200 },
  { name: "Duolingo", logo: "duolingo", color: "#58cc02", category: "Educación", priceCents: 699 },
  { name: "Strava", logo: "strava", color: "#fc4c02", category: "Salud", priceCents: 799 },
  { name: "SkyShowtime", logo: "skyshowtime", color: "#7b2ff7", category: "Streaming" },
  { name: "Apple One", logo: "appleone", color: "#14141c", category: "Nube" },
  { name: "Amazon Music", logo: "amazonmusic", color: "#00a8e1", category: "M\u00fasica" },
  { name: "Tidal", logo: "tidal", color: "#14141c", category: "M\u00fasica" },
  { name: "Deezer", logo: "deezer", color: "#a238ff", category: "M\u00fasica" },
  { name: "Audible", logo: "audible", color: "#f8991c", category: "Educaci\u00f3n" },
  { name: "Kindle Unlimited", logo: "kindle", color: "#ff9900", category: "Educaci\u00f3n" },
  { name: "Crunchyroll", logo: "crunchyroll", color: "#f47521", category: "Streaming" },
  { name: "Twitch", logo: "twitch", color: "#9146ff", category: "Streaming" },
  { name: "Discord Nitro", logo: "discord", color: "#5865f2", category: "Otros" },
  { name: "Telegram Premium", logo: "telegram", color: "#229ed9", category: "Otros" },
  { name: "WhatsApp", logo: "whatsapp", color: "#25d366", category: "Otros" },
  { name: "Instagram / Meta Verified", logo: "instagram", color: "#ee2a7b", category: "Otros" },
  { name: "X Premium", logo: "xpremium", color: "#14141c", category: "Otros" },
  { name: "LinkedIn Premium", logo: "linkedin", color: "#0a66c2", category: "Software" },
  { name: "Wellhub / Gympass", logo: "wellhub", color: "#ff5a3c", category: "Salud" },
  { name: "Basic-Fit", logo: "basicfit", color: "#fe7000", category: "Salud" },
  { name: "McFIT", logo: "mcfit", color: "#e6b800", category: "Salud" },
  { name: "Orange", logo: "orange", color: "#ff7900", category: "Telefon\u00eda", variable: true },
  { name: "Vodafone", logo: "vodafone", color: "#e60000", category: "Telefon\u00eda", variable: true },
  { name: "Movistar", logo: "movistar-tel", color: "#019df4", category: "Telefon\u00eda", variable: true },
  { name: "Yoigo", logo: "yoigo", color: "#6c1d5f", category: "Telefon\u00eda", variable: true },
  { name: "Pepephone", logo: "pepephone", color: "#e20074", category: "Telefon\u00eda", variable: true },
  { name: "Digi", logo: "digi", color: "#004b93", category: "Telefon\u00eda", variable: true },
  { name: "Endesa", logo: "endesa", color: "#0079c8", category: "Hogar", variable: true },
  { name: "Iberdrola", logo: "iberdrola", color: "#00a651", category: "Hogar", variable: true },
  { name: "Naturgy", logo: "naturgy", color: "#ff7900", category: "Hogar", variable: true },
  { name: "Securitas Direct", logo: "securitas", color: "#e4002b", category: "Hogar" },
  { name: "Movistar Prosegur", logo: "prosegur", color: "#e6b800", category: "Hogar" },
  { name: "Amazon", logo: "amazon", color: "#ff9900", category: "Otros" },
  { name: "AliExpress", logo: "aliexpress", color: "#e62e04", category: "Otros" },
  { name: "Shein", logo: "shein", color: "#14141c", category: "Otros" },
  { name: "Glovo Prime", logo: "glovo", color: "#e6a800", category: "Otros" },
  { name: "Uber One", logo: "uberone", color: "#14141c", category: "Transporte" },
  { name: "Just Eat", logo: "justeat", color: "#f36d00", category: "Otros" },
  { name: "Booking Genius", logo: "booking", color: "#003580", category: "Transporte" },
  { name: "Airbnb", logo: "airbnb", color: "#ff5a5f", category: "Transporte" },
  { name: "Revolut", logo: "revolut", color: "#14141c", category: "Finanzas" },
  { name: "N26", logo: "n26", color: "#36a18b", category: "Finanzas" },
  { name: "ING", logo: "ing", color: "#ff6200", category: "Finanzas" },
  { name: "BBVA", logo: "bbva", color: "#004481", category: "Finanzas" },
  { name: "Santander", logo: "santander", color: "#ec0000", category: "Finanzas" },
  { name: "CaixaBank", logo: "caixabank", color: "#007eae", category: "Finanzas" },
  { name: "Bizum", logo: "bizum", color: "#00b9b0", category: "Finanzas" },
  { name: "PayPal", logo: "paypal", color: "#003087", category: "Finanzas" },
  { name: "Steam", logo: "steam", color: "#66c0f4", category: "Juegos" },
  { name: "Epic Games", logo: "epic", color: "#14141c", category: "Juegos" },
  { name: "EA Play", logo: "eaplay", color: "#ff4747", category: "Juegos" },
  { name: "Ubisoft+", logo: "ubisoft", color: "#14141c", category: "Juegos" },
  { name: "Game Pass", logo: "gamepass", color: "#107c10", category: "Juegos" },
  { name: "Fortnite Crew", logo: "fortnite", color: "#8a2be2", category: "Juegos" },
  { name: "Roblox Premium", logo: "roblox", color: "#e2231a", category: "Juegos" },
  { name: "Minecraft Realms", logo: "minecraft", color: "#5b8731", category: "Juegos" },
  { name: "Midjourney", logo: "midjourney", color: "#14141c", category: "Software" },
  { name: "Gemini", logo: "gemini", color: "#4285f4", category: "Software" },
  { name: "Perplexity", logo: "perplexity", color: "#20808d", category: "Software" },
  { name: "Copilot", logo: "copilot", color: "#00a4ef", category: "Software" },
  { name: "Cursor", logo: "cursor", color: "#14141c", category: "Software" },
  { name: "GitHub", logo: "github", color: "#181717", category: "Software" },
  { name: "Figma", logo: "figma", color: "#a259ff", category: "Software" },
  { name: "Adobe", logo: "adobe", color: "#ed1c24", category: "Software" },
  { name: "Dropbox", logo: "dropbox", color: "#0061ff", category: "Nube" },
  { name: "Wallapop", logo: "wallapop", color: "#13c1ac", category: "Otros" },
  { name: "Vinted", logo: "vinted", color: "#09b1ba", category: "Otros" },
  { name: "Idealista", logo: "idealista", color: "#c9c400", category: "Hogar" },
  { name: "Fotocasa", logo: "fotocasa", color: "#ff6b35", category: "Hogar" },
  { name: "Mitele", logo: "mitele", color: "#e4007c", category: "Streaming" },
  { name: "RTVE Play", logo: "rtveplay", color: "#e30613", category: "Streaming" },
  { name: "Podimo", logo: "podimo", color: "#6c3ce9", category: "M\u00fasica" },
  { name: "Storytel", logo: "storytel", color: "#ff5c39", category: "Educaci\u00f3n" },
  { name: "Nextory", logo: "nextory", color: "#3d2c8d", category: "Educaci\u00f3n" },
  { name: "Headspace", logo: "headspace", color: "#f47d31", category: "Salud" },
  { name: "Calm", logo: "calm", color: "#4a6fa5", category: "Salud" },
  { name: "MyFitnessPal", logo: "myfitnesspal", color: "#0066ee", category: "Salud" },
  { name: "Yazio", logo: "yazio", color: "#ff7a59", category: "Salud" },
  { name: "Flo", logo: "flo", color: "#ff8fa3", category: "Salud" },
  { name: "Clue", logo: "clue", color: "#e94f37", category: "Salud" },
  { name: "Gimnasio", logo: "gimnasio", color: "#bf5af2", category: "Salud" },
  { name: "Internet", logo: "internet", color: "#0a84ff", category: "Hogar" },
  { name: "Móvil", logo: "movil", color: "#64d2ff", category: "Telefonía", variable: true },
  { name: "Luz", logo: "luz", color: "#ffd60a", category: "Hogar", variable: true },
  { name: "Agua", logo: "agua", color: "#64d2ff", category: "Hogar", variable: true, cycleHint: "bimonthly" },
  { name: "Seguro", logo: "seguro", color: "#ffd60a", category: "Finanzas" },
];
