-- A checkout request is generated and owned by the staging server. The
-- browser cannot choose its UUID, issuer, buyer, shipping fee or final total.
CREATE FUNCTION public.vault_checkout_order_v1(
  p_store uuid, p_request uuid, p_action text, p_subject uuid,
  p_zone text DEFAULT NULL, p_expected_sen bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  issuer_url constant text := 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  person uuid;
  ord rarebits_internal.vault_orders;
  result jsonb;
  choice jsonb;
  delivery text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('confirm','status','cancel')
    OR (p_action='confirm' AND (p_zone IS NULL OR p_zone NOT IN
      ('pickup','peninsula','sabah','sarawak','labuan') OR p_expected_sen IS NULL OR p_expected_sen<1))
    OR (p_action<>'confirm' AND (p_zone IS NOT NULL OR p_expected_sen IS NOT NULL))
    THEN RAISE EXCEPTION 'invalid submission'; END IF;

  -- Serialize confirmations and cancellation on the same lock as 103/104.
  PERFORM 1 FROM rarebits_internal.vault_checkouts
    WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing checkout'; END IF;
  IF p_subject IS NOT NULL THEN
    SELECT b.id INTO person FROM rarebits_internal.vault_buyers b
      JOIN rarebits_internal.vault_stores s ON s.public_id=b.shop
      JOIN public.clients c ON c.id=b.client_id AND c.user_id=s.user_id
      WHERE b.shop=p_store AND b.issuer=issuer_url AND b.subject=p_subject::text
      FOR SHARE OF b;
    IF NOT FOUND THEN RAISE EXCEPTION 'buyer unavailable'; END IF;
  END IF;
  SELECT * INTO ord FROM rarebits_internal.vault_orders
    WHERE shop=p_store AND request_id=p_request FOR UPDATE;
  delivery:=CASE WHEN p_zone='pickup' THEN 'pickup' ELSE 'delivery' END;
  IF ord.id IS NOT NULL THEN
    -- Never adopt an existing guest order, reassign a buyer, or bypass the
    -- provider's cancellation guard. Retries keep the original price.
    IF ord.buyer_id IS DISTINCT FROM person THEN RAISE EXCEPTION 'different buyer'; END IF;
    IF p_action='confirm' AND (ord.method<>delivery OR ord.total_sen<>p_expected_sen)
      THEN RAISE EXCEPTION 'order conflict'; END IF;
    result:=public.vault_order_v1(p_store,p_request,CASE WHEN p_action='cancel' THEN 'cancel' ELSE 'status' END);
  ELSE
    result:=public.vault_checkout_quote_v1(CASE WHEN p_action='cancel' THEN 'cancel' ELSE 'status' END,p_store,p_request);
    IF p_action<>'confirm' OR result->>'state'<>'held' THEN RETURN result; END IF;
    choice:=result->'quote'->'options'->p_zone;
    IF (choice->>'total')::bigint IS DISTINCT FROM p_expected_sen THEN
      RETURN result||jsonb_build_object('requote',true);
    END IF;
    result:=public.vault_order_v1(p_store,p_request,'create',
      jsonb_build_object('method',delivery,'shipping_sen',(choice->>'fee')::integer));
    IF (result->>'amount_sen')::bigint IS DISTINCT FROM p_expected_sen
      THEN RAISE EXCEPTION 'order total changed'; END IF;
    IF person IS NOT NULL THEN
      PERFORM public.vault_buyer_orders_v1(p_store,issuer_url,p_subject::text,p_request);
    END IF;
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders
      WHERE shop=p_store AND request_id=p_request;
    IF ord.buyer_id IS DISTINCT FROM person THEN RAISE EXCEPTION 'link failed'; END IF;
  END IF;

  RETURN jsonb_build_object('state',result->>'state','expires_at',result->'expires_at',
    'server_now',clock_timestamp(),'order',jsonb_build_object('method',ord.method,
    'shipping_sen',ord.shipping_sen,'total_sen',ord.total_sen,'linked',ord.buyer_id IS NOT NULL));
END $$;
REVOKE ALL ON FUNCTION public.vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
