import "server-only";
import { query, queryOne } from "@/lib/db";
import { toIso, toIsoOrNull } from "@/lib/data/rows";
import { STRAVA_TOKEN_URL } from "@/lib/strava/api";
import type { StravaConnectionRow } from "@/types/database";
import { getStravaEnv } from "@/lib/server/env";

export class StravaNotConfiguredError extends Error {
  constructor() {
    super("La integración con Strava no está configurada.");
    this.name = "StravaNotConfiguredError";
  }
}

export class StravaNotConnectedError extends Error {
  constructor() {
    super("No hay ninguna cuenta de Strava conectada.");
    this.name = "StravaNotConnectedError";
  }
}

export class StravaTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StravaTokenError";
  }
}

export interface StravaTokenResult {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  scope: string | null;
  athleteId: number;
}

interface RawTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_at?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  athlete?: { id?: unknown } | null;
  message?: unknown;
}

async function requestToken(form: URLSearchParams): Promise<RawTokenResponse> {
  let response: Response;
  try {
    response = await fetch(STRAVA_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: form.toString(),
      cache: "no-store",
    });
  } catch {
    throw new StravaTokenError("No se pudo contactar con Strava para obtener el token.");
  }

  let payload: RawTokenResponse = {};
  try {
    payload = (await response.json()) as RawTokenResponse;
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const message =
      typeof payload.message === "string" && payload.message.trim()
        ? payload.message.trim()
        : `Strava rechazó la solicitud de token (HTTP ${response.status}).`;
    throw new StravaTokenError(message);
  }
  return payload;
}

function expiresAtIso(payload: RawTokenResponse): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  let expiresAtSeconds: number;
  if (typeof payload.expires_at === "number" && Number.isFinite(payload.expires_at)) {
    expiresAtSeconds = payload.expires_at;
  } else if (typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in)) {
    expiresAtSeconds = nowSeconds + payload.expires_in;
  } else {
    expiresAtSeconds = nowSeconds + 6 * 3600;
  }
  return new Date(expiresAtSeconds * 1000).toISOString();
}

/** Intercambia el `code` del callback OAuth por tokens (solo servidor). */
export async function exchangeAuthorizationCode(code: string): Promise<StravaTokenResult> {
  const env = getStravaEnv();
  if (!env.configured) throw new StravaNotConfiguredError();

  const payload = await requestToken(
    new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      code,
      grant_type: "authorization_code",
    }),
  );

  const accessToken = payload.access_token;
  const refreshToken = payload.refresh_token;
  const athleteId = payload.athlete?.id;

  if (typeof accessToken !== "string" || typeof refreshToken !== "string") {
    throw new StravaTokenError("Strava no devolvió los tokens esperados.");
  }
  if (typeof athleteId !== "number" || !Number.isFinite(athleteId)) {
    throw new StravaTokenError("Strava no devolvió el identificador del atleta.");
  }

  return {
    accessToken,
    refreshToken,
    expiresAt: expiresAtIso(payload),
    scope: typeof payload.scope === "string" ? payload.scope : null,
    athleteId,
  };
}

/** Recupera la conexión (incluidos tokens) directamente de PostgreSQL. */
export async function getStravaConnection(userId: string): Promise<StravaConnectionRow | null> {
  let row: Record<string, unknown> | null;
  try {
    row = await queryOne<Record<string, unknown>>(
      `select user_id, athlete_id, access_token, refresh_token, expires_at,
              last_synced_at, scope, created_at, updated_at
         from public.strava_connections
        where user_id = $1
        limit 1`,
      [userId],
    );
  } catch {
    throw new StravaTokenError("No se pudo leer la conexión de Strava.");
  }
  if (!row) return null;
  return {
    user_id: String(row.user_id),
    athlete_id: Number(row.athlete_id),
    access_token: String(row.access_token),
    refresh_token: String(row.refresh_token),
    expires_at: toIso(row.expires_at),
    last_synced_at: toIsoOrNull(row.last_synced_at),
    scope: (row.scope as string | null) ?? null,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

export async function saveStravaConnection(input: {
  userId: string;
  athleteId: number;
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  scope: string | null;
}): Promise<void> {
  try {
    await query(
      `insert into public.strava_connections
         (user_id, athlete_id, access_token, refresh_token, expires_at, scope)
       values ($1, $2, $3, $4, $5::timestamptz, $6)
       on conflict (user_id) do update set
         athlete_id = excluded.athlete_id,
         access_token = excluded.access_token,
         refresh_token = excluded.refresh_token,
         expires_at = excluded.expires_at,
         scope = excluded.scope`,
      [
        input.userId,
        input.athleteId,
        input.accessToken,
        input.refreshToken,
        input.expiresAt,
        input.scope,
      ],
    );
  } catch {
    throw new StravaTokenError("No se pudo guardar la conexión de Strava.");
  }
}

export async function deleteStravaConnection(userId: string): Promise<void> {
  try {
    await query("delete from public.strava_connections where user_id = $1", [userId]);
  } catch {
    throw new StravaTokenError("No se pudo eliminar la conexión de Strava.");
  }
}

export interface ValidTokenResult {
  accessToken: string;
  connection: StravaConnectionRow;
  refreshed: boolean;
}

/**
 * Devuelve un access token válido. Si caduca en menos de 2 minutos renueva
 * con el refresh token y persiste la rotación en `strava_connections`.
 * Los tokens nunca salen de este módulo salvo como cabecera Authorization.
 */
export async function getValidStravaAccessToken(userId: string): Promise<ValidTokenResult> {
  const env = getStravaEnv();
  if (!env.configured) throw new StravaNotConfiguredError();

  const connection = await getStravaConnection(userId);
  if (!connection) throw new StravaNotConnectedError();

  const expiresMs = Date.parse(connection.expires_at);
  const needsRefresh = !Number.isFinite(expiresMs) || expiresMs <= Date.now() + 120_000;
  if (!needsRefresh) {
    return { accessToken: connection.access_token, connection, refreshed: false };
  }

  const payload = await requestToken(
    new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: "refresh_token",
      refresh_token: connection.refresh_token,
    }),
  );

  if (typeof payload.access_token !== "string") {
    throw new StravaTokenError("Strava no devolvió un token de acceso al renovar.");
  }

  const newAccessToken = payload.access_token;
  const newRefreshToken =
    typeof payload.refresh_token === "string" && payload.refresh_token.length > 0
      ? payload.refresh_token
      : connection.refresh_token;
  const newExpiresAt = expiresAtIso(payload);
  const newScope = typeof payload.scope === "string" ? payload.scope : connection.scope;

  try {
    await query(
      `update public.strava_connections
          set access_token = $2,
              refresh_token = $3,
              expires_at = $4::timestamptz,
              scope = $5
        where user_id = $1`,
      [userId, newAccessToken, newRefreshToken, newExpiresAt, newScope],
    );
  } catch {
    throw new StravaTokenError("No se pudo guardar el token renovado de Strava.");
  }

  return {
    accessToken: newAccessToken,
    connection: {
      ...connection,
      access_token: newAccessToken,
      refresh_token: newRefreshToken,
      expires_at: newExpiresAt,
      scope: newScope,
    },
    refreshed: true,
  };
}
