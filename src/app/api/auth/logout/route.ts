import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-cookie";
import { isDatabaseConfigured } from "@/lib/env";
import {
  clearSessionCookie,
  destroySessionByToken,
} from "@/lib/server/auth";

export const runtime = "nodejs";

/**
 * POST /api/auth/logout
 * Borra la sesión de PostgreSQL y limpia la cookie. Siempre responde ok para
 * que el cliente pueda redirigir a /login aunque la sesión ya hubiera caducado.
 */
export async function POST(request: NextRequest) {
  if (isDatabaseConfigured()) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (token) {
      try {
        await destroySessionByToken(token);
      } catch {
        // la cookie se limpia igualmente
      }
    }
  }
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response, request);
  return response;
}
