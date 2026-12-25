import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { recalculateActivityById } from "@/lib/data/recalculate";
import { getUserSettings } from "@/lib/data/settings";
import { query, queryOne } from "@/lib/db";

const BodySchema = z
  .object({
    offset: z.number().int().min(0).max(100_000).default(0),
    limit: z.number().int().min(1).max(12).default(6),
  })
  .strict();

/**
 * POST /api/settings/recalculate
 * Recalcula las métricas de todas las actividades del usuario en lotes
 * idempotentes. El cliente itera con `offset` hasta que `done` es true.
 */
export async function POST(request: NextRequest) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    rawBody = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }

  const parsed = BodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Parámetros no válidos.", 422);
  }
  const { offset, limit } = parsed.data;

  try {
    const settings = await getUserSettings(auth.viewer);
    const rows = await query<{ id: string }>(
      `select id
         from public.activities
        where user_id = $1
        order by started_at asc, id asc
        limit $2 offset $3`,
      [auth.viewer.userId, limit, offset],
    );
    const countRow = await queryOne<{ count: number | string }>(
      `select count(*)::int as count from public.activities where user_id = $1`,
      [auth.viewer.userId],
    );
    const ids = rows.map((row) => row.id);
    const total = Number(countRow?.count ?? offset + ids.length);

    let updated = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await recalculateActivityById(auth.viewer.userId, id, settings);
        updated += 1;
      } catch {
        failed += 1;
      }
    }

    const nextOffset = offset + ids.length;
    const done = ids.length < limit || nextOffset >= total;
    return NextResponse.json({ ok: true, updated, failed, nextOffset, total, done });
  } catch {
    return jsonError("No se pudieron recalcular las métricas.", 500);
  }
}
