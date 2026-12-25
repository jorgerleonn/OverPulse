import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildFitStoragePath, resolveUnderBase } from "@/lib/storage-path";

describe("resolveUnderBase", () => {
  const base = path.join("srv", "overpulse", "fits");

  it("resuelve rutas relativas válidas dentro del directorio base", () => {
    const resolved = resolveUnderBase(base, "user-id/activity-id/rodaje.fit");
    expect(resolved).toBe(path.resolve(base, "user-id", "activity-id", "rodaje.fit"));
    expect(resolveUnderBase(base, "a\\b.fit")).toBe(path.resolve(base, "a", "b.fit"));
  });

  it("rechaza path traversal, rutas absolutas, segmentos vacíos y NUL", () => {
    for (const bad of [
      "../secreto.fit",
      "a/../../secreto.fit",
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "a//b.fit",
      "./a.fit",
      "a/\0b.fit",
      "",
      "   ",
    ]) {
      expect(() => resolveUnderBase(base, bad)).toThrow(/no válida/);
    }
  });
});

describe("buildFitStoragePath", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const activityId = "22222222-2222-4222-8222-222222222222";

  it("construye la ruta por usuario/actividad/archivo", () => {
    expect(buildFitStoragePath(userId, activityId, "mi_carrera.fit")).toBe(
      `${userId}/${activityId}/mi_carrera.fit`,
    );
  });

  it("rechaza identificadores o nombres de archivo no seguros", () => {
    expect(() => buildFitStoragePath("user", activityId, "rodaje.fit")).toThrow(/Identificadores/);
    expect(() => buildFitStoragePath(userId, activityId, "../fuera.fit")).toThrow(/Nombre/);
    expect(() => buildFitStoragePath(userId, activityId, "sub/rodaje.fit")).toThrow(/Nombre/);
    expect(() => buildFitStoragePath(userId, activityId, "")).toThrow(/Nombre/);
  });
});
