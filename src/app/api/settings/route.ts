import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireWritableViewer } from "@/lib/api";
import { engineToSettingsRecord, resolveEngineSettings, settingsRecordToEngine } from "@/lib/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  HrZoneDefinition,
  PaceZoneDefinition,
  UserSettingsRecord,
} from "@/lib/analytics/types";

const HrZoneSchema = z
  .object({
    name: z.string().trim().min(1).max(30),
    min: z.number().finite().min(40).max(250),
    max: z.number().finite().min(40).max(250).nullable(),
  })
  .strict();

const SettingsSchema = z
  .object({
    maxHr: z.number().int().min(120).max(240),
    restHr: z.number().int().min(30).max(200),
    thresholdPaceSPerKm: z.number().finite().min(150).max(900),
    minMovingSpeedMs: z.number().finite().min(0.1).max(3),
    elevSmoothWindow: z.number().int().min(1).max(51),
    elevHysteresisM: z.number().finite().min(0).max(20),
    gradeWindowM: z.number().finite().min(5).max(250),
    units: z.enum(["km", "mi"]),
    hrZones: z.array(HrZoneSchema).length(5).optional(),
    paceZones: z.array(z.unknown()).length(5).optional(),
  })
  .strict();

/**
 * PUT /api/settings
 * Valida y persiste los ajustes del usuario autenticado. Las zonas de ritmo
 * se derivan siempre en servidor del umbral; las de FC se normalizan.
 */
export async function PUT(request: NextRequest) {
  const auth = await requireWritableViewer();
  if (auth.response) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("El cuerpo de la petición no es JSON válido.", 400);
  }

  const parsed = SettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "Ajustes no válidos.", 422);
  }

  const data = parsed.data;
  if (data.restHr > data.maxHr - 20) {
    return jsonError("La FC en reposo debe ser al menos 20 ppm menor que la FC máxima.", 422);
  }

  const hrZones = data.hrZones as HrZoneDefinition[] | undefined;
  if (hrZones) {
    for (let i = 0; i < hrZones.length; i += 1) {
      const zone = hrZones[i];
      if (zone.max !== null && zone.max <= zone.min) {
        return jsonError(`La zona ${i + 1} tiene un rango de FC invertido.`, 422);
      }
      if (i > 0 && zone.min <= hrZones[i - 1].min) {
        return jsonError("Las zonas de FC deben ser crecientes y sin solaparse.", 422);
      }
    }
    if (hrZones[4].min > data.maxHr) {
      return jsonError("El inicio de la zona 5 no puede superar la FC máxima.", 422);
    }
  }

  // Las zonas de ritmo se recalculan siempre desde el umbral (no se confía en el cliente).
  const engine = resolveEngineSettings({
    ...data,
    hrZones: hrZones ?? null,
    paceZones: null as PaceZoneDefinition[] | null,
  });
  const record = engineToSettingsRecord(auth.viewer.userId, engine);

  try {
    const supabase = await createSupabaseServerClient();
    const { data: saved, error } = await supabase
      .from("user_settings")
      .upsert(record, { onConflict: "user_id" })
      .select("*")
      .single();

    if (error) return jsonError("No se pudieron guardar los ajustes.", 500);
    return NextResponse.json({
      ok: true,
      settings: settingsRecordToEngine(saved as unknown as Partial<UserSettingsRecord>),
    });
  } catch {
    return jsonError("No se pudieron guardar los ajustes.", 500);
  }
}
