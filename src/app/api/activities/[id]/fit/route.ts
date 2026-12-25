import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getViewer } from "@/lib/auth";
import { isUuidLike } from "@/lib/data/activities";
import { sanitizeFileName } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/activities/[id]/fit
 * Genera una URL firmada temporal (60 s) para descargar el .fit original del
 * bucket privado. La sesión debe ser la del propietario (RLS de Storage).
 */
export async function GET(_request: Request, context: RouteContext) {
  const viewer = await getViewer();
  if (!viewer) return jsonError("No autenticado.", 401);
  if (viewer.isDemo) {
    return jsonError("Modo demo: no hay archivo original en Storage.", 404);
  }

  const { id } = await context.params;
  if (!isUuidLike(id)) return jsonError("ID de actividad no válido.", 400);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: activity, error } = await supabase
      .from("activities")
      .select("id, storage_path")
      .eq("id", id)
      .eq("user_id", viewer.userId)
      .maybeSingle();

    if (error) return jsonError("No se pudo leer la actividad.", 500);
    if (!activity) return jsonError("Actividad no encontrada.", 404);
    if (!activity.storage_path) {
      return jsonError(
        "Esta actividad no tiene un archivo FIT original (por ejemplo, se sincronizó vía Strava API).",
        404,
      );
    }

    const storagePath = String(activity.storage_path);
    const fileName = sanitizeFileName(storagePath.split("/").pop() ?? "actividad.fit");
    const { data: signed, error: signError } = await supabase.storage
      .from("raw-fits")
      .createSignedUrl(storagePath, 60, { download: fileName });

    if (signError || !signed?.signedUrl) {
      return jsonError("No se pudo generar el enlace de descarga del archivo original.", 500);
    }

    return NextResponse.redirect(signed.signedUrl, 302);
  } catch {
    return jsonError("No se pudo descargar el archivo original.", 500);
  }
}
