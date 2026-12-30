-- Vault fulfillment. Courier orders share the existing invoice shipment.
-- A pickup has no shipment, postage or additional financial transaction.
CREATE TABLE rarebits_internal.vault_pickups (
  order_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_orders(id) ON DELETE CASCADE,
  ready_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  collected_at timestamptz CHECK (collected_at>=ready_at)
);
ALTER TABLE rarebits_internal.vault_pickups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_pickups FROM PUBLIC,anon,authenticated,service_role;

CREATE VIEW rarebits_internal.vault_dispatch WITH (security_invoker=true) AS
WITH records AS (
  SELECT o.id,o.shop,s.user_id,o.created_at,o.method,o.total_sen,o.shipping_sen,o.refunded_sen,
    d.order_id IS NOT NULL AS has_details,
    CASE WHEN o.review_required OR c.review_required THEN 'review'
      WHEN o.refunded_sen=o.total_sen THEN 'refunded'
      WHEN o.refunded_sen>0 THEN 'partially_refunded'
      WHEN o.invoice_id IS NOT NULL THEN 'paid'
      WHEN c.state='held' AND c.expires_at<=clock_timestamp() THEN 'expired' ELSE c.state END AS payment,
    i.id AS invoice_id,i.invoice_number,i.status AS invoice_status,i.shipping_required,i.shipment_id,
    i.final_total,i.total_amount,c.state AS checkout_state,
    h.id AS linked_shipment,h.courier,h.tracking_no,h.ship_status,h.shipped_at,h.delivered_at,
    p.ready_at,p.collected_at,
    h.id IS NOT NULL AND (
      EXISTS (SELECT FROM public.shipment_invoices x WHERE x.shipment_id=h.id AND x.invoice_id<>i.id)
      OR EXISTS (SELECT FROM public.invoices x WHERE x.shipment_id=h.id AND x.id<>i.id)
    ) AS shared_shipment
  FROM rarebits_internal.vault_orders o
  JOIN rarebits_internal.vault_stores s ON s.public_id=o.shop
  JOIN rarebits_internal.vault_checkouts c USING(shop,request_id)
  LEFT JOIN rarebits_internal.vault_order_details d ON d.order_id=o.id
  LEFT JOIN public.invoices i ON i.id=o.invoice_id AND i.user_id=s.user_id
  LEFT JOIN public.shipments h ON h.id=i.shipment_id AND h.user_id=s.user_id
  LEFT JOIN rarebits_internal.vault_pickups p ON p.order_id=o.id
)
SELECT r.*,
  CASE
    WHEN payment='review' THEN 'review'
    WHEN payment NOT IN ('paid','refunded','partially_refunded') THEN NULL
    WHEN invoice_id IS NULL OR checkout_state<>'converted' THEN 'review'
    WHEN method='pickup' AND collected_at IS NOT NULL THEN 'collected'
    WHEN method='delivery' AND ship_status IN ('returned','cancelled','delivered') THEN ship_status
    WHEN payment='refunded' THEN 'stopped'
    WHEN NOT has_details OR payment<>'paid' OR invoice_status IS DISTINCT FROM 'paid'
      OR total_amount*100 IS DISTINCT FROM total_sen OR final_total*100 IS DISTINCT FROM total_sen
      OR shipping_required IS DISTINCT FROM (method='delivery') THEN 'review'
    WHEN method='pickup' AND shipment_id IS NOT NULL THEN 'review'
    WHEN method='pickup' THEN CASE WHEN ready_at IS NULL THEN 'prepare' ELSE 'ready' END
    WHEN linked_shipment IS NULL OR shared_shipment THEN 'review'
    WHEN ship_status='pending' THEN 'pending'
    WHEN ship_status='shipped' THEN 'shipped'
    ELSE 'review'
  END AS stage
FROM records r;
REVOKE ALL ON rarebits_internal.vault_dispatch FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.vault_seller_orders_v2(p_order uuid DEFAULT NULL,p_offset integer DEFAULT 0,p_queue text DEFAULT 'all')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  rows_json jsonb;
BEGIN
  IF public.seller_session_v1() IS NOT TRUE THEN RAISE EXCEPTION 'seller required' USING ERRCODE='42501'; END IF;
  IF p_offset IS NULL OR p_offset<0 OR (p_order IS NOT NULL AND p_offset<>0)
    OR p_queue IS NULL OR p_queue NOT IN ('all','pending','shipped','pickup','complete','review')
    THEN RAISE EXCEPTION 'invalid filter'; END IF;
  SELECT coalesce(jsonb_agg(page.summary ORDER BY page.created_at DESC,page.id DESC),'[]'::jsonb)
    INTO rows_json FROM (
      SELECT v.created_at,v.id,jsonb_build_object('order_id',v.id,'created_at',v.created_at,
        'method',v.method,'total_sen',v.total_sen,'shipping_sen',v.shipping_sen,'refunded_sen',v.refunded_sen,
        'has_details',v.has_details,'state',v.payment,'fulfillment',v.stage)
        || CASE WHEN p_order IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
          'recipient',d.recipient,'lines',d.lines,'invoice_id',v.invoice_id,'invoice_number',v.invoice_number,
          'courier',v.courier,'tracking_no',v.tracking_no,'shipped_at',v.shipped_at,'delivered_at',v.delivered_at,
          'ready_at',v.ready_at,'collected_at',v.collected_at) END AS summary
      FROM rarebits_internal.vault_dispatch v
      LEFT JOIN rarebits_internal.vault_order_details d ON p_order IS NOT NULL AND d.order_id=v.id
      WHERE v.user_id=auth.uid() AND (p_order IS NULL OR v.id=p_order)
        AND (p_queue='all' OR v.stage=p_queue OR (p_queue='pickup' AND v.stage IN ('prepare','ready'))
          OR (p_queue='complete' AND v.stage IN ('delivered','collected')))
      ORDER BY v.created_at DESC,v.id DESC LIMIT 21 OFFSET p_offset
    ) page;
  IF p_order IS NOT NULL THEN RETURN rows_json->0; END IF;
  RETURN jsonb_build_object('orders',rows_json-20,'more',jsonb_array_length(rows_json)>20);
END $$;
REVOKE ALL ON FUNCTION public.vault_seller_orders_v2(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_seller_orders_v2(uuid,integer,text) TO authenticated;

CREATE FUNCTION public.vault_fulfill_order_v1(p_order uuid,p_action text,p_courier text DEFAULT NULL,p_tracking text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  target uuid;
  parcel uuid;
  current_stage text;
  vendor text:=btrim(p_courier);
  tracking text:=btrim(p_tracking);
BEGIN
  IF public.seller_session_v1() IS NOT TRUE THEN RAISE EXCEPTION 'seller required' USING ERRCODE='42501'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('ship','deliver','ready','collect')
    OR (p_action<>'ship' AND (p_courier IS NOT NULL OR p_tracking IS NOT NULL))
    THEN RAISE EXCEPTION 'invalid action'; END IF;
  IF p_action='ship' AND (coalesce(length(vendor),0) NOT BETWEEN 1 AND 50
    OR vendor ~ '[[:cntrl:]]' OR coalesce(length(tracking),0) NOT BETWEEN 1 AND 64
    OR tracking !~ '^[A-Za-z0-9 -]+$' OR tracking !~ '[A-Za-z0-9]')
    THEN RAISE EXCEPTION 'invalid tracking'; END IF;

  -- Serialize against payment/refund events and any edits made in Invoices.
  SELECT o.invoice_id INTO target FROM rarebits_internal.vault_orders o
    JOIN rarebits_internal.vault_stores s ON s.public_id=o.shop
    WHERE o.id=p_order AND s.user_id=auth.uid() FOR UPDATE OF o;
  IF target IS NULL THEN RAISE EXCEPTION 'order unavailable'; END IF;
  SELECT shipment_id INTO parcel FROM public.invoices WHERE id=target AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order unavailable'; END IF;
  IF parcel IS NOT NULL THEN
    PERFORM FROM public.shipments WHERE id=parcel AND user_id=auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order unavailable'; END IF;
  END IF;
  SELECT stage INTO current_stage FROM rarebits_internal.vault_dispatch WHERE id=p_order AND user_id=auth.uid();
  IF current_stage='pending' AND p_action='ship' THEN
    UPDATE public.shipments SET courier=vendor,tracking_no=tracking,ship_status='shipped',
      shipped_at=clock_timestamp(),updated_at=clock_timestamp()
      WHERE id=parcel AND user_id=auth.uid() AND ship_status='pending'
        AND (nullif(btrim(tracking_no),'') IS NULL OR btrim(tracking_no)=tracking)
        AND (nullif(btrim(courier),'') IS NULL OR btrim(courier)=vendor);
  ELSIF current_stage='shipped' AND p_action='deliver' THEN
    UPDATE public.shipments SET ship_status='delivered',delivered_at=clock_timestamp(),updated_at=clock_timestamp()
      WHERE id=parcel AND user_id=auth.uid() AND ship_status='shipped';
  ELSIF current_stage='prepare' AND p_action='ready' THEN
    INSERT INTO rarebits_internal.vault_pickups(order_id) VALUES (p_order);
  ELSIF current_stage='ready' AND p_action='collect' THEN
    UPDATE rarebits_internal.vault_pickups SET collected_at=clock_timestamp()
      WHERE order_id=p_order AND collected_at IS NULL;
  ELSE
    RAISE EXCEPTION 'order changed';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'order changed'; END IF;
  RETURN public.vault_seller_orders_v2(p_order);
END $$;
REVOKE ALL ON FUNCTION public.vault_fulfill_order_v1(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_fulfill_order_v1(uuid,text,text,text) TO authenticated;

-- Extend only the existing authenticated buyer's history, never an arbitrary order lookup.
CREATE FUNCTION public.vault_buyer_orders_v2(p_store uuid,p_issuer text,p_subject text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object('orders',coalesce(jsonb_agg(line.data || jsonb_strip_nulls(jsonb_build_object(
    'fulfillment',CASE WHEN v.stage<>'review' OR v.payment='review' THEN v.stage END,
    'courier',CASE WHEN v.stage IN ('shipped','delivered','returned') AND NOT v.shared_shipment THEN v.courier END,
    'tracking_no',CASE WHEN v.stage IN ('shipped','delivered','returned') AND NOT v.shared_shipment THEN v.tracking_no END
  )) ORDER BY line.pos),'[]'::jsonb))
  FROM jsonb_array_elements(public.vault_buyer_orders_v1(p_store,p_issuer,p_subject)->'orders')
    WITH ORDINALITY AS line(data,pos)
  JOIN rarebits_internal.vault_dispatch v ON v.id=(line.data->>'order_id')::uuid AND v.shop=p_store
$$;
REVOKE ALL ON FUNCTION public.vault_buyer_orders_v2(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_orders_v2(uuid,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
