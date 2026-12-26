// Enlaces profundos de la carcasa nativa (congelada en la 1.0.4):
// la APK acepta suscripciones://… y enlaces https de la web oficial,
// y el código de invitación al hogar llega igual que por la web
// (?join=CODIGO). La parte nativa solo entrega la URL; qué hacer con
// ella es código web y puede cambiar por OTA sin tocar la APK.

export const PENDING_JOIN_KEY = "suscripciones-pending-join-code";

/**
 * Saca el código de invitación de una URL de enlace profundo:
 *   suscripciones://join/CODIGO
 *   suscripciones://abrir?join=CODIGO
 *   https://pablocuadrapareja911.github.io/suscripciones/?join=CODIGO
 * Cualquier otra cosa: null.
 */
export const joinCodeFromDeepLink = (rawUrl: string): string | null => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const isAppScheme = url.protocol === "suscripciones:";
  const isOfficialWeb =
    url.protocol === "https:" &&
    url.hostname === "pablocuadrapareja911.github.io" &&
    url.pathname.startsWith("/suscripciones");
  if (!isAppScheme && !isOfficialWeb) return null;

  const fromQuery = url.searchParams.get("join");
  if (fromQuery?.trim()) return fromQuery.trim().toUpperCase();

  if (isAppScheme && url.hostname === "join") {
    const code = url.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    if (code.trim()) return code.trim().toUpperCase();
  }
  return null;
};
