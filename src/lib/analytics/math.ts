/** Utilidades matemáticas puras compartidas por el motor de análisis. */

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function roundTo(value: number, decimals = 0): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Redondea preservando `null`. */
export function roundNullable(value: number | null, decimals = 0): number | null {
  return value === null || !Number.isFinite(value) ? null : roundTo(value, decimals);
}

/** Primer índice cuyo valor es >= target (array ordenado ascendente). */
export function lowerBound(values: ArrayLike<number>, target: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Interpolación lineal de `ys` en `x` sobre una abscisa `xs` no decreciente.
 * Devuelve `null` si `x` cae fuera del dominio o si no hay datos.
 */
export function interpolateLinear(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  x: number,
): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return null;
  if (x < xs[0] - 1e-9 || x > xs[n - 1] + 1e-9) return null;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];

  const hi = lowerBound(xs, x);
  const lo = Math.max(0, hi - 1);
  const x0 = xs[lo];
  const x1 = xs[Math.min(hi, n - 1)];
  if (x1 === x0) return ys[Math.min(hi, n - 1)];
  const t = clamp((x - x0) / (x1 - x0), 0, 1);
  return lerp(ys[lo], ys[Math.min(hi, n - 1)], t);
}

/**
 * Interpola un valor potencialmente nulo entre dos muestras. Si un extremo es
 * nulo se usa el otro; si ambos lo son, devuelve `null`.
 */
export function lerpNullable(a: number | null, b: number | null, t: number): number | null {
  if (a === null && b === null) return null;
  if (a === null) return b;
  if (b === null) return a;
  return lerp(a, b, t);
}

/** Media aritmética simple; `null` si no hay valores. */
export function mean(values: ArrayLike<number>): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (Number.isFinite(value)) {
      sum += value;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/** Mediana de un array de números (no muta la entrada). */
export function median(values: ArrayLike<number>): number | null {
  const clean: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (Number.isFinite(values[i])) clean.push(values[i]);
  }
  if (clean.length === 0) return null;
  clean.sort((a, b) => a - b);
  const mid = clean.length >> 1;
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

/** Cuantil por interpolación lineal (p en [0, 1]). No muta la entrada. */
export function quantile(values: ArrayLike<number>, p: number): number | null {
  const clean: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (Number.isFinite(values[i])) clean.push(values[i]);
  }
  if (clean.length === 0) return null;
  clean.sort((a, b) => a - b);
  if (clean.length === 1) return clean[0];
  const pos = clamp(p, 0, 1) * (clean.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lerp(clean[lo], clean[hi], pos - lo);
}

/** Fecha UTC `YYYY-MM-DD` a partir de un Date o ISO string. */
export function toUtcDateKey(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/** Suma `days` días a una clave `YYYY-MM-DD` (sin problemas de DST). */
export function addUtcDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Diferencia en días entre dos claves `YYYY-MM-DD`. */
export function diffUtcDays(fromKey: string, toKey: string): number {
  const toMs = Date.parse(`${toKey}T00:00:00.000Z`);
  const fromMs = Date.parse(`${fromKey}T00:00:00.000Z`);
  if (!Number.isFinite(toMs) || !Number.isFinite(fromMs)) return 0;
  return Math.round((toMs - fromMs) / 86_400_000);
}
