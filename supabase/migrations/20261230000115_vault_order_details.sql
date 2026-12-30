-- Staging 4G.6A. No backfill from mutable client or inventory records.
CREATE TABLE rarebits_internal.vault_order_details (
  order_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_orders(id) ON DELETE CASCADE,
  recipient jsonb NOT NULL CHECK (jsonb_typeof(recipient)='object'),
  lines jsonb NOT NULL CHECK (jsonb_array_length(lines) BETWEEN 1 AND 20)
);
ALTER TABLE rarebits_internal.vault_order_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_order_details FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.vault_checkout_order_v2(
  p_store uuid, p_request uuid, p_action text, p_subject uuid,
  p_zone text DEFAULT NULL, p_expected_sen bigint DEFAULT NULL, p_recipient jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  zone text;
  cart_data jsonb;
  prior uuid;
  result jsonb;
  snapshot jsonb;
  subtotal bigint;
BEGIN
  IF p_action IS DISTINCT FROM 'confirm' THEN
    IF p_recipient IS NOT NULL THEN RAISE EXCEPTION 'unexpected recipient'; END IF;
    RETURN public.vault_checkout_order_v1(p_store,p_request,p_action,p_subject,p_zone,p_expected_sen);
  END IF;
  IF jsonb_typeof(p_recipient) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid recipient'; END IF;
  IF EXISTS (SELECT FROM jsonb_each(p_recipient) f WHERE jsonb_typeof(f.value)<>'string'
        OR f.value#>>'{}' ~ '[[:cntrl:]]' OR f.value#>>'{}' <> btrim(f.value#>>'{}'))
    OR NOT (p_recipient ?& ARRAY['method','name','phone','email'])
    OR char_length(p_recipient->>'name') NOT BETWEEN 1 AND 100
    OR p_recipient->>'phone' !~ '^([+]?60|0)[1-9][0-9]{7,9}$'
    OR char_length(p_recipient->>'email')>254
    OR (p_recipient->>'email'<>'' AND p_recipient->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
    THEN RAISE EXCEPTION 'invalid recipient'; END IF;

  IF p_recipient->>'method'='pickup' THEN
    zone:='pickup';
    IF p_recipient-ARRAY['method','name','phone','email'] <> '{}'::jsonb
      THEN RAISE EXCEPTION 'unexpected address'; END IF;
  ELSIF p_recipient->>'method'='delivery' THEN
    IF NOT (p_recipient ?& ARRAY['address','postcode','city','state'])
      OR p_recipient-ARRAY['method','name','phone','email','address','postcode','city','state'] <> '{}'::jsonb
      OR char_length(p_recipient->>'address') NOT BETWEEN 1 AND 250
      OR char_length(p_recipient->>'city') NOT BETWEEN 1 AND 100
      OR p_recipient->>'postcode' !~ '^[0-9]{5}$'
      THEN RAISE EXCEPTION 'invalid address'; END IF;
    IF p_recipient->>'state' IN ('Sabah','Sarawak','Labuan') THEN
      zone:=lower(p_recipient->>'state');
    ELSIF p_recipient->>'state' IN ('Johor','Kedah','Kelantan','Kuala Lumpur','Melaka','Negeri Sembilan',
      'Pahang','Perak','Perlis','Pulau Pinang','Putrajaya','Selangor','Terengganu') THEN
      zone:='peninsula';
    END IF;
  END IF;
  IF zone IS NULL OR zone IS DISTINCT FROM p_zone THEN RAISE EXCEPTION 'invalid destination'; END IF;

  -- Serialize with 114, including concurrent retries and cancellation. A retry
  -- cannot attach a different address or fill in a legacy order retroactively.
  SELECT c.cart INTO STRICT cart_data FROM rarebits_internal.vault_checkouts c
    WHERE c.shop=p_store AND c.request_id=p_request FOR UPDATE;
  SELECT o.id INTO prior FROM rarebits_internal.vault_orders o WHERE o.shop=p_store AND o.request_id=p_request;
  result:=public.vault_checkout_order_v1(p_store,p_request,p_action,p_subject,zone,p_expected_sen);
  IF NOT (result ? 'order') THEN RETURN result; END IF;
  IF prior IS NOT NULL THEN
    IF NOT EXISTS (SELECT FROM rarebits_internal.vault_order_details d
        WHERE d.order_id=prior AND d.recipient=p_recipient) THEN RAISE EXCEPTION 'order conflict'; END IF;
    RETURN result;
  END IF;

  SELECT jsonb_agg(line.data || jsonb_build_object('name',v.content->'name',
           'attributes',v.content->'attributes') ORDER BY line.pos),
         sum((line.data->>'qty')::bigint * v.price_sen)
    INTO snapshot,subtotal
    FROM jsonb_array_elements(cart_data) WITH ORDINALITY AS line(data,pos)
    CROSS JOIN LATERAL rarebits_internal.vault_page(p_store,NULL,(line.data->>'variant_id')::uuid,NULL,1) v
    WHERE v.price_sen=(line.data->>'price_sen')::bigint;
  IF jsonb_array_length(snapshot) IS DISTINCT FROM jsonb_array_length(cart_data)
    OR subtotal + (result#>>'{order,shipping_sen}')::bigint IS DISTINCT FROM p_expected_sen
    THEN RAISE EXCEPTION 'offer changed'; END IF;
  INSERT INTO rarebits_internal.vault_order_details(order_id,recipient,lines)
    VALUES ((SELECT id FROM rarebits_internal.vault_orders WHERE shop=p_store AND request_id=p_request),
            p_recipient,snapshot);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb) TO service_role;

-- Never include the recipient in a list. A detail request is scoped to the
-- current seller even if someone knows another shop's order UUID.
CREATE FUNCTION public.vault_seller_orders_v1(p_order uuid DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  rows_json jsonb;
BEGIN
  IF public.seller_session_v1() IS NOT TRUE THEN RAISE EXCEPTION 'seller required' USING ERRCODE='42501'; END IF;
  IF p_offset IS NULL OR p_offset<0 OR (p_order IS NOT NULL AND p_offset<>0)
    THEN RAISE EXCEPTION 'invalid offset'; END IF;
  SELECT coalesce(jsonb_agg(page.summary ORDER BY page.created_at DESC,page.id DESC),'[]'::jsonb)
    INTO rows_json FROM (
      SELECT o.id,o.created_at,jsonb_build_object('order_id',o.id,'created_at',o.created_at,
        'method',o.method,'total_sen',o.total_sen,'shipping_sen',o.shipping_sen,'has_details',d.order_id IS NOT NULL,
        'state',CASE WHEN o.refunded_sen=o.total_sen THEN 'refunded'
          WHEN o.refunded_sen>0 THEN 'partially_refunded' WHEN o.invoice_id IS NOT NULL THEN 'paid'
          WHEN c.state='held' AND c.expires_at<=clock_timestamp() THEN 'expired' ELSE c.state END)
        || CASE WHEN p_order IS NULL OR d.order_id IS NULL THEN '{}'::jsonb
             ELSE jsonb_build_object('recipient',d.recipient,'lines',d.lines) END AS summary
      FROM rarebits_internal.vault_stores s
      JOIN rarebits_internal.vault_orders o ON o.shop=s.public_id
      JOIN rarebits_internal.vault_checkouts c ON c.shop=o.shop AND c.request_id=o.request_id
      LEFT JOIN rarebits_internal.vault_order_details d ON d.order_id=o.id
      WHERE s.user_id=auth.uid() AND (p_order IS NULL OR o.id=p_order)
      ORDER BY o.created_at DESC,o.id DESC LIMIT 21 OFFSET p_offset
    ) page;
  IF p_order IS NOT NULL THEN RETURN rows_json->0; END IF;
  RETURN jsonb_build_object('orders',rows_json-20,'more',jsonb_array_length(rows_json)>20);
END $$;
REVOKE ALL ON FUNCTION public.vault_seller_orders_v1(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_seller_orders_v1(uuid,integer) TO authenticated;
NOTIFY pgrst, 'reload schema';
