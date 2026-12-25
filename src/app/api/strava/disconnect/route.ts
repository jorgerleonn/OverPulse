import { NextResponse } from "next/server";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { isDatabaseConfigured } from "@/lib/env";
import { deleteStravaConnection } from "@/lib/strava/tokens";

/**
 * POST /api/strava/disconnect
 * Elimina los tokens de Strava del usuario. Las actividades ya sincronizadas
 * se conservan (son datos del usuario).
 */
export async function POST() {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  if (!isDatabaseConfigured()) {
    return jsonError("La integración con Strava no está disponible en este entorno.", 503);
  }

  try {
    await deleteStravaConnection(auth.viewer.userId);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonError("No se pudo desconectar la cuenta de Strava.", 500);
  }
}
