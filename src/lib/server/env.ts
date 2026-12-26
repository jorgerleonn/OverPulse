import "server-only";
import type { NextRequest } from "next/server";

/**
 * Variables de entorno exclusivas de servidor. Ningún módulo cliente debe
 * importar este archivo (la dependencia `server-only` lo impide en build).
 */

function read(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  return /your[-_]|changeme/i.test(trimmed) ? "" : trimmed;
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
  return (origin || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Origen público real de la petición para redirecciones.
 * Detrás de Tailscale Serve / proxy inverso, `request.nextUrl.origin` puede
 * ser `http://localhost:3000`; por eso se prioriza `NEXT_PUBLIC_APP_URL` y,
 * si no está definida, `X-Forwarded-Host`/`X-Forwarded-Proto` (o `Host`).
 */
export function resolveRequestOrigin(request: NextRequest): string {
  const explicit = read(process.env.NEXT_PUBLIC_APP_URL);
  if (explicit) return explicit.replace(/\/$/, "");

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (!host) return request.nextUrl.origin.replace(/\/$/, "");

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : request.nextUrl.protocol.replace(":", "") === "https"
        ? "https"
        : "http";
  return `${proto}://${host}`.replace(/\/$/, "");
}
