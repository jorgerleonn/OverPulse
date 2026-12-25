-- ============================================================================
-- OverPulse · 001 · Esquema canónico self-hosted (Postgres + PostGIS)
-- ============================================================================
-- Sin Supabase: usuarios, sesiones y tokens viven en este PostgreSQL. El
-- acceso a datos se hace desde los Route Handlers / Server Components con
-- `pg` (DATABASE_URL); la propiedad por `user_id` se comprueba en cada
-- consulta y la base de datos solo debe ser accesible por la red privada
-- (Tailscale / docker network), nunca expuesta a Internet.
-- ============================================================================

create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Utilidad: updated_at automático
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- users + sessions (auth local con email/contraseña y cookie httpOnly)
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists users_email_lower_uidx
  on public.users (lower(email));

drop trigger if exists users_set_updated_at on public.users;
create trigger users_set_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

-- La cookie contiene un token aleatorio; en BD solo se guarda su SHA-256.
create table if not exists public.sessions (
  token_hash text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists sessions_user_idx on public.sessions (user_id);
create index if not exists sessions_expires_idx on public.sessions (expires_at);

-- ---------------------------------------------------------------------------
-- activities
-- ---------------------------------------------------------------------------
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  source text not null check (source in ('fit', 'strava_api')),
  external_id text,
  file_hash text,
  name text not null default 'Carrera',
  sport_type text not null default 'running',
  started_at timestamptz not null,
  timezone text,
  elapsed_time_s integer not null default 0 check (elapsed_time_s >= 0),
  moving_time_s integer not null default 0 check (moving_time_s >= 0),
  distance_m real not null default 0 check (distance_m >= 0),
  distance_rounded integer generated always as (round(distance_m::numeric)::integer) stored,
  elevation_gain_m real not null default 0 check (elevation_gain_m >= 0),
  elevation_loss_m real not null default 0 check (elevation_loss_m >= 0),
  min_elev_m real,
  max_elev_m real,
  avg_pace_s_km real,
  avg_gap_s_km real,
  avg_hr real,
  max_hr real,
  avg_cadence_spm real,
  avg_power_w real,
  avg_stride_m real,
  trimp real,
  rtss real,
  aerobic_decoupling_pct real,
  geom_full public.geometry(LineString, 4326),
  geom_simplified public.geometry(LineString, 4326),
  bbox jsonb,
  storage_path text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.activities is 'Actividades normalizadas (FIT local o Strava API). Propiedad por user_id verificada en la capa de datos.';
comment on column public.activities.geom_simplified is 'LineString simplificada (~10-15 m) para heatmap y consultas rápidas.';
comment on column public.activities.metadata is 'Metadatos extra: notas, nombre original, dispositivo, flags de importación...';

create index if not exists activities_user_started_idx
  on public.activities (user_id, started_at desc);

create index if not exists activities_geom_simplified_gist
  on public.activities using gist (geom_simplified);

create index if not exists activities_geom_full_gist
  on public.activities using gist (geom_full);

create index if not exists activities_user_sport_idx
  on public.activities (user_id, sport_type);

-- Deduplicación obligatoria:
-- 1) hash SHA-256 del .fit crudo por usuario
create unique index if not exists activities_user_file_hash_uidx
  on public.activities (user_id, file_hash)
  where file_hash is not null;

-- 2) identificador externo (Strava) único por usuario y fuente
create unique index if not exists activities_user_source_external_uidx
  on public.activities (user_id, source, external_id)
  where external_id is not null;

-- 3) misma salida (inicio + distancia redondeada) por usuario
create unique index if not exists activities_user_started_distance_uidx
  on public.activities (user_id, started_at, distance_rounded);

drop trigger if exists activities_set_updated_at on public.activities;
create trigger activities_set_updated_at
  before update on public.activities
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- activity_streams (1:1 con activities)
-- ---------------------------------------------------------------------------
create table if not exists public.activity_streams (
  activity_id uuid primary key references public.activities (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  points_json jsonb not null default '{}'::jsonb,
  splits_km jsonb not null default '[]'::jsonb,
  best_efforts jsonb not null default '[]'::jsonb,
  zones jsonb not null default '{}'::jsonb,
  grade_distribution jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.activity_streams is 'Streams columnares compactos (t, lat, lon, dist, alt, alt_smooth, vel, grade, hr, cad, pwr, gap_pace), splits, best efforts y zonas.';

create index if not exists activity_streams_user_idx
  on public.activity_streams (user_id);

drop trigger if exists activity_streams_set_updated_at on public.activity_streams;
create trigger activity_streams_set_updated_at
  before update on public.activity_streams
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- user_settings
-- ---------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references public.users (id) on delete cascade,
  max_hr integer not null default 190 check (max_hr between 120 and 240),
  rest_hr integer not null default 55 check (rest_hr between 30 and 200),
  threshold_pace_s_km real not null default 270 check (threshold_pace_s_km between 150 and 900),
  hr_zones jsonb,
  pace_zones jsonb,
  min_moving_speed_ms real not null default 0.8 check (min_moving_speed_ms between 0.1 and 3),
  elev_smooth_window integer not null default 5 check (elev_smooth_window between 1 and 51),
  elev_hysteresis_m real not null default 2.0 check (elev_hysteresis_m between 0 and 20),
  grade_window_m real not null default 30 check (grade_window_m between 5 and 250),
  units text not null default 'km' check (units in ('km', 'mi')),
  updated_at timestamptz not null default now()
);

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

-- Crea ajustes por defecto al registrarse.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_user_created on public.users;
create trigger on_user_created
  after insert on public.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- strava_connections (solo servidor; nunca enviada al cliente)
-- ---------------------------------------------------------------------------
create table if not exists public.strava_connections (
  user_id uuid primary key references public.users (id) on delete cascade,
  athlete_id bigint not null,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  last_synced_at timestamptz,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.strava_connections is 'Tokens OAuth de Strava. Solo se leen/escriben desde Route Handlers de servidor; nunca se exponen al cliente.';

drop trigger if exists strava_connections_set_updated_at on public.strava_connections;
create trigger strava_connections_set_updated_at
  before update on public.strava_connections
  for each row execute function public.set_updated_at();
