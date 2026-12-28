-- Local mock metadata only. Never install this fixture on hosted Supabase.
CREATE SCHEMA storage;
CREATE TABLE storage.objects (
  bucket_id text, name text, owner_id text, version text, metadata jsonb, UNIQUE(bucket_id,name)
);
