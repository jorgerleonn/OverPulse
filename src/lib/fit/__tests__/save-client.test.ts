import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256Hex } from "@/lib/fit/hash";
import { saveParsedActivity } from "@/lib/fit/import-client";
import { parseFitBuffer } from "@/lib/fit/parse-fit";
import type { ParsedActivityPayload } from "@/lib/fit/types";
import { buildSyntheticFit } from "@/test-utils/fit-encoder";

const USER_ID = "11111111-1111-4111-8111-111111111111";

interface FakeConfig {
  uploadError?: { message: string } | null;
  activityInsertError?: { code?: string; message: string } | null;
  streamInsertError?: { message: string } | null;
  rpcError?: { message: string } | null;
  rpcData?: boolean | null;
}

function createFakeSupabase(config: FakeConfig = {}) {
  const calls = {
    uploads: [] as Array<{ bucket: string; path: string; file: Blob; options: unknown }>,
    removals: [] as string[][],
    activityInserts: [] as Array<Record<string, unknown>>,
    streamInserts: [] as Array<Record<string, unknown>>,
    deletes: [] as string[],
    rpcs: [] as Array<{ name: string; args: Record<string, unknown> }>,
  };

  const fake = {
    storage: {
      from(bucket: string) {
        return {
          upload: async (path: string, file: Blob, options: unknown) => {
            calls.uploads.push({ bucket, path, file, options });
            return {
              data: config.uploadError ? null : { path },
              error: config.uploadError ?? null,
            };
          },
          remove: async (paths: string[]) => {
            calls.removals.push(paths);
            return { data: null, error: null };
          },
        };
      },
    },
    from(table: string) {
      return {
        insert: async (row: Record<string, unknown>) => {
          if (table === "activities") {
            calls.activityInserts.push(row);
            return { data: null, error: config.activityInsertError ?? null };
          }
          if (table === "activity_streams") {
            calls.streamInserts.push(row);
            return { data: null, error: config.streamInsertError ?? null };
          }
          return { data: null, error: null };
        },
        delete: () => ({
          eq: async (column: string, value: string) => {
            calls.deletes.push(`${table}:${column}=${value}`);
            return { data: null, error: null };
          },
        }),
      };
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.rpcs.push({ name, args });
      if (config.rpcError) return { data: null, error: config.rpcError };
      return { data: config.rpcData === undefined ? true : config.rpcData, error: null };
    },
  };

  return { supabase: fake as unknown as SupabaseClient, calls };
}

async function makePayload(overrides: Partial<ParsedActivityPayload> = {}): Promise<ParsedActivityPayload> {
  const fitBytes = buildSyntheticFit({ durationS: 40, speedMps: 3.2 });
  const core = parseFitBuffer(fitBytes, null, { fileName: "rodaje.fit" });
  return {
    rowId: "in:0",
    inputId: "in",
    fileName: "rodaje.fit",
    baseName: "rodaje.fit",
    archiveName: null,
    fitBytes,
    fileHash: await sha256Hex(fitBytes),
    fileSize: fitBytes.byteLength,
    ...core,
    externalId: null,
    ...overrides,
  } as ParsedActivityPayload;
}

describe("saveParsedActivity", () => {
  it("sube el FIT, inserta actividad, streams y ejecuta la RPC PostGIS en orden", async () => {
    const payload = await makePayload({ externalId: "9001" });
    const { supabase, calls } = createFakeSupabase();

    const result = await saveParsedActivity(supabase, USER_ID, payload);
    expect(result.status).toBe("saved");
    expect(result.activityId).toMatch(/^[0-9a-f-]{36}$/);

    expect(calls.uploads).toHaveLength(1);
    const upload = calls.uploads[0];
    expect(upload.bucket).toBe("raw-fits");
    expect(upload.path).toBe(`${USER_ID}/${result.activityId}/rodaje.fit`);
    expect(upload.file.size).toBe(payload.fitBytes.byteLength);
    expect(upload.options).toMatchObject({ contentType: "application/octet-stream", upsert: false });

    expect(calls.activityInserts).toHaveLength(1);
    const activity = calls.activityInserts[0];
    expect(activity).toMatchObject({
      id: result.activityId,
      user_id: USER_ID,
      source: "fit",
      external_id: "9001",
      file_hash: payload.fileHash,
      name: payload.name,
      sport_type: "running",
      started_at: payload.startedAt,
      elapsed_time_s: 40,
      storage_path: upload.path,
      bbox: payload.bbox,
    });
    expect(activity.distance_m).toBeGreaterThan(120);
    expect(activity.trimp).not.toBeNull();
    expect(activity.metadata).toMatchObject({
      notes: "",
      originalFileName: "rodaje.fit",
      sourceFormat: "fit",
    });
    expect(JSON.stringify(activity.metadata)).toContain("importedAt");

    expect(calls.streamInserts).toHaveLength(1);
    expect(calls.streamInserts[0]).toMatchObject({
      activity_id: result.activityId,
      user_id: USER_ID,
      points_json: payload.streams,
      splits_km: payload.splits,
      best_efforts: payload.bestEfforts,
      zones: payload.zones,
      grade_distribution: payload.gradeDistribution,
    });

    expect(calls.rpcs).toHaveLength(1);
    expect(calls.rpcs[0]).toEqual({
      name: "set_activity_geometry",
      args: {
        p_activity_id: result.activityId,
        p_geojson: payload.geojson,
        p_tolerance: 0.0001,
      },
    });
    expect(calls.removals).toEqual([]);
    expect(calls.deletes).toEqual([]);
  });

  it("sanea el nombre del archivo antes de subirlo a Storage", async () => {
    const payload = await makePayload({ baseName: "mi carrera (final).FIT" });
    const { supabase, calls } = createFakeSupabase();
    const result = await saveParsedActivity(supabase, USER_ID, payload);
    expect(result.status).toBe("saved");
    expect(calls.uploads[0].path.endsWith("/mi_carrera_final_.FIT")).toBe(true);
  });

  it("interpreta una violación de unicidad como duplicado y limpia el archivo subido", async () => {
    const payload = await makePayload();
    const { supabase, calls } = createFakeSupabase({
      activityInsertError: {
        code: "23505",
        message: "duplicate key value violates unique constraint activities_user_file_hash_uidx",
      },
    });

    const result = await saveParsedActivity(supabase, USER_ID, payload);
    expect(result.status).toBe("duplicate");
    expect(result.activityId).toBeUndefined();
    expect(calls.streamInserts).toEqual([]);
    expect(calls.rpcs).toEqual([]);
    expect(calls.deletes).toEqual([]);
    expect(calls.removals).toEqual([[calls.uploads[0].path]]);

    // También sin código, si el mensaje indica duplicado
    const second = createFakeSupabase({
      activityInsertError: { message: "duplicate key value violates unique constraint" },
    });
    expect((await saveParsedActivity(second.supabase, USER_ID, payload)).status).toBe("duplicate");
    expect(second.calls.removals).toHaveLength(1);
  });

  it("si falla el insert de streams borra la actividad y el archivo", async () => {
    const payload = await makePayload();
    const { supabase, calls } = createFakeSupabase({
      streamInsertError: { message: "permission denied for table activity_streams" },
    });

    await expect(saveParsedActivity(supabase, USER_ID, payload)).rejects.toThrow(
      /No se pudieron guardar los streams/,
    );
    expect(calls.rpcs).toEqual([]);
    expect(calls.deletes).toEqual([`activities:id=${calls.activityInserts[0].id}`]);
    expect(calls.removals).toEqual([[calls.uploads[0].path]]);
  });

  it("si falla la RPC de geometría o devuelve false, revierte todo", async () => {
    const payload = await makePayload();

    const rpcError = createFakeSupabase({ rpcError: { message: "ST_GeomFromGeoJSON: invalid" } });
    await expect(saveParsedActivity(rpcError.supabase, USER_ID, payload)).rejects.toThrow(
      /No se pudo guardar la geometría/,
    );
    expect(rpcError.calls.deletes).toHaveLength(1);
    expect(rpcError.calls.removals).toHaveLength(1);

    const rpcFalse = createFakeSupabase({ rpcData: false });
    await expect(saveParsedActivity(rpcFalse.supabase, USER_ID, payload)).rejects.toThrow(
      /no se pudo asociar/,
    );
    expect(rpcFalse.calls.deletes).toHaveLength(1);
    expect(rpcFalse.calls.removals).toHaveLength(1);
  });

  it("no ejecuta la RPC de geometría si la actividad no tiene GPS", async () => {
    const payload = await makePayload({ geojson: null, bbox: null });
    const { supabase, calls } = createFakeSupabase();
    const result = await saveParsedActivity(supabase, USER_ID, payload);
    expect(result.status).toBe("saved");
    expect(calls.rpcs).toEqual([]);
    expect(calls.activityInserts[0].bbox).toBeNull();
  });

  it("propaga errores de otros inserts y de subida sin dejar basura", async () => {
    const payload = await makePayload();

    const activityError = createFakeSupabase({
      activityInsertError: { code: "42501", message: "new row violates row-level security policy" },
    });
    await expect(saveParsedActivity(activityError.supabase, USER_ID, payload)).rejects.toThrow(
      /No se pudo guardar la actividad/,
    );
    expect(activityError.calls.deletes).toEqual([]);
    expect(activityError.calls.removals).toHaveLength(1);

    const uploadError = createFakeSupabase({ uploadError: { message: "Bucket not found" } });
    await expect(saveParsedActivity(uploadError.supabase, USER_ID, payload)).rejects.toThrow(
      /No se pudo subir el FIT original/,
    );
    expect(uploadError.calls.activityInserts).toEqual([]);
    expect(uploadError.calls.removals).toEqual([]);
  });
});

describe("sha256Hex", () => {
  it("coincide con el vector conocido de SHA-256", async () => {
    const bytes = new TextEncoder().encode("abc");
    expect(await sha256Hex(bytes)).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
