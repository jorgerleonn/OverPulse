import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/lib/env";
import { getServiceRoleKey, isServiceRoleConfigured } from "@/lib/server/env";

let adminClient: SupabaseClient | null = null;

/**
 * Cliente con service_role. ÚNICAMENTE para Route Handlers de servidor:
 * - tokens OAuth de Strava (tabla strava_connections sin políticas RLS)
 * - limpieza de Storage en caso de error
 *
 * Nunca debe importarse desde un componente cliente. Devuelve `null` si
 * faltan credenciales para que los Route Handlers respondan 503 controlado.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) return null;
  if (adminClient) return adminClient;

  const { url } = getSupabasePublicConfig();
  adminClient = createClient(url, getServiceRoleKey(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return adminClient;
}
