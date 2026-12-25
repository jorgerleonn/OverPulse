/* Tipos compartidos de la integración Strava (sin secretos ni server-only). */

export interface StravaRateLimit {
  /** Límites por ventana: [corto plazo (15 min), diario]. */
  limit: number[];
  /** Uso actual: [corto plazo, diario]. */
  usage: number[];
}

export interface StravaStatus {
  /** STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET presentes. */
  configured: boolean;
  /** El servidor tiene que custodiar tokens (base de datos accesible). */
  serverReady: boolean;
  connected: boolean;
  athleteId: number | null;
  lastSyncedAt: string | null;
  expiresAt: string | null;
  scope: string | null;
  activityCount: number;
}

export interface StravaActivityListItem {
  id: number;
  name?: string;
  sport_type?: string;
  type?: string;
  start_date?: string;
  start_date_local?: string;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  total_elevation_gain?: number;
  average_speed?: number;
  max_speed?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_watts?: number;
  manual?: boolean;
  trainer?: boolean;
  commute?: boolean;
}

export interface StravaActivityDetail extends StravaActivityListItem {
  description?: string | null;
  calories?: number;
  device_name?: string | null;
  gear_id?: string | null;
  timezone?: string | null;
  private?: boolean;
  kilojoules?: number;
  average_temp?: number | null;
  has_heartrate?: boolean;
}

export interface StravaSyncBatchResponse {
  ok: true;
  mode: "incremental" | "range";
  page: number;
  offset: number;
  nextOffset: number;
  hasMoreOnPage: boolean;
  hasNextPage: boolean;
  done: boolean;
  processed: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
  rateLimit: StravaRateLimit;
  lastSyncedAt: string | null;
}

export interface StravaErrorResponse {
  error: string;
  retryAfterSeconds?: number;
  rateLimit?: StravaRateLimit;
}
