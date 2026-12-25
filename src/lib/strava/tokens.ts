import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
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

/** Recupera la conexión (incluidos tokens) usando el cliente service role. */
export async function getStravaConnection(
  admin: SupabaseClient,
  userId: string,
): Promise<StravaConnectionRow | null> {
  const { data, error } = await admin
    .from("strava_connections")
    .select("user_id, athlete_id, access_token, refresh_token, expires_at, last_synced_at, scope, created_at, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new StravaTokenError("No se pudo leer la conexión de Strava.");
  return (data as unknown as StravaConnectionRow | null) ?? null;
}

export async function saveStravaConnection(
  admin: SupabaseClient,
  input: {
    userId: string;
    athleteId: number;
    accessToken: string;
    refreshToken: string;
    expiresAt: string;
    scope: string | null;
  },
): Promise<void> {
  const { error } = await admin.from("strava_connections").upsert(
    {
      user_id: input.userId,
      athlete_id: input.athleteId,
      access_token: input.accessToken,
      refresh_token: input.refreshToken,
      expires_at: input.expiresAt,
      scope: input.scope,
    },
    { onConflict: "user_id" },
  );
  if (error) throw new StravaTokenError("No se pudo guardar la conexión de Strava.");
}

export async function deleteStravaConnection(
  admin: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await admin.from("strava_connections").delete().eq("user_id", userId);
  if (error) throw new StravaTokenError("No se pudo eliminar la conexión de Strava.");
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
export async function getValidStravaAccessToken(
  admin: SupabaseClient,
  userId: string,
): Promise<ValidTokenResult> {
  const env = getStravaEnv();
  if (!env.configured) throw new StravaNotConfiguredError();

  const connection = await getStravaConnection(admin, userId);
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
  const newScope =
    typeof payload.scope === "string" ? payload.scope : connection.scope;

  const { error } = await admin
    .from("strava_connections")
    .update({
      access_token: newAccessToken,
      refresh_token: newRefreshToken,
      expires_at: newExpiresAt,
      scope: newScope,
    })
    .eq("user_id", userId);

  if (error) throw new StravaTokenError("No se pudo guardar el token renovado de Strava.");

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
