import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getStravaEnv, isServiceRoleConfigured } from "@/lib/server/env";
import { STRAVA_AUTHORIZE_URL } from "@/lib/strava/api";

const STATE_COOKIE = "strava_oauth_state";

/**
 * GET /api/strava/auth
 * Inicia el flujo OAuth 2.0 oficial de Strava con un `state` aleatorio guardado
 * en cookie httpOnly (SameSite=Lax) para proteger el callback de CSRF.
 */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const toImport = (code: string) =>
    NextResponse.redirect(new URL(`/import?strava=${code}`, origin));

  const viewer = await getViewer();
  if (!viewer || viewer.isDemo) {
    return NextResponse.redirect(new URL("/login?next=/import", origin));
  }

  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return toImport("server_not_configured");
  }

  const env = getStravaEnv(origin);
  if (!env.configured) {
    return toImport("not_configured");
  }

  const state = randomBytes(24).toString("hex");
  const authorizeUrl = new URL(STRAVA_AUTHORIZE_URL);
  authorizeUrl.searchParams.set("client_id", env.clientId);
  authorizeUrl.searchParams.set("redirect_uri", env.redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("approval_prompt", "auto");
  authorizeUrl.searchParams.set("scope", "read,activity:read_all");
  authorizeUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(authorizeUrl, 302);
  response.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/api/strava",
  });
  return response;
}
