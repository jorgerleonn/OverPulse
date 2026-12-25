import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseRateLimitHeaders,
  parseRetryAfterSeconds,
  stravaFetch,
  stravaGetJson,
} from "@/lib/strava/api";
import {
  extractStravaStreamData,
  normalizeStravaSport,
  stravaStreamsToRawPoints,
} from "@/lib/strava/normalize";

describe("normalización de Strava", () => {
  it("resuelve el deporte canónico desde sport_type o type", () => {
    expect(normalizeStravaSport({ sport_type: "Run" })).toBe("running");
    expect(normalizeStravaSport({ sport_type: "TrailRun" })).toBe("trail_running");
    expect(normalizeStravaSport({ sport_type: "VirtualRun" })).toBe("treadmill_running");
    expect(normalizeStravaSport({ sport_type: "Ride" })).toBe("cycling");
    expect(normalizeStravaSport({ sport_type: "MountainBikeRide" })).toBe("mountain_biking");
    expect(normalizeStravaSport({ sport_type: "GravelRide" })).toBe("gravel_cycling");
    expect(normalizeStravaSport({ sport_type: "Swim" })).toBe("swimming");
    expect(normalizeStravaSport({ type: "Hike" })).toBe("hiking");
    expect(normalizeStravaSport({ sport_type: "Workout", type: "Run" })).toBe("running");
    expect(normalizeStravaSport({})).toBe("other");
  });

  it("extrae streams en formato objeto, array o desempaquetado", () => {
    expect(extractStravaStreamData({ time: { data: [0, 1] } }, "time")).toEqual([0, 1]);
    expect(extractStravaStreamData([{ type: "heartrate", data: [140] }], "heartrate")).toEqual([140]);
    expect(extractStravaStreamData({ time: [0, 1] }, "time")).toEqual([0, 1]);
    expect(extractStravaStreamData({ time: { data: "no" } }, "time")).toBeNull();
    expect(extractStravaStreamData(null, "time")).toBeNull();
    expect(extractStravaStreamData([{ type: "other", data: [1] }], "time")).toBeNull();
    expect(extractStravaStreamData({}, "time")).toBeNull();
  });

  it("convierte streams de carrera y duplica cadencia en zancadas/min", () => {
    const streams = {
      time: { data: [0, 1, 2, 3] },
      latlng: {
        data: [
          [40.4, -3.7],
          [40.40001, -3.69999],
          null,
          [40.40003, -3.69997],
        ],
      },
      distance: { data: [0, 3, 6, 9] },
      altitude: { data: [600, 601, 602, 603] },
      heartrate: { data: [150, 151, 0, 153] },
      cadence: { data: [88, 89, 90, 91] },
      watts: { data: [250, 260, 0, 270] },
      velocity_smooth: { data: [3, 3.1, 0, 3.2] },
    };
    const result = stravaStreamsToRawPoints(streams, "running");
    expect(result.cadenceConverted).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.points).toHaveLength(4);
    expect(result.points[0]).toMatchObject({
      t: 0,
      lat: 40.4,
      lon: -3.7,
      dist: 0,
      alt: 600,
      hr: 150,
      cad: 176,
      pwr: 250,
      speed: 3,
    });
    expect(result.points.map((point) => point.cad)).toEqual([176, 178, 180, 182]);
    expect(result.points[1].t).toBe(1);
    expect(result.points[2].lat).toBeNull();
    expect(result.points[2].lon).toBeNull();
    expect(result.points[2].hr).toBeNull();
    expect(result.points[2].pwr).toBe(0);
    expect(result.points[3].cad).toBe(182);
  });

  it("no duplica cadencia si ya viene en pasos/min o si no es carrera", () => {
    const runSpm = {
      time: { data: [0, 1, 2] },
      cadence: { data: [178, 179, 180] },
    };
    const run = stravaStreamsToRawPoints(runSpm, "trail_running");
    expect(run.cadenceConverted).toBe(false);
    expect(run.points.map((point) => point.cad)).toEqual([178, 179, 180]);
    expect(run.warnings[0]).toContain("no incluye stream GPS");

    const ride = stravaStreamsToRawPoints(
      { time: { data: [0, 1] }, cadence: { data: [88, 89] }, watts: { data: [200, 210] } },
      "cycling",
    );
    expect(ride.cadenceConverted).toBe(false);
    expect(ride.points.map((point) => point.cad)).toEqual([88, 89]);
  });

  it("acepta arrays clásicos, descarta muestras sin datos y sanea valores", () => {
    const classic = [
      { type: "time", data: [0, 1, 2, 3] },
      { type: "distance", data: [0, 4, 8, 12] },
      { type: "latlng", data: [[95, -3], [40.4, -3.7], [40.4001, -3.6999], [40.4002, -3.6998]] },
      { type: "heartrate", data: [-5, 150, 151, 0] },
      { type: "cadence", data: [-1, 90, 91, 0] },
      { type: "watts", data: [-3, 250, 251, 0] },
    ];
    const result = stravaStreamsToRawPoints(classic, "running");
    expect(result.points).toHaveLength(4);
    expect(result.points[0].lat).toBeNull(); // 95 no es latitud válida
    expect(result.points[0].lon).toBeNull();
    expect(result.points[0].hr).toBeNull();
    expect(result.points[0].cad).toBeNull();
    expect(result.points[0].pwr).toBeNull();
    expect(result.points[3].hr).toBeNull();

    const sparse = stravaStreamsToRawPoints(
      { time: [0, 1, 2], heartrate: [150, 0, 152] },
      "running",
    );
    // La muestra intermedia solo tiene tiempo: se descarta
    expect(sparse.points).toHaveLength(2);
    expect(sparse.points.map((point) => point.t)).toEqual([0, 2]);
  });

  it("devuelve vacío con aviso si no hay serie temporal o no hay datos", () => {
    expect(stravaStreamsToRawPoints({}, "running").points).toEqual([]);
    expect(stravaStreamsToRawPoints({ time: { data: [0] } }, "running").warnings[0]).toContain(
      "serie temporal",
    );
    const noData = stravaStreamsToRawPoints({ time: { data: [0, 1, 2] } }, "running");
    expect(noData.points).toEqual([]);
    expect(noData.warnings.some((warning) => warning.includes("muestras con datos"))).toBe(true);
  });
});

describe("rate limits y fetch de Strava", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parsea cabeceras X-RateLimit-Limit y X-RateLimit-Usage", () => {
    const headers = new Headers({
      "X-RateLimit-Limit": "100,1000",
      "X-RateLimit-Usage": "3,42",
    });
    expect(parseRateLimitHeaders(headers)).toEqual({ limit: [100, 1000], usage: [3, 42] });
    expect(parseRateLimitHeaders(new Headers())).toEqual({ limit: [], usage: [] });
    expect(
      parseRateLimitHeaders(new Headers({ "x-ratelimit-limit": "abc, 1000, -2" })),
    ).toEqual({ limit: [1000], usage: [] });
  });

  it("interpreta Retry-After como segundos o fecha HTTP", () => {
    expect(parseRetryAfterSeconds("120")).toBe(120);
    expect(parseRetryAfterSeconds("0")).toBe(0);
    expect(parseRetryAfterSeconds("no-es-numero")).toBeNull();
    expect(parseRetryAfterSeconds(null)).toBeNull();
    const future = new Date(Date.now() + 5000).toUTCString();
    const parsed = parseRetryAfterSeconds(future);
    expect(parsed).not.toBeNull();
    expect(parsed!).toBeGreaterThanOrEqual(3);
    expect(parsed!).toBeLessThanOrEqual(6);
  });

  it("reintenta con backoff exponencial ante 429 y devuelve la respuesta correcta", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Rate Limit Exceeded" }), {
          status: 429,
          headers: { "Retry-After": "0", "X-RateLimit-Limit": "100,1000", "X-RateLimit-Usage": "100,1000" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 1 }]), {
          status: 200,
          headers: { "X-RateLimit-Limit": "100,1000", "X-RateLimit-Usage": "1,2" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { response, rateLimit } = await stravaFetch("https://example.test/activities", {}, {
      maxRetries: 2,
      baseDelayMs: 1,
    });
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(rateLimit).toEqual({ limit: [100, 1000], usage: [1, 2] });
  });

  it("no espera en servidor si Retry-After es largo y devuelve el 429", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "Rate Limit Exceeded" }), {
        status: 429,
        headers: { "Retry-After": "120" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { response } = await stravaFetch("https://example.test/activities", {}, {
      maxRetries: 2,
      baseDelayMs: 1,
    });
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("agota los reintentos y devuelve el último 429", async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ message: "Rate Limit Exceeded" }), {
          status: 429,
          headers: { "Retry-After": "0" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { response } = await stravaFetch("https://example.test/activities", {}, {
      maxRetries: 2,
      baseDelayMs: 1,
    });
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stravaGetJson añade el Bearer, parsea JSON y lanza StravaHttpError con metadatos", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 99 }), {
          status: 200,
          headers: { "X-RateLimit-Limit": "100,1000", "X-RateLimit-Usage": "5,20" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Authorization Error", errors: [] }), {
          status: 401,
          headers: { "X-RateLimit-Usage": "6,21" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const ok = await stravaGetJson<{ id: number }>("https://example.test/activity", "secret-token");
    expect(ok.data).toEqual({ id: 99 });
    expect(ok.rateLimit).toEqual({ limit: [100, 1000], usage: [5, 20] });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Headers).get("Authorization")).toBe("Bearer secret-token");

    await expect(stravaGetJson("https://example.test/activity", "secret-token")).rejects.toMatchObject({
      name: "StravaHttpError",
      status: 401,
      message: "Authorization Error",
      rateLimit: { limit: [], usage: [6, 21] },
    });
  });
});
