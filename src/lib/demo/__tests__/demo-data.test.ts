import { describe, expect, it } from "vitest";
import { buildDemoDatasetForDate } from "@/lib/demo/data";

const NOW = new Date("2026-12-25T12:00:00.000Z");

describe("dataset demo", () => {
  it("genera un historial coherente, determinista y con carreras", () => {
    const first = buildDemoDatasetForDate(NOW);
    expect(first.activities.length).toBeGreaterThan(90);
    expect(first.activities.length).toBeLessThan(320);

    const ids = new Set(first.activities.map((activity) => activity.id));
    expect(ids.size).toBe(first.activities.length);
    expect(first.details.size).toBe(first.activities.length);

    // Orden descendente por fecha
    for (let i = 1; i < first.activities.length; i += 1) {
      expect(Date.parse(first.activities[i - 1].started_at)).toBeGreaterThanOrEqual(
        Date.parse(first.activities[i].started_at),
      );
    }

    const sports = new Set(first.activities.map((activity) => activity.sport_type));
    expect(sports.has("running")).toBe(true);
    expect(sports.has("trail_running")).toBe(true);

    const names = first.activities.map((activity) => activity.name);
    expect(names).toContain("Maratón de la ciudad");
    expect(names).toContain("Media maratón de primavera");
    expect(names.some((name) => name.startsWith("Series"))).toBe(true);
    expect(names.some((name) => name.startsWith("Tempo") || name.startsWith("Umbral"))).toBe(true);

    const marathon = first.activities.find((activity) => activity.name === "Maratón de la ciudad")!;
    expect(marathon.distance_m).toBeGreaterThan(42000);
    expect(marathon.distance_m).toBeLessThan(42400);
    expect(marathon.moving_time_s).toBeGreaterThan(150 * 60);
    expect(marathon.avg_hr).not.toBeNull();
    expect(marathon.bbox).not.toBeNull();

    for (const activity of first.activities) {
      const detail = first.details.get(activity.id)!;
      expect(detail).toBeDefined();
      expect(detail.activity.user_id).toBe(activity.user_id);
      expect(detail.streams.points_json.t.length).toBeGreaterThan(20);
      expect(detail.streams.points_json.dist.length).toBe(
        detail.streams.points_json.t.length,
      );
      expect(detail.streams.splits_km.length).toBeGreaterThanOrEqual(1);
      expect(detail.streams.best_efforts.length).toBeGreaterThanOrEqual(1);
      expect(detail.streams.zones.hr).toHaveLength(5);
      expect(activity.started_at <= NOW.toISOString()).toBe(true);
      expect(activity.started_at >= "2025-01-01T00:00:00.000Z").toBe(true);
    }

    // El maratón tiene best effort de maratón; una salida corta no
    const marathonDetail = first.details.get(marathon.id)!;
    expect(marathonDetail.streams.best_efforts.map((effort) => effort.key)).toContain("marathon");

    // Determinismo
    const second = buildDemoDatasetForDate(NOW);
    expect(second.activities.map((activity) => activity.id)).toEqual(
      first.activities.map((activity) => activity.id),
    );
    expect(second.activities[0].distance_m).toBe(first.activities[0].distance_m);
    expect(second.activities[0].name).toBe(first.activities[0].name);
  }, 60_000);
});
