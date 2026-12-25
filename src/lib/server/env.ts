import "server-only";

/**
 * Variables de entorno exclusivas de servidor. Ningún módulo cliente debe
 * importar este archivo (la dependencia `server-only` lo impide en build).
 */

function read(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  return /your[-_]|changeme/i.test(trimmed) ? "" : trimmed;
}

export function getServiceRoleKey(): string {
  return read(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function isServiceRoleConfigured(): boolean {
  return getServiceRoleKey().length > 20;
}

export interface StravaEnv {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  configured: boolean;
}

export function getStravaEnv(origin?: string): StravaEnv {
  const clientId = read(process.env.STRAVA_CLIENT_ID);
  const clientSecret = read(process.env.STRAVA_CLIENT_SECRET);
  const configured = Boolean(clientId && clientSecret);
  const explicitRedirect = read(process.env.STRAVA_REDIRECT_URI);
  const baseUrl = read(process.env.NEXT_PUBLIC_APP_URL) || origin || "http://localhost:3000";
  const redirectUri = explicitRedirect || `${baseUrl.replace(/\/$/, "")}/api/strava/callback`;

  return { clientId, clientSecret, redirectUri, configured };
}

export function isStravaConfigured(origin?: string): boolean {
  return getStravaEnv(origin).configured;
}

/** URL pública de la app para callbacks y enlaces absolutos. */
export function getAppUrl(origin?: string): string {
  const explicit = read(process.env.NEXT_PUBLIC_APP_URL);
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = read(process.env.VERCEL_URL);
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  return (origin || "http://localhost:3000").replace(/\/$/, "");
}
