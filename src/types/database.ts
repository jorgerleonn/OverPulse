import type {
  ActivitySource,
  Bbox,
  BestEffort,
  GradeBucket,
  HrZoneDefinition,
  PaceZoneDefinition,
  Split,
  StreamColumns,
  Units,
  ZoneSummary,
} from "@/lib/analytics/types";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ActivityRow = {
  id: string;
  user_id: string;
  source: ActivitySource;
  external_id: string | null;
  file_hash: string | null;
  name: string;
  sport_type: string;
  started_at: string;
  timezone: string | null;
  elapsed_time_s: number;
  moving_time_s: number;
  distance_m: number;
  distance_rounded: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  min_elev_m: number | null;
  max_elev_m: number | null;
  avg_pace_s_km: number | null;
  avg_gap_s_km: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence_spm: number | null;
  avg_power_w: number | null;
  avg_stride_m: number | null;
  trimp: number | null;
  rtss: number | null;
  aerobic_decoupling_pct: number | null;
  geom_full: unknown | null;
  geom_simplified: unknown | null;
  bbox: Bbox | null;
  storage_path: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type ActivityInsert = Partial<ActivityRow> &
  Pick<
    ActivityRow,
    | "user_id"
    | "source"
    | "name"
    | "sport_type"
    | "started_at"
    | "elapsed_time_s"
    | "moving_time_s"
    | "distance_m"
    | "elevation_gain_m"
    | "elevation_loss_m"
  >;

export type ActivityUpdate = Partial<ActivityRow>;

export type ActivityStreamRow = {
  activity_id: string;
  user_id: string;
  points_json: StreamColumns;
  splits_km: Split[];
  best_efforts: BestEffort[];
  zones: ZoneSummary;
  grade_distribution: GradeBucket[];
  created_at: string;
  updated_at: string;
};

export type ActivityStreamInsert = Partial<ActivityStreamRow> &
  Pick<ActivityStreamRow, "activity_id" | "user_id" | "points_json">;

export type ActivityStreamUpdate = Partial<ActivityStreamRow>;

export type UserSettingsRow = {
  user_id: string;
  max_hr: number;
  rest_hr: number;
  threshold_pace_s_km: number;
  hr_zones: HrZoneDefinition[] | null;
  pace_zones: PaceZoneDefinition[] | null;
  min_moving_speed_ms: number;
  elev_smooth_window: number;
  elev_hysteresis_m: number;
  grade_window_m: number;
  units: Units;
  updated_at: string;
};

export type UserSettingsInsert = Partial<UserSettingsRow> & Pick<UserSettingsRow, "user_id">;

export type StravaConnectionRow = {
  user_id: string;
  athlete_id: number;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  last_synced_at: string | null;
  scope: string | null;
  created_at: string;
  updated_at: string;
};

export type StravaConnectionInsert = Partial<StravaConnectionRow> &
  Pick<StravaConnectionRow, "user_id" | "athlete_id" | "access_token" | "refresh_token" | "expires_at">;

export type HeatmapArgs = {
  p_min_lat: number;
  p_max_lat: number;
  p_min_lon: number;
  p_max_lon: number;
  p_date_from?: string | null;
  p_date_to?: string | null;
  p_min_distance_m?: number | null;
  p_max_distance_m?: number | null;
  p_min_elevation_m?: number | null;
  p_max_elevation_m?: number | null;
  p_sport_type?: string | null;
  p_limit?: number | null;
};

type TableDef<Row, Insert> = {
  Row: Row;
  Insert: Insert;
  Update: Partial<Row>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      activities: TableDef<ActivityRow, ActivityInsert>;
      activity_streams: TableDef<ActivityStreamRow, ActivityStreamInsert>;
      user_settings: TableDef<UserSettingsRow, UserSettingsInsert>;
      strava_connections: TableDef<StravaConnectionRow, StravaConnectionInsert>;
    };
    Views: { [_ in never]: never };
    Functions: {
      get_heatmap_geojson: {
        Args: HeatmapArgs;
        Returns: Json;
      };
      set_activity_geometry: {
        Args: {
          p_activity_id: string;
          p_geojson: Json;
          p_tolerance?: number;
        };
        Returns: boolean;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
