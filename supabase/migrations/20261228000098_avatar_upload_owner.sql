-- Keep public avatar reads. Support both the profile form and restored folders.
SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS "Anyone can upload an avatar." ON storage.objects;

CREATE POLICY avatars_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars' AND (
      name ~ ('^' || (SELECT auth.uid())::text || '-[^/]+$')
      OR starts_with(name, (SELECT auth.uid())::text || '/')
    )
  );

-- Other permissive image policies can coexist, including on staging.
-- Restrict the destination even if one of those policies grants a write.
CREATE POLICY avatars_insert_guard ON storage.objects
  AS RESTRICTIVE FOR INSERT TO public
  WITH CHECK (
    bucket_id <> 'avatars' OR (
      (SELECT auth.role()) = 'authenticated'
      AND (name ~ ('^' || (SELECT auth.uid())::text || '-[^/]+$')
        OR starts_with(name, (SELECT auth.uid())::text || '/'))
    )
  );

CREATE POLICY avatars_update_guard ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO public
  USING (bucket_id <> 'avatars' OR owner = (SELECT auth.uid()))
  WITH CHECK (
    bucket_id <> 'avatars' OR (
      (SELECT auth.role()) = 'authenticated' AND owner = (SELECT auth.uid())
      AND (name ~ ('^' || (SELECT auth.uid())::text || '-[^/]+$')
        OR starts_with(name, (SELECT auth.uid())::text || '/'))
    )
  );
