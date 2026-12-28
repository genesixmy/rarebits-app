-- 4C.4B. Private staging foundation only. No store, listing or API grant is seeded.
-- Run as the schema owner in one transaction after 95-97.
CREATE TABLE rarebits_internal.vault_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','paused')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id,id)
);

CREATE TABLE rarebits_internal.vault_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  store_id uuid NOT NULL,
  item_id uuid NOT NULL,
  published boolean NOT NULL DEFAULT false,
  price_sen bigint CHECK (price_sen BETWEEN 1 AND 9007199254740991),
  approved_content_hash bytea,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT published OR approved_content_hash IS NOT NULL),
  CHECK (octet_length(approved_content_hash) = 32),
  UNIQUE (store_id,item_id),
  FOREIGN KEY (user_id,store_id) REFERENCES rarebits_internal.vault_stores(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,item_id) REFERENCES public.items(user_id,id) ON DELETE CASCADE
);
CREATE INDEX vault_listing_owner_item ON rarebits_internal.vault_listings(user_id,item_id);
CREATE INDEX vault_listing_page ON rarebits_internal.vault_listings(store_id,published,id);

-- Deny by default, including direct service-role access. Future management
-- routines must check auth.uid() explicitly and set updated_at on writes.
ALTER TABLE rarebits_internal.vault_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_stores, rarebits_internal.vault_listings
  FROM PUBLIC, anon, authenticated, service_role;

-- Preview and read must agree on the exact approved fields. No image URLs
-- until the API can validate public media. Bump the version when adding fields.
CREATE VIEW rarebits_internal.vault_candidates AS
SELECT l.id, l.store_id, l.user_id, l.item_id, v.group_id,
       body.content,
       sha256(convert_to(jsonb_build_array(1,l.user_id,l.store_id,l.item_id,
         v.group_id,i.sku,body.content)::text,'UTF8')) AS content_hash,
       CASE WHEN price.sen BETWEEN 1 AND 9007199254740991 AND trunc(price.sen)=price.sen
            THEN price.sen::bigint END AS price_sen,
       public.normalized_item_sku(i.sku) IS NOT NULL AS has_sku
FROM rarebits_internal.vault_listings l
JOIN public.items i ON (i.user_id,i.id)=(l.user_id,l.item_id)
LEFT JOIN public.product_variants v ON (v.user_id,v.item_id)=(i.user_id,i.id)
LEFT JOIN public.product_groups g ON (g.user_id,g.id)=(v.user_id,v.group_id)
CROSS JOIN LATERAL (SELECT coalesce(l.price_sen::numeric,i.selling_price::numeric*100) AS sen) price
CROSS JOIN LATERAL (SELECT jsonb_build_object(
  'name',coalesce(g.name,i.name),
  'description',CASE WHEN g.id IS NULL THEN i.description ELSE g.description END,
  'attributes',coalesce(v.attributes,'{}'::jsonb)
) AS content) body;
REVOKE ALL ON rarebits_internal.vault_candidates FROM PUBLIC, anon, authenticated, service_role;

-- Compute from current rows in one snapshot. A counter is a consistency
-- check, never another deduction. Unknown or inconsistent stock fails closed.
CREATE FUNCTION rarebits_internal.vault_stock(
  p_status text, p_quantity bigint, p_counter bigint, p_held bigint, p_invalid boolean
) RETURNS TABLE (available bigint, availability text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  WITH checked AS (
    SELECT CASE
      WHEN p_invalid IS NOT FALSE OR p_quantity IS NULL OR p_held IS NULL
        OR p_quantity < 0 OR p_held < 0 OR p_held > p_quantity
        OR coalesce(p_counter,0) <> p_held THEN 'Unavailable'
      WHEN p_status='terjual' AND p_quantity=0 THEN 'Sold'
      WHEN p_status='tersedia' AND p_held=0 THEN
        CASE WHEN p_quantity=0 THEN 'Sold' ELSE 'Available' END
      WHEN p_status='reserved' AND p_held>0 THEN
        CASE WHEN p_quantity=p_held THEN 'Reserved' ELSE 'Available' END
      ELSE 'Unavailable'
    END AS state
  )
  SELECT CASE WHEN state='Available' THEN p_quantity-p_held ELSE 0 END, state
  FROM checked
$$;
REVOKE ALL ON FUNCTION rarebits_internal.vault_stock(text,bigint,bigint,bigint,boolean)
  FROM PUBLIC, anon, authenticated, service_role;

-- Internal only until the Edge API is ready. Product key is a visible
-- listing, never a core group ID. Recompute it before applying the cursor.
CREATE FUNCTION rarebits_internal.vault_catalog(
  p_store uuid, p_after uuid DEFAULT NULL, p_limit integer DEFAULT 50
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
    SELECT * FROM visible WHERE p_after IS NULL OR id>p_after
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
REVOKE ALL ON FUNCTION rarebits_internal.vault_catalog(uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;
