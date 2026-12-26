/**
 * Variables de entorno de la app self-hosted.
 *
 * - Sin `DATABASE_URL` la app arranca en MODO DEMO (datos sintéticos).
 * - `NEXT_PUBLIC_*` se inlinea en el bundle cliente; nunca pongas secretos ahí.
 */

export const DEFAULT_MAP_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
export const DEFAULT_LIGHT_MAP_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

/**
 * Estilo del mapa según el tema. Si hay una URL personalizada distinta del
 * estilo oscuro por defecto, se respeta en ambos temas.
 */
export function resolveMapStyleUrl(
  theme: "light" | "dark",
  configuredUrl?: string,
): string {
  const value = isUsable(configuredUrl) ? configuredUrl.trim() : "";
  if (value && value !== DEFAULT_MAP_STYLE_URL) return value;
  return theme === "light" ? DEFAULT_LIGHT_MAP_STYLE_URL : DEFAULT_MAP_STYLE_URL;
}

function isUsable(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !/your[-_]|changeme|example\.com/i.test(trimmed);
}

export interface PublicEnv {
  mapStyleUrl: string;
  appUrl: string;
}

export function getPublicEnv(): PublicEnv {
  const mapStyleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  return {
    mapStyleUrl: isUsable(mapStyleUrl) ? mapStyleUrl.trim() : DEFAULT_MAP_STYLE_URL,
    appUrl: isUsable(appUrl) ? appUrl.trim().replace(/\/$/, "") : "",
  };
}

/**
 * true cuando hay una cadena de conexión PostgreSQL real. Solo se lee en
 * servidor (Route Handlers, Server Components y libs `server-only`).
 */
export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL;
  if (!isUsable(url)) return false;
  return /^postgres(?:ql)?:\/\//.test(url.trim());
}
