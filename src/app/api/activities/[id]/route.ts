import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { isUuidLike } from "@/lib/data/activities";
import { queryOne } from "@/lib/db";

const PatchActivitySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "El nombre no puede estar vacío.")
      .max(120, "El nombre no puede superar 120 caracteres."),
    notes: z.string().max(2000, "Las notas no pueden superar 2000 caracteres.").default(""),
  })
  .strict();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/activities/[id]
 * Edita nombre y notas (metadata.notes / metadata.description). Todas las
 * consultas filtran por el usuario de la sesión; nunca se confía en un
 * `user_id` del cliente.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!isUuidLike(id)) return jsonError("ID de actividad no válido.", 400);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }

  const parsed = PatchActivitySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Datos no válidos.", 422);
  }

  try {
    const current = await queryOne<{ id: string; metadata: Record<string, unknown> | null }>(
      `select id, metadata
         from public.activities
        where id = $1 and user_id = $2
        limit 1`,
      [id, auth.viewer.userId],
    );
    if (!current) return jsonError("Actividad no encontrada.", 404);

    const previousMetadata =
      current.metadata && typeof current.metadata === "object" ? current.metadata : {};
    const metadata: Record<string, unknown> = {
      ...previousMetadata,
      notes: parsed.data.notes,
      description: parsed.data.notes,
    };

    const updated = await queryOne<{ id: string; name: string; metadata: Record<string, unknown> }>(
      `update public.activities
          set name = $3,
              metadata = $4::jsonb
        where id = $1 and user_id = $2
        returning id, name, metadata`,
      [id, auth.viewer.userId, parsed.data.name, JSON.stringify(metadata)],
    );
    if (!updated) return jsonError("Actividad no encontrada.", 404);

    return NextResponse.json({ ok: true, activity: updated });
  } catch {
    return jsonError("No se pudieron guardar los cambios.", 500);
  }
}
