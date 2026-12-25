import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { isUuidLike } from "@/lib/data/activities";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
 * Edita nombre y notas (metadata.notes / metadata.description). RLS limita la
 * actualización al propietario; nunca se confía en el user_id del cliente.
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
    const supabase = await createSupabaseServerClient();

    const { data: current, error: readError } = await supabase
      .from("activities")
      .select("id, metadata")
      .eq("id", id)
      .eq("user_id", auth.viewer.userId)
      .maybeSingle();

    if (readError) return jsonError("No se pudo leer la actividad.", 500);
    if (!current) return jsonError("Actividad no encontrada.", 404);

    const previousMetadata =
      current.metadata && typeof current.metadata === "object"
        ? (current.metadata as Record<string, unknown>)
        : {};
    const metadata: Record<string, unknown> = {
      ...previousMetadata,
      notes: parsed.data.notes,
      description: parsed.data.notes,
    };

    const { data: updated, error: updateError } = await supabase
      .from("activities")
      .update({ name: parsed.data.name, metadata })
      .eq("id", id)
      .eq("user_id", auth.viewer.userId)
      .select("id, name, metadata")
      .maybeSingle();

    if (updateError) return jsonError("No se pudieron guardar los cambios.", 500);
    if (!updated) return jsonError("Actividad no encontrada.", 404);

    return NextResponse.json({ ok: true, activity: updated });
  } catch {
    return jsonError("No se pudieron guardar los cambios.", 500);
  }
}
