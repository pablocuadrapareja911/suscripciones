// Idiomas de SubCalendar: español, inglés y noruego (bokmål).
//
// La clave de cada texto es el texto en español tal cual se escribe
// en el código: t("Guardar") y t("Se cobra {0}", fecha). El
// diccionario (i18n-dict.ts) da la versión en inglés y en noruego;
// si falta una entrada se enseña el español, nunca un hueco, y la
// prueba i18n.test.ts vigila que no falte ninguna de las que usa el
// código.
//
// La elección se guarda en el dispositivo (localStorage) y viaja al
// servidor en cada acción (args.lang, ver api.ts) para que los
// correos y el calendario ICS salgan en el mismo idioma. Sin
// elección guardada se mira el idioma del móvil/navegador; si no es
// inglés ni noruego, español como hasta ahora. Cambiar de idioma no
// toca datos ni cuentas: las categorías guardadas siguen en español
// en la base y solo se traducen al enseñarlas (categoryLabel).
import { EN, NO } from "./i18n-dict";

export type Lang = "es" | "en" | "no";

export const LANGS: Array<{ code: Lang; label: string }> = [
  { code: "es", label: "Español" },
  { code: "en", label: "English" },
  { code: "no", label: "Norsk" },
];

export const LANG_STORAGE_KEY = "subcalendar-lang";

const LOCALES: Record<Lang, string> = {
  es: "es-ES",
  en: "en-GB",
  no: "nb-NO",
};

export const isLang = (v: unknown): v is Lang =>
  v === "es" || v === "en" || v === "no";

const storedLang = (): Lang | null => {
  try {
    const v = window.localStorage.getItem(LANG_STORAGE_KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
};

/** ¿Hay una elección guardada en este dispositivo? */
export const hasStoredLang = (): boolean => storedLang() !== null;

const detectedLang = (): Lang => {
  try {
    const nav = (window.navigator.language ?? "").toLowerCase();
    if (nav.startsWith("en")) return "en";
    if (nav.startsWith("nb") || nav.startsWith("nn") || nav.startsWith("no")) return "no";
  } catch { /* sin navegador (pruebas): español */ }
  return "es";
};

let current: Lang = storedLang() ?? detectedLang();
const listeners = new Set<() => void>();

export const getLang = (): Lang => current;
export const getLocale = (): string => LOCALES[current];

const applyDocumentLang = () => {
  try {
    document.documentElement.lang = current === "no" ? "nb" : current;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", t("Tus suscripciones y próximos cobros en un calendario: qué te cobran, qué día y cuánto te queda por pagar."));
  } catch { /* sin documento (pruebas) */ }
};

export function setLang(next: Lang): void {
  if (!isLang(next)) return;
  const changed = next !== current;
  current = next;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, next);
  } catch { /* almacenamiento lleno o bloqueado: vale para esta sesión */ }
  applyDocumentLang();
  if (changed) for (const fn of [...listeners]) fn();
}

/** Avisa cuando cambia el idioma (la raíz repinta toda la app). */
export function onLangChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * Traduce un texto en español al idioma elegido. Los huecos {0},
 * {1}… se rellenan con los argumentos, para que cada idioma pueda
 * ordenar la frase a su manera.
 */
export function t(text: string, ...args: Array<string | number | null | undefined>): string {
  let out = current === "en" ? (EN[text] ?? text)
    : current === "no" ? (NO[text] ?? text)
    : text;
  if (args.length > 0) {
    out = out.replace(/\{(\d+)\}/g, (_m, i: string) => {
      const v = args[Number(i)];
      return v === undefined || v === null ? "" : String(v);
    });
  }
  return out;
}

/**
 * Mensaje que viene del servidor en español (errores sin código):
 * se traduce si está en el diccionario; si no, se enseña tal cual
 * antes que esconder el problema.
 */
export const translateServerMessage = (message: string): string => t(message);

/**
 * Categoría guardada (siempre en español en la base, para que
 * Pablo y Rocío agrupen igual aunque cada uno use otro idioma)
 * enseñada en el idioma elegido. Una categoría propia del usuario
 * que no sea de las de serie se enseña tal cual la escribió.
 */
export const categoryLabel = (category: string): string => t(category);

/** Nombre genérico de un servicio frecuente (Gimnasio, Luz…). */
export const presetNameLabel = (name: string): string => t(name);

applyDocumentLang();
