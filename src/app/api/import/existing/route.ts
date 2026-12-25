import { NextResponse } from "next/server";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { findExistingActivities } from "@/lib/data/import";
import { isDatabaseConfigured } from "@/lib/env";
import { ExistingLookupBodySchema } from "@/lib/fit/payload-schema";

export const runtime = "nodejs";

/**
 * POST /api/import/existing
 * Devuelve las actividades ligeras del usuario que podrían ser duplicadas de
 * un lote recién analizado (hash, ID externo o ventana de inicio). Solo
 * metadatos mínimos; el cliente hace la clasificación final.
 */
export async function POST(request: Request) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;
  if (!isDatabaseConfigured()) {
    return jsonError("La base de datos no está configurada.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }
  const parsed = ExistingLookupBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("Los datos de deduplicación no son válidos.", 422);
  }

  try {
    const rows = await findExistingActivities(auth.viewer.userId, parsed.data.items);
    return NextResponse.json({ ok: true, rows });
  } catch {
    return jsonError("No se pudieron comprobar las actividades existentes.", 500);
  }
}
