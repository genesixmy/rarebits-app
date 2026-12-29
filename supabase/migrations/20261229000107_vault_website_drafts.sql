-- 4G.4C. Private drafts only. The public reader and catalogue revision are unchanged.
CREATE TABLE rarebits_internal.vault_website_drafts (
  store_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_stores(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE rarebits_internal.vault_website_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_website_drafts FROM PUBLIC, anon, authenticated, service_role;

-- Group keys survive changes to the first approved variation. Never send these
-- private identifiers or storage paths to a public storefront.
CREATE FUNCTION public.vault_website_v1(p_owner uuid, p_revision integer DEFAULT NULL, p_draft jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  shop uuid;
  saved rarebits_internal.vault_website_drafts;
  products jsonb;
  limits constant jsonb := '{"name":80,"tagline":100,"headline":100,"description":360,"button":36,
    "delivery":1600,"returns":1600,"privacy":1600,"terms":1600}';
  flags constant text[] := ARRAY['logo','email','phone','address'];
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
  IF p_draft IS NULL AND p_revision IS NULL THEN
    SELECT id INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor;
  ELSE
    SELECT id INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor FOR UPDATE;
  END IF;
  IF shop IS NULL THEN RAISE EXCEPTION 'VAULT_NO_STORE'; END IF;
  SELECT * INTO saved FROM rarebits_internal.vault_website_drafts WHERE store_id=shop;

  WITH approved AS (
    SELECT coalesce('group-'||group_id,'single-'||item_id) AS key, id,
      content->>'name' AS name,
      CASE WHEN (content->>'include_media')::boolean THEN
        coalesce(content#>'{gallery,group,0}',content#>'{gallery,variant,0}') END AS photo
    FROM rarebits_internal.vault_selection
    WHERE user_id=actor AND store_id=shop AND published AND has_sku AND price_sen IS NOT NULL
      AND content_hash=approved_content_hash AND content->>'name' ~ '[^[:space:]]'
  ), choices AS (
    SELECT key, min(name) AS name, count(*) AS variants,
      (array_agg(photo ORDER BY id) FILTER (WHERE photo IS NOT NULL))[1] AS photo
    FROM approved GROUP BY key
  )
  SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY name,key),'[]') INTO products FROM choices c;

  IF p_draft IS NOT NULL OR p_revision IS NOT NULL THEN
    IF p_revision IS DISTINCT FROM coalesce(saved.revision,0) THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
    IF p_draft IS NULL OR jsonb_typeof(p_draft)<>'object' OR octet_length(p_draft::text)>65536
      OR (p_draft - ARRAY(SELECT jsonb_object_keys(limits)) - flags - 'featured' - 'faq') <> '{}'
      OR EXISTS (SELECT 1 FROM jsonb_each_text(limits) l
        WHERE jsonb_typeof(p_draft->l.key) IS DISTINCT FROM 'string' OR length(p_draft->>l.key)>l.value::int)
      OR EXISTS (SELECT 1 FROM unnest(flags) f WHERE jsonb_typeof(p_draft->f) IS DISTINCT FROM 'boolean')
      OR jsonb_typeof(p_draft->'faq') IS DISTINCT FROM 'array'
      OR jsonb_typeof(p_draft->'featured') IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'VAULT_INVALID_DRAFT'; END IF;
    IF jsonb_array_length(p_draft->'faq')>10 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_draft->'faq') q
      WHERE jsonb_typeof(q)<>'object' OR (q-'question'-'answer')<>'{}'
        OR jsonb_typeof(q->'question') IS DISTINCT FROM 'string'
        OR jsonb_typeof(q->'answer') IS DISTINCT FROM 'string'
        OR length(q->>'question')>160 OR length(q->>'answer')>800
        OR q->>'question' !~ '[^[:space:]]' OR q->>'answer' !~ '[^[:space:]]'
    ) THEN RAISE EXCEPTION 'VAULT_INVALID_FAQ'; END IF;
    IF jsonb_array_length(p_draft->'featured')>3 OR jsonb_array_length(p_draft->'featured') <> (
      SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p_draft->'featured')
    ) OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_draft->'featured') f
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(products) p WHERE p->'key'=f)
    ) THEN RAISE EXCEPTION 'VAULT_INVALID_FEATURED'; END IF;

    INSERT INTO rarebits_internal.vault_website_drafts(store_id,revision,content)
      VALUES (shop,p_revision+1,p_draft)
      ON CONFLICT (store_id) DO UPDATE SET content=excluded.content,revision=excluded.revision,updated_at=clock_timestamp()
      RETURNING * INTO saved;
  END IF;
  RETURN jsonb_build_object('revision',coalesce(saved.revision,0),'draft',saved.content,'products',products);
END $$;
REVOKE ALL ON FUNCTION public.vault_website_v1(uuid,integer,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vault_website_v1(uuid,integer,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
