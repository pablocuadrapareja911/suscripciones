// Logos integrados de los servicios típicos, dibujados como pictogramas
// vectoriales propios (sin imágenes externas): se reconocen por color y
// forma incluso en el tamaño pequeño del calendario. Si el nombre de una
// suscripción coincide con un servicio conocido, su logo aparece solo;
// también se puede elegir otro de la galería o subir una imagen propia.
import type { ReactNode } from "react";

export type LogoDef = {
  id: string;
  label: string;
  /** Fondo de la baldosa (color o degradado CSS). */
  bg: string;
  /** Color sólido de la marca: sombra y color de la suscripción. */
  color: string;
  /** Nombres que activan este logo automáticamente. */
  aliases: string[];
  glyph: ReactNode;
};

const word = (text: string, fill: string, size: number, y = 15.2, weight = 800, spacing = "-0.04em", style?: "italic", fontFamily?: string, maxWidth?: number) => (
  <text x="12" y={y} textAnchor="middle" fontSize={size} fontWeight={weight}
    fill={fill} letterSpacing={spacing} fontStyle={style} fontFamily={fontFamily}
    textLength={maxWidth} lengthAdjust={maxWidth ? "spacingAndGlyphs" : undefined}>{text}</text>
);

/** Letra manuscrita para marcas que la usan (Disney, Canva). */
const SCRIPT = "'Snell Roundhand', 'Brush Script MT', 'Segoe Script', cursive";

/** Manzana de Apple, dibujada una vez y reutilizada (TV+, One). */
const appleGlyph = (fill: string, transform: string) => (
  <g transform={transform} fill={fill}>
    <path d="M15.6 6.1c-.9.1-2 .6-2.6 1.3-.5.7-.9 1.7-.7 2.6 1 .1 2-.5 2.6-1.3.6-.7 1-1.7.8-2.6z" />
    <path d="M17.9 12.2c.1 2.4 2.1 3.2 2.2 3.2-.1.5-.3 1.5-1 2.4-.6.9-1.2 1.8-2.2 1.8-1 0-1.3-.6-2.4-.6-1.1 0-1.4.6-2.4.6-1 0-1.7-.9-2.4-1.8C8.3 15.7 7.3 12.3 8.3 10.6c.7-1.2 1.9-1.9 3.2-1.9 1 0 1.9.7 2.5.7.6 0 1.8-.8 3-.7.5 0 2 .2 2.9 1.6-.1 0-1.8 1-2 2.9z" />
  </g>
);

/** La sonrisa-flecha de Amazon, bajo el texto que toque. */
const smile = (color: string, y = 16.4) => (
  <>
    <path d={`M4.6 ${y}c4.4 2.9 10.4 2.9 14.2-.3`} stroke={color} strokeWidth="1.9" fill="none" strokeLinecap="round" />
    <path d={`M17.4 ${y - 2.1}l1.9 1.7-2.4.8z`} fill={color} />
  </>
);

/**
 * Marca sencilla y reconocible por color + nombre corto o iniciales,
 * para la tanda amplia de servicios: mejor una baldosa clara que un
 * pictograma confuso a tamaño calendario.
 */
const brand = (
  id: string, label: string, bg: string, color: string,
  aliases: string[], text: string, fg = "#ffffff",
): LogoDef => ({
  id, label, bg, color, aliases,
  glyph: word(text, fg, text.length <= 1 ? 15 : text.length === 2 ? 11.5 : text.length <= 4 ? 8.6 : text.length <= 6 ? 6.8 : 5.4, 15.6, 900, "-0.03em", undefined, undefined, text.length >= 6 ? 20.5 : undefined),
});
const play = (id: string, label: string, bg: string, color: string, aliases: string[], fg = "#ffffff"): LogoDef => ({
  id, label, bg, color, aliases,
  glyph: <path d="M8.5 5.2v13.6L19.5 12z" fill={fg} />,
});
const note = (id: string, label: string, bg: string, color: string, aliases: string[], fg = "#ffffff"): LogoDef => ({
  id, label, bg, color, aliases,
  glyph: (
    <>
      <path d="M10 18.2V6.6l9-2v11" stroke={fg} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx="7.6" cy="18.4" rx="2.8" ry="2.1" fill={fg} transform="rotate(-18 7.6 18.4)" />
      <ellipse cx="16.6" cy="15.8" rx="2.8" ry="2.1" fill={fg} transform="rotate(-18 16.6 15.8)" />
    </>
  ),
});

export const LOGOS: LogoDef[] = [
  {
    id: "netflix", label: "Netflix", bg: "#141414", color: "#e50914",
    aliases: ["netflix"],
    glyph: (
      <>
        <path d="M6.2 2.5h3.4v19H6.2z" fill="#b00610" />
        <path d="M14.4 2.5h3.4v19h-3.4z" fill="#b00610" />
        <path d="M6.2 2.5h3.4l8.2 19h-3.4z" fill="#e50914" />
      </>
    ),
  },
  {
    // Como su icono: fondo verde y las tres ondas negras.
    id: "spotify", label: "Spotify", bg: "#1db954", color: "#1db954",
    aliases: ["spotify"],
    glyph: (
      <>
        <path d="M4.6 8.8c4.9-1.5 10.2-1.1 14.6 1.2" stroke="#191414" strokeWidth="2.3" fill="none" strokeLinecap="round" />
        <path d="M5.6 12.4c4.1-1.2 8.5-.8 12.2 1" stroke="#191414" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M6.6 15.8c3.3-.9 6.8-.6 9.7.8" stroke="#191414" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  {
    // Fondo azul noche, arco azul luminoso y el texto Disney+ en
    // letra manuscrita, como el logo de verdad.
    id: "disney", label: "Disney+", bg: "radial-gradient(120% 120% at 50% 0%, #123a7d 0%, #0a1e4a 55%, #050f2e 100%)", color: "#1f80e0",
    aliases: ["disney", "disney plus"],
    glyph: (
      <>
        <defs>
          <linearGradient id="disney-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#2ea6ff" />
            <stop offset="0.55" stopColor="#7fd4ff" />
            <stop offset="1" stopColor="#2ea6ff" />
          </linearGradient>
        </defs>
        <path d="M2.6 10.6C6.4 4.6 17.6 4.6 21.4 10.6" stroke="url(#disney-arc)" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M2.6 10.6C6.4 4.6 17.6 4.6 21.4 10.6" stroke="#bfe9ff" strokeWidth="0.7" fill="none" strokeLinecap="round" opacity="0.85" />
        {word("Disney+", "#ffffff", 7.6, 18.6, 700, "0em", undefined, SCRIPT, 20)}
      </>
    ),
  },
  {
    id: "youtube", label: "YouTube", bg: "#ffffff", color: "#ff0033",
    aliases: ["youtube", "youtube premium", "youtube music"],
    glyph: (
      <>
        <rect x="2" y="5.5" width="20" height="13" rx="3.6" fill="#ff0033" />
        <path d="M10 9.2v5.6l5-2.8z" fill="#ffffff" />
      </>
    ),
  },
  {
    // Prime Video: azul, «prime video» en blanco y la sonrisa naranja.
    id: "prime", label: "Prime Video", bg: "linear-gradient(150deg,#00a8e1,#146eb4)", color: "#00a8e1",
    aliases: ["amazon prime", "prime video", "prime"],
    glyph: (
      <>
        {word("prime", "#ffffff", 8.8, 11.2, 800)}
        {word("video", "#ffffff", 6.4, 16.2, 600, "0.22em")}
        {smile("#ff9900", 18.2)}
      </>
    ),
  },
  {
    id: "max", label: "Max", bg: "linear-gradient(150deg,#002be7,#001489)", color: "#002be7",
    aliases: ["max", "hbo max"],
    glyph: word("max", "#ffffff", 11, 15.9, 900, "-0.05em"),
  },
  {
    // La M de Movistar en degradado azul-verde sobre azul noche, con el +.
    id: "movistar", label: "Movistar Plus+", bg: "linear-gradient(150deg,#0a2a6b,#04122e)", color: "#019df4",
    aliases: ["movistar plus"],
    glyph: (
      <>
        <defs>
          <linearGradient id="movistar-m" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#019df4" />
            <stop offset="0.55" stopColor="#00c389" />
            <stop offset="1" stopColor="#8be04e" />
          </linearGradient>
        </defs>
        <path d="M3.2 18.6V6.4l4.6 6.8 3.4-5 3.4 5 4.6-6.8v12.2h-3.4v-6.2l-4.6 5.9-4.6-5.9v6.2z"
          fill="url(#movistar-m)" transform="translate(-1.2 0.6) scale(0.92)" />
        <path d="M19.6 4.6v5M17.1 7.1h5" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
      </>
    ),
  },
  {
    // Filmin: su nombre en blanco sobre azul petróleo y el play turquesa.
    id: "filmin", label: "Filmin", bg: "#07293d", color: "#00b2a9",
    aliases: ["filmin"],
    glyph: (
      <>
        <path d="M9.4 4.6v5.4l4.6-2.7z" fill="#2ee6a8" />
        {word("filmin", "#ffffff", 7.4, 17.8, 800, "-0.02em", undefined, undefined, 20)}
      </>
    ),
  },
  {
    id: "atresplayer", label: "Atresplayer", bg: "linear-gradient(140deg,#ff7a00,#e4007c)", color: "#ff7a00",
    aliases: ["atresplayer", "atresmedia"],
    glyph: (
      <>
        {word("a", "#ffffff", 15, 17.5, 900)}
        <path d="M15.4 9.6v5l4.2-2.5z" fill="#ffffff" />
      </>
    ),
  },
  {
    id: "dazn", label: "DAZN", bg: "#0c1618", color: "#14141c",
    aliases: ["dazn"],
    glyph: word("DAZN", "#ffffff", 9.4, 15.6, 900, "-0.01em", "italic"),
  },
  {
    id: "skyshowtime", label: "SkyShowtime", bg: "linear-gradient(135deg,#2a0a5e,#7b2ff7 55%,#d63384)", color: "#7b2ff7",
    aliases: ["skyshowtime", "sky showtime"],
    glyph: (
      <>
        {word("sky", "#ffffff", 9.2, 11.6, 900)}
        {word("showtime", "#ffffff", 5.1, 17.2, 700, "0.08em", undefined, undefined, 20.5)}
      </>
    ),
  },
  {
    id: "appletv", label: "Apple TV+", bg: "#000000", color: "#14141c",
    aliases: ["apple tv", "apple tv plus"],
    glyph: (
      <>
        {appleGlyph("#ffffff", "translate(3.6 -0.6) scale(0.7)")}
        {word("tv+", "#ffffff", 7.5, 21.6, 700)}
      </>
    ),
  },
  {
    id: "applemusic", label: "Apple Music", bg: "linear-gradient(150deg,#fc5c7d,#fa2d48)", color: "#fa2d48",
    aliases: ["apple music"],
    glyph: (
      <>
        <path d="M9.8 18.4V7.4l8.7-1.9v10.2" stroke="#ffffff" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <ellipse cx="7.4" cy="18.6" rx="2.7" ry="2.1" fill="#ffffff" transform="rotate(-18 7.4 18.6)" />
        <ellipse cx="16.1" cy="15.9" rx="2.7" ry="2.1" fill="#ffffff" transform="rotate(-18 16.1 15.9)" />
      </>
    ),
  },
  {
    id: "icloud", label: "iCloud+", bg: "linear-gradient(160deg,#5ac8fa,#0a84ff)", color: "#0a84ff",
    aliases: ["icloud", "icloud plus"],
    glyph: <path d="M7.2 18.5a4.3 4.3 0 0 1-.6-8.5 6 6 0 0 1 11.5 1.4 3.9 3.9 0 0 1-1 7.1z" fill="#ffffff" />,
  },
  {
    // El «1» de Google One, como cinta plegada en los colores de Google.
    id: "googleone", label: "Google One", bg: "#ffffff", color: "#4285f4",
    aliases: ["google one", "google"],
    glyph: (
      <>
        <path d="M13.4 3.6L6.8 8.4l2.6 3.2 4-2.9z" fill="#fbbc04" />
        <path d="M13.4 3.6v16.8h-4V8.7z" fill="#4285f4" />
        <path d="M9.4 20.4h4l2.2-3.4H9.4z" fill="#ea4335" transform="translate(0 0)" />
        <path d="M13.4 17h2.2l-2.2 3.4z" fill="#34a853" />
      </>
    ),
  },
  {
    // El símbolo de PlayStation es muy enrevesado a este tamaño:
    // mejor «PS+» limpio en blanco sobre su azul que un dibujo falso.
    id: "playstation", label: "PlayStation Plus", bg: "linear-gradient(150deg,#0070d1,#003791)", color: "#0070d1",
    aliases: ["playstation", "playstation plus", "ps plus", "psn"],
    glyph: word("PS+", "#ffffff", 10.5, 16, 900, "-0.02em", "italic"),
  },
  {
    // La esfera de Xbox: círculo blanco con la X curva en verde.
    id: "xbox", label: "Xbox Game Pass", bg: "#107c10", color: "#107c10",
    aliases: ["xbox"],
    glyph: (
      <>
        <circle cx="12" cy="12" r="9.2" fill="#ffffff" />
        <path d="M5.2 5.6c2.8 1.5 5 3.4 6.8 6 1.8-2.6 4-4.5 6.8-6M5.2 18.4c2.8-1.5 5-3.4 6.8-6 1.8 2.6 4 4.5 6.8 6"
          stroke="#107c10" strokeWidth="2.1" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  {
    id: "nintendo", label: "Nintendo Switch Online", bg: "#e60012", color: "#e60012",
    aliases: ["nintendo", "switch online", "nintendo switch online"],
    glyph: (
      <>
        <rect x="4.2" y="4" width="6.4" height="16" rx="3.2" fill="none" stroke="#ffffff" strokeWidth="1.8" />
        <circle cx="7.4" cy="9" r="1.7" fill="#ffffff" />
        <path d="M13.4 4h3.2a3.2 3.2 0 0 1 3.2 3.2v9.6a3.2 3.2 0 0 1-3.2 3.2h-3.2z" fill="#ffffff" />
        <circle cx="16.6" cy="15" r="1.7" fill="#e60012" />
      </>
    ),
  },
  {
    // El nudo de OpenAI, simplificado: seis lóbulos entrelazados.
    id: "chatgpt", label: "ChatGPT", bg: "#0d0d0d", color: "#10a37f",
    aliases: ["chatgpt", "openai", "chat gpt"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="1.7">
        {[0, 60, 120, 180, 240, 300].map((angle) => (
          <ellipse key={angle} cx="12" cy="7.6" rx="3.1" ry="4.4"
            transform={`rotate(${angle} 12 12)`} />
        ))}
      </g>
    ),
  },
  {
    // El destello de Claude: rayos naranjas de largos desiguales
    // sobre su fondo crema.
    id: "claude", label: "Claude", bg: "#f0eee6", color: "#d97757",
    aliases: ["claude", "anthropic"],
    glyph: (
      <g stroke="#d97757" strokeWidth="2.2" strokeLinecap="round">
        {([
          [0, 8.6], [30, 7.4], [60, 8.4], [90, 7.6], [120, 8.6], [150, 7.4],
          [180, 8.4], [210, 7.6], [240, 8.6], [270, 7.4], [300, 8.4], [330, 7.6],
        ] as const).map(([angle, length]) => (
          <line key={angle} x1="12" y1="12" x2="12" y2={12 - length}
            transform={`rotate(${angle} 12 12)`} />
        ))}
      </g>
    ),
  },
  {
    // La N de Notion dentro de su marco de página con la esquina doblada.
    id: "notion", label: "Notion", bg: "#ffffff", color: "#14141c",
    aliases: ["notion"],
    glyph: (
      <>
        <path d="M6 3.4h9.4L19 7v13.6H6z" fill="#ffffff" stroke="#14141c" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M15.4 3.4V7H19" fill="none" stroke="#14141c" strokeWidth="1.7" strokeLinejoin="round" />
        <text x="12.2" y="17.6" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#14141c">N</text>
      </>
    ),
  },
  {
    id: "microsoft365", label: "Microsoft 365", bg: "#ffffff", color: "#d83b01",
    aliases: ["microsoft 365", "office 365", "microsoft", "office"],
    glyph: (
      <>
        <rect x="4" y="4" width="7.4" height="7.4" fill="#f25022" />
        <rect x="12.6" y="4" width="7.4" height="7.4" fill="#7fba00" />
        <rect x="4" y="12.6" width="7.4" height="7.4" fill="#00a4ef" />
        <rect x="12.6" y="12.6" width="7.4" height="7.4" fill="#ffb900" />
      </>
    ),
  },
  {
    id: "canva", label: "Canva", bg: "linear-gradient(140deg,#00c4cc,#7d2ae8)", color: "#7d2ae8",
    aliases: ["canva"],
    glyph: word("Canva", "#ffffff", 7.8, 16.4, 700, "0em", undefined, SCRIPT, 19),
  },
  {
    id: "duolingo", label: "Duolingo", bg: "#58cc02", color: "#58cc02",
    aliases: ["duolingo"],
    glyph: (
      <>
        <circle cx="8.2" cy="10" r="3.4" fill="#ffffff" />
        <circle cx="15.8" cy="10" r="3.4" fill="#ffffff" />
        <circle cx="8.2" cy="10.4" r="1.6" fill="#14141c" />
        <circle cx="15.8" cy="10.4" r="1.6" fill="#14141c" />
        <path d="M9.8 15.2h4.4l-2.2 3z" fill="#ffc800" />
      </>
    ),
  },
  {
    id: "strava", label: "Strava", bg: "#fc4c02", color: "#fc4c02",
    aliases: ["strava"],
    glyph: (
      <>
        <path d="M13.8 3.5l6.7 12h-4.4l-2.3-4.6-2.3 4.6H7.1z" fill="#ffffff" />
        <path d="M9.2 12.8l3.3 5.9-1.7 3-5.1-8.9z" fill="#ffffff" opacity="0.75" />
      </>
    ),
  },
  {
    id: "twitch", label: "Twitch", bg: "#9146ff", color: "#9146ff",
    aliases: ["twitch"],
    glyph: (
      <>
        <path d="M4.8 3.5h14.7v10.8l-4.4 4.4h-4.2l-3 3v-3H4.8z" fill="#ffffff" />
        <path d="M10.2 7.6v4.2M15 7.6v4.2" stroke="#9146ff" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  {
    id: "discord", label: "Discord", bg: "#5865f2", color: "#5865f2",
    aliases: ["discord", "discord nitro", "nitro"],
    glyph: (
      <>
        <path d="M5.5 6.2A15 15 0 0 1 12 5a15 15 0 0 1 6.5 1.2c1.4 2.1 2 4.6 1.9 7.3-.1 2.4-.7 4-1.6 5.3-1-.5-1.9-1.1-2.6-1.9l.7-.9c-1.4.7-3 1-4.9 1s-3.5-.3-4.9-1l.7.9c-.7.8-1.6 1.4-2.6 1.9C4.3 17.5 3.7 15.9 3.6 13.5c-.1-2.7.5-5.2 1.9-7.3z" fill="#ffffff" />
        <circle cx="8.8" cy="12.6" r="1.5" fill="#5865f2" />
        <circle cx="15.2" cy="12.6" r="1.5" fill="#5865f2" />
      </>
    ),
  },
  {
    id: "paypal", label: "PayPal", bg: "#ffffff", color: "#003087",
    aliases: ["paypal"],
    glyph: (
      <>
        {word("P", "#003087", 15, 17.4, 900, "0", "italic")}
        <text x="14.6" y="17.4" textAnchor="middle" fontSize="15" fontWeight="900" fontStyle="italic" fill="#0079c1" opacity="0.75">P</text>
      </>
    ),
  },
  {
    id: "adobe", label: "Adobe", bg: "#ed1c24", color: "#ed1c24",
    aliases: ["adobe", "creative cloud", "photoshop", "lightroom"],
    glyph: (
      <>
        <path d="M12 3.8L20.2 20.2h-4.4L12 12.2l-3.8 8H3.8z" fill="#ffffff" />
        <rect x="9.7" y="16.2" width="4.6" height="1.9" fill="#ffffff" />
      </>
    ),
  },
  {
    id: "dropbox", label: "Dropbox", bg: "#0061ff", color: "#0061ff",
    aliases: ["dropbox"],
    glyph: (
      <g fill="#ffffff">
        <path d="M7 4.5l5 3-5 3-5-3z" transform="translate(0.6 0)" />
        <path d="M17 4.5l5 3-5 3-5-3z" transform="translate(-0.6 0)" />
        <path d="M2.6 11.5l5 3 4.4-2.6 4.4 2.6 5-3-4.4 2.6-5-3-5 3z" />
        <path d="M7.6 16.8l4.4 2.6 4.4-2.6v2.7L12 22l-4.4-2.5z" transform="translate(0 -1.4)" />
      </g>
    ),
  },
  {
    id: "vodafone", label: "Vodafone", bg: "#e60000", color: "#e60000",
    aliases: ["vodafone"],
    glyph: (
      <>
        <circle cx="12" cy="12" r="9.3" fill="none" stroke="#ffffff" strokeWidth="1.8" />
        <path d="M15.8 5.6c1.6 1.4 2.4 3.4 2 5.5-.5 2.7-2.8 4.6-5.6 4.6-1 0-2-.3-2.8-.8 2.5.2 4.6-1.3 5.3-3.6.5-1.8-.1-3.7-1.4-5 1 .1 1.9.5 2.5 1.3z" fill="#ffffff" transform="translate(-0.6 0.4)" />
      </>
    ),
  },
  {
    id: "orange", label: "Orange", bg: "#ff7900", color: "#ff7900",
    aliases: ["orange"],
    glyph: word("orange", "#ffffff", 6.4, 14.8, 800, "-0.02em"),
  },
  {
    id: "appleone", label: "Apple One", bg: "#000000", color: "#14141c",
    aliases: ["apple one"],
    glyph: (
      <>
        {appleGlyph("#ffffff", "translate(2.4 -1.4) scale(0.62)")}
        {word("one", "#ffffff", 7.6, 20.6, 700)}
      </>
    ),
  },
  {
    id: "amazonmusic", label: "Amazon Music", bg: "linear-gradient(150deg,#25d1da,#00a8e1)", color: "#00a8e1",
    aliases: ["amazon music"],
    glyph: (
      <>
        {word("music", "#ffffff", 7.4, 13.4, 800, "-0.04em", undefined, undefined, 20)}
        {smile("#ffffff", 15.8)}
      </>
    ),
  },
  {
    // Los cuatro rombos de Tidal.
    id: "tidal", label: "Tidal", bg: "#000000", color: "#14141c",
    aliases: ["tidal"],
    glyph: (
      <g fill="#ffffff">
        <path d="M12 3.4l3.2 3.2-3.2 3.2-3.2-3.2z" />
        <path d="M5.6 9.8l3.2 3.2-3.2 3.2-3.2-3.2z" />
        <path d="M18.4 9.8l3.2 3.2-3.2 3.2-3.2-3.2z" />
        <path d="M12 16.2l3.2 3.2-3.2 3.2-3.2-3.2z" transform="translate(0 -2)" />
      </g>
    ),
  },
  {
    // El ecualizador de colores de Deezer sobre negro.
    id: "deezer", label: "Deezer", bg: "#121216", color: "#a238ff",
    aliases: ["deezer"],
    glyph: (
      <g>
        <rect x="3.4" y="13" width="2.6" height="6.4" rx="0.8" fill="#a238ff" />
        <rect x="7" y="9.6" width="2.6" height="9.8" rx="0.8" fill="#ef5466" />
        <rect x="10.6" y="5.4" width="2.6" height="14" rx="0.8" fill="#f8b133" />
        <rect x="14.2" y="8.2" width="2.6" height="11.2" rx="0.8" fill="#2ecc71" />
        <rect x="17.8" y="11.6" width="2.6" height="7.8" rx="0.8" fill="#1e9bd8" />
      </g>
    ),
  },
  {
    // Las ondas de sonido de Audible sobre su naranja.
    id: "audible", label: "Audible", bg: "#f8991c", color: "#f8991c",
    aliases: ["audible"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round">
        <path d="M5.4 9.2a4.6 4.6 0 0 1 0 5.6" />
        <path d="M9 6.6a8.2 8.2 0 0 1 0 10.8" />
        <path d="M12.6 4a11.8 11.8 0 0 1 0 16" />
        <path d="M16.2 6.6a8.2 8.2 0 0 1 0 10.8" />
        <path d="M19.8 9.2a4.6 4.6 0 0 1 0 5.6" />
      </g>
    ),
  },
  {
    id: "kindle", label: "Kindle Unlimited", bg: "#232f3e", color: "#ff9900",
    aliases: ["kindle unlimited", "kindle"],
    glyph: (
      <>
        {word("kindle", "#ffffff", 7, 13.2, 700, "-0.04em", undefined, undefined, 20)}
        {smile("#ff9900", 15.6)}
      </>
    ),
  },
  {
    // El remolino-ojo de Crunchyroll.
    id: "crunchyroll", label: "Crunchyroll", bg: "#f47521", color: "#f47521",
    aliases: ["crunchyroll"],
    glyph: (
      <>
        <path d="M19.6 8.6A8.6 8.6 0 1 0 20.4 14" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3" fill="#ffffff" />
      </>
    ),
  },
  {
    // El avión de papel de Telegram.
    id: "telegram", label: "Telegram Premium", bg: "linear-gradient(160deg,#37aee2,#1e96c8)", color: "#229ed9",
    aliases: ["telegram"],
    glyph: <path d="M21 4.4L3.6 11l5.2 2 2 5.6 3-4.2 4.4 3.2zM8.8 13l8.6-5.6-7 6.8-.4 3.4z" fill="#ffffff" fillRule="evenodd" />,
  },
  {
    // El bocadillo con teléfono de WhatsApp, simplificado al bocadillo.
    id: "whatsapp", label: "WhatsApp", bg: "#25d366", color: "#25d366",
    aliases: ["whatsapp"],
    glyph: (
      <>
        <path d="M12 3.6a8.4 8.4 0 0 0-7.2 12.8L3.6 20.6l4.3-1.1A8.4 8.4 0 1 0 12 3.6z"
          fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" />
        <path d="M8.8 8.2c.3-.7 1.3-.8 1.7-.1l.7 1.2c.2.4.1.9-.2 1.2l-.5.5a6.4 6.4 0 0 0 2.5 2.5l.5-.5c.3-.3.8-.4 1.2-.2l1.2.7c.7.4.6 1.4-.1 1.7-2.9 1.2-8.2-4.1-7-7z" fill="#ffffff" />
      </>
    ),
  },
  {
    // La cámara de Instagram sobre su degradado.
    id: "instagram", label: "Instagram / Meta Verified", bg: "linear-gradient(140deg,#f9ce34,#ee2a7b 55%,#6228d7)", color: "#ee2a7b",
    aliases: ["instagram", "meta verified", "meta"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="1.9">
        <rect x="4" y="4" width="16" height="16" rx="4.6" />
        <circle cx="12" cy="12" r="3.8" />
        <circle cx="17" cy="7" r="1.15" fill="#ffffff" stroke="none" />
      </g>
    ),
  },
  {
    id: "xpremium", label: "X Premium", bg: "#000000", color: "#14141c",
    aliases: ["x premium", "twitter"],
    glyph: (
      <path d="M5 4.4l5.2 6.8L5.4 19.6h2.6l3.6-6.2 3.4 6.2H19l-5.4-7.1 4.6-8.1h-2.6l-3.3 5.8-3.2-5.8z" fill="#ffffff" />
    ),
  },
  brand("linkedin", "LinkedIn Premium", "#0a66c2", "#0a66c2", ["linkedin"], "in", "#ffffff"),
  brand("wellhub", "Wellhub / Gympass", "#ff5a3c", "#ff5a3c", ["wellhub", "gympass"], "W", "#ffffff"),
  {
    // Basic-Fit: su nombre en dos líneas, blanco sobre naranja.
    id: "basicfit", label: "Basic-Fit", bg: "#fe7000", color: "#fe7000",
    aliases: ["basic fit", "basic-fit"],
    glyph: (
      <>
        {word("BASIC", "#ffffff", 7.2, 11.4, 900, "0.02em", "italic", undefined, 20)}
        {word("FIT", "#ffffff", 7.2, 18.6, 900, "0.3em", "italic")}
      </>
    ),
  },
  brand("mcfit", "McFIT", "#ffd800", "#e6b800", ["mcfit"], "McFIT", "#14141c"),
  {
    // La M de Movistar en degradado, sin el + de la tele.
    id: "movistar-tel", label: "Movistar", bg: "linear-gradient(150deg,#0a2a6b,#04122e)", color: "#019df4",
    aliases: ["movistar"],
    glyph: (
      <>
        <defs>
          <linearGradient id="movistar-m-tel" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#019df4" />
            <stop offset="0.55" stopColor="#00c389" />
            <stop offset="1" stopColor="#8be04e" />
          </linearGradient>
        </defs>
        <path d="M3.2 18.6V6.4l4.6 6.8 3.4-5 3.4 5 4.6-6.8v12.2h-3.4v-6.2l-4.6 5.9-4.6-5.9v6.2z"
          fill="url(#movistar-m-tel)" transform="translate(0.8 0.4)" />
      </>
    ),
  },
  brand("yoigo", "Yoigo", "#6c1d5f", "#6c1d5f", ["yoigo"], "yoigo", "#ffffff"),
  brand("pepephone", "Pepephone", "#e20074", "#e20074", ["pepephone"], "pepe", "#ffffff"),
  brand("digi", "Digi", "#004b93", "#004b93", ["digi"], "digi", "#ffffff"),
  {
    id: "endesa", label: "Endesa", bg: "#ffffff", color: "#0079c8",
    aliases: ["endesa"],
    glyph: (
      <>
        <path d="M5 7.6a8.6 8.6 0 0 1 13.4-1.4" stroke="#00a651" strokeWidth="2" fill="none" strokeLinecap="round" />
        {word("endesa", "#0079c8", 6.6, 16.8, 800, "-0.04em", undefined, undefined, 20)}
      </>
    ),
  },
  {
    id: "iberdrola", label: "Iberdrola", bg: "#ffffff", color: "#00a651",
    aliases: ["iberdrola"],
    glyph: (
      <>
        <path d="M12 3.4c2.6 2.2 3.8 4.4 3.4 6.6-.4 2-2 3.2-3.4 3.2s-3-1.2-3.4-3.2C8.2 7.8 9.4 5.6 12 3.4z" fill="#00a651" />
        {word("iberdrola", "#007a3d", 5.2, 19.4, 800, "-0.04em", undefined, undefined, 20.5)}
      </>
    ),
  },
  {
    id: "naturgy", label: "Naturgy", bg: "#ffffff", color: "#ff7900",
    aliases: ["naturgy"],
    glyph: (
      <>
        <circle cx="17.8" cy="6.4" r="2.2" fill="#ff7900" />
        {word("naturgy", "#003da5", 6.4, 16.8, 800, "-0.04em", undefined, undefined, 20)}
      </>
    ),
  },
  brand("securitas", "Securitas Direct", "#e4002b", "#e4002b", ["securitas direct", "securitas"], "SD", "#ffffff"),
  brand("prosegur", "Movistar Prosegur", "#ffd200", "#e6b800", ["movistar prosegur", "prosegur"], "P", "#14141c"),
  {
    id: "amazon", label: "Amazon", bg: "#232f3e", color: "#ff9900",
    aliases: ["amazon"],
    glyph: (
      <>
        {word("a", "#ffffff", 14, 15.4, 800)}
        {smile("#ff9900", 17.4)}
      </>
    ),
  },
  brand("aliexpress", "AliExpress", "#e62e04", "#e62e04", ["aliexpress"], "Ali", "#ffffff"),
  brand("shein", "Shein", "#000000", "#14141c", ["shein"], "SHEIN", "#ffffff"),
  brand("glovo", "Glovo Prime", "#ffc244", "#e6a800", ["glovo"], "glovo", "#00a082"),
  brand("uberone", "Uber One", "#000000", "#14141c", ["uber one", "uber"], "Uber", "#ffffff"),
  brand("justeat", "Just Eat", "#f36d00", "#f36d00", ["just eat"], "just eat", "#ffffff"),
  brand("booking", "Booking Genius", "#003580", "#003580", ["booking genius", "booking"], "B.", "#ffffff"),
  {
    // El símbolo Bélo de Airbnb, simplificado a su lazo.
    id: "airbnb", label: "Airbnb", bg: "#ff5a5f", color: "#ff5a5f",
    aliases: ["airbnb"],
    glyph: (
      <path d="M12 4.2c1.9 2.8 4.4 7 4.4 10.2a4.4 4.4 0 0 1-8.8 0C7.6 11.2 10.1 7 12 4.2zM12 13.4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"
        fill="none" stroke="#ffffff" strokeWidth="1.9" strokeLinejoin="round" />
    ),
  },
  {
    // La R de Revolut en blanco sobre negro, como su icono.
    id: "revolut", label: "Revolut", bg: "#000000", color: "#14141c",
    aliases: ["revolut"],
    glyph: word("R", "#ffffff", 16.5, 18, 900, "0em", "italic"),
  },
  {
    id: "n26", label: "N26", bg: "#ffffff", color: "#36a18b",
    aliases: ["n26"],
    glyph: (
      <>
        {word("N26", "#14141c", 9.6, 15.2, 900)}
        <circle cx="19.4" cy="17.6" r="1.7" fill="#36a18b" />
      </>
    ),
  },
  brand("ing", "ING", "#ff6200", "#ff6200", ["ing"], "ING", "#ffffff"),
  brand("bbva", "BBVA", "#004481", "#004481", ["bbva"], "BBVA", "#ffffff"),
  brand("santander", "Santander", "#ec0000", "#ec0000", ["santander"], "S", "#ffffff"),
  {
    id: "caixabank", label: "CaixaBank", bg: "#007eae", color: "#007eae",
    aliases: ["caixabank", "la caixa"],
    glyph: (
      <>
        <path d="M12 3.2l1.7 3.6 3.9.5-2.9 2.7.8 3.9L12 12l-3.5 1.9.8-3.9-2.9-2.7 3.9-.5z" fill="#ffffff" />
        {word("CaixaBank", "#ffffff", 5.4, 19.6, 800, "-0.04em", undefined, undefined, 20.5)}
      </>
    ),
  },
  brand("bizum", "Bizum", "#00b9b0", "#00b9b0", ["bizum"], "bizum", "#ffffff"),
  {
    // El pistón de Steam: círculo grande con brazo al círculo pequeño.
    id: "steam", label: "Steam", bg: "linear-gradient(150deg,#2a475e,#171a21)", color: "#66c0f4",
    aliases: ["steam"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="2">
        <circle cx="9" cy="15" r="5.4" />
        <circle cx="9" cy="15" r="1.9" fill="#ffffff" stroke="none" />
        <path d="M12.6 11.4l4.6-4.6" strokeLinecap="round" />
        <circle cx="18.6" cy="5.4" r="2.7" />
      </g>
    ),
  },
  brand("epic", "Epic Games", "#2a2a2a", "#14141c", ["epic games", "epic"], "EPIC", "#ffffff"),
  brand("eaplay", "EA Play", "#ff4747", "#ff4747", ["ea play", "electronic arts"], "EA", "#ffffff"),
  {
    // La espiral de Ubisoft.
    id: "ubisoft", label: "Ubisoft+", bg: "#000000", color: "#14141c",
    aliases: ["ubisoft"],
    glyph: (
      <path d="M12 12a1.8 1.8 0 0 1 1.8 1.8A3.6 3.6 0 0 1 10.2 17.4 5.4 5.4 0 0 1 4.8 12 7.2 7.2 0 0 1 12 4.8a9 9 0 0 1 9 9"
        fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
    ),
  },
  brand("gamepass", "Game Pass", "#107c10", "#107c10", ["game pass", "xbox game pass"], "GP", "#ffffff"),
  brand("fortnite", "Fortnite Crew", "linear-gradient(140deg,#8a2be2,#00c2ff)", "#8a2be2", ["fortnite crew", "fortnite"], "F", "#ffffff"),
  {
    // El cuadrado inclinado con agujero de Roblox.
    id: "roblox", label: "Roblox Premium", bg: "#232527", color: "#e2231a",
    aliases: ["roblox"],
    glyph: (
      <g transform="rotate(14 12 12)">
        <rect x="5" y="5" width="14" height="14" rx="1.6" fill="#c8c8c8" />
        <rect x="9.6" y="9.6" width="4.8" height="4.8" rx="0.8" fill="#232527" />
      </g>
    ),
  },
  {
    // Un bloque de hierba de Minecraft.
    id: "minecraft", label: "Minecraft Realms", bg: "#7a5230", color: "#5b8731",
    aliases: ["minecraft realms", "minecraft"],
    glyph: (
      <>
        <rect x="3.4" y="3.4" width="17.2" height="6.4" fill="#5b8731" />
        <rect x="3.4" y="8.2" width="3.4" height="3" fill="#5b8731" />
        <rect x="10.2" y="8.2" width="3.4" height="4.4" fill="#5b8731" />
        <rect x="17.2" y="8.2" width="3.4" height="2.6" fill="#5b8731" />
        <rect x="6.4" y="14" width="3.2" height="3.2" fill="#5f3f24" />
        <rect x="14.6" y="16.4" width="3.2" height="3.2" fill="#5f3f24" />
      </>
    ),
  },
  {
    // El velero de Midjourney, en trazos.
    id: "midjourney", label: "Midjourney", bg: "#ffffff", color: "#14141c",
    aliases: ["midjourney"],
    glyph: (
      <g fill="none" stroke="#14141c" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path d="M12 3.6v13" />
        <path d="M12 4.6c2.8 2.4 4.4 5.4 4.8 9.4H12z" fill="#14141c" />
        <path d="M11 7.4C9 9 7.8 11.2 7.4 14h3.6z" />
        <path d="M4.6 18.2c2.4 1.6 4.9 2.4 7.4 2.4s5-.8 7.4-2.4l-1.6 2.6H6.2z" fill="#14141c" />
      </g>
    ),
  },
  {
    // La estrella de cuatro puntas de Gemini, en su degradado,
    // sobre fondo oscuro como su icono.
    id: "gemini", label: "Gemini", bg: "#131314", color: "#4285f4",
    aliases: ["gemini", "google gemini"],
    glyph: (
      <>
        <defs>
          <linearGradient id="gemini-spark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4285f4" />
            <stop offset="0.55" stopColor="#9b72cb" />
            <stop offset="1" stopColor="#d96570" />
          </linearGradient>
        </defs>
        <path d="M12 2.6c.9 5.6 3.8 8.5 9.4 9.4-5.6.9-8.5 3.8-9.4 9.4-.9-5.6-3.8-8.5-9.4-9.4C8.2 11.1 11.1 8.2 12 2.6z"
          fill="url(#gemini-spark)" />
      </>
    ),
  },
  {
    // La P-libro geométrica de Perplexity, simplificada.
    id: "perplexity", label: "Perplexity", bg: "#20808d", color: "#20808d",
    aliases: ["perplexity"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="1.9" strokeLinejoin="round">
        <path d="M12 4.4v15.2M12 4.4L5.4 8v8L12 12.4l6.6 3.6V8zM12 12.4v7.2" />
      </g>
    ),
  },
  {
    // El remolino de colores de Copilot sobre blanco.
    id: "copilot", label: "Copilot", bg: "#ffffff", color: "#00a4ef",
    aliases: ["copilot", "microsoft copilot"],
    glyph: (
      <g fill="none" strokeWidth="2.6" strokeLinecap="round">
        <path d="M12 4.6a7.4 7.4 0 0 1 6.4 3.6" stroke="#f25022" />
        <path d="M19.2 10.4a7.4 7.4 0 0 1-2.4 6.6" stroke="#ffb900" />
        <path d="M15.4 18.4a7.4 7.4 0 0 1-7.2.6" stroke="#7fba00" />
        <path d="M6.4 17.6a7.4 7.4 0 0 1-1.6-7" stroke="#00a4ef" />
        <path d="M6.2 8.6A7.4 7.4 0 0 1 12 4.6" stroke="#a259ff" />
      </g>
    ),
  },
  {
    // El cubo de Cursor.
    id: "cursor", label: "Cursor", bg: "#000000", color: "#14141c",
    aliases: ["cursor"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M12 3.6l7.4 4.2v8.4L12 20.4l-7.4-4.2V7.8z" />
        <path d="M12 12l7.4-4.2M12 12L4.6 7.8M12 12v8.4" />
      </g>
    ),
  },
  brand("github", "GitHub", "#181717", "#181717", ["github"], "GH", "#ffffff"),
  {
    // La F de Figma hecha con sus cinco formas de colores.
    id: "figma", label: "Figma", bg: "#1e1e1e", color: "#a259ff",
    aliases: ["figma"],
    glyph: (
      <>
        <path d="M8.4 3.8h3.6v5.4H8.4a2.7 2.7 0 0 1 0-5.4z" fill="#f24e1e" />
        <path d="M12 3.8h2.4a2.7 2.7 0 0 1 0 5.4H12z" fill="#ff7262" />
        <path d="M8.4 9.2H12v5.4H8.4a2.7 2.7 0 0 1 0-5.4z" fill="#a259ff" />
        <circle cx="14.7" cy="11.9" r="2.7" fill="#1abcfe" />
        <path d="M8.4 14.6H12v2.8a2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1 1.8-2.8z" fill="#0acf83" transform="translate(1.8 0)" />
      </>
    ),
  },
  brand("wallapop", "Wallapop", "#13c1ac", "#13c1ac", ["wallapop"], "W", "#ffffff"),
  brand("vinted", "Vinted", "#09b1ba", "#09b1ba", ["vinted"], "V", "#ffffff"),
  brand("idealista", "Idealista", "#e8e600", "#c9c400", ["idealista"], "idealista", "#14141c"),
  brand("fotocasa", "Fotocasa", "#ff6b35", "#ff6b35", ["fotocasa"], "fotocasa", "#ffffff"),
  play("mitele", "Mitele", "#e4007c", "#e4007c", ["mitele", "mediaset"], "#ffffff"),
  play("rtveplay", "RTVE Play", "#ffffff", "#e30613", ["rtve play", "rtve"], "#e30613"),
  note("podimo", "Podimo", "#6c3ce9", "#6c3ce9", ["podimo"], "#ffffff"),
  brand("storytel", "Storytel", "#ff5c39", "#ff5c39", ["storytel"], "storytel", "#ffffff"),
  brand("nextory", "Nextory", "#3d2c8d", "#3d2c8d", ["nextory"], "nextory", "#ffffff"),
  {
    // La cara naranja de Headspace sobre su amarillo.
    id: "headspace", label: "Headspace", bg: "#ffce00", color: "#f47d31",
    aliases: ["headspace"],
    glyph: (
      <>
        <circle cx="12" cy="12" r="8.2" fill="#f47d31" />
        <circle cx="9.2" cy="10.6" r="1.15" fill="#ffffff" />
        <circle cx="14.8" cy="10.6" r="1.15" fill="#ffffff" />
        <path d="M8.8 14.4a4.4 4.4 0 0 0 6.4 0" fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  brand("calm", "Calm", "linear-gradient(160deg,#4a6fa5,#7fb3d5)", "#4a6fa5", ["calm"], "calm", "#ffffff"),
  brand("myfitnesspal", "MyFitnessPal", "#0066ee", "#0066ee", ["myfitnesspal"], "MFP", "#ffffff"),
  brand("yazio", "Yazio", "#ff7a59", "#ff7a59", ["yazio"], "yazio", "#ffffff"),
  brand("flo", "Flo", "#ff8fa3", "#ff8fa3", ["flo"], "flo", "#ffffff"),
  brand("clue", "Clue", "#e94f37", "#e94f37", ["clue"], "clue", "#ffffff"),
  brand("hbo", "HBO", "#000000", "#14141c", ["hbo"], "HBO", "#ffffff"),
  // Genéricos para gastos de casa sin marca concreta.
  {
    id: "gimnasio", label: "Gimnasio", bg: "linear-gradient(140deg,#bf5af2,#7d2ae8)", color: "#bf5af2",
    aliases: ["gimnasio", "gym", "fitness"],
    glyph: (
      <g fill="#ffffff">
        <rect x="2.4" y="9" width="3" height="6" rx="1" />
        <rect x="5.8" y="7" width="2.8" height="10" rx="1" />
        <rect x="8.6" y="10.8" width="6.8" height="2.4" rx="1.2" />
        <rect x="15.4" y="7" width="2.8" height="10" rx="1" />
        <rect x="18.6" y="9" width="3" height="6" rx="1" />
      </g>
    ),
  },
  {
    id: "internet", label: "Internet", bg: "linear-gradient(140deg,#0a84ff,#5e5ce6)", color: "#0a84ff",
    aliases: ["internet", "fibra", "wifi"],
    glyph: (
      <g fill="none" stroke="#ffffff" strokeWidth="2.1" strokeLinecap="round">
        <path d="M3.6 9.4a12.6 12.6 0 0 1 16.8 0" />
        <path d="M6.4 13a8.4 8.4 0 0 1 11.2 0" />
        <circle cx="12" cy="17.6" r="1.7" fill="#ffffff" stroke="none" />
      </g>
    ),
  },
  {
    id: "movil", label: "Móvil", bg: "linear-gradient(140deg,#64d2ff,#0a84ff)", color: "#64d2ff",
    aliases: ["movil", "telefono", "linea movil"],
    glyph: (
      <>
        <rect x="7" y="3" width="10" height="18" rx="2.4" fill="none" stroke="#ffffff" strokeWidth="1.9" />
        <path d="M10.4 18.2h3.2" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
      </>
    ),
  },
  {
    id: "luz", label: "Luz", bg: "linear-gradient(140deg,#ffd60a,#ff9f0a)", color: "#ff9f0a",
    aliases: ["luz", "electricidad"],
    glyph: <path d="M13.2 2.6L5.4 13.4h4.7l-1.6 8 8.1-11h-4.9z" fill="#ffffff" />,
  },
  {
    id: "agua", label: "Agua", bg: "linear-gradient(140deg,#64d2ff,#0284c7)", color: "#0284c7",
    aliases: ["agua"],
    glyph: <path d="M12 3c3.2 4.2 6 7.9 6 11.2A6 6 0 0 1 6 14.2C6 10.9 8.8 7.2 12 3z" fill="#ffffff" />,
  },
  {
    id: "seguro", label: "Seguro", bg: "linear-gradient(140deg,#ffd60a,#d97706)", color: "#d97706",
    aliases: ["seguro", "seguros"],
    glyph: (
      <>
        <path d="M12 3l7 2.6v5.6c0 4.6-3 7.9-7 9.8-4-1.9-7-5.2-7-9.8V5.6z" fill="#ffffff" />
        <path d="M8.8 12.2l2.2 2.2 4.2-4.4" stroke="#d97706" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
];

export const logoById = (id: string | null | undefined): LogoDef | null =>
  LOGOS.find((logo) => logo.id === id) ?? null;

const normalizeName = (name: string): string[] =>
  name.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().split(/\s+/).filter(Boolean);

/**
 * Logo automático por nombre: «Netflix Premium» o «Spotify familiar»
 * encuentran su marca; el alias más largo manda («Apple Music» antes
 * que «Apple TV»). Sin coincidencia devuelve null y se usan iniciales.
 */
export function matchLogo(name: string): LogoDef | null {
  const tokens = normalizeName(name);
  if (tokens.length === 0) return null;
  let best: { logo: LogoDef; length: number } | null = null;
  for (const logo of LOGOS) {
    for (const alias of logo.aliases) {
      const aliasTokens = normalizeName(alias);
      if (aliasTokens.length === 0 || aliasTokens.length > tokens.length) continue;
      for (let i = 0; i + aliasTokens.length <= tokens.length; i++) {
        if (aliasTokens.every((t, j) => tokens[i + j] === t)) {
          const length = alias.length;
          if (!best || length > best.length) best = { logo, length };
          break;
        }
      }
    }
  }
  return best?.logo ?? null;
}

/** Resuelve el logo que toca enseñar según la elección guardada. */
export function resolveLogo(name: string, logoKey: string | null | undefined): LogoDef | null {
  if (logoKey === "none" || logoKey === "custom") return null;
  if (logoKey) return logoById(logoKey) ?? matchLogo(name);
  return matchLogo(name);
}
