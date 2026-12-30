-- 4G.6C. The signed webhook is restricted to the staging storefront and
-- sessions issued by 116. The existing ledger (104) serializes and deduplicates.
CREATE FUNCTION public.vault_stripe_event_v1(p_store uuid,p_event_id text,p_event jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  ord rarebits_internal.vault_orders;
BEGIN
  IF p_event->>'kind'='refund' THEN
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders
      WHERE shop=p_store AND payment_id=p_event->>'payment_id';
  ELSE
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders
      WHERE shop=p_store AND session_id=p_event->>'session_id';
  END IF;
  IF ord.test_session_deadline IS NULL OR ord.session_end IS DISTINCT FROM to_timestamp(ord.test_session_deadline)
     OR NOT EXISTS (SELECT FROM rarebits_internal.vault_order_details WHERE order_id=ord.id)
    THEN RAISE EXCEPTION 'not a storefront test order'; END IF;

  PERFORM public.vault_event_v1(p_event_id,p_event);
  -- Stripe's expiry precedes the two-minute webhook grace period. The
  -- release routine calls that a cancellation. Report the provider's reason.
  IF p_event->>'kind'='expired' THEN
    UPDATE rarebits_internal.vault_checkouts SET state='expired'
      WHERE shop=p_store AND request_id=ord.request_id AND state='cancelled';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.vault_stripe_event_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_stripe_event_v1(uuid,text,jsonb) TO service_role;

-- Never give the client provider identifiers, invoice IDs or raw event data.
CREATE FUNCTION public.vault_payment_status_v1(p_store uuid,p_request uuid,p_subject uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  needs_review boolean;
BEGIN
  result:=public.vault_test_payment_v1(p_store,p_request,p_subject,'status');
  SELECT o.review_required OR c.review_required INTO STRICT needs_review
    FROM rarebits_internal.vault_orders o JOIN rarebits_internal.vault_checkouts c USING(shop,request_id)
    WHERE o.shop=p_store AND o.request_id=p_request;
  IF needs_review THEN RETURN result || jsonb_build_object('state','review'); END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.vault_payment_status_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_payment_status_v1(uuid,uuid,uuid) TO service_role;

-- Preserve the buyer identity and seller session checks, grants and projection.
-- A late payment must never be presented as an ordinary expiry or a new sale.
DO $migration$
DECLARE
  signature regprocedure;
  body text;
  marker constant text:='CASE WHEN o.refunded_sen=o.total_sen THEN';
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.vault_buyer_orders_v1(uuid,text,text,uuid)'::regprocedure,
    'public.vault_seller_orders_v1(uuid,integer)'::regprocedure
  ] LOOP
    body:=pg_get_functiondef(signature);
    IF array_length(string_to_array(body,marker),1) IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Review status projection %',signature;
    END IF;
    EXECUTE replace(body,marker,
      'CASE WHEN o.review_required OR c.review_required THEN ''review'' WHEN o.refunded_sen=o.total_sen THEN');
  END LOOP;
END $migration$;
NOTIFY pgrst, 'reload schema';
