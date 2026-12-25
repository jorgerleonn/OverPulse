import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/lib/env";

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
 * - refresca la sesión de Supabase en cada petición de página,
 * - protege las rutas de la app cuando Supabase está configurado,
 * - en modo demo (sin env) deja pasar todo sin errores.
 *
 * Las rutas /api/* no se redirigen aquí: cada Route Handler valida la sesión
 * y responde 401 JSON.
 */
export async function proxy(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  let response = NextResponse.next({ request });

  try {
    const { url, anonKey } = getSupabasePublicConfig();
    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    });

    // No usar getSession() aquí: getUser() valida el JWT contra Supabase Auth.
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user && isProtected(pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      if (pathname !== "/") loginUrl.searchParams.set("next", pathname + request.nextUrl.search);

      const redirectResponse = NextResponse.redirect(loginUrl);
      response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
      return redirectResponse;
    }

    if (user && pathname === "/login") {
      const homeUrl = request.nextUrl.clone();
      homeUrl.pathname = "/";
      homeUrl.search = "";
      const redirectResponse = NextResponse.redirect(homeUrl);
      response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
      return redirectResponse;
    }
  } catch {
    // Si Supabase no responde, no bloqueamos la navegación con un 500:
    // las páginas protegidas volverán a comprobar la sesión con requireViewer().
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|fit|gz|zip|txt|xml)$).*)",
  ],
};
