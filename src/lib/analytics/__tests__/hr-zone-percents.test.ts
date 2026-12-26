import { describe, expect, it } from "vitest";
import { hrZonePercents } from "@/lib/analytics/zones";
import type { ZoneBucket, ZoneSummary } from "@/lib/analytics/types";

function bucket(zone: 1 | 2 | 3 | 4 | 5, seconds: number, percent = 0): ZoneBucket {
  return { zone, name: `Z${zone}`, seconds, percent, min: null, max: null };
}

function zones(hrSeconds: number[]): ZoneSummary {
  return {
    hr: hrSeconds.map((seconds, index) => bucket((index + 1) as 1 | 2 | 3 | 4 | 5, seconds)),
    pace: [],
    gap: [],
  };
}

describe("hrZonePercents", () => {
  it("calcula porcentajes Z1..Z5 desde los segundos y redondea a 1 decimal", () => {
    expect(hrZonePercents(zones([300, 1200, 900, 450, 150]))).toEqual([10, 40, 30, 15, 5]);
    expect(hrZonePercents(zones([1, 1, 1]))).toBeNull(); // solo 3 zonas -> inválido
    const mixed = hrZonePercents(zones([100, 100, 100, 100, 100]));
    expect(mixed).toEqual([20, 20, 20, 20, 20]);
  });

  it("ordena por número de zona aunque vengan desordenadas", () => {
    const summary: ZoneSummary = {
      hr: [
        { ...bucket(5, 100), name: "VO2" },
        { ...bucket(1, 700), name: "Recuperación" },
        { ...bucket(3, 200), name: "Tempo" },
        { ...bucket(2, 0), name: "Aeróbico" },
        { ...bucket(4, 0), name: "Umbral" },
      ],
      pace: [],
      gap: [],
    };
    expect(hrZonePercents(summary)).toEqual([70, 0, 20, 0, 10]);
  });

  it("devuelve null sin datos de FC o con resumen inválido", () => {
    expect(hrZonePercents(null)).toBeNull();
    expect(hrZonePercents(undefined)).toBeNull();
    expect(hrZonePercents(zones([0, 0, 0, 0, 0]))).toBeNull();
    expect(hrZonePercents({ hr: [], pace: [], gap: [] })).toBeNull();
    expect(
      hrZonePercents({
        hr: [bucket(1, Number.NaN), bucket(2, 0), bucket(3, 0), bucket(4, 0), bucket(5, 0)],
        pace: [],
        gap: [],
      }),
    ).toBeNull();
  });
});
