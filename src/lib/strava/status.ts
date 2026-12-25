import "server-only";
import type { Viewer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { toIso, toIsoOrNull } from "@/lib/data/rows";
import { isDatabaseConfigured } from "@/lib/env";
import { getStravaEnv } from "@/lib/server/env";
import type { StravaStatus } from "@/lib/strava/types";

const EMPTY_STATUS = {
  connected: false,
  athleteId: null,
  lastSyncedAt: null,
  expiresAt: null,
  scope: null,
  activityCount: 0,
} as const;

/**
 * Estado seguro de la conexión Strava (nunca expone tokens). Solo lee columnas
 * no sensibles de `strava_connections`; sin base de datos o sin credenciales
 * devuelve un estado explicativo sin lanzar.
 */
export async function getStravaStatus(viewer: Viewer, origin?: string): Promise<StravaStatus> {
  const env = getStravaEnv(origin);
  const configured = env.configured;
  const serverReady = configured && !viewer.isDemo && isDatabaseConfigured();

  if (!serverReady) {
    return { configured, serverReady, ...EMPTY_STATUS };
  }

  try {
    const connection = await queryOne<{
      athlete_id: number | string;
      last_synced_at: Date | string | null;
      expires_at: Date | string;
      scope: string | null;
    }>(
      `select athlete_id, last_synced_at, expires_at, scope
         from public.strava_connections
        where user_id = $1
        limit 1`,
      [viewer.userId],
    );

    const countRow = await queryOne<{ count: number | string }>(
      `select count(*)::int as count
         from public.activities
        where user_id = $1 and source = 'strava_api'`,
      [viewer.userId],
    );
    const activityCount = Number(countRow?.count ?? 0);

    if (!connection) {
      return { configured, serverReady: true, ...EMPTY_STATUS, activityCount };
    }

    return {
      configured,
      serverReady: true,
      connected: true,
      athleteId: Number(connection.athlete_id),
      lastSyncedAt: toIsoOrNull(connection.last_synced_at),
      expiresAt: toIso(connection.expires_at),
      scope: connection.scope,
      activityCount,
    };
  } catch {
    return { configured, serverReady: true, ...EMPTY_STATUS };
  }
}
