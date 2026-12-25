import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api";
import { isDatabaseConfigured } from "@/lib/env";
import {
  AuthConflictError,
  createSession,
  registerUser,
  setSessionCookie,
} from "@/lib/server/auth";

export const runtime = "nodejs";

const RegisterSchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254)
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Introduce un email válido."),
    password: z
      .string()
      .min(8, "La contraseña debe tener al menos 8 caracteres.")
      .max(200, "La contraseña es demasiado larga."),
  })
  .strict();

/**
 * POST /api/auth/register
 * Crea la cuenta (hash scrypt), el trigger SQL crea sus ajustes por defecto y
 * abre sesión inmediatamente (cookie httpOnly).
 */
export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return jsonError("Modo demo: configura DATABASE_URL para crear una cuenta.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }
  const parsed = RegisterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Datos no válidos.", 422);
  }

  try {
    const user = await registerUser({
      email: parsed.data.email,
      password: parsed.data.password,
    });
    const { token } = await createSession(user.id);
    const response = NextResponse.json(
      {
        ok: true,
        user: { id: user.id, email: user.email, displayName: user.display_name },
      },
      { status: 201 },
    );
    setSessionCookie(response, request, token);
    return response;
  } catch (error) {
    if (error instanceof AuthConflictError) {
      return jsonError(error.message, 409);
    }
    return jsonError("No se pudo crear la cuenta. Inténtalo de nuevo.", 500);
  }
}
