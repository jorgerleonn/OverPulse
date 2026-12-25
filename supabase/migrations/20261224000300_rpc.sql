-- ============================================================================
-- OverPulse · 003 · RPCs PostGIS
-- ============================================================================

-- ---------------------------------------------------------------------------
-- set_activity_geometry: guarda geom_full y calcula geom_simplified
-- (~0.0001º ≈ 11 m) + bbox. Security invoker: RLS se aplica igualmente.
-- ---------------------------------------------------------------------------
create or replace function public.set_activity_geometry(
  p_activity_id uuid,
  p_geojson jsonb,
  p_tolerance double precision default 0.0001
)
returns boolean
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_geom extensions.geometry;
  v_simplified extensions.geometry;
  v_tolerance double precision := greatest(least(coalesce(p_tolerance, 0.0001), 0.01), 0.00001);
  v_bbox jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if p_geojson is null or p_geojson ->> 'type' is distinct from 'LineString' then
    raise exception 'p_geojson must be a GeoJSON LineString' using errcode = '22023';
  end if;

  v_geom := st_force2d(st_setsrid(st_geomfromgeojson(p_geojson::text), 4326));

  if st_npoints(v_geom) < 2 then
    raise exception 'LineString requires at least 2 points' using errcode = '22023';
  end if;

  v_simplified := st_simplifypreservetopology(v_geom, v_tolerance);

  v_bbox := jsonb_build_object(
    'minLat', st_ymin(box3d(v_geom)),
    'maxLat', st_ymax(box3d(v_geom)),
    'minLon', st_xmin(box3d(v_geom)),
    'maxLon', st_xmax(box3d(v_geom))
  );

  update public.activities
  set
    geom_full = v_geom,
    geom_simplified = v_simplified,
    bbox = v_bbox
  where id = p_activity_id
    and user_id = v_uid;

  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- get_heatmap_geojson: FeatureCollection filtrada por viewport + filtros.
-- Security invoker + auth.uid(): cada usuario solo ve sus geometrías.
-- ---------------------------------------------------------------------------
create or replace function public.get_heatmap_geojson(
  p_min_lat double precision,
  p_max_lat double precision,
  p_min_lon double precision,
  p_max_lon double precision,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_min_distance_m double precision default null,
  p_max_distance_m double precision default null,
  p_min_elevation_m double precision default null,
  p_max_elevation_m double precision default null,
  p_sport_type text default null,
  p_limit integer default 750
)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with bounds as (
    select st_makeenvelope(p_min_lon, p_min_lat, p_max_lon, p_max_lat, 4326) as env
  ),
  filtered as (
    select
      a.id,
      a.name,
      a.sport_type,
      a.started_at,
      a.distance_m,
      a.elevation_gain_m,
      a.geom_simplified
    from public.activities a
    cross join bounds b
    where a.user_id = (select auth.uid())
      and a.geom_simplified is not null
      and (p_date_from is null or a.started_at >= p_date_from)
      and (p_date_to is null or a.started_at <= p_date_to)
      and (p_min_distance_m is null or a.distance_m >= p_min_distance_m)
      and (p_max_distance_m is null or a.distance_m <= p_max_distance_m)
      and (p_min_elevation_m is null or a.elevation_gain_m >= p_min_elevation_m)
      and (p_max_elevation_m is null or a.elevation_gain_m <= p_max_elevation_m)
      and (p_sport_type is null or a.sport_type = p_sport_type)
      and a.geom_simplified && b.env
      and st_intersects(a.geom_simplified, b.env)
    order by a.started_at desc
    limit greatest(1, least(coalesce(p_limit, 750), 2000))
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'type', 'Feature',
          'id', f.id,
          'geometry', st_asgeojson(f.geom_simplified)::jsonb,
          'properties', jsonb_build_object(
            'id', f.id,
            'name', f.name,
            'sport_type', f.sport_type,
            'started_at', f.started_at,
            'distance_m', f.distance_m,
            'elevation_gain_m', f.elevation_gain_m
          )
        )
        order by f.started_at desc
      ),
      '[]'::jsonb
    )
  )
  from filtered f;
$$;

-- ---------------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------------
revoke all on function public.set_activity_geometry(uuid, jsonb, double precision) from public, anon;
grant execute on function public.set_activity_geometry(uuid, jsonb, double precision) to authenticated, service_role;

revoke all on function public.get_heatmap_geojson(
  double precision, double precision, double precision, double precision,
  timestamptz, timestamptz, double precision, double precision,
  double precision, double precision, text, integer
) from public, anon;
grant execute on function public.get_heatmap_geojson(
  double precision, double precision, double precision, double precision,
  timestamptz, timestamptz, double precision, double precision,
  double precision, double precision, text, integer
) to authenticated, service_role;
