-- ==============================================================================
-- Migration: 20261204000000_private_plant_photos.sql
-- Description: Switch the 'plant-photos' Supabase Storage bucket to private,
--              drop ALL legacy public-read and folderless upload policies found
--              in live production, enforce owner-only authenticated policies across
--              SELECT/INSERT/UPDATE/DELETE, and fail-closed assert the final set.
--
-- Pre-migration live audit on rkaawupaxlfdovpkrugp (2026-12-04) found 6 policies:
--   - "Public read access for plant photos" (SELECT, {public})
--   - "Anyone can view plant photos" (SELECT, {public})
--   - "Authenticated users can upload photos" (INSERT, {public}, no folder check)
--   - "Users can upload their own plant photos" (INSERT, {authenticated})
--   - "Users can update their own plant photos" (UPDATE, {authenticated}, no WITH CHECK)
--   - "Users can delete their own plant photos" (DELETE, {authenticated})
--
-- ROLLOUT ORDER (DO NOT RUN OUT OF ORDER):
--   1. Deploy Batch 1 client and server build first so active clients upload
--      canonical refs (`storage://plant-photos/...`) and resolve both canonical
--      paths and legacy `.../object/public/plant-photos/...` URLs via signed URLs.
--   2. Then execute this SQL file in the Supabase Dashboard SQL editor.
--   Applying this SQL before step 1 will break display of legacy photo URLs.
-- ==============================================================================

begin;

-- 1. Make bucket private so unauthenticated public object URLs stop working
update storage.buckets
   set public = false
 where id = 'plant-photos';

-- 2. Explicitly drop ALL legacy public-read and folderless policies found live
drop policy if exists "Public read access for plant photos" on storage.objects;
drop policy if exists "Anyone can view plant photos" on storage.objects;
drop policy if exists "Authenticated users can upload photos" on storage.objects;

-- 3. Drop and re-create all four owner-scoped authenticated policies cleanly
drop policy if exists "Users can view their own plant photos" on storage.objects;
create policy "Users can view their own plant photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'plant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can upload their own plant photos" on storage.objects;
create policy "Users can upload their own plant photos"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'plant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can update their own plant photos" on storage.objects;
create policy "Users can update their own plant photos"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'plant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'plant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete their own plant photos" on storage.objects;
create policy "Users can delete their own plant photos"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'plant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4. Post-change fail-closed assertions inside the migration transaction:
--    abort and roll back if RLS is disabled, if the bucket is still public,
--    if ANY broad storage.objects policy lacks a single-bucket lock, or if any
--    policy applicable to 'plant-photos' allows public/anon, lacks folder
--    ownership, or lacks UPDATE WITH CHECK.
do $$
declare
  rls_enabled boolean;
  is_public boolean;
  insecure_count integer;
  total_count integer;
begin
  select c.relrowsecurity into rls_enabled
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'storage'
     and c.relname = 'objects';

  if rls_enabled is distinct from true then
    raise exception 'RLS must be enabled on storage.objects';
  end if;

  select public into is_public
    from storage.buckets
   where id = 'plant-photos';

  if is_public is distinct from false then
    raise exception 'plant-photos bucket must be private (public = false), got %', is_public;
  end if;

  select count(*) into insecure_count
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and (
       -- Catch broad policies that do not lock to a specific bucket_id
       (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
       or (
         (
           coalesce(qual, '') ilike '%plant-photos%'
           or coalesce(with_check, '') ilike '%plant-photos%'
           or (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
         )
         and (
           'public' = any(roles::text[])
           or 'anon' = any(roles::text[])
           or (coalesce(qual, '') not ilike '%foldername%' and coalesce(with_check, '') not ilike '%foldername%')
           or (cmd = 'UPDATE' and coalesce(with_check, '') not ilike '%foldername%')
         )
       )
     );

  if insecure_count > 0 then
    raise exception 'Found % broad or insecure storage.objects policy(ies) remaining', insecure_count;
  end if;

  select count(*) into total_count
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and (
       coalesce(qual, '') ilike '%plant-photos%'
       or coalesce(with_check, '') ilike '%plant-photos%'
       or (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
     );

  if total_count <> 4 then
    raise exception 'Expected exactly 4 storage.objects policies covering plant-photos, found %', total_count;
  end if;
end $$;

commit;
