-- ============================================================================
-- OverPulse · 004 · Storage privado `raw-fits`
-- Estructura obligatoria: {user_id}/{activity_id}/{filename}
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('raw-fits', 'raw-fits', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

-- Lectura: solo objetos dentro de la carpeta del usuario autenticado.
drop policy if exists "raw_fits_select_own" on storage.objects;
create policy "raw_fits_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'raw-fits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Subida
drop policy if exists "raw_fits_insert_own" on storage.objects;
create policy "raw_fits_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'raw-fits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Actualización
drop policy if exists "raw_fits_update_own" on storage.objects;
create policy "raw_fits_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'raw-fits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'raw-fits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Borrado
drop policy if exists "raw_fits_delete_own" on storage.objects;
create policy "raw_fits_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'raw-fits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
