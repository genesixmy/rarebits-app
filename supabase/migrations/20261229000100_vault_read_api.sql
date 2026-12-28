-- Vault 4C.5. Transactional staging patch following 99. No browser RPC grants.
-- A bounded counter per active shop shared by all Edge instances.
CREATE TABLE rarebits_internal.vault_read_windows (
  store_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_stores(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  requests integer NOT NULL CHECK (requests BETWEEN 1 AND 120)
);
ALTER TABLE rarebits_internal.vault_read_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_read_windows FROM PUBLIC, anon, authenticated, service_role;

-- Use the same publication, price and stock rules for every route. Apply
-- product and variant filters BEFORE the cursor and limit.
CREATE FUNCTION rarebits_internal.vault_page(
  p_store uuid, p_product uuid, p_variant uuid, p_after uuid, p_limit integer
) RETURNS TABLE (product_id uuid, variant_id uuid, content jsonb,
                 price_sen bigint, currency text, available bigint, availability text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH visible AS (
    SELECT first_value(c.id) OVER (
             PARTITION BY c.group_id, CASE WHEN c.group_id IS NULL THEN c.id END
             ORDER BY c.id) AS product_id,
           c.id,c.content,c.price_sen,c.item_id,c.user_id
    FROM rarebits_internal.vault_stores s
    JOIN rarebits_internal.vault_listings l ON l.store_id=s.id AND l.user_id=s.user_id
    JOIN rarebits_internal.vault_candidates c ON c.id=l.id
    WHERE s.public_id=p_store AND s.state='active' AND l.published
      AND c.has_sku AND c.price_sen IS NOT NULL AND c.content_hash=l.approved_content_hash
      AND c.content->>'name' ~ '[^[:space:]]'
  ), page AS (
    SELECT * FROM visible v
    WHERE (p_after IS NULL OR v.id>p_after)
      AND (p_product IS NULL OR v.product_id=p_product)
      AND (p_variant IS NULL OR v.id=p_variant)
    ORDER BY id LIMIT greatest(1,least(coalesce(p_limit,50),100))
  )
  SELECT p.product_id,p.id,p.content,p.price_sen,'MYR'::text,stock.available,stock.availability
  FROM page p
  JOIN public.items i ON (i.user_id,i.id)=(p.user_id,p.item_id)
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(r.quantity_reserved),0)::bigint AS held,
           coalesce(bool_or(r.quantity_reserved IS NULL OR r.quantity_reserved<=0),false) AS invalid
    FROM public.inventory_reservations r WHERE r.item_id=p.item_id
  ) h
  CROSS JOIN LATERAL rarebits_internal.vault_stock(
    i.status::text,i.quantity,i.quantity_reserved,h.held,h.invalid
  ) stock
  ORDER BY p.id
$$;
REVOKE ALL ON FUNCTION rarebits_internal.vault_page(uuid,uuid,uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION rarebits_internal.vault_catalog(
  p_store uuid, p_after uuid DEFAULT NULL, p_limit integer DEFAULT 50
) RETURNS TABLE (product_id uuid, variant_id uuid, content jsonb,
                 price_sen bigint, currency text, available bigint, availability text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT * FROM rarebits_internal.vault_page(p_store,NULL,NULL,p_after,p_limit)
$$;

CREATE FUNCTION public.vault_read_v1(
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
        'name',v.content->'name','description',v.content->'description','attributes',v.content->'attributes'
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
