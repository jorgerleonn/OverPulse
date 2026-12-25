import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { getUserSettings } from "@/lib/data/settings";
import { isSupabaseConfigured } from "@/lib/env";
import { getStravaEnv, isServiceRoleConfigured } from "@/lib/server/env";
import { STRAVA_API_BASE, StravaHttpError, stravaGetJson } from "@/lib/strava/api";
import { processStravaActivity, type ExistingStravaActivity } from "@/lib/strava/sync";
import {
  getValidStravaAccessToken,
  StravaNotConfiguredError,
  StravaNotConnectedError,
  StravaTokenError,
} from "@/lib/strava/tokens";
import type {
  StravaActivityListItem,
  StravaRateLimit,
  StravaSyncBatchResponse,
} from "@/lib/strava/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const SyncBodySchema = z
  .object({
    mode: z.enum(["incremental", "range"]).default("incremental"),
    page: z.number().int().min(1).max(10_000).default(1),
    offset: z.number().int().min(0).max(5_000).default(0),
    batchSize: z.number().int().min(1).max(8).default(4),
    after: z.number().int().nonnegative().optional(),
    before: z.number().int().nonnegative().optional(),
    resync: z.boolean().optional(),
    hadFailures: z.boolean().optional(),
  })
  .strict();

const PER_PAGE = 50;
/** Solapamiento de 1 día en sync incremental para capturar ediciones tardías. */
const INCREMENTAL_OVERLAP_S = 86_400;

function stravaErrorResponse(error: StravaHttpError): NextResponse {
  if (error.status === 429) {
    const retryAfterSeconds = error.retryAfterSeconds ?? 60;
    return NextResponse.json(
      {
        error: "Límite de peticiones de Strava alcanzado. Reintenta en unos minutos.",
        retryAfterSeconds,
        rateLimit: error.rateLimit,
      },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    );
  }
  if (error.status === 401 || error.status === 403) {
    return jsonError("Strava rechazó la autorización. Vuelve a conectar tu cuenta.", 409);
  }
  return jsonError("Strava no respondió correctamente. Inténtalo de nuevo.", 502);
}

/**
 * POST /api/strava/sync
 *
 * Sincronización por lotes e idempotente (el cliente itera páginas/offsets):
 * - `incremental`: usa `after=<epoch>` calculado desde `last_synced_at` con
 *   1 día de solapamiento (o sin `after` en la primera sincronización).
 * - `range`: usa `after`/`before` explícitos y por defecto re-sincroniza
 *   (actualiza) las actividades ya existentes de Strava.
 * Cada actividad nueva descarga detalle + streams y se normaliza al esquema
 * canónico; nunca se hace scraping ni se usan cookies de Strava.
 */
export async function POST(request: NextRequest) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return jsonError(
      "La sincronización con Strava no está disponible: faltan variables de servidor (Supabase service role).",
      503,
    );
  }
  const env = getStravaEnv(request.nextUrl.origin);
  if (!env.configured) {
    return jsonError(
      "La integración con Strava no está configurada (STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET).",
      503,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }
  const parsed = SyncBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Parámetros de sincronización no válidos.", 422);
  }

  const { mode, page, offset, batchSize, resync: resyncOption, hadFailures } = parsed.data;
  const resync = resyncOption ?? mode === "range";
  let after: number | undefined = parsed.data.after;
  let before: number | undefined = parsed.data.before;

  if (mode === "range") {
    if (after === undefined || before === undefined) {
      return jsonError("El modo range requiere after y before (epoch en segundos).", 422);
    }
    if (after > before) {
      return jsonError("El rango de sincronización no es válido (after > before).", 422);
    }
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return jsonError("La integración con Strava no está disponible en este entorno.", 503);
  }

  try {
    const { accessToken, connection } = await getValidStravaAccessToken(
      admin,
      auth.viewer.userId,
    );

    if (mode === "incremental") {
      const lastMs = connection.last_synced_at ? Date.parse(connection.last_synced_at) : Number.NaN;
      if (Number.isFinite(lastMs)) {
        after = Math.max(0, Math.floor(lastMs / 1000) - INCREMENTAL_OVERLAP_S);
        before = undefined;
      } else {
        after = undefined;
        before = undefined;
      }
    }

    /* --------------------------- Listado Strava -------------------------- */
    const listUrl = new URL(`${STRAVA_API_BASE}/athlete/activities`);
    listUrl.searchParams.set("per_page", String(PER_PAGE));
    listUrl.searchParams.set("page", String(page));
    if (after !== undefined) listUrl.searchParams.set("after", String(after));
    if (before !== undefined) listUrl.searchParams.set("before", String(before));

    const { data: listData, rateLimit: listRateLimit } = await stravaGetJson<unknown>(
      listUrl.toString(),
      accessToken,
    );
    const list: StravaActivityListItem[] = Array.isArray(listData)
      ? (listData as StravaActivityListItem[]).filter(
          (item) => item && typeof item === "object" && typeof item.id === "number",
        )
      : [];

    const slice = list.slice(offset, offset + batchSize);
    const supabase = await createSupabaseServerClient();
    const settings = await getUserSettings(auth.viewer);

    /* -------------------- Actividades ya existentes ---------------------- */
    const existingByExternal = new Map<string, ExistingStravaActivity>();
    if (slice.length > 0) {
      const externalIds = slice.map((item) => String(item.id));
      const { data: existingRows, error: existingError } = await supabase
        .from("activities")
        .select("id, source, external_id")
        .eq("user_id", auth.viewer.userId)
        .in("external_id", externalIds);

      if (existingError) {
        return jsonError("No se pudieron comprobar las actividades existentes.", 500);
      }
      for (const row of (existingRows ?? []) as unknown as Array<{
        id: string;
        source: string;
        external_id: string | null;
      }>) {
        if (row.external_id) {
          existingByExternal.set(row.external_id, {
            id: row.id,
            source: row.source,
            external_id: row.external_id,
          });
        }
      }
    }

    /* -------------------------- Procesar el lote ------------------------- */
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    const errors: string[] = [];
    let rateLimit: StravaRateLimit = listRateLimit;

    const pushError = (message: string) => {
      if (errors.length < 5 && !errors.includes(message)) errors.push(message);
    };

    for (const listItem of slice) {
      const externalId = String(listItem.id);
      const existing = existingByExternal.get(externalId) ?? null;

      // Incremental: lo ya sincronizado se omite. Range/resync: solo se
      // actualizan las filas que ya eran de Strava API.
      if (existing && !(resync && existing.source === "strava_api")) {
        skipped += 1;
        continue;
      }

      try {
        const result = await processStravaActivity({
          supabase,
          userId: auth.viewer.userId,
          listItem,
          accessToken,
          settings,
          resync,
          existing,
        });
        if (result.outcome === "created") created += 1;
        else if (result.outcome === "updated") updated += 1;
        else if (result.outcome === "skipped") skipped += 1;
        else {
          failed += 1;
          pushError(result.message ?? "Una actividad no se pudo procesar.");
        }
      } catch (error) {
        if (error instanceof StravaHttpError) {
          if (error.status === 429 || error.status === 401 || error.status === 403) {
            throw error;
          }
          failed += 1;
          pushError("Una actividad no se pudo descargar de Strava.");
          continue;
        }
        failed += 1;
        pushError("Una actividad no se pudo procesar.");
      }
    }

    /* ------------------------- Estado de la página ----------------------- */
    const nextOffset = offset + slice.length;
    const hasMoreOnPage = nextOffset < list.length;
    const hasNextPage = list.length === PER_PAGE;
    const done = !hasMoreOnPage && !hasNextPage;

    let lastSyncedAt: string | null = connection.last_synced_at;
    if (done && mode === "incremental" && !hadFailures && failed === 0) {
      const nowIso = new Date().toISOString();
      const { error: updateError } = await admin
        .from("strava_connections")
        .update({ last_synced_at: nowIso })
        .eq("user_id", auth.viewer.userId);
      if (!updateError) lastSyncedAt = nowIso;
    }

    if (rateLimit.limit.length === 0 && listRateLimit.limit.length > 0) {
      rateLimit = listRateLimit;
    }

    const response: StravaSyncBatchResponse = {
      ok: true,
      mode,
      page,
      offset,
      nextOffset,
      hasMoreOnPage,
      hasNextPage,
      done,
      processed: slice.length,
      created,
      updated,
      skipped,
      failed,
      errors,
      rateLimit,
      lastSyncedAt,
    };
    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof StravaNotConnectedError || error instanceof StravaNotConfiguredError) {
      return jsonError(error.message, 409);
    }
    if (error instanceof StravaHttpError) return stravaErrorResponse(error);
    if (error instanceof StravaTokenError) return jsonError(error.message, 502);
    return jsonError("No se pudo completar la sincronización con Strava.", 500);
  }
}
