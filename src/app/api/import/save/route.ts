import { NextResponse } from "next/server";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { FitPayloadError, saveFitActivity } from "@/lib/data/import";
import { isDatabaseConfigured } from "@/lib/env";
import { FitSavePayloadSchema } from "@/lib/fit/payload-schema";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FIT_BYTES = 50 * 1024 * 1024;
const MAX_PAYLOAD_CHARS = 24 * 1024 * 1024;

/**
 * POST /api/import/save
 * Recibe `multipart/form-data` con `fit` (el .fit original) y `payload` (JSON
 * con métricas/streams calculados por el Web Worker). Valida la forma, verifica
 * el SHA-256 del archivo contra `fileHash`, guarda el FIT en disco y persiste
 * actividad + streams + geometría PostGIS en una transacción.
 */
export async function POST(request: Request) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;
  if (!isDatabaseConfigured()) {
    return jsonError("La base de datos no está configurada.", 503);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("La petición debe enviarse como multipart/form-data.", 400);
  }

  const file = form.get("fit");
  const rawPayload = form.get("payload");
  if (!(file instanceof File)) return jsonError("Falta el archivo FIT original.", 400);
  if (typeof rawPayload !== "string") {
    return jsonError("Falta el payload de la actividad analizada.", 400);
  }
  if (rawPayload.length > MAX_PAYLOAD_CHARS) {
    return jsonError("El payload de la actividad es demasiado grande.", 413);
  }
  if (file.size === 0) return jsonError("El archivo FIT está vacío.", 400);
  if (file.size > MAX_FIT_BYTES) {
    return jsonError("El archivo FIT supera el límite de 50 MB.", 413);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawPayload);
  } catch {
    return jsonError("El payload de la actividad no es JSON válido.", 400);
  }
  const parsed = FitSavePayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return jsonError("Los datos de la actividad no son válidos.", 422);
  }
  if (parsed.data.fileSize !== file.size) {
    return jsonError("El tamaño del archivo no coincide con los datos analizados.", 422);
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await saveFitActivity(auth.viewer.userId, parsed.data, bytes);
    if (result.status === "duplicate") {
      return NextResponse.json(
        { ok: true, duplicate: true, message: result.message },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { ok: true, duplicate: false, activityId: result.activityId },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof FitPayloadError) {
      return jsonError(error.message, 422);
    }
    return jsonError("No se pudo guardar la actividad y el archivo FIT original.", 500);
  }
}
