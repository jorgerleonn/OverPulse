import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addExistingActivities,
  classifyImportedBatch,
  emptyExistingIndex,
  loadExistingIndex,
  signatureFor,
  type ExistingActivityLite,
  type ExistingIndex,
} from "@/lib/fit/dedup";
import type { ParsedActivityPayload } from "@/lib/fit/types";

function payload(options: {
  rowId: string;
  hash: string;
  externalId?: string | null;
  startedAt: string;
  distanceM: number;
}): ParsedActivityPayload {
  return {
    rowId: options.rowId,
    fileHash: options.hash,
    externalId: options.externalId ?? null,
    startedAt: options.startedAt,
    startedAtMs: Date.parse(options.startedAt),
    summary: { distanceM: options.distanceM },
  } as unknown as ParsedActivityPayload;
}

function existing(options: {
  id: string;
  hash?: string | null;
  externalId?: string | null;
  startedAt: string;
  distanceM: number;
}): ExistingActivityLite {
  return {
    id: options.id,
    file_hash: options.hash ?? null,
    external_id: options.externalId ?? null,
    started_at: options.startedAt,
    distance_m: options.distanceM,
    name: `Actividad ${options.id}`,
  };
}

function seedIndex(rows: ExistingActivityLite[]): ExistingIndex {
  const index = emptyExistingIndex();
  addExistingActivities(index, rows);
  return index;
}

describe("firma de deduplicación", () => {
  it("usa el inicio truncado al segundo y la distancia redondeada al metro", () => {
    expect(signatureFor("2026-12-20T08:00:00.900Z", 5000.4)).toBe(
      signatureFor("2026-12-20T08:00:00.100Z", 5000.49),
    );
    expect(signatureFor("2026-12-20T08:00:00.000Z", 5000.4)).not.toBe(
      signatureFor("2026-12-20T08:00:01.000Z", 5000.4),
    );
    expect(signatureFor("2026-12-20T08:00:00.000Z", 1000.5)).toContain("|1001");
    expect(signatureFor("fecha-invalida", 1000.4)).toBe("0|1000");
  });
});

describe("índice de actividades existentes", () => {
  it("indexa por hash, ID externo y firma, e ignora filas inválidas", () => {
    const index = seedIndex([
      existing({ id: "a", hash: "h1", externalId: "e1", startedAt: "2026-12-20T08:00:00Z", distanceM: 5000 }),
      existing({ id: "b", startedAt: "2026-12-21T09:00:00Z", distanceM: 3000.4 }),
      { id: 123 } as unknown as ExistingActivityLite,
    ]);
    expect(index.byHash.get("h1")?.id).toBe("a");
    expect(index.byExternal.get("e1")?.id).toBe("a");
    expect(index.bySignature.get(signatureFor("2026-12-20T08:00:00Z", 5000))?.id).toBe("a");
    expect(index.bySignature.get(signatureFor("2026-12-21T09:00:00Z", 3000.2))?.id).toBe("b");
    expect(index.byHash.size).toBe(1);
    expect(index.byExternal.size).toBe(1);
    expect(index.bySignature.size).toBe(2);
  });
});

describe("classifyImportedBatch", () => {
  it("prioriza hash, external_id y firma frente a duplicados del propio lote", () => {
    const index = seedIndex([
      existing({ id: "a", hash: "h1", externalId: "e1", startedAt: "2026-12-20T08:00:00Z", distanceM: 5000 }),
      existing({ id: "b", startedAt: "2026-12-21T09:00:00Z", distanceM: 3000 }),
    ]);

    const results = [
      payload({ rowId: "r1", hash: "h1", startedAt: "2026-12-20T08:00:00Z", distanceM: 5000 }),
      payload({ rowId: "r2", hash: "h2", externalId: "e1", startedAt: "2026-12-22T08:00:00Z", distanceM: 4000 }),
      payload({ rowId: "r3", hash: "h3", startedAt: "2026-12-21T09:00:00.700Z", distanceM: 3000.2 }),
      payload({ rowId: "r4", hash: "h4", externalId: "e4", startedAt: "2026-12-23T10:00:00Z", distanceM: 4000 }),
      payload({ rowId: "r5", hash: "h4", startedAt: "2026-12-24T10:00:00Z", distanceM: 7000 }),
      payload({ rowId: "r6", hash: "h6", externalId: "e4", startedAt: "2026-12-25T10:00:00Z", distanceM: 8000 }),
      payload({ rowId: "r7", hash: "h7", startedAt: "2026-12-23T10:00:00.400Z", distanceM: 4000.3 }),
      payload({ rowId: "r8", hash: "h8", externalId: "e8", startedAt: "2026-12-26T11:00:00Z", distanceM: 5000 }),
    ];

    const duplicates = classifyImportedBatch(results, index);
    expect(Array.from(duplicates.keys()).sort()).toEqual(["r1", "r2", "r3", "r5", "r6", "r7"]);
    expect(duplicates.get("r1")).toEqual({ reason: "file_hash", existingId: "a" });
    expect(duplicates.get("r2")).toEqual({ reason: "external_id", existingId: "a" });
    expect(duplicates.get("r3")).toEqual({ reason: "same_time_distance", existingId: "b" });
    expect(duplicates.get("r5")).toEqual({ reason: "batch_duplicate", existingRowId: "r4" });
    expect(duplicates.get("r6")).toEqual({ reason: "batch_duplicate", existingRowId: "r4" });
    expect(duplicates.get("r7")).toEqual({ reason: "batch_duplicate", existingRowId: "r4" });
    expect(duplicates.has("r4")).toBe(false);
    expect(duplicates.has("r8")).toBe(false);
  });

  it("marca duplicados en lote aunque la BD esté vacía", () => {
    const index = emptyExistingIndex();
    const input = [
      payload({ rowId: "a", hash: "dup", startedAt: "2026-12-20T08:00:00Z", distanceM: 1000 }),
      payload({ rowId: "b", hash: "dup", startedAt: "2026-12-21T08:00:00Z", distanceM: 1200 }),
      payload({ rowId: "c", hash: "unique-hash", externalId: "x", startedAt: "2026-12-22T08:00:00Z", distanceM: 1300 }),
      payload({ rowId: "d", hash: "unique-hash-2", externalId: "x", startedAt: "2026-12-23T08:00:00Z", distanceM: 1400 }),
      payload({ rowId: "e", hash: "unique-hash-3", startedAt: "2026-12-20T08:00:00.200Z", distanceM: 1000.1 }),
    ];
    const duplicates = classifyImportedBatch(input, index);
    expect(duplicates.get("b")).toEqual({ reason: "batch_duplicate", existingRowId: "a" });
    expect(duplicates.get("d")).toEqual({ reason: "batch_duplicate", existingRowId: "c" });
    expect(duplicates.get("e")).toEqual({ reason: "batch_duplicate", existingRowId: "a" });
    expect(duplicates.has("a")).toBe(false);
    expect(duplicates.has("c")).toBe(false);
  });
});

describe("loadExistingIndex", () => {
  it("consulta hashes, IDs externos y ventana temporal, y combina los resultados", async () => {
    const calls: string[] = [];
    const rowA = existing({ id: "a", hash: "h1", externalId: "e1", startedAt: "2026-12-20T08:00:00Z", distanceM: 5000 });
    const rowB = existing({ id: "b", startedAt: "2026-12-21T09:00:00Z", distanceM: 3000 });

    const fake = {
      from(table: string) {
        expect(table).toBe("activities");
        return {
          select(columns: string) {
            expect(columns).toContain("file_hash");
            return {
              in: async (column: string, values: string[]) => {
                calls.push(`${column}:${values.length}`);
                if (column === "file_hash") return { data: [rowA], error: null };
                if (column === "external_id") return { data: [], error: null };
                return { data: [], error: null };
              },
              gte: (column: string, value: string) => ({
                lte: (column2: string, value2: string) => {
                  calls.push(`range:${column}:${column2}:${value}:${value2}`);
                  return {
                    limit: async (n: number) => {
                      calls.push(`limit:${n}`);
                      return { data: [rowB], error: null };
                    },
                  };
                },
              }),
            };
          },
        };
      },
    };

    const index = await loadExistingIndex(fake as unknown as SupabaseClient, [
      payload({ rowId: "r1", hash: "h1", externalId: "e1", startedAt: "2026-12-20T08:00:00Z", distanceM: 5000 }),
      payload({ rowId: "r2", hash: "h2", externalId: "e2", startedAt: "2026-12-21T09:00:00Z", distanceM: 3000 }),
      payload({ rowId: "r3", hash: "h3", startedAt: "2026-12-21T09:00:00Z", distanceM: 3100 }),
    ]);

    expect(index.byHash.get("h1")?.id).toBe("a");
    expect(index.byExternal.get("e1")?.id).toBe("a");
    expect(index.bySignature.get(signatureFor("2026-12-21T09:00:00Z", 3000))?.id).toBe("b");
    expect(calls).toContain("file_hash:3");
    expect(calls).toContain("external_id:2");
    expect(calls.some((call) => call.startsWith("range:started_at"))).toBe(true);
    expect(calls).toContain("limit:5000");
  });

  it("no consulta nada si no hay payloads y propaga errores de Supabase", async () => {
    const untouched = {} as SupabaseClient;
    expect(await loadExistingIndex(untouched, [])).toEqual(emptyExistingIndex());

    const failing = {
      from: () => ({
        select: () => ({
          in: async () => ({ data: null, error: { message: "RLS denegó la consulta" } }),
          gte: () => ({ lte: () => ({ limit: async () => ({ data: [], error: null }) }) }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      loadExistingIndex(failing, [
        payload({ rowId: "r", hash: "h", startedAt: "2026-12-20T08:00:00Z", distanceM: 1000 }),
      ]),
    ).rejects.toThrow("RLS denegó la consulta");
  });
});
