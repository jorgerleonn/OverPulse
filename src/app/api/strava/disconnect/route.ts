import { NextResponse } from "next/server";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { isSupabaseConfigured } from "@/lib/env";
import { isServiceRoleConfigured } from "@/lib/server/env";
import { deleteStravaConnection } from "@/lib/strava/tokens";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/strava/disconnect
 * Elimina los tokens de Strava del usuario. Las actividades ya sincronizadas
 * se conservan (son datos del usuario).
 */
export async function POST() {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  if (!isSupabaseConfigured() || !isServiceRoleConfigured()) {
    return jsonError("La integración con Strava no está disponible en este entorno.", 503);
  }
  const admin = getSupabaseAdminClient();
  if (!admin) return jsonError("La integración con Strava no está disponible en este entorno.", 503);

  try {
    await deleteStravaConnection(admin, auth.viewer.userId);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonError("No se pudo desconectar la cuenta de Strava.", 500);
  }
}
