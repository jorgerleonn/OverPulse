import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth-cookie";
import { isPgUniqueViolation, query, queryOne } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";

export interface SessionUser {
  id: string;
  email: string;
  display_name: string | null;
}

export class AuthConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConflictError";
  }
}

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/* -------------------------------------------------------------------------- */
/* Rate limit básico para login (memoria del proceso; un solo servidor)        */
/* -------------------------------------------------------------------------- */

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  if (loginFailures.size > 5000) {
    for (const [entryKey, entry] of loginFailures) {
      if (entry.resetAt <= now) loginFailures.delete(entryKey);
    }
  }
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSeconds: 0 };
  if (entry.count < LOGIN_MAX_FAILURES) return { allowed: true, retryAfterSeconds: 0 };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  };
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const current = loginFailures.get(key);
  if (!current || current.resetAt <= now) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  current.count += 1;
}

export function clearLoginFailures(key: string): void {
  loginFailures.delete(key);
}

/* -------------------------------------------------------------------------- */
/* Cookies de sesión                                                          */
/* -------------------------------------------------------------------------- */

export function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  return request.nextUrl.protocol === "https:";
}

export function setSessionCookie(
  response: NextResponse,
  request: NextRequest,
  token: string,
  maxAgeSeconds: number = SESSION_TTL_SECONDS,
): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(request),
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(response: NextResponse, request: NextRequest): void {
  setSessionCookie(response, request, "", 0);
}

/* -------------------------------------------------------------------------- */
/* Autenticación y sesiones                                                    */
/* -------------------------------------------------------------------------- */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function registerUser(input: {
  email: string;
  password: string;
}): Promise<SessionUser> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await queryOne<SessionUser>(
      `insert into public.users (email, password_hash)
       values ($1, $2)
       returning id, email, display_name`,
      [email, passwordHash],
    );
    if (!user) throw new Error("No se pudo crear el usuario.");
    return user;
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new AuthConflictError("Ya existe una cuenta con ese email.");
    }
    throw error;
  }
}

export async function authenticateUser(email: string, password: string): Promise<SessionUser | null> {
  const row = await queryOne<SessionUser & { password_hash: string }>(
    `select id, email, display_name, password_hash
       from public.users
      where lower(email) = lower($1)
      limit 1`,
    [normalizeEmail(email)],
  );

  if (!row) {
    // Mismo coste (scrypt) aunque el usuario no exista para no filtrar por tiempo.
    await hashPassword(password);
    return null;
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) return null;

  return { id: row.id, email: row.email, display_name: row.display_name };
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await query(
    `insert into public.sessions (token_hash, user_id, expires_at)
     values ($1, $2, $3)`,
    [hashSessionToken(token), userId, expiresAt],
  );
  // Limpieza oportunista de sesiones caducadas.
  void query("delete from public.sessions where expires_at < now()").catch(() => {
    // best-effort
  });
  return { token, expiresAt };
}

export async function destroySessionByToken(token: string): Promise<void> {
  if (!token) return;
  await query("delete from public.sessions where token_hash = $1", [hashSessionToken(token)]);
}

/** Lee la cookie de sesión en Server Components / Route Handlers. */
export async function getCurrentSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const user = await queryOne<SessionUser>(
    `select u.id, u.email, u.display_name
       from public.sessions s
       join public.users u on u.id = s.user_id
      where s.token_hash = $1
        and s.expires_at > now()
      limit 1`,
    [hashSessionToken(token)],
  );
  return user;
}
