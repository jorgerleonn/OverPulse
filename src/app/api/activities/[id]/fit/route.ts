import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getViewer } from "@/lib/auth";
import { isUuidLike } from "@/lib/data/activities";
import { queryOne } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import { sanitizeFileName } from "@/lib/format";
import { readStoredFit } from "@/lib/server/storage";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/activities/[id]/fit
 * Descarga el `.fit` original desde el almacenamiento local del servidor.
 * Solo el propietario de la actividad puede leerlo (filtro user_id).
 */
export async function GET(_request: Request, context: RouteContext) {
  const viewer = await getViewer();
  if (!viewer) return jsonError("No autenticado.", 401);
  if (viewer.isDemo || !isDatabaseConfigured()) {
    return jsonError("Modo demo: no hay archivo original guardado.", 404);
  }

  const { id } = await context.params;
  if (!isUuidLike(id)) return jsonError("ID de actividad no válido.", 400);

  try {
    const activity = await queryOne<{ storage_path: string | null }>(
      `select storage_path
         from public.activities
        where id = $1 and user_id = $2
        limit 1`,
      [id, viewer.userId],
    );
    if (!activity) return jsonError("Actividad no encontrada.", 404);
    if (!activity.storage_path) {
      return jsonError(
        "Esta actividad no tiene un archivo FIT original (por ejemplo, se sincronizó vía Strava API).",
        404,
      );
    }

    const data = await readStoredFit(activity.storage_path);
    if (!data) {
      return jsonError("El archivo FIT original ya no está disponible en el servidor.", 404);
    }

    const fileName = sanitizeFileName(activity.storage_path.split("/").pop() ?? "actividad.fit");
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Length": String(data.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return jsonError("No se pudo descargar el archivo original.", 500);
  }
}
