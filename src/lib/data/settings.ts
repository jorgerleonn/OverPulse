import "server-only";
import type { AnalyticsSettings, UserSettingsRecord } from "@/lib/analytics/types";
import type { Viewer } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { DEFAULT_ENGINE_SETTINGS, settingsRecordToEngine } from "@/lib/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Ajustes efectivos del usuario para el motor. Si no hay fila (usuarios
 * creados antes del trigger) devuelve los valores por defecto; la vista de
 * ajustes los persistirá al guardar. En modo demo devuelve los defaults.
 */
export async function getUserSettings(viewer: Viewer): Promise<AnalyticsSettings> {
  if (viewer.isDemo || !isSupabaseConfigured()) return DEFAULT_ENGINE_SETTINGS;

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", viewer.userId)
      .maybeSingle();
    if (error || !data) return DEFAULT_ENGINE_SETTINGS;
    return settingsRecordToEngine(data as unknown as Partial<UserSettingsRecord>);
  } catch {
    return DEFAULT_ENGINE_SETTINGS;
  }
}
