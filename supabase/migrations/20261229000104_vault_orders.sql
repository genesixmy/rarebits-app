-- 4E. Staging, test sessions only. Apply atomically after 103.
ALTER TABLE rarebits_internal.vault_checkouts DROP CONSTRAINT vault_checkouts_state_check,
  ADD CONSTRAINT vault_checkouts_state_check CHECK (state IN ('held','expired','cancelled','converted'));

CREATE TABLE rarebits_internal.vault_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop uuid NOT NULL,
  request_id uuid NOT NULL,
  UNIQUE(shop,request_id),
  FOREIGN KEY(shop,request_id) REFERENCES rarebits_internal.vault_checkouts ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('pickup','delivery')),
  shipping_sen integer NOT NULL CHECK (shipping_sen BETWEEN 0 AND 999900 AND (method='delivery' OR shipping_sen=0)),
  total_sen bigint NOT NULL CHECK (total_sen BETWEEN 1 AND 9999999999),
  session_id text UNIQUE,
  session_end timestamptz,
  payment_id text UNIQUE,
  invoice_id uuid UNIQUE REFERENCES public.invoices ON DELETE RESTRICT,
  refunded_sen bigint NOT NULL DEFAULT 0 CHECK (refunded_sen BETWEEN 0 AND total_sen),
  review_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Single Stripe test account. Record each delivery and its business operation.
CREATE TABLE rarebits_internal.vault_events (
  event_id text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES rarebits_internal.vault_orders ON DELETE RESTRICT,
  operation text NOT NULL,
  payload jsonb NOT NULL,
  original boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX vault_first_event ON rarebits_internal.vault_events(operation) WHERE original;
CREATE INDEX vault_order_events ON rarebits_internal.vault_events(order_id);
ALTER TABLE rarebits_internal.vault_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_orders,rarebits_internal.vault_events FROM PUBLIC,anon,authenticated,service_role;

-- Freeze the reviewed core posting code privately. Public seller functions,
-- signatures and auth guards stay unchanged. Refuse any unreviewed core drift.
DO $install$
DECLARE
  src record;
  body text;
  guard text;
  signature regprocedure;
BEGIN
  FOR src IN SELECT * FROM (VALUES
    ('mark_invoice_as_paid(uuid,uuid)','fef8d3255662d657dd84fb9b3b16caf7',
      'IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN'),
    ('create_invoice_refund(uuid,uuid,text,numeric,text,text,jsonb)','73c19e022b16779e5c59035a526ec7f9',
      'IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN')
  ) AS core(fn,expected,caller) LOOP
    signature:=('public.'||src.fn)::regprocedure;
    IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=signature)<>src.expected
      THEN RAISE EXCEPTION 'Review updated core function %',signature; END IF;
    body:=pg_get_functiondef(signature);
    guard:='IF NOT EXISTS (SELECT FROM rarebits_internal.vault_orders vo
      JOIN rarebits_internal.vault_stores vs ON vs.public_id=vo.shop
      WHERE vo.invoice_id=p_invoice_id AND vs.user_id=p_user_id) THEN';
    IF strpos(body,src.caller)=0 OR strpos(body,'CREATE OR REPLACE FUNCTION public.')<>1
      THEN RAISE EXCEPTION 'Unexpected core definition'; END IF;
    body:=replace(body,'CREATE OR REPLACE FUNCTION public.','CREATE FUNCTION rarebits_internal.vault_core_');
    body:=replace(body,'SECURITY DEFINER','SECURITY INVOKER');
    EXECUTE replace(body,src.caller,guard);
    EXECUTE format('REVOKE ALL ON FUNCTION rarebits_internal.vault_core_%s FROM PUBLIC,anon,authenticated,service_role',src.fn);
  END LOOP;
END $install$;

-- Server determines shipping and binds one provider session before returning its URL.
CREATE FUNCTION public.vault_order_v1(p_store uuid,p_request uuid,p_action text,p_data jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  req rarebits_internal.vault_checkouts;
  ord rarebits_internal.vault_orders;
  fee integer;
  amount numeric;
  deadline timestamptz;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('create','bind','status','cancel')
    OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid order'; END IF;
  SELECT * INTO STRICT req FROM rarebits_internal.vault_checkouts
    WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  SELECT * INTO ord FROM rarebits_internal.vault_orders WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  IF p_action='cancel' AND ord.session_id IS NOT NULL AND req.state='held' THEN
    RAISE EXCEPTION 'expire provider session first';
  END IF;
  PERFORM rarebits_internal.release_checkout(p_store,p_request,p_action='cancel');
  SELECT * INTO STRICT req FROM rarebits_internal.vault_checkouts WHERE shop=p_store AND request_id=p_request;
  IF p_action='create' THEN
    fee:=(p_data->>'shipping_sen')::integer;
    IF ord.id IS NULL THEN
      IF req.state<>'held' THEN RAISE EXCEPTION 'inactive checkout'; END IF;
      SELECT sum(qty::numeric*price_sen)+fee INTO amount
        FROM jsonb_to_recordset(req.cart) AS c(qty int,price_sen bigint);
      INSERT INTO rarebits_internal.vault_orders(shop,request_id,method,shipping_sen,total_sen)
        VALUES(p_store,p_request,p_data->>'method',fee,amount) RETURNING * INTO ord;
    ELSIF (ord.method,ord.shipping_sen) IS DISTINCT FROM (p_data->>'method',fee)
      THEN RAISE EXCEPTION 'order conflict'; END IF;
  END IF;
  IF ord.id IS NULL THEN RAISE EXCEPTION 'missing order'; END IF;
  IF p_action='bind' THEN
    deadline:=to_timestamp((p_data->>'expires_at')::bigint);
    IF ord.session_id IS NOT NULL THEN
      IF (ord.session_id,ord.session_end) IS DISTINCT FROM (p_data->>'session_id',deadline)
        THEN RAISE EXCEPTION 'session conflict'; END IF;
    ELSE
      IF req.state<>'held' OR (p_data->>'session_id' ~ '^cs_test_[A-Za-z0-9]{1,160}$') IS NOT TRUE
        OR (p_data->>'order_id')::uuid IS DISTINCT FROM ord.id
        OR p_data->>'currency' IS DISTINCT FROM 'MYR'
        OR (p_data->>'amount_sen')::bigint IS DISTINCT FROM ord.total_sen
        OR deadline IS NULL OR deadline NOT BETWEEN clock_timestamp()+interval '29 minutes' AND clock_timestamp()+interval '31 minutes'
        THEN RAISE EXCEPTION 'invalid test session'; END IF;
      UPDATE rarebits_internal.vault_orders SET session_id=p_data->>'session_id',session_end=deadline WHERE id=ord.id;
      UPDATE rarebits_internal.vault_checkouts SET expires_at=deadline+interval '2 minutes'
        WHERE shop=p_store AND request_id=p_request RETURNING * INTO req;
    END IF;
  END IF;
  RETURN jsonb_build_object('order_id',ord.id,'currency','MYR','amount_sen',ord.total_sen,
    'session_deadline',floor(extract(epoch FROM ord.created_at))::bigint+1850,
    'expires_at',req.expires_at,'review_required',ord.review_required OR req.review_required,
    'refunded_sen',ord.refunded_sen,'invoice_id',ord.invoice_id,'state',CASE
      WHEN ord.refunded_sen=ord.total_sen THEN 'refunded'
      WHEN ord.refunded_sen>0 THEN 'partially_refunded'
      WHEN ord.invoice_id IS NOT NULL THEN 'paid'
      ELSE req.state END);
END $$;
REVOKE ALL ON FUNCTION public.vault_order_v1(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_order_v1(uuid,uuid,text,jsonb) TO service_role;

-- Called only while holding the checkout and order locks. Use the same
-- wallet-before-items lock order as the core walk-in payment.
CREATE FUNCTION rarebits_internal.post_vault_sale(ord rarebits_internal.vault_orders,p_payment text)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp SET timezone='Asia/Kuala_Lumpur' AS $$
DECLARE
  owner_id uuid;
  inv uuid;
  line record;
  paid record;
  items jsonb;
  num text;
BEGIN
  SELECT user_id INTO STRICT owner_id FROM rarebits_internal.vault_stores WHERE public_id=ord.shop;
  num:=public.generate_invoice_number(owner_id);
  PERFORM 1 FROM public.wallets WHERE user_id=owner_id AND account_type='Business'
    ORDER BY created_at,id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing business wallet'; END IF;
  PERFORM 1 FROM public.items i JOIN rarebits_internal.vault_checkout_holds h ON h.item_id=i.id
    WHERE h.shop=ord.shop AND h.request_id=ord.request_id ORDER BY i.id FOR UPDATE OF i;
  SELECT cart INTO STRICT items FROM rarebits_internal.vault_checkouts WHERE shop=ord.shop AND request_id=ord.request_id;
  IF (SELECT count(*) FROM jsonb_to_recordset(items) c(variant_id uuid,qty int)
    JOIN rarebits_internal.vault_listings l ON l.id=c.variant_id AND l.user_id=owner_id
    JOIN rarebits_internal.vault_checkout_holds h ON h.item_id=l.item_id AND h.shop=ord.shop AND h.request_id=ord.request_id
    JOIN public.inventory_reservations r ON r.id=h.reservation_id AND r.item_id=h.item_id AND r.quantity_reserved=c.qty)
    <>jsonb_array_length(items) THEN RAISE EXCEPTION 'hold mismatch'; END IF;

  PERFORM rarebits_internal.release_checkout(ord.shop,ord.request_id,true);
  UPDATE rarebits_internal.vault_checkouts SET state='converted'
    WHERE shop=ord.shop AND request_id=ord.request_id AND state='cancelled';
  IF NOT FOUND THEN
    UPDATE rarebits_internal.vault_orders SET review_required=true WHERE id=ord.id;
    RETURN;
  END IF;
  INSERT INTO public.invoices(user_id,invoice_number,platform,shipping_method,shipping_required,shipping_charged)
    VALUES(owner_id,num,'Vault',ord.method,ord.method='delivery',ord.shipping_sen/100.0) RETURNING id INTO inv;
  UPDATE rarebits_internal.vault_orders SET invoice_id=inv,payment_id=p_payment WHERE id=ord.id;
  FOR line IN SELECT l.item_id,c.qty,c.price_sen FROM jsonb_to_recordset(items) c(variant_id uuid,qty int,price_sen bigint)
    JOIN rarebits_internal.vault_listings l ON l.id=c.variant_id AND l.user_id=owner_id ORDER BY l.item_id
  LOOP
    IF (SELECT success FROM public.add_item_to_invoice(inv,line.item_id,line.qty,line.price_sen/100.0,owner_id)) IS NOT TRUE
      THEN RAISE EXCEPTION 'invalid invoice line'; END IF;
  END LOOP;
  SELECT * INTO STRICT paid FROM rarebits_internal.vault_core_mark_invoice_as_paid(inv,owner_id);
  IF paid.success IS NOT TRUE OR NOT EXISTS (
    SELECT FROM public.transactions WHERE id=paid.transaction_id AND invoice_id=inv AND user_id=owner_id
      AND type='sale' AND amount*100=ord.total_sen
  ) THEN RAISE EXCEPTION 'sale not posted'; END IF;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.post_vault_sale(rarebits_internal.vault_orders,text)
  FROM PUBLIC,anon,authenticated,service_role;

-- Normalized, verified Stripe test events only. No caller-supplied seller,
-- invoice, item, wallet or shipping details. A provider refund never proves a return.
CREATE FUNCTION public.vault_event_v1(p_event_id text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  kind text:=p_event->>'kind';
  payment text:=p_event->>'payment_id';
  session_key text:=p_event->>'session_id';
  refund text:=p_event->>'refund_id';
  amount bigint:=(p_event->>'amount_sen')::bigint;
  op text;
  ord rarebits_internal.vault_orders;
  req rarebits_internal.vault_checkouts;
  prior rarebits_internal.vault_events;
  seller uuid;
  result record;
BEGIN
  IF (p_event_id ~ '^evt_[A-Za-z0-9]{1,160}$') IS NOT TRUE OR kind IS NULL
     OR kind NOT IN ('paid','expired','refund') OR jsonb_typeof(p_event) IS DISTINCT FROM 'object'
     OR pg_column_size(p_event)>2048 THEN RAISE EXCEPTION 'invalid event'; END IF;
  IF kind<>'expired' AND (p_event->>'currency' IS DISTINCT FROM 'MYR' OR coalesce(amount,0)<1
     OR (payment ~ '^pi_[A-Za-z0-9]{1,160}$') IS NOT TRUE) THEN RAISE EXCEPTION 'invalid payment'; END IF;
  IF kind='refund' THEN
    IF (refund ~ '^re_[A-Za-z0-9]{1,160}$') IS NOT TRUE THEN RAISE EXCEPTION 'invalid refund'; END IF;
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders WHERE payment_id=payment;
    op:='refund/'||refund;
  ELSE
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders WHERE session_id=session_key;
    IF (p_event->>'order_id')::uuid IS DISTINCT FROM ord.id THEN RAISE EXCEPTION 'wrong order'; END IF;
    IF kind='paid' AND amount<>ord.total_sen THEN RAISE EXCEPTION 'amount mismatch'; END IF;
    op:=CASE WHEN kind='paid' THEN 'paid/'||payment ELSE 'expired/'||session_key END;
  END IF;
  SELECT * INTO STRICT req FROM rarebits_internal.vault_checkouts
    WHERE shop=ord.shop AND request_id=ord.request_id FOR UPDATE;
  SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders WHERE id=ord.id FOR UPDATE;
  SELECT * INTO prior FROM rarebits_internal.vault_events WHERE event_id=p_event_id;
  IF NOT FOUND THEN
    SELECT * INTO prior FROM rarebits_internal.vault_events WHERE operation=op AND original;
    INSERT INTO rarebits_internal.vault_events(event_id,order_id,operation,payload,original)
      VALUES(p_event_id,ord.id,op,p_event,prior.event_id IS NULL);
  END IF;
  IF prior.event_id IS NOT NULL THEN
    IF prior.order_id<>ord.id OR prior.payload<>p_event THEN RAISE EXCEPTION 'event conflict'; END IF;
  ELSIF kind='expired' THEN
    PERFORM rarebits_internal.release_checkout(req.shop,req.request_id,true);
  ELSIF kind='paid' THEN
    IF req.state<>'held' OR req.expires_at<=clock_timestamp() OR ord.invoice_id IS NOT NULL THEN
      PERFORM rarebits_internal.release_checkout(req.shop,req.request_id,false);
      UPDATE rarebits_internal.vault_orders SET review_required=true WHERE id=ord.id;
    ELSE
      PERFORM rarebits_internal.post_vault_sale(ord,payment);
    END IF;
  ELSE
    SELECT user_id INTO STRICT seller FROM rarebits_internal.vault_stores WHERE public_id=ord.shop;
    IF amount>ord.total_sen-ord.refunded_sen OR NOT EXISTS (
      SELECT FROM public.invoices WHERE id=ord.invoice_id AND user_id=seller
        AND total_amount*100=ord.total_sen AND final_total*100=ord.total_sen-ord.refunded_sen FOR UPDATE
    ) THEN RAISE EXCEPTION 'refund requires reconciliation'; END IF;
    SELECT * INTO STRICT result FROM rarebits_internal.vault_core_create_invoice_refund(
      ord.invoice_id,seller,'goodwill',amount/100.0,'Vault refund',refund,'[]');
    IF result.success IS NOT TRUE OR result.final_total*100 IS DISTINCT FROM ord.total_sen-ord.refunded_sen-amount
      THEN RAISE EXCEPTION 'refund not posted'; END IF;
    UPDATE rarebits_internal.vault_orders SET refunded_sen=refunded_sen+amount WHERE id=ord.id;
  END IF;
  RETURN public.vault_order_v1(req.shop,req.request_id,'status');
END $$;
REVOKE ALL ON FUNCTION public.vault_event_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_event_v1(text,jsonb) TO service_role;
