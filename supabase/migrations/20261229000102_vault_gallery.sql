-- 4D.1. Default closed. Configure the one trusted project ref separately.
-- Existing approvals remain text-only. No change to source objects or bucket policies.
CREATE TABLE rarebits_internal.vault_media_source (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  project_ref text NOT NULL CHECK (project_ref ~ '^[a-z0-9]{20}$')
);
ALTER TABLE rarebits_internal.vault_media_source ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_media_source FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE rarebits_internal.vault_listings ADD COLUMN media_approval text
  CHECK (media_approval ~ '^[0-9a-f]{64}$');

-- Only canonical URLs for this seller and this Storage project. No external
-- URLs, signed links, unknown owners, SVGs, query strings or nested paths.
CREATE FUNCTION rarebits_internal.vault_gallery(p_owner uuid,p_item uuid,p_group uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH sources AS (
    SELECT 'group' AS kind,u.url,u.ord AS rank
      FROM public.product_groups g CROSS JOIN LATERAL unnest(g.image_urls) WITH ORDINALITY u(url,ord)
      WHERE g.id=p_group AND g.user_id=p_owner
    UNION ALL
    SELECT 'variant',m.url,row_number() OVER (ORDER BY m.is_cover DESC,m.position,m.id)
      FROM public.item_media m JOIN public.items i ON i.id=m.item_id
      WHERE i.id=p_item AND i.user_id=p_owner
    UNION ALL
    SELECT 'variant',i.image_url,1 FROM public.items i
      WHERE i.id=p_item AND i.user_id=p_owner AND nullif(i.image_url,'') IS NOT NULL
        AND NOT EXISTS (SELECT FROM public.item_media m WHERE m.item_id=i.id)
  ), unique_urls AS (
    SELECT kind,url,min(rank) AS rank FROM sources GROUP BY kind,url
  ), checked AS (
    SELECT u.kind,u.rank,o.name,o.version,o.metadata->>'mimetype' AS mime,
      btrim(o.metadata->>'eTag','"') AS etag,
      row_number() OVER (PARTITION BY u.kind ORDER BY u.rank) AS position
    FROM unique_urls u CROSS JOIN rarebits_internal.vault_media_source cfg
    JOIN storage.objects o ON o.bucket_id='item_images'
      AND o.name=split_part(u.url,'/item_images/',2)
      AND u.url='https://'||cfg.project_ref||'.supabase.co/storage/v1/object/public/item_images/'||o.name
    WHERE o.owner_id=p_owner::text AND split_part(o.name,'/',1)=p_owner::text
      AND o.name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+[.][A-Za-z0-9]+$'
      AND o.metadata->>'mimetype' IN ('image/png','image/jpeg','image/webp')
      AND o.version IS NOT NULL AND btrim(o.metadata->>'eTag','"') ~ '^[0-9a-f]{32}$'
      AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,8}$' THEN (o.metadata->>'size')::integer BETWEEN 1 AND 5242880 ELSE false END
  ), photos AS (
    SELECT kind,rank,jsonb_build_object('path',name,'mime',mime,'etag',etag,
      'id',encode(sha256(convert_to(jsonb_build_array(p_item,name,version,mime,etag)::text,'UTF8')),'hex')) AS photo
    FROM checked WHERE position<=10
  )
  SELECT jsonb_build_object(
    'group',coalesce(jsonb_agg(photo ORDER BY rank) FILTER(WHERE kind='group'),'[]'::jsonb),
    'variant',coalesce(jsonb_agg(photo ORDER BY rank) FILTER(WHERE kind='variant'),'[]'::jsonb),
    'excluded',(SELECT count(*) FROM unique_urls)-count(*)
  ) FROM photos
$$;
REVOKE ALL ON FUNCTION rarebits_internal.vault_gallery(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Keep the original text fingerprint intact. A previously approved gallery
-- that changes puts the listing back into review, including object replacement.
ALTER VIEW rarebits_internal.vault_selection RENAME TO vault_text_selection;
CREATE VIEW rarebits_internal.vault_selection AS
SELECT t.id,t.store_id,t.user_id,t.item_id,t.group_id,
  t.content || jsonb_build_object('gallery',g.media,'media_hash',h.digest,
    'include_media',coalesce(l.media_approval=h.digest,false)) AS content,
  t.content_hash,t.price_sen,t.has_sku,t.sku,t.item_name,t.base_price,t.override_sen,t.published,
  CASE WHEN l.media_approval IS NULL OR l.media_approval=h.digest THEN t.approved_content_hash END AS approved_content_hash
FROM rarebits_internal.vault_text_selection t
LEFT JOIN rarebits_internal.vault_listings l ON l.id=t.id
CROSS JOIN LATERAL (SELECT rarebits_internal.vault_gallery(t.user_id,t.item_id,t.group_id) AS media OFFSET 0) g
CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_array_length(g.media->'group')+jsonb_array_length(g.media->'variant')>0
  THEN encode(sha256(convert_to(g.media::text,'UTF8')),'hex') END AS digest) h;
REVOKE ALL ON rarebits_internal.vault_selection FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE VIEW rarebits_internal.vault_candidates AS
SELECT id,store_id,user_id,item_id,group_id,
  jsonb_build_object('name',content->'name','description',content->'description','attributes',content->'attributes',
    'group_images',CASE WHEN (content->>'include_media')::boolean THEN jsonb_path_query_array(content,'$.gallery.group[*].id') ELSE '[]'::jsonb END,
    'variant_images',CASE WHEN (content->>'include_media')::boolean THEN jsonb_path_query_array(content,'$.gallery.variant[*].id') ELSE '[]'::jsonb END
  ) AS content,content_hash,price_sen,has_sku
FROM rarebits_internal.vault_selection c
WHERE c.id IS NOT NULL AND (NOT c.published OR c.approved_content_hash IS NOT NULL);

-- Delegate owner checks, shop lock, text approval and stock-neutral writes
-- to 101 in the same transaction. No client can call the helper directly.
ALTER FUNCTION public.vault_manage_v1(uuid,text,timestamptz,jsonb) SET SCHEMA rarebits_internal;
REVOKE ALL ON FUNCTION rarebits_internal.vault_manage_v1(uuid,text,timestamptz,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.vault_manage_v1(p_owner uuid,p_action text,p_version timestamptz DEFAULT NULL,p_items jsonb DEFAULT '[]')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  entry jsonb;
  wanted text;
  target uuid;
BEGIN
  PERFORM rarebits_internal.vault_manage_v1(p_owner,p_action,p_version,p_items);
  IF p_action='publish' THEN
    FOR entry IN SELECT value FROM jsonb_array_elements(p_items) LOOP
      target:=(entry->>'item_id')::uuid;
      wanted:=entry->>'media_approval';
      IF wanted IS NOT NULL AND wanted IS DISTINCT FROM
        (SELECT content->>'media_hash' FROM rarebits_internal.vault_selection WHERE user_id=p_owner AND item_id=target)
      THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
      UPDATE rarebits_internal.vault_listings SET media_approval=wanted
        WHERE user_id=p_owner AND item_id=target;
    END LOOP;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.vault_manage_v1(uuid,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_manage_v1(uuid,text,timestamptz,jsonb) TO authenticated;

-- Reuse the read quota and resolve the exact published version. Only the Edge
-- worker receives an object path. Never pass this RPC result to the browser.
CREATE FUNCTION public.vault_image_v1(p_store uuid,p_variant uuid,p_image text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  verdict jsonb;
  photo jsonb;
BEGIN
  IF p_variant IS NULL OR p_image IS NULL OR p_image !~ '^[0-9a-f]{64}$' THEN RETURN '{"error":"invalid_request"}'; END IF;
  verdict:=public.vault_read_v1(p_store,NULL,p_variant,NULL,1);
  IF verdict ? 'error' THEN RETURN verdict; END IF;
  SELECT img INTO photo
  FROM rarebits_internal.vault_selection c JOIN rarebits_internal.vault_stores s ON s.id=c.store_id
  CROSS JOIN LATERAL jsonb_array_elements((c.content#>'{gallery,group}') || (c.content#>'{gallery,variant}')) img
  WHERE s.public_id=p_store AND s.state='active' AND c.id=p_variant AND c.published
    AND c.approved_content_hash=c.content_hash AND (c.content->>'include_media')::boolean
    AND img->>'id'=p_image LIMIT 1;
  RETURN coalesce(photo,'{"error":"not_found"}'::jsonb);
END
$$;
REVOKE ALL ON FUNCTION public.vault_image_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_image_v1(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.vault_read_v1(
  p_store uuid, p_product uuid, p_variant uuid, p_after uuid, p_limit integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  shop uuid;
  bucket timestamptz := date_trunc('minute',statement_timestamp());
  result jsonb;
BEGIN
  IF p_store IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_variant IS NOT NULL AND (p_product IS NOT NULL OR p_after IS NOT NULL OR p_limit<>1))
  THEN RETURN '{"error":"invalid_request"}'; END IF;

  SELECT id INTO shop FROM rarebits_internal.vault_stores
    WHERE public_id=p_store AND state='active';
  IF NOT FOUND THEN RETURN '{"error":"not_found"}'; END IF;

  INSERT INTO rarebits_internal.vault_read_windows AS w(store_id,window_start,requests)
    VALUES (shop,bucket,1)
  ON CONFLICT (store_id) DO UPDATE SET
    requests=CASE WHEN w.window_start<bucket THEN 1 ELSE w.requests+1 END,
    window_start=greatest(w.window_start,bucket)
  WHERE w.window_start<bucket OR w.requests<120;
  IF NOT FOUND THEN RETURN '{"error":"rate_limited"}'; END IF;

  WITH rows AS (
    SELECT v.variant_id,row_number() OVER (ORDER BY v.variant_id) AS n,
      jsonb_build_object(
        'product_id',v.product_id,'variant_id',v.variant_id,'price_sen',v.price_sen,
        'currency',v.currency,'available',v.available,'availability',v.availability
      ) || CASE WHEN p_variant IS NULL THEN jsonb_build_object(
        'name',v.content->'name','description',v.content->'description','attributes',v.content->'attributes',
        'group_images',v.content->'group_images','variant_images',v.content->'variant_images'
      ) ELSE '{}'::jsonb END AS item
    FROM rarebits_internal.vault_page(p_store,p_product,p_variant,p_after,p_limit+1) v
  )
  SELECT jsonb_build_object(
    'items',coalesce(jsonb_agg(item ORDER BY n) FILTER (WHERE n<=p_limit),'[]'::jsonb),
    'next_after',CASE WHEN count(*)>p_limit THEN max(variant_id::text) FILTER (WHERE n=p_limit) END
  ) INTO result FROM rows;

  IF (p_product IS NOT NULL OR p_variant IS NOT NULL) AND result->'items'='[]'::jsonb
    THEN RETURN '{"error":"not_found"}'; END IF;
  RETURN result;
END
$$;
REVOKE ALL ON FUNCTION public.vault_read_v1(uuid,uuid,uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vault_read_v1(uuid,uuid,uuid,uuid,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
