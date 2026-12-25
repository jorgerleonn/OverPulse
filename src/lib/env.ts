/**
 * Variables de entorno públicas (seguras para el cliente).
 * Se leen con acceso directo a `process.env.NEXT_PUBLIC_*` para que Next.js
 * pueda inlinearlas en el bundle del navegador.
 */

export const DEFAULT_MAP_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

function isUsable(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !/your[-_]|changeme|example\.com/i.test(trimmed);
}

export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  mapStyleUrl: string;
  appUrl: string;
}

export function getPublicEnv(): PublicEnv {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const mapStyleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  return {
    supabaseUrl: isUsable(supabaseUrl) ? supabaseUrl.trim().replace(/\/$/, "") : "",
    supabaseAnonKey: isUsable(supabaseAnonKey) ? supabaseAnonKey.trim() : "",
    mapStyleUrl: isUsable(mapStyleUrl) ? mapStyleUrl.trim() : DEFAULT_MAP_STYLE_URL,
    appUrl: isUsable(appUrl) ? appUrl.trim().replace(/\/$/, "") : "",
  };
}

/** true cuando hay credenciales reales de Supabase (no placeholders). */
export function isSupabaseConfigured(): boolean {
  const env = getPublicEnv();
  return (
    /^https?:\/\//.test(env.supabaseUrl) &&
    env.supabaseAnonKey.length > 20 &&
    !env.supabaseAnonKey.startsWith("your-")
  );
}

/**
 * Clave pública de Supabase. Devuelve cadenas vacías en modo demo para que
 * ningún módulo lance errores durante el build o el render sin configuración.
 */
export function getSupabasePublicConfig(): { url: string; anonKey: string } {
  const env = getPublicEnv();
  if (!isSupabaseConfigured()) {
    return { url: "", anonKey: "" };
  }
  return { url: env.supabaseUrl, anonKey: env.supabaseAnonKey };
}
