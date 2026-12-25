import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api";
import { isDatabaseConfigured } from "@/lib/env";
import {
  authenticateUser,
  checkLoginRateLimit,
  clearLoginFailures,
  createSession,
  recordLoginFailure,
  setSessionCookie,
} from "@/lib/server/auth";

export const runtime = "nodejs";

const LoginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254)
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Introduce un email válido."),
    password: z.string().min(1, "Introduce tu contraseña.").max(200),
  })
  .strict();

function clientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * POST /api/auth/login
 * Verifica email/contraseña (scrypt) y crea una sesión en PostgreSQL. La
 * cookie `op_session` es httpOnly, SameSite=Lax y Secure solo si la petición
 * llega por HTTPS (Tailscale Serve / proxy inverso).
 */
export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return jsonError("Modo demo: configura DATABASE_URL para iniciar sesión.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }
  const parsed = LoginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Datos no válidos.", 422);
  }

  const key = `${clientKey(request)}|${parsed.data.email.toLowerCase()}`;
  const limit = checkLoginRateLimit(key);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos antes de volver a probar." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const user = await authenticateUser(parsed.data.email, parsed.data.password);
    if (!user) {
      recordLoginFailure(key);
      return jsonError("Credenciales incorrectas. Revisa tu email y contraseña.", 401);
    }
    clearLoginFailures(key);
    const { token } = await createSession(user.id);
    const response = NextResponse.json({
      ok: true,
      user: { id: user.id, email: user.email, displayName: user.display_name },
    });
    setSessionCookie(response, request, token);
    return response;
  } catch {
    return jsonError("No se pudo iniciar sesión. Inténtalo de nuevo.", 500);
  }
}
