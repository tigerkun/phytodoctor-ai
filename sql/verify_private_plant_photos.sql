-- ==============================================================================
-- Verification Script: sql/verify_private_plant_photos.sql
-- Purpose: Run read-only checks in Supabase SQL Editor AFTER applying
--          supabase/migrations/20261204000000_private_plant_photos.sql to verify
--          bucket privacy and the complete storage.objects RLS policy set.
-- ==============================================================================

-- 1. Confirm bucket exists and is private (public MUST be false)
select id, name, public
  from storage.buckets
 where id = 'plant-photos';

-- 2. Inspect ALL storage.objects policies (unfiltered, so broad policies without 'plant-photos' are also visible)
--    Expected: ONLY four policies ("Users can view/upload/update/delete their own plant photos"),
--    all scoped to roles = '{authenticated}' and foldername[1] = auth.uid()::text,
--    with NO "Public read access for plant photos", "Anyone can view plant photos",
--    or "Authenticated users can upload photos" remaining.
select policyname, cmd, permissive, roles, qual, with_check
  from pg_policies
 where schemaname = 'storage'
   and tablename = 'objects'
 order by cmd, policyname;

-- 3. Post-migration two-account verification checklist (run against live project):
--    a) Anonymous GET https://<project>.supabase.co/storage/v1/object/public/plant-photos/<uid>/<file> -> HTTP 400/404 (not readable)
--    b) User A createSignedUrl('<userA_uid>/<file>') -> signed URL works (HTTP 200)
--    c) User B createSignedUrl('<userA_uid>/<file>') -> denied by RLS / not found
--    d) User B storage.from('plant-photos').list('<userA_uid>') -> returns []
--    e) User B storage.from('plant-photos').upload('<userA_uid>/x.jpg', ...) -> denied by INSERT WITH CHECK
--    f) User B storage.from('plant-photos').remove(['<userA_uid>/<file>']) -> cannot delete User A objects
