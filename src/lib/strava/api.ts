import type { StravaRateLimit } from "@/lib/strava/types";

export const STRAVA_API_BASE = "https://www.strava.com/api/v3";
export const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";
export const STRAVA_AUTHORIZE_URL = "https://www.strava.com/oauth/authorize";

/** Error HTTP de la API de Strava con metadatos de rate limit / reintento. */
export class StravaHttpError extends Error {
  status: number;
  retryAfterSeconds: number | null;
  rateLimit: StravaRateLimit;

  constructor(
    message: string,
    status: number,
    options?: { retryAfterSeconds?: number | null; rateLimit?: StravaRateLimit },
  ) {
    super(message);
    this.name = "StravaHttpError";
    this.status = status;
    this.retryAfterSeconds = options?.retryAfterSeconds ?? null;
    this.rateLimit = options?.rateLimit ?? { limit: [], usage: [] };
  }
}

function emptyRateLimit(): StravaRateLimit {
  return { limit: [], usage: [] };
}

/** Lee `X-RateLimit-Limit` y `X-RateLimit-Usage` ("100,1000" / "3,42"). */
export function parseRateLimitHeaders(headers: Headers): StravaRateLimit {
  const parseList = (raw: string | null): number[] => {
    if (!raw) return [];
    return raw
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((value) => Number.isFinite(value) && value >= 0);
  };
  return {
    limit: parseList(headers.get("x-ratelimit-limit")),
    usage: parseList(headers.get("x-ratelimit-usage")),
  };
}

/** `Retry-After` en segundos (número) o fecha HTTP → segundos. */
export function parseRetryAfterSeconds(value: string | null): number | null {
  if (!value) return null;
  const numeric = Number(value.trim());
  if (Number.isFinite(numeric) && numeric >= 0) return Math.ceil(numeric);
  const dateMs = Date.parse(value);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface StravaFetchOptions {
  /** Reintentos ante HTTP 429 (por defecto 2, backoff exponencial). */
  maxRetries?: number;
  baseDelayMs?: number;
  /** No esperar en servidor más de este tiempo por un Retry-After. */
  maxServerWaitMs?: number;
}

/**
 * `fetch` hacia la API de Strava con:
 * - lectura de headers de rate limit en todas las respuestas,
 * - backoff exponencial ante HTTP 429 mientras el Retry-After sea corto,
 * - devolución de la respuesta 429 si el límite persiste (el cliente decide
 *   esperar o avisar).
 */
export async function stravaFetch(
  url: string,
  init: RequestInit = {},
  options: StravaFetchOptions = {},
): Promise<{ response: Response; rateLimit: StravaRateLimit }> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 700;
  const maxServerWaitMs = options.maxServerWaitMs ?? 4_000;

  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  let lastRateLimit = emptyRateLimit();

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const response = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
    });
    const rateLimit = parseRateLimitHeaders(response.headers);
    lastRateLimit = rateLimit;

    if (response.status !== 429) {
      return { response, rateLimit };
    }
    if (attempt === maxRetries) {
      return { response, rateLimit };
    }

    const retryAfter = parseRetryAfterSeconds(response.headers.get("retry-after"));
    if (retryAfter !== null && retryAfter * 1000 > maxServerWaitMs) {
      return { response, rateLimit };
    }

    const delayMs =
      retryAfter !== null
        ? Math.min(retryAfter * 1000, maxServerWaitMs)
        : Math.min(baseDelayMs * 2 ** attempt, maxServerWaitMs);
    await sleep(delayMs);
  }

  // Inalcanzable: el bucle siempre retorna.
  return {
    response: new Response(JSON.stringify({ message: "Rate limit" }), { status: 429 }),
    rateLimit: lastRateLimit,
  };
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown; errors?: unknown };
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message.trim();
    }
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      const first = body.errors[0] as { resource?: unknown; field?: unknown; code?: unknown };
      const parts = [first.resource, first.field, first.code].filter(
        (part): part is string => typeof part === "string",
      );
      if (parts.length > 0) return parts.join(" ");
    }
  } catch {
    // cuerpo no JSON
  }
  return `Strava respondió con HTTP ${response.status}.`;
}

/** GET JSON autenticado contra la API de Strava. Lanza StravaHttpError si falla. */
export async function stravaGetJson<T>(
  url: string,
  accessToken: string,
): Promise<{ data: T; rateLimit: StravaRateLimit }> {
  const { response, rateLimit } = await stravaFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const message = await readErrorMessage(response);
    throw new StravaHttpError(message, response.status, {
      retryAfterSeconds: parseRetryAfterSeconds(response.headers.get("retry-after")),
      rateLimit,
    });
  }

  const data = (await response.json()) as T;
  return { data, rateLimit };
}
