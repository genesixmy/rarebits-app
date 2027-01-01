-- 4I.6C. Apply atomically after 125. No payment route or event grant.
-- NULL marks holds made without a domain (including the existing loopback shop).
ALTER TABLE rarebits_internal.vault_checkouts ADD COLUMN address_revision bigint;

-- The service may use the quote and order facade only. Keep the original
-- routines private so all nested calls run under the same shop lock.
REVOKE ALL ON FUNCTION public.vault_checkout_v1(text,uuid,uuid,jsonb),
  public.vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint),
  public.vault_checkout_quote_v1(text,uuid,uuid,jsonb),
  public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.vault_checkout_quote_v1(text,uuid,uuid,jsonb) SET SCHEMA rarebits_internal;
ALTER FUNCTION public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb) SET SCHEMA rarebits_internal;

-- Only the internal confirmation path needs to re-quote an already checked
-- request. Abort on schema drift instead of silently changing another caller.
DO $migration$
DECLARE
  body text:=pg_get_functiondef('public.vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint)'::regprocedure);
  marker constant text:='public.vault_checkout_quote_v1(';
BEGIN
  IF array_length(string_to_array(body,marker),1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Review checkout quote dependency';
  END IF;
  EXECUTE replace(body,marker,'rarebits_internal.vault_checkout_quote_v1(');
END $migration$;

CREATE FUNCTION rarebits_internal.check_vault_checkout_origin(
  p_store uuid,p_request uuid,p_hostname text,p_revision bigint
) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  original bigint;
BEGIN
  -- Serialize even the first reservation with directory changes and retries.
  PERFORM rarebits_internal.require_vault_origin(p_store,p_hostname,p_revision);
  SELECT address_revision INTO original FROM rarebits_internal.vault_checkouts
    WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF original IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Checkout address changed'; END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.check_vault_checkout_origin(uuid,uuid,text,bigint)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.vault_checkout_quote_v1(
  p_action text,p_store uuid,p_request uuid,p_cart jsonb DEFAULT NULL,
  p_hostname text DEFAULT NULL,p_revision bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  existing boolean;
  result jsonb;
BEGIN
  existing:=rarebits_internal.check_vault_checkout_origin(p_store,p_request,p_hostname,p_revision);
  -- Once confirmed, only the order facade may read or release the hold.
  -- It verifies the buyer and enforces the bound-session cancellation rule.
  IF existing AND EXISTS (SELECT FROM rarebits_internal.vault_orders
      WHERE shop=p_store AND request_id=p_request) THEN
    RAISE EXCEPTION 'Use order status';
  END IF;
  result:=rarebits_internal.vault_checkout_quote_v1(p_action,p_store,p_request,p_cart);
  IF NOT existing AND p_action='reserve' AND p_revision IS NOT NULL THEN
    UPDATE rarebits_internal.vault_checkouts SET address_revision=p_revision
      WHERE shop=p_store AND request_id=p_request AND address_revision IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Checkout address changed'; END IF;
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.vault_checkout_order_v2(
  p_store uuid,p_request uuid,p_action text,p_subject uuid,
  p_zone text DEFAULT NULL,p_expected_sen bigint DEFAULT NULL,p_recipient jsonb DEFAULT NULL,
  p_hostname text DEFAULT NULL,p_revision bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM rarebits_internal.check_vault_checkout_origin(p_store,p_request,p_hostname,p_revision);
  RETURN rarebits_internal.vault_checkout_order_v2(
    p_store,p_request,p_action,p_subject,p_zone,p_expected_sen,p_recipient);
END $$;
REVOKE ALL ON FUNCTION public.vault_checkout_quote_v1(text,uuid,uuid,jsonb,text,bigint),
  public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb,text,bigint)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_checkout_quote_v1(text,uuid,uuid,jsonb,text,bigint),
  public.vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb,text,bigint)
  TO service_role;
NOTIFY pgrst, 'reload schema';
