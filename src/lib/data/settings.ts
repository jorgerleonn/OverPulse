import "server-only";
import type { AnalyticsSettings, UserSettingsRecord } from "@/lib/analytics/types";
import type { Viewer } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { DEFAULT_ENGINE_SETTINGS, settingsRecordToEngine } from "@/lib/settings";

/**
 * Ajustes efectivos del usuario para el motor. Si no hay fila devuelve los
 * valores por defecto; la vista de ajustes los persistirá al guardar. En modo
 * demo devuelve los defaults.
 */
export async function getUserSettings(viewer: Viewer): Promise<AnalyticsSettings> {
  if (viewer.isDemo || !isDatabaseConfigured()) return DEFAULT_ENGINE_SETTINGS;

  try {
    const row = await queryOne<UserSettingsRecord>(
      `select user_id, max_hr, rest_hr, threshold_pace_s_km, hr_zones, pace_zones,
              min_moving_speed_ms, elev_smooth_window, elev_hysteresis_m,
              grade_window_m, units, updated_at
         from public.user_settings
        where user_id = $1
        limit 1`,
      [viewer.userId],
    );
    if (!row) return DEFAULT_ENGINE_SETTINGS;
    return settingsRecordToEngine(row);
  } catch {
    return DEFAULT_ENGINE_SETTINGS;
  }
}
