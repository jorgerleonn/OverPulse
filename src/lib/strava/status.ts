import "server-only";
import type { Viewer } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getStravaEnv, isServiceRoleConfigured } from "@/lib/server/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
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
 * Estado seguro de la conexión Strava (nunca expone tokens). Solo lee
 * columnas no sensibles con service role; si faltan variables devuelve un
 * estado explicativo sin lanzar.
 */
export async function getStravaStatus(viewer: Viewer, origin?: string): Promise<StravaStatus> {
  const env = getStravaEnv(origin);
  const configured = env.configured;
  const serverReady =
    configured && !viewer.isDemo && isSupabaseConfigured() && isServiceRoleConfigured();

  if (!serverReady) {
    return { configured, serverReady, ...EMPTY_STATUS };
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return { configured, serverReady: false, ...EMPTY_STATUS };
  }

  try {
    const { data: connection } = await admin
      .from("strava_connections")
      .select("athlete_id, last_synced_at, expires_at, scope")
      .eq("user_id", viewer.userId)
      .maybeSingle();

    const { count } = await admin
      .from("activities")
      .select("id", { count: "exact", head: true })
      .eq("user_id", viewer.userId)
      .eq("source", "strava_api");

    if (!connection) {
      return { configured, serverReady: true, ...EMPTY_STATUS, activityCount: count ?? 0 };
    }

    const row = connection as unknown as {
      athlete_id: number;
      last_synced_at: string | null;
      expires_at: string;
      scope: string | null;
    };

    return {
      configured,
      serverReady: true,
      connected: true,
      athleteId: row.athlete_id,
      lastSyncedAt: row.last_synced_at,
      expiresAt: row.expires_at,
      scope: row.scope,
      activityCount: count ?? 0,
    };
  } catch {
    return { configured, serverReady: true, ...EMPTY_STATUS };
  }
}
