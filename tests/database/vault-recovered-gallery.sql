-- Only touches the disposable Storage fixture. No remote upload or metadata repair.
BEGIN;
DO $check$
DECLARE
  entry record;
  last_entry record;
  photo jsonb;
  original_version text;
  n integer:=0;
BEGIN
  IF current_setting('rarebits.recovery_fixture',true) IS DISTINCT FROM 'local-4L4'
    OR inet_server_addr()<>'127.0.0.1'::inet THEN RAISE EXCEPTION 'Requires local fixture'; END IF;
  FOR entry IN
    SELECT s.public_id,c.id,c.user_id,img->>'id' AS image_id,img->>'path' AS path
    FROM rarebits_internal.vault_selection c JOIN rarebits_internal.vault_stores s ON c.store_id=s.id
    CROSS JOIN LATERAL jsonb_array_elements((c.content#>'{gallery,group}')||(c.content#>'{gallery,variant}')) img
    WHERE c.published AND s.state='active' AND (c.content->>'include_media')::boolean
  LOOP
    photo:=public.vault_image_v1(entry.public_id,entry.id,entry.image_id);
    IF photo->>'path' IS DISTINCT FROM entry.path OR NOT EXISTS (SELECT FROM storage.objects
      WHERE bucket_id='item_images' AND name=entry.path AND owner_id=entry.user_id::text)
    THEN RAISE EXCEPTION 'Gallery mismatch'; END IF;
    last_entry:=entry;
    n:=n+1;
  END LOOP;
  IF n=0 THEN RAISE EXCEPTION 'No photos exercised'; END IF;
  SELECT version INTO original_version FROM storage.objects WHERE bucket_id='item_images' AND name=last_entry.path;
  UPDATE storage.objects SET version=gen_random_uuid()::text WHERE bucket_id='item_images' AND name=last_entry.path;
  IF public.vault_image_v1(last_entry.public_id,last_entry.id,last_entry.image_id) ? 'path'
      THEN RAISE EXCEPTION 'Unexpected photo after version change'; END IF;
  UPDATE storage.objects SET version=original_version WHERE bucket_id='item_images' AND name=last_entry.path;
  IF public.vault_image_v1(last_entry.public_id,last_entry.id,last_entry.image_id)->>'path' IS DISTINCT FROM last_entry.path
    THEN RAISE EXCEPTION 'Original version unavailable'; END IF;
  UPDATE storage.objects SET owner_id=NULL WHERE bucket_id='item_images' AND name=last_entry.path;
  IF public.vault_image_v1(last_entry.public_id,last_entry.id,last_entry.image_id) ? 'path'
    THEN RAISE EXCEPTION 'Unexpected photo without owner'; END IF;
END $check$;
ROLLBACK;
