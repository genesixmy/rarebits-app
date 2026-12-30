-- 4G.6B staging. Only the first explicit payment attempt starts the Stripe
-- deadline. This does not extend a hold. Only a verified bind in 104 can do so.
ALTER TABLE rarebits_internal.vault_orders ADD COLUMN test_session_deadline bigint;

CREATE FUNCTION public.vault_test_payment_v1(
  p_store uuid,p_request uuid,p_subject uuid,p_action text,p_session jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  ord rarebits_internal.vault_orders;
  deadline bigint;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('start','bind','status')
    OR (p_action='bind') IS DISTINCT FROM (p_session IS NOT NULL)
    THEN RAISE EXCEPTION 'invalid payment request'; END IF;

  -- The owner check also locks the checkout before the order. Never accept
  -- an amount, recipient, buyer association or order ID from the browser.
  result:=public.vault_checkout_order_v2(p_store,p_request,'status',p_subject);
  IF NOT (result ? 'order') THEN RAISE EXCEPTION 'missing order'; END IF;
  SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders
    WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  IF p_action='status' THEN
    RETURN result || jsonb_build_object('bound',ord.session_id IS NOT NULL);
  END IF;
  IF result->>'state' IS DISTINCT FROM 'held' OR ord.review_required OR ord.invoice_id IS NOT NULL
    OR NOT EXISTS (SELECT FROM rarebits_internal.vault_order_details WHERE order_id=ord.id)
    OR NOT EXISTS (SELECT FROM rarebits_internal.vault_stores WHERE public_id=p_store AND state='active')
    OR EXISTS (SELECT FROM rarebits_internal.vault_checkouts WHERE shop=p_store AND request_id=p_request AND review_required)
    THEN RAISE EXCEPTION 'payment unavailable'; END IF;

  deadline:=ord.test_session_deadline;
  IF p_action='start' AND deadline IS NULL AND ord.session_id IS NULL THEN
    deadline:=floor(extract(epoch FROM clock_timestamp()))::bigint+1850;
    UPDATE rarebits_internal.vault_orders SET test_session_deadline=deadline WHERE id=ord.id;
  END IF;
  IF deadline IS NULL OR deadline<=extract(epoch FROM clock_timestamp())
    THEN RAISE EXCEPTION 'payment window closed'; END IF;
  IF p_action='bind' THEN
    IF (p_session->>'expires_at')::bigint IS DISTINCT FROM deadline
      OR (p_session->>'amount_sen')::bigint IS DISTINCT FROM ord.total_sen
      OR p_session->>'order_id' IS DISTINCT FROM ord.id::text
      OR p_session->>'currency' IS DISTINCT FROM 'MYR'
      THEN RAISE EXCEPTION 'payment mismatch'; END IF;
    RETURN public.vault_order_v1(p_store,p_request,'bind',p_session);
  END IF;

  RETURN jsonb_build_object('order_id',ord.id,'currency','MYR','state','held',
    'amount_sen',ord.total_sen,'session_deadline',deadline,'session_id',ord.session_id);
END $$;
REVOKE ALL ON FUNCTION public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
