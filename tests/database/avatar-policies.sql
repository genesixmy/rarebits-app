-- Run after migration 98. Read-only catalog checks for staging and production.
DO $verify$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'storage.objects'::regclass)
     OR EXISTS (SELECT FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
       AND policyname='Anyone can upload an avatar.')
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
       AND with_check LIKE '%auth.uid()%'
       AND ((policyname='avatars_insert_own' AND cmd='INSERT' AND roles='{authenticated}' AND permissive='PERMISSIVE')
         OR (policyname='avatars_insert_guard' AND cmd='INSERT' AND roles='{public}' AND permissive='RESTRICTIVE')
         OR (policyname='avatars_update_guard' AND cmd='UPDATE' AND roles='{public}' AND permissive='RESTRICTIVE'))) <> 3
     OR NOT EXISTS (SELECT FROM storage.buckets WHERE id='avatars' AND public)
     OR EXISTS (SELECT FROM storage.buckets WHERE id='wallet_receipts' AND public)
  THEN RAISE EXCEPTION 'Unexpected avatar policies or bucket visibility'; END IF;
END
$verify$;
