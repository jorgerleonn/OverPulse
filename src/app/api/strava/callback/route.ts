import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth";
import { STRAVA_STATE_COOKIE } from "@/lib/auth-cookie";
import { isDatabaseConfigured } from "@/lib/env";
import { isSecureRequest } from "@/lib/server/auth";
import { resolveRequestOrigin } from "@/lib/server/env";
import { exchangeAuthorizationCode, saveStravaConnection } from "@/lib/strava/tokens";

/**
 * GET /api/strava/callback
 * Valida `state` contra la cookie, canjea el `code` por tokens, los guarda en
 * `strava_connections` y redirige a /import con un código de estado. Los
 * tokens nunca se exponen en la URL ni en la respuesta.
 */
export async function GET(request: NextRequest) {
  const origin = resolveRequestOrigin(request);
  const url = request.nextUrl;

  const redirectWithClearedState = (code: string) => {
    const response = NextResponse.redirect(new URL(`/import?strava=${code}`, origin));
    response.cookies.set(STRAVA_STATE_COOKIE, "", {
      httpOnly: true,
      secure: isSecureRequest(request),
      sameSite: "lax",
      maxAge: 0,
      path: "/api/strava",
    });
    return response;
  };

  if (url.searchParams.get("error")) return redirectWithClearedState("denied");

  const state = url.searchParams.get("state");
  const cookieState = request.cookies.get(STRAVA_STATE_COOKIE)?.value;
  if (!state || !cookieState || state !== cookieState) {
    return redirectWithClearedState("state_error");
  }

  const code = url.searchParams.get("code");
  if (!code) return redirectWithClearedState("missing_code");

  const viewer = await getViewer();
  if (!viewer || viewer.isDemo) {
    return NextResponse.redirect(new URL("/login?next=/import", origin));
  }

  if (!isDatabaseConfigured()) {
    return redirectWithClearedState("server_not_configured");
  }

  try {
    const token = await exchangeAuthorizationCode(code);
    await saveStravaConnection({
      userId: viewer.userId,
      athleteId: token.athleteId,
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresAt: token.expiresAt,
      scope: token.scope,
    });
    return redirectWithClearedState("connected");
  } catch {
    return redirectWithClearedState("token_error");
  }
}
