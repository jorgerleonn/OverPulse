import { NextResponse } from "next/server";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { isUuidLike } from "@/lib/data/activities";
import { RecalcError, recalculateActivityById } from "@/lib/data/recalculate";
import { getUserSettings } from "@/lib/data/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/activities/[id]/recalculate
 * Recalcula splits, GAP, zonas, TRIMP, rTSS y decoupling con los ajustes
 * actuales del usuario y actualiza `activities` + `activity_streams`.
 */
export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!isUuidLike(id)) return jsonError("ID de actividad no válido.", 400);

  try {
    const settings = await getUserSettings(auth.viewer);
    const supabase = await createSupabaseServerClient();
    await recalculateActivityById(supabase, auth.viewer.userId, id, settings);
    return NextResponse.json({ ok: true, activityId: id });
  } catch (error) {
    if (error instanceof RecalcError) return jsonError(error.message, error.status);
    return jsonError("No se pudieron recalcular las métricas.", 500);
  }
}
