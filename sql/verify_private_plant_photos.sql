-- ==============================================================================
-- Verification Script: sql/verify_private_plant_photos.sql
-- Purpose: Run read-only checks in Supabase SQL Editor AFTER applying
--          supabase/migrations/20261204000000_private_plant_photos.sql to verify
--          bucket privacy and the complete storage.objects RLS policy set.
--          Raises an exception if ANY security invariant fails.
-- ==============================================================================

-- 1. Display bucket visibility (public MUST be false)
select id, name, public
  from storage.buckets
 where id = 'plant-photos';

-- 2. Display ALL storage.objects policies (unfiltered, so broad policies are visible)
select policyname, cmd, permissive, roles, qual, with_check
  from pg_policies
 where schemaname = 'storage'
   and tablename = 'objects'
 order by cmd, policyname;

-- 3. Independent fail-closed verification assertions (raises exception on any mismatch)
do $$
declare
  is_public boolean;
  rls_enabled boolean;
  broad_or_anon integer;
  total_applicable integer;
  select_ok integer;
  insert_ok integer;
  update_ok integer;
  delete_ok integer;
begin
  -- Bucket must exist and be private
  select public into is_public
    from storage.buckets
   where id = 'plant-photos';
  if is_public is distinct from false then
    raise exception 'VERIFY_FAIL: plant-photos bucket must be private (public=false), got %', is_public;
  end if;

  -- RLS must be enabled on storage.objects
  select c.relrowsecurity into rls_enabled
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'storage'
     and c.relname = 'objects';
  if rls_enabled is distinct from true then
    raise exception 'VERIFY_FAIL: RLS is not enabled on storage.objects';
  end if;

  -- No broad, public, or anon policy may apply to storage.objects / plant-photos
  select count(*) into broad_or_anon
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and (
       (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
       or (
         (
           coalesce(qual, '') ilike '%plant-photos%'
           or coalesce(with_check, '') ilike '%plant-photos%'
           or (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
         )
         and (
           roles::text[] <> array['authenticated']
           or permissive <> 'PERMISSIVE'
         )
       )
     );
  if broad_or_anon > 0 then
    raise exception 'VERIFY_FAIL: found % broad, public/anon, or non-authenticated storage.objects policy(ies)', broad_or_anon;
  end if;

  -- Exactly 4 policies may cover plant-photos
  select count(*) into total_applicable
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and (
       coalesce(qual, '') ilike '%plant-photos%'
       or coalesce(with_check, '') ilike '%plant-photos%'
       or (coalesce(qual, '') not ilike '%bucket_id =%' and coalesce(with_check, '') not ilike '%bucket_id =%')
     );
  if total_applicable <> 4 then
    raise exception 'VERIFY_FAIL: expected 4 plant-photos policies, found %', total_applicable;
  end if;

  -- Verify exact 4 intended owner-scoped policies by name, cmd, role, and expressions
  select count(*) into select_ok
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'Users can view their own plant photos'
     and cmd = 'SELECT' and roles::text[] = array['authenticated']
     and qual ilike '%plant-photos%' and qual ilike '%foldername%' and qual ilike '%auth.uid()%';
  if select_ok <> 1 then
    raise exception 'VERIFY_FAIL: missing or invalid SELECT owner policy';
  end if;

  select count(*) into insert_ok
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'Users can upload their own plant photos'
     and cmd = 'INSERT' and roles::text[] = array['authenticated']
     and with_check ilike '%plant-photos%' and with_check ilike '%foldername%' and with_check ilike '%auth.uid()%';
  if insert_ok <> 1 then
    raise exception 'VERIFY_FAIL: missing or invalid INSERT owner policy';
  end if;

  select count(*) into update_ok
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'Users can update their own plant photos'
     and cmd = 'UPDATE' and roles::text[] = array['authenticated']
     and qual ilike '%plant-photos%' and qual ilike '%foldername%' and qual ilike '%auth.uid()%'
     and with_check ilike '%plant-photos%' and with_check ilike '%foldername%' and with_check ilike '%auth.uid()%';
  if update_ok <> 1 then
    raise exception 'VERIFY_FAIL: missing or invalid UPDATE owner policy (must check both USING and WITH CHECK)';
  end if;

  select count(*) into delete_ok
    from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'Users can delete their own plant photos'
     and cmd = 'DELETE' and roles::text[] = array['authenticated']
     and qual ilike '%plant-photos%' and qual ilike '%foldername%' and qual ilike '%auth.uid()%';
  if delete_ok <> 1 then
    raise exception 'VERIFY_FAIL: missing or invalid DELETE owner policy';
  end if;

  raise notice 'VERIFY_PASS: plant-photos is private, RLS enabled, 4 owner-scoped authenticated policies verified.';
end $$;

-- 4. Post-migration two-account verification checklist (run against live project):
--    a) Anonymous GET https://<project>.supabase.co/storage/v1/object/public/plant-photos/<uid>/<file> -> HTTP 400/404 (not readable)
--    b) User A createSignedUrl('<userA_uid>/<file>') -> signed URL works (HTTP 200)
--    c) User B createSignedUrl('<userA_uid>/<file>') -> denied by RLS / not found
--    d) User B storage.from('plant-photos').list('<userA_uid>') -> returns []
--    e) User B storage.from('plant-photos').upload('<userA_uid>/x.jpg', ...) -> denied by INSERT WITH CHECK
--    f) User B storage.from('plant-photos').remove(['<userA_uid>/<file>']) -> cannot delete User A objects
