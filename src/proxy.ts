import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-cookie";
import { isDatabaseConfigured } from "@/lib/env";

const PROTECTED_PATHS = [
  /^\/$/,
  /^\/import(?:\/|$)/,
  /^\/heatmap(?:\/|$)/,
  /^\/activities(?:\/|$)/,
  /^\/analytics(?:\/|$)/,
  /^\/settings(?:\/|$)/,
];

function isProtected(pathname: string): boolean {
  return PROTECTED_PATHS.some((pattern) => pattern.test(pathname));
}

/**
 * Next.js 16 `proxy` (antiguo middleware):
 * - en modo demo (sin DATABASE_URL) deja pasar todo;
 * - si hay base de datos, redirige a /login las páginas protegidas cuando no
 *   existe la cookie de sesión. La validación real de la sesión (cookie vs
 *   tabla `sessions`) se hace en el servidor con `requireViewer()`.
 *
 * Las rutas /api/* no se redirigen aquí: cada Route Handler valida la sesión
 * y responde 401/403 JSON.
 */
export function proxy(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (!isProtected(pathname)) {
    return NextResponse.next();
  }

  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);
  if (hasSessionCookie) {
    return NextResponse.next();
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|fit|gz|zip|txt|xml)$).*)",
  ],
};
