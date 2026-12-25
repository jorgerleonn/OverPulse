-- ============================================================================
-- OverPulse · 002 · Row Level Security
-- ============================================================================

alter table public.activities enable row level security;
alter table public.activity_streams enable row level security;
alter table public.user_settings enable row level security;
alter table public.strava_connections enable row level security;

-- ---------------------------------------------------------------------------
-- activities
-- ---------------------------------------------------------------------------
drop policy if exists "activities_select_own" on public.activities;
create policy "activities_select_own"
  on public.activities for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "activities_insert_own" on public.activities;
create policy "activities_insert_own"
  on public.activities for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "activities_update_own" on public.activities;
create policy "activities_update_own"
  on public.activities for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "activities_delete_own" on public.activities;
create policy "activities_delete_own"
  on public.activities for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- activity_streams (debe pertenecer a una actividad del propio usuario)
-- ---------------------------------------------------------------------------
drop policy if exists "activity_streams_select_own" on public.activity_streams;
create policy "activity_streams_select_own"
  on public.activity_streams for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_streams.activity_id and a.user_id = (select auth.uid())
    )
  );

drop policy if exists "activity_streams_insert_own" on public.activity_streams;
create policy "activity_streams_insert_own"
  on public.activity_streams for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_streams.activity_id and a.user_id = (select auth.uid())
    )
  );

drop policy if exists "activity_streams_update_own" on public.activity_streams;
create policy "activity_streams_update_own"
  on public.activity_streams for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_streams.activity_id and a.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_streams.activity_id and a.user_id = (select auth.uid())
    )
  );

drop policy if exists "activity_streams_delete_own" on public.activity_streams;
create policy "activity_streams_delete_own"
  on public.activity_streams for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_streams.activity_id and a.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- user_settings
-- ---------------------------------------------------------------------------
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own"
  on public.user_settings for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own"
  on public.user_settings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own"
  on public.user_settings for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- strava_connections: RLS activo y SIN políticas.
-- Además se revocan privilegios de tabla para anon/authenticated.
-- Solo service_role (que salta RLS) puede leer/escribir desde Route Handlers.
-- ---------------------------------------------------------------------------
revoke all on table public.strava_connections from public, anon, authenticated;
