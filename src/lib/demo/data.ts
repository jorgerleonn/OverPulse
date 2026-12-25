import { buildLineStringGeoJson, computeBbox } from "@/lib/analytics/geo";
import { clamp } from "@/lib/analytics/math";
import { computeActivityMetrics } from "@/lib/analytics/metrics";
import type {
  ActivityDetail,
  ActivityRecord,
  ActivityStreamRecord,
  AnalyticsSettings,
  RawStreamPoint,
  UserSettingsRecord,
} from "@/lib/analytics/types";
import { DEMO_USER_ID } from "@/lib/constants";
import { addUtcDaysDate, startOfUtcWeek, utcDateKey } from "@/lib/format";
import {
  DEFAULT_USER_SETTINGS,
  engineToSettingsRecord,
  settingsRecordToEngine,
} from "@/lib/settings";

/* -------------------------------------------------------------------------- */
/* Tipos internos del generador                                               */
/* -------------------------------------------------------------------------- */

export interface DemoDataset {
  todayKey: string;
  generatedAt: string;
  activities: ActivityRecord[];
  details: Map<string, ActivityDetail>;
  settings: UserSettingsRecord;
  engineSettings: AnalyticsSettings;
}

type WorkoutType =
  | "recovery"
  | "easy"
  | "steady"
  | "long"
  | "trail"
  | "tempo"
  | "intervals"
  | "progression"
  | "race_10k"
  | "race_half"
  | "race_marathon";

type RouteKey = "retiro" | "rio" | "casa" | "oeste" | "dehesa" | "valdebebas";

interface RouteTemplate {
  key: RouteKey;
  name: string;
  centerLat: number;
  centerLon: number;
  radiusX: number;
  radiusY: number;
  rotationDeg: number;
  baseAltM: number;
  hills: Array<{ ampM: number; cyclesPerLoop: number; phase: number }>;
  wobbleM: number;
  nominalLoopM: number;
}

interface SessionPlan {
  id: string;
  dateKey: string;
  startedAt: Date;
  workoutType: WorkoutType;
  distanceM: number;
  routeKey: RouteKey;
  name: string;
  notes: string;
}

interface Segment {
  distanceM: number;
  paceSPerKm: number;
  hr: number;
  kind: "warmup" | "work" | "recover" | "steady" | "cooldown";
}

interface WorkoutProfile {
  segments: Segment[];
}

const TWO_PI = Math.PI * 2;
const METERS_PER_DEG_LAT = 111_195.08;

/* -------------------------------------------------------------------------- */
/* PRNG determinista                                                          */
/* -------------------------------------------------------------------------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(...parts: Array<string | number>): number {
  let hash = 2166136261;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 0x9e3779b9;
  }
  return hash >>> 0;
}

/* -------------------------------------------------------------------------- */
/* Rutas de demostración (Madrid)                                             */
/* -------------------------------------------------------------------------- */

function ellipsePerimeter(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

function makeRoute(
  key: RouteKey,
  name: string,
  centerLat: number,
  centerLon: number,
  radiusX: number,
  radiusY: number,
  rotationDeg: number,
  baseAltM: number,
  hills: RouteTemplate["hills"],
  wobbleM: number,
): RouteTemplate {
  return {
    key,
    name,
    centerLat,
    centerLon,
    radiusX,
    radiusY,
    rotationDeg,
    baseAltM,
    hills,
    wobbleM,
    nominalLoopM: ellipsePerimeter(radiusX, radiusY) * 1.035,
  };
}

const ROUTES: Record<RouteKey, RouteTemplate> = {
  retiro: makeRoute("retiro", "El Retiro", 40.4152, -3.677, 600, 460, -18, 665, [
    { ampM: 8, cyclesPerLoop: 1, phase: 0.3 },
    { ampM: 4, cyclesPerLoop: 2, phase: 1.1 },
    { ampM: 1.5, cyclesPerLoop: 5, phase: 0.7 },
  ], 15),
  rio: makeRoute("rio", "Madrid Río", 40.3985, -3.6935, 1350, 360, 22, 603, [
    { ampM: 3, cyclesPerLoop: 1, phase: 0.8 },
    { ampM: 1.5, cyclesPerLoop: 2, phase: 2.1 },
    { ampM: 0.7, cyclesPerLoop: 3, phase: 0.4 },
  ], 10),
  casa: makeRoute("casa", "Casa de Campo", 40.419, -3.758, 1000, 760, 10, 645, [
    { ampM: 22, cyclesPerLoop: 1, phase: 0.2 },
    { ampM: 11, cyclesPerLoop: 2, phase: 1.4 },
    { ampM: 5, cyclesPerLoop: 4, phase: 0.9 },
  ], 22),
  oeste: makeRoute("oeste", "Parque del Oeste", 40.4255, -3.727, 440, 520, -35, 655, [
    { ampM: 13, cyclesPerLoop: 1, phase: 0.6 },
    { ampM: 6, cyclesPerLoop: 2, phase: 2.2 },
    { ampM: 2.5, cyclesPerLoop: 3, phase: 0.1 },
  ], 12),
  dehesa: makeRoute("dehesa", "Dehesa de la Villa", 40.456, -3.738, 620, 520, 15, 680, [
    { ampM: 17, cyclesPerLoop: 1, phase: 1.2 },
    { ampM: 8, cyclesPerLoop: 2, phase: 0.4 },
    { ampM: 3, cyclesPerLoop: 5, phase: 1.8 },
  ], 16),
  valdebebas: makeRoute("valdebebas", "Valdebebas", 40.486, -3.612, 820, 560, -25, 705, [
    { ampM: 6, cyclesPerLoop: 1, phase: 0.5 },
    { ampM: 3, cyclesPerLoop: 2, phase: 1.8 },
    { ampM: 1.2, cyclesPerLoop: 4, phase: 0.2 },
  ], 14),
};

interface RouteShape {
  startPhase: number;
  direction: 1 | -1;
  wobblePhase: number;
  wobbleScale: number;
  loops: number;
}

function routePosition(route: RouteTemplate, u: number, shape: RouteShape): [number, number] {
  const theta =
    shape.startPhase + shape.direction * TWO_PI * clamp(u, 0, 1) * shape.loops;
  const radial =
    1 + 0.085 * Math.cos(2 * theta + 0.6) + 0.04 * Math.sin(3 * theta + 0.2);
  let east = route.radiusX * Math.cos(theta) * radial;
  let north = route.radiusY * Math.sin(theta) * (1 + 0.065 * Math.sin(2 * theta - 0.4));
  east += route.wobbleM * shape.wobbleScale * Math.sin(5 * theta + shape.wobblePhase);
  north += route.wobbleM * shape.wobbleScale * Math.cos(4 * theta + shape.wobblePhase * 1.3);

  const rotation = (route.rotationDeg * Math.PI) / 180;
  const eastRot = east * Math.cos(rotation) - north * Math.sin(rotation);
  const northRot = east * Math.sin(rotation) + north * Math.cos(rotation);

  const lat = route.centerLat + northRot / METERS_PER_DEG_LAT;
  const lon =
    route.centerLon +
    eastRot / (METERS_PER_DEG_LAT * Math.cos((route.centerLat * Math.PI) / 180));
  return [lat, lon];
}

function routeAltitude(route: RouteTemplate, u: number, shape: RouteShape): number {
  const theta =
    shape.startPhase + shape.direction * TWO_PI * clamp(u, 0, 1) * shape.loops;
  let altitude = route.baseAltM;
  for (const hill of route.hills) {
    altitude += hill.ampM * Math.sin(hill.cyclesPerLoop * theta + hill.phase);
  }
  return altitude;
}

/* -------------------------------------------------------------------------- */
/* Planificación de sesiones                                                  */
/* -------------------------------------------------------------------------- */

const INJURY_WEEKS = new Set([30, 31, 32, 33, 34, 35]);
const VACATION_WEEKS = new Set([56, 57, 58]);
const SICK_WEEKS = new Set([72]);

function pickOne<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function pickRoute(type: WorkoutType, rng: () => number): RouteKey {
  switch (type) {
    case "trail":
      return rng() < 0.6 ? "casa" : "dehesa";
    case "long":
      return pickOne<RouteKey>(["casa", "casa", "dehesa", "rio", "retiro", "oeste"], rng);
    case "tempo":
      return pickOne<RouteKey>(["rio", "retiro", "valdebebas", "oeste"], rng);
    case "intervals":
      return pickOne<RouteKey>(["retiro", "valdebebas", "oeste", "rio"], rng);
    case "progression":
      return pickOne<RouteKey>(["rio", "retiro", "valdebebas"], rng);
    default:
      return pickOne<RouteKey>(["retiro", "rio", "oeste", "valdebebas", "dehesa"], rng);
  }
}

const NAME_PREFIXES: Record<Exclude<WorkoutType, "race_10k" | "race_half" | "race_marathon">, readonly string[]> = {
  recovery: [
    "Recuperación",
    "Trote regenerativo",
    "Rodaje suave",
    "Soltar piernas",
    "Recuperación al atardecer",
  ],
  easy: [
    "Rodaje suave",
    "Rodaje aeróbico",
    "Carrera tranquila",
    "Rodaje matutino",
    "Aeróbico fácil",
    "Rodaje al atardecer",
  ],
  steady: [
    "Rodaje constante",
    "Aeróbico controlado",
    "Ritmo estable",
    "Rodaje de base",
  ],
  long: [
    "Tirada larga",
    "Rodaje largo",
    "Fondo de fin de semana",
    "Tirada aeróbica",
    "Long run",
  ],
  trail: [
    "Trail por",
    "Sendero en",
    "Ruta trail por",
    "Aventura por",
  ],
  tempo: [
    "Tempo en",
    "Umbral en",
    "Ritmo controlado en",
    "Cambios de ritmo en",
  ],
  intervals: [
    "Series en",
    "Intervalos en",
    "Trabajo de calidad en",
    "Series de 1000 en",
    "Series cortas en",
  ],
  progression: [
    "Progresión en",
    "Rodaje progresivo en",
    "Negative split en",
    "Progresivo en",
  ],
};

function buildSessionName(
  type: WorkoutType,
  route: RouteTemplate,
  rng: () => number,
  raceName?: string,
): string {
  if (type === "race_10k" || type === "race_half" || type === "race_marathon") {
    return raceName ?? "Carrera popular";
  }
  const prefix = pickOne(NAME_PREFIXES[type], rng);
  if (route.key === "rio") {
    return type === "trail" ? `${prefix} Madrid Río` : `${prefix} Madrid Río`;
  }
  return `${prefix} ${route.name}`;
}

const NOTES_POOL = [
  "Buenas sensaciones, último tramo fuerte.",
  "Piernas algo pesadas al inicio; mejoró con los minutos.",
  "Sesión cómoda, ritmo controlado.",
  "Viento en contra en la segunda mitad.",
  "Día ideal para correr: fresco y sin viento.",
  "Cumplido el plan sin forzar.",
];

function addRacePlans(
  plans: SessionPlan[],
  startYear: number,
  today: Date,
  nowMs: number,
): SessionPlan[] {
  const races: Array<{
    date: string;
    hour: number;
    minute: number;
    type: WorkoutType;
    name: string;
    distanceM: number;
    routeKey: RouteKey;
  }> = [];

  for (let year = startYear; year <= today.getUTCFullYear(); year += 1) {
    races.push({
      date: `${year}-06-14`,
      hour: 20,
      minute: 0,
      type: "race_10k",
      name: "10K nocturno del río",
      distanceM: 10_000,
      routeKey: "rio",
    });
    races.push({
      date: `${year}-03-15`,
      hour: 9,
      minute: 0,
      type: "race_half",
      name: "Media maratón de primavera",
      distanceM: 21_097.5,
      routeKey: "rio",
    });
    races.push({
      date: `${year}-11-08`,
      hour: 9,
      minute: 30,
      type: "race_half",
      name: "Media maratón de otoño",
      distanceM: 21_097.5,
      routeKey: "casa",
    });
  }

  // Maratón solo en el segundo año del historial (si ya ha ocurrido)
  const marathonYear = startYear + 1;
  races.push({
    date: `${marathonYear}-04-19`,
    hour: 9,
    minute: 0,
    type: "race_marathon",
    name: "Maratón de la ciudad",
    distanceM: 42_195,
    routeKey: "rio",
  });

  const racePlans: SessionPlan[] = [];
  for (const race of races) {
    const [year, month, day] = race.date.split("-").map(Number);
    const startedAt = new Date(Date.UTC(year, month - 1, day, race.hour, race.minute, 0));
    const dayStart = Date.UTC(year, month - 1, day);
    const todayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    if (dayStart < Date.UTC(startYear, 0, 1) || dayStart > todayStart) continue;
    if (startedAt.getTime() > nowMs) continue;
    racePlans.push({
      id: "",
      dateKey: race.date,
      startedAt,
      workoutType: race.type,
      distanceM: race.distanceM,
      routeKey: race.routeKey,
      name: race.name,
      notes: "Carrera oficial. Objetivo cumplido.",
    });
  }

  const raceKeys = new Set(racePlans.map((plan) => plan.dateKey));
  const regular = plans.filter((plan) => !raceKeys.has(plan.dateKey));
  return [...regular, ...racePlans];
}

function buildSchedule(today: Date, nowMs: number): SessionPlan[] {
  const startYear = today.getUTCFullYear() - 1;
  const start = new Date(Date.UTC(startYear, 0, 1));
  const todayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const rng = mulberry32(0x0f1e2d3c);
  const plans: SessionPlan[] = [];

  const totalDays = Math.max(1, Math.round((todayStart - start.getTime()) / 86_400_000));
  const totalWeeks = Math.max(1, totalDays / 7);

  const startTimeFor = (kind: WorkoutType, date: Date): Date => {
    const dayOffset = date.getUTCDate();
    const seed = rng();
    let hour: number;
    let minute: number;
    if (kind === "long" || kind === "trail") {
      hour = 8;
      minute = 15 + Math.floor(rng() * 3) * 15;
    } else if (kind === "easy" || kind === "recovery") {
      if (seed < 0.5) {
        hour = 7;
        minute = Math.floor(rng() * 4) * 10 + (dayOffset % 5);
      } else {
        hour = 18;
        minute = 45 + Math.floor(rng() * 3) * 5;
      }
    } else {
      hour = seed < 0.62 ? 7 : 18;
      minute = hour === 7 ? 5 + Math.floor(rng() * 4) * 10 : 30 + Math.floor(rng() * 4) * 10;
    }
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute, 0));
  };

  const pushPlan = (
    date: Date,
    kind: WorkoutType,
    distanceKm: number,
    routeKey: RouteKey,
  ) => {
    if (date.getTime() < start.getTime() || date.getTime() > todayStart) return;
    const startedAt = startTimeFor(kind, date);
    if (startedAt.getTime() > nowMs) return;
    const route = ROUTES[routeKey];
    const dateKey = utcDateKey(date);
    const name = buildSessionName(kind, route, rng);
    plans.push({
      id: "",
      dateKey,
      startedAt,
      workoutType: kind,
      distanceM: Math.round(distanceKm * 1000 * 100) / 100,
      routeKey,
      name,
      notes: rng() < 0.22 ? pickOne(NOTES_POOL, rng) : "",
    });
  };

  let weekIndex = 0;
  const firstWeekStart = startOfUtcWeek(start);

  for (
    let weekStart = firstWeekStart;
    weekStart.getTime() <= todayStart;
    weekStart = addUtcDaysDate(weekStart, 7)
  ) {
    const week = weekIndex;
    weekIndex += 1;

    // Siempre consumimos el mismo número de números aleatorios por semana
    // para que el calendario sea estable al cambiar la fecha actual.
    const skipWeekend = rng() < 0.07;
    const weekendOffset = rng() < 0.58 ? 5 : 6;
    const weekendTrail = rng() < 0.17;
    const longKm = 13.5 + rng() * 6.5 + (week / totalWeeks) * 2.5;
    const trailKm = 11 + rng() * 4.5;
    const easyWeekendKm = 6.5 + rng() * 2.2;

    const hasMidweek = rng() < 0.68;
    const midweekOffset = pickOne([1, 2, 3], rng);
    const qualityRoll = rng();
    const midDistanceRoll = rng();
    const midRecoveryDistanceRoll = rng();
    const midKindRoll = rng();

    const hasExtra = rng() < 0.15;
    const extraOffset = pickOne([0, 1, 2, 3, 4, 5], rng);
    const extraKindRoll = rng();
    const extraDistanceRoll = rng();

    if (INJURY_WEEKS.has(week) || VACATION_WEEKS.has(week) || SICK_WEEKS.has(week)) {
      continue;
    }

    const isRecoveryWeek = week % 4 === 3;

    // Sesión de fin de semana (tirada larga / trail / rodaje)
    if (!skipWeekend) {
      const date = addUtcDaysDate(weekStart, weekendOffset);
      if (!isRecoveryWeek && weekendOffset === 6 && weekendTrail) {
        const route = pickRoute("trail", rng);
        pushPlan(date, "trail", trailKm, route);
      } else if (isRecoveryWeek) {
        pushPlan(date, "easy", easyWeekendKm, pickRoute("easy", rng));
      } else {
        pushPlan(date, "long", longKm * (weekendOffset === 5 ? 1 : 1.03), pickRoute("long", rng));
      }
    }

    // Sesión de calidad entre semana
    if (hasMidweek) {
      const date = addUtcDaysDate(weekStart, midweekOffset);
      if (isRecoveryWeek) {
        const kind: WorkoutType = midKindRoll < 0.5 ? "easy" : "recovery";
        const distance = 5.2 + midRecoveryDistanceRoll * 2.2;
        pushPlan(date, kind, distance, pickRoute(kind, rng));
      } else {
        let kind: WorkoutType;
        if (qualityRoll < 0.36) kind = "intervals";
        else if (qualityRoll < 0.7) kind = "tempo";
        else if (qualityRoll < 0.9) kind = "progression";
        else kind = "steady";
        const distance =
          kind === "intervals"
            ? 8 + midDistanceRoll * 2.2
            : kind === "tempo"
              ? 8.2 + midDistanceRoll * 2.2
              : kind === "progression"
                ? 8.8 + midDistanceRoll * 2.2
                : 8 + midDistanceRoll * 2.1;
        pushPlan(date, kind, distance, pickRoute(kind, rng));
      }
    }

    // Rodaje extra (fácil/recuperación) si el día no coincide con los anteriores
    const usedOffsets = new Set<number>();
    if (!skipWeekend) usedOffsets.add(weekendOffset);
    if (hasMidweek) usedOffsets.add(midweekOffset);
    if (hasExtra && !usedOffsets.has(extraOffset)) {
      const kind: WorkoutType = extraKindRoll < 0.55 ? "easy" : "recovery";
      const distance = 4.4 + extraDistanceRoll * 2;
      pushPlan(addUtcDaysDate(weekStart, extraOffset), kind, distance, pickRoute(kind, rng));
    }
  }

  return addRacePlans(plans, startYear, today, nowMs);
}

/* -------------------------------------------------------------------------- */
/* Perfiles de entrenamiento                                                  */
/* -------------------------------------------------------------------------- */

function segment(distanceM: number, paceSPerKm: number, hr: number, kind: Segment["kind"]): Segment {
  return { distanceM: Math.max(0, distanceM), paceSPerKm, hr, kind };
}

function buildProfile(type: WorkoutType, distanceM: number, rng: () => number): WorkoutProfile {
  switch (type) {
    case "tempo": {
      const warm = clamp(distanceM * 0.17, 1300, 1800);
      const cool = clamp(distanceM * 0.14, 1000, 1500);
      const work = Math.max(1500, distanceM - warm - cool);
      return {
        segments: [
          segment(warm, 345 + rng() * 12, 137, "warmup"),
          segment(work, 252 + rng() * 10, 169, "work"),
          segment(distanceM - warm - work, 355 + rng() * 12, 141, "cooldown"),
        ],
      };
    }
    case "intervals": {
      const warm = clamp(distanceM * 0.16, 1300, 1700);
      const targetCool = clamp(distanceM * 0.12, 900, 1200);
      const short = rng() < 0.35;
      const rep = short ? 400 : 1000;
      const rec = short ? 200 : 300;
      const workPace = short ? 228 + rng() * 10 : 236 + rng() * 10;
      const available = Math.max(rep + rec, distanceM - warm - targetCool);
      let reps = Math.max(2, Math.floor(available / (rep + rec)));
      while (reps > 2 && warm + reps * rep + (reps - 1) * rec + 250 > distanceM) reps -= 1;

      const segments: Segment[] = [segment(warm, 342 + rng() * 10, 138, "warmup")];
      let consumed = warm;
      for (let i = 0; i < reps; i += 1) {
        segments.push(segment(rep, workPace + (rng() - 0.5) * 6, 179, "work"));
        consumed += rep;
        if (i < reps - 1) {
          segments.push(segment(rec, 378 + rng() * 14, 148, "recover"));
          consumed += rec;
        }
      }
      const cool = distanceM - consumed;
      if (cool > 50) segments.push(segment(cool, 352 + rng() * 12, 139, "cooldown"));
      return { segments };
    }
    case "recovery":
      return { segments: [segment(distanceM, 366 + rng() * 14, 130, "steady")] };
    case "easy":
      return { segments: [segment(distanceM, 324 + rng() * 16, 141, "steady")] };
    case "steady":
      return { segments: [segment(distanceM, 305 + rng() * 12, 151, "steady")] };
    case "long":
      return { segments: [segment(distanceM, 326 + rng() * 10, 146, "steady")] };
    case "trail":
      return { segments: [segment(distanceM, 376 + rng() * 18, 145, "steady")] };
    case "progression":
      return { segments: [segment(distanceM, 348, 139, "steady")] };
    case "race_10k":
      return { segments: [segment(distanceM, 238 + rng() * 8, 177, "steady")] };
    case "race_half":
      return { segments: [segment(distanceM, 257 + rng() * 10, 169, "steady")] };
    case "race_marathon":
      return { segments: [segment(distanceM, 276 + rng() * 10, 159, "steady")] };
    default:
      return { segments: [segment(distanceM, 320, 145, "steady")] };
  }
}

function effortAt(
  u: number,
  type: WorkoutType,
  profile: WorkoutProfile,
  totalM: number,
): { paceSPerKm: number; hr: number } {
  let accumulated = 0;
  let selected = profile.segments[profile.segments.length - 1];
  for (const candidate of profile.segments) {
    if (u * totalM <= accumulated + candidate.distanceM + 1e-6) {
      selected = candidate;
      break;
    }
    accumulated += candidate.distanceM;
  }

  let pace = selected.paceSPerKm;
  let hr = selected.hr;

  switch (type) {
    case "progression":
      pace -= 72 * u;
      hr += 30 * u;
      break;
    case "long":
      pace -= 14 * (u - 0.5);
      hr += 9 * u;
      break;
    case "easy":
    case "recovery":
      pace += 4 * Math.sin(u * 21 + 0.4);
      hr += 2 * Math.sin(u * 17 + 0.3);
      break;
    case "race_10k":
      if (u > 0.84) pace += ((u - 0.84) / 0.16) * 5;
      hr += 5 * u;
      break;
    case "race_half":
      if (u > 0.8) pace += ((u - 0.8) / 0.2) * 8;
      hr += 6 * u;
      break;
    case "race_marathon":
      if (u > 0.72) pace += ((u - 0.72) / 0.28) * 16;
      hr += 8 * u;
      break;
    default:
      break;
  }

  return { paceSPerKm: pace, hr };
}

/* -------------------------------------------------------------------------- */
/* Simulación de streams                                                      */
/* -------------------------------------------------------------------------- */

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function simulateWorkout(plan: SessionPlan): RawStreamPoint[] {
  const route = ROUTES[plan.routeKey];
  const rng = mulberry32(hashSeed(plan.id, plan.dateKey, plan.workoutType, plan.name));
  const total = plan.distanceM;
  const dt = 4;
  const shape: RouteShape = {
    startPhase: rng() * TWO_PI,
    direction: rng() < 0.5 ? 1 : -1,
    wobblePhase: rng() * TWO_PI,
    wobbleScale: 0.6 + rng() * 0.7,
    loops: total / route.nominalLoopM,
  };
  const profile = buildProfile(plan.workoutType, total, rng);

  const phase = rng() * TWO_PI;
  const points: RawStreamPoint[] = [];
  let dist = 0;
  let t = 0;
  let hrState = 116 + rng() * 8;

  const makePoint = (d: number, time: number, pace: number, hr: number): RawStreamPoint => {
    const u = clamp(d / total, 0, 1);
    const [lat, lon] = routePosition(route, u, shape);
    const altitude =
      routeAltitude(route, u, shape) + (rng() - 0.5) * 0.5 + Math.sin(u * 90 + phase) * 0.15;
    const speed = 1000 / pace;
    const hrValue = clamp(hr, 98, 189);
    const cadence = clamp(
      176 + (speed - 3.0) * 9 + 1.6 * Math.sin(time / 42 + phase),
      166,
      193,
    );
    const power = clamp(
      265 + (speed - 3.0) * 88 + (hrValue - 140) * 0.8 + 6 * Math.sin(time / 55 + phase) + (rng() - 0.5) * 6,
      160,
      480,
    );
    return {
      t: round(time, 3),
      lat: round(lat, 7),
      lon: round(lon, 7),
      dist: round(d, 2),
      alt: round(altitude, 2),
      hr: round(hrValue, 1),
      cad: round(cadence, 1),
      pwr: Math.round(power),
    };
  };

  const firstEffort = effortAt(0, plan.workoutType, profile, total);
  points.push(makePoint(0, 0, firstEffort.paceSPerKm + 3, hrState));

  let guard = 0;
  while (dist < total - 0.01 && guard < 20000) {
    guard += 1;
    const u = dist / total;
    const effort = effortAt(u, plan.workoutType, profile, total);
    const pace = clamp(
      effort.paceSPerKm + 2.4 * Math.sin(t / 38 + phase) + (rng() - 0.5) * 2.2,
      205,
      470,
    );
    const speed = 1000 / pace;
    const stepDist = Math.min(speed * dt, total - dist);
    const stepTime = stepDist / speed;

    hrState += (effort.hr - hrState) * (1 - Math.exp(-stepTime / 32));
    hrState += (rng() - 0.5) * 0.9 + 1.2 * Math.sin(t / 95 + phase);

    dist += stepDist;
    t += stepTime;
    points.push(makePoint(dist, t, pace, hrState));
  }

  return points;
}

/* -------------------------------------------------------------------------- */
/* Construcción del dataset                                                   */
/* -------------------------------------------------------------------------- */

function buildDemoDataset(now: Date): DemoDataset {
  const nowMs = now.getTime();
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0),
  );

  const engineSettings = settingsRecordToEngine({
    ...DEFAULT_USER_SETTINGS,
    user_id: DEMO_USER_ID,
  });
  const settingsRecord: UserSettingsRecord = {
    ...engineToSettingsRecord(DEMO_USER_ID, engineSettings),
    updated_at: now.toISOString(),
  };

  const plans = buildSchedule(todayStart, nowMs).sort(
    (a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.name.localeCompare(b.name),
  );

  const activities: ActivityRecord[] = [];
  const details = new Map<string, ActivityDetail>();

  plans.forEach((plan, index) => {
    const id = `demo-${String(index + 1).padStart(4, "0")}`;
    const withId: SessionPlan = { ...plan, id };
    const points = simulateWorkout(withId);
    const metrics = computeActivityMetrics(points, engineSettings);
    const summary = metrics.summary;
    const columns = metrics.streams.columns;
    const geojson = buildLineStringGeoJson(columns.lat, columns.lon);
    const bbox = geojson ? computeBbox(columns.lat, columns.lon) : null;
    const startedAtIso = plan.startedAt.toISOString();
    const sportType = plan.workoutType === "trail" ? "trail_running" : "running";
    const timestampIso = now.toISOString();

    const metadata: Record<string, unknown> = {
      demo: true,
      workoutType: plan.workoutType,
      route: ROUTES[plan.routeKey].name,
      notes: plan.notes,
      description: plan.notes,
    };

    const activity: ActivityRecord = {
      id,
      user_id: DEMO_USER_ID,
      source: "fit",
      external_id: null,
      file_hash: null,
      name: plan.name,
      sport_type: sportType,
      started_at: startedAtIso,
      timezone: "UTC",
      elapsed_time_s: Math.round(summary.elapsedTimeS),
      moving_time_s: Math.round(summary.movingTimeS),
      distance_m: round(summary.distanceM, 1),
      distance_rounded: Math.round(summary.distanceM),
      elevation_gain_m: round(summary.elevationGainM, 1),
      elevation_loss_m: round(summary.elevationLossM, 1),
      min_elev_m: summary.minElevM === null ? null : round(summary.minElevM, 1),
      max_elev_m: summary.maxElevM === null ? null : round(summary.maxElevM, 1),
      avg_pace_s_km: summary.avgPaceSPerKm === null ? null : round(summary.avgPaceSPerKm, 1),
      avg_gap_s_km: summary.avgGapSPerKm === null ? null : round(summary.avgGapSPerKm, 1),
      avg_hr: summary.avgHr === null ? null : round(summary.avgHr, 1),
      max_hr: summary.maxHr === null ? null : round(summary.maxHr, 1),
      avg_cadence_spm: summary.avgCadence === null ? null : round(summary.avgCadence, 1),
      avg_power_w: summary.avgPower === null ? null : round(summary.avgPower, 1),
      avg_stride_m: summary.avgStrideM === null ? null : round(summary.avgStrideM, 2),
      trimp: summary.trimp === null ? null : round(summary.trimp, 1),
      rtss: round(summary.rtss, 1),
      aerobic_decoupling_pct:
        summary.aerobicDecouplingPct === null ? null : round(summary.aerobicDecouplingPct, 2),
      bbox,
      storage_path: null,
      metadata,
      created_at: timestampIso,
      updated_at: timestampIso,
    };

    const streamRecord: ActivityStreamRecord = {
      activity_id: id,
      user_id: DEMO_USER_ID,
      points_json: columns,
      splits_km: metrics.splits,
      best_efforts: metrics.bestEfforts,
      zones: metrics.zones,
      grade_distribution: metrics.gradeDistribution,
      created_at: timestampIso,
      updated_at: timestampIso,
    };

    activities.push(activity);
    details.set(id, { activity, streams: streamRecord, isDemo: true });
  });

  activities.sort(
    (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || a.id.localeCompare(b.id),
  );

  return {
    todayKey: utcDateKey(now),
    generatedAt: now.toISOString(),
    activities,
    details,
    settings: settingsRecord,
    engineSettings,
  };
}

/* -------------------------------------------------------------------------- */
/* Caché por proceso                                                          */
/* -------------------------------------------------------------------------- */

interface DemoGlobalCache {
  __overpulseDemoCache?: { key: string; data: DemoDataset };
}

export function getDemoDataset(): DemoDataset {
  const now = new Date();
  const key = utcDateKey(now);
  const globalCache = globalThis as unknown as DemoGlobalCache;
  const cached = globalCache.__overpulseDemoCache;
  if (cached && cached.key === key) return cached.data;

  const data = buildDemoDataset(now);
  globalCache.__overpulseDemoCache = { key, data };
  return data;
}

/** Solo para tests: construye el dataset con una fecha fija. */
export function buildDemoDatasetForDate(now: Date): DemoDataset {
  return buildDemoDataset(now);
}
