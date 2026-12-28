-- 4C.6. Explicit store setup and seller approvals. No writes to inventory.
-- Use one projection for the preview and the existing 99/100 reader.
CREATE VIEW rarebits_internal.vault_selection AS
SELECT l.id, s.id AS store_id, s.user_id, i.id AS item_id, v.group_id,
       body.content,
       sha256(convert_to(jsonb_build_array(1,s.user_id,s.id,i.id,
         v.group_id,i.sku,body.content)::text,'UTF8')) AS content_hash,
       CASE WHEN price.sen BETWEEN 1 AND 9007199254740991 AND trunc(price.sen)=price.sen
            THEN price.sen::bigint END AS price_sen,
       public.normalized_item_sku(i.sku) IS NOT NULL AS has_sku,
       i.sku, i.name AS item_name, i.selling_price AS base_price, l.price_sen AS override_sen,
       coalesce(l.published,false) AS published, l.approved_content_hash
FROM rarebits_internal.vault_stores s
JOIN public.items i ON i.user_id=s.user_id
LEFT JOIN rarebits_internal.vault_listings l ON (l.user_id,l.store_id,l.item_id)=(s.user_id,s.id,i.id)
LEFT JOIN public.product_variants v ON (v.user_id,v.item_id)=(i.user_id,i.id)
LEFT JOIN public.product_groups g ON (g.user_id,g.id)=(v.user_id,v.group_id)
CROSS JOIN LATERAL (SELECT coalesce(l.price_sen::numeric,i.selling_price::numeric*100) AS sen) price
CROSS JOIN LATERAL (SELECT jsonb_build_object(
  'name',coalesce(g.name,i.name),
  'description',CASE WHEN g.id IS NULL THEN i.description ELSE g.description END,
  'attributes',coalesce(v.attributes,'{}'::jsonb)
) AS content) body;
REVOKE ALL ON rarebits_internal.vault_selection FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE VIEW rarebits_internal.vault_candidates AS
SELECT id,store_id,user_id,item_id,group_id,content,content_hash,price_sen,has_sku
FROM rarebits_internal.vault_selection WHERE id IS NOT NULL;

CREATE FUNCTION public.vault_inventory_v1(
  p_owner uuid, p_search text DEFAULT '', p_filter text DEFAULT 'all', p_page integer DEFAULT 0
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  shop rarebits_internal.vault_stores;
  response jsonb;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  IF p_filter IS NULL OR p_filter NOT IN ('all','ready','review','hidden')
     OR p_page IS NULL OR p_page NOT BETWEEN 0 AND 100000 OR p_search IS NULL OR length(p_search)>100
    THEN RAISE EXCEPTION 'Invalid query'; END IF;
  SELECT * INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor;
  IF NOT FOUND THEN RETURN '{"state":"new","items":[]}'; END IF;
  WITH inventory AS MATERIALIZED (
    SELECT c.*, CASE
      WHEN NOT published THEN 'hidden'
      WHEN has_sku AND price_sen IS NOT NULL AND content_hash=approved_content_hash
        AND content->>'name' ~ '[^[:space:]]' THEN 'ready'
      ELSE 'review' END AS stage
    FROM rarebits_internal.vault_selection c WHERE user_id=actor AND store_id=shop.id
  ), matches AS (
    SELECT * FROM inventory
    WHERE (p_filter='all' OR p_filter=stage)
      AND strpos(lower(concat_ws(' ',sku,item_name,content->>'name',content->'attributes')),lower(btrim(p_search)))>0
  ), page AS (
    SELECT * FROM matches ORDER BY content->>'name',sku,item_id LIMIT 40 OFFSET p_page*40
  ), detailed AS (
    SELECT p.item_id,p.item_name,p.sku,p.content,p.base_price,p.override_sen,p.stage,
      encode(p.content_hash,'hex') AS approval, stock.available,stock.availability
    FROM page p JOIN public.items i ON i.id=p.item_id AND i.user_id=actor
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(r.quantity_reserved),0)::bigint AS held,
        coalesce(bool_or(r.quantity_reserved IS NULL OR r.quantity_reserved<=0),false) AS invalid
      FROM public.inventory_reservations r WHERE r.item_id=p.item_id
    ) h
    CROSS JOIN LATERAL rarebits_internal.vault_stock(i.status::text,i.quantity,i.quantity_reserved,h.held,h.invalid) stock
  )
  SELECT jsonb_build_object('state',shop.state,'version',shop.updated_at,'public_id',shop.public_id,
    'total',(SELECT count(*) FROM inventory),'ready',(SELECT count(*) FROM inventory WHERE stage='ready'),
    'review',(SELECT count(*) FROM inventory WHERE stage='review'),'matches',(SELECT count(*) FROM matches),
    'items',coalesce((SELECT jsonb_agg(d ORDER BY content->>'name',sku,item_id) FROM detailed d),'[]'::jsonb))
  INTO response;
  RETURN response;
END
$$;

CREATE FUNCTION public.vault_manage_v1(
  p_owner uuid, p_action text, p_version timestamptz DEFAULT NULL, p_items jsonb DEFAULT '[]'
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  shop rarebits_internal.vault_stores;
  candidate rarebits_internal.vault_selection;
  entry jsonb;
  target uuid;
  override_price numeric;
  final_price numeric;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_owner THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR p_action IS NULL
     OR p_action NOT IN ('create','activate','pause','publish','unpublish') THEN RAISE EXCEPTION 'Invalid request'; END IF;
  IF p_action IN ('publish','unpublish') THEN
    IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 40
       OR (SELECT count(DISTINCT (e->>'item_id')::uuid) FROM jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
      THEN RAISE EXCEPTION 'Invalid selection'; END IF;
  ELSIF jsonb_array_length(p_items)<>0 THEN RAISE EXCEPTION 'Unexpected selection'; END IF;
  IF p_action='create' THEN
    INSERT INTO rarebits_internal.vault_stores(user_id) VALUES(actor);
    RETURN;
  END IF;
  -- Serialise seller changes. A stale tab cannot resume or replace a newer selection.
  SELECT * INTO shop FROM rarebits_internal.vault_stores WHERE user_id=actor FOR UPDATE;
  IF NOT FOUND OR shop.updated_at IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
  IF p_action='activate' THEN
    IF shop.state NOT IN ('draft','paused') THEN RAISE EXCEPTION 'Invalid state'; END IF;
    shop.state:='active';
  ELSIF p_action='pause' THEN
    IF shop.state<>'active' THEN RAISE EXCEPTION 'Invalid state'; END IF;
    shop.state:='paused';
  ELSE
    FOR entry IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value->>'item_id')::uuid LOOP
      target:=(entry->>'item_id')::uuid;
      IF p_action='unpublish' THEN
        UPDATE rarebits_internal.vault_listings SET published=false,updated_at=clock_timestamp()
          WHERE user_id=actor AND store_id=shop.id AND item_id=target AND published;
        IF NOT FOUND THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
        CONTINUE;
      END IF;
      SELECT * INTO candidate FROM rarebits_internal.vault_selection
        WHERE user_id=actor AND store_id=shop.id AND item_id=target;
      IF NOT FOUND OR encode(candidate.content_hash,'hex') IS DISTINCT FROM (entry->>'approval')
         OR NOT candidate.has_sku OR NOT coalesce(candidate.content->>'name' ~ '[^[:space:]]',false)
        THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
      IF NOT (entry ? 'price_sen') OR jsonb_typeof(entry->'price_sen') NOT IN ('number','null')
        THEN RAISE EXCEPTION 'VAULT_PRICE'; END IF;
      override_price:=(entry->>'price_sen')::numeric;
      IF override_price IS NULL AND candidate.base_price IS DISTINCT FROM (entry->>'base_price')::numeric
        THEN RAISE EXCEPTION 'VAULT_STALE'; END IF;
      final_price:=coalesce(override_price,candidate.base_price::numeric*100);
      IF final_price IS NULL OR final_price NOT BETWEEN 1 AND 9007199254740991 OR final_price<>trunc(final_price)
        THEN RAISE EXCEPTION 'VAULT_PRICE'; END IF;
      INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id,published,approved_content_hash,price_sen)
      VALUES(actor,shop.id,target,true,candidate.content_hash,override_price::bigint)
      ON CONFLICT (store_id,item_id) DO UPDATE SET published=true,approved_content_hash=EXCLUDED.approved_content_hash,
        price_sen=EXCLUDED.price_sen,updated_at=clock_timestamp();
    END LOOP;
  END IF;
  UPDATE rarebits_internal.vault_stores SET state=shop.state,updated_at=clock_timestamp() WHERE id=shop.id;
END
$$;
REVOKE ALL ON FUNCTION public.vault_inventory_v1(uuid,text,text,integer),
  public.vault_manage_v1(uuid,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_inventory_v1(uuid,text,text,integer),
  public.vault_manage_v1(uuid,text,timestamptz,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
