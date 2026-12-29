-- 4G.4E. Quote only a server-owned hold. No buyer data, order or payment.
CREATE OR REPLACE FUNCTION public.vault_checkout_quote_v1(
  p_action text, p_store uuid, p_request uuid, p_cart jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb;
  policy jsonb;
  subtotal numeric;
  options jsonb := '{}';
  key text;
  zone jsonb;
  fee integer;
  promo boolean;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('reserve','status','cancel') THEN
    RAISE EXCEPTION 'invalid checkout request';
  END IF;
  -- v1 locks the checkout and handles atomic reservations, retries and release.
  result := public.vault_checkout_v1(p_action,p_store,p_request,p_cart);
  IF result->>'state' <> 'held' THEN RETURN result; END IF;
  SELECT sum(line.qty::numeric * line.price_sen) INTO subtotal
    FROM rarebits_internal.vault_checkouts c
    CROSS JOIN LATERAL jsonb_to_recordset(c.cart) AS line(qty integer,price_sen bigint)
    WHERE c.shop=p_store AND c.request_id=p_request AND c.state='held';
  IF subtotal IS NULL OR subtotal NOT BETWEEN 1 AND 9999999999 THEN
    RAISE EXCEPTION 'invalid checkout amount';
  END IF;

  SELECT i.shipping_policy INTO policy FROM rarebits_internal.vault_stores s
    JOIN public.invoice_settings i ON i.user_id=s.user_id
    WHERE s.public_id=p_store AND s.state='active';
  IF policy IS NOT NULL AND rarebits_internal.valid_shipping_policy_v1(policy) IS TRUE THEN
    IF policy->>'pickup'='true' THEN
      options:=jsonb_build_object('pickup',jsonb_build_object('fee',0,'total',subtotal,'promotion',false));
    END IF;
    FOREACH key IN ARRAY ARRAY['peninsula','sabah','sarawak','labuan'] LOOP
      zone:=policy->'zones'->key;
      CONTINUE WHEN zone->>'enabled' IS DISTINCT FROM 'true';
      fee:=(zone->>'rateSen')::integer;
      promo:=fee>0 AND policy->>'freeEnabled'='true' AND zone->>'free'='true'
        AND subtotal>(policy->>'aboveSen')::integer;
      IF promo THEN fee:=0; END IF;
      IF subtotal+fee<=9999999999 THEN
        options:=options||jsonb_build_object(key,jsonb_build_object(
          'fee',fee,'total',subtotal+fee,'promotion',promo));
      END IF;
    END LOOP;
  END IF;
  RETURN result||jsonb_build_object('server_now',clock_timestamp(),
    'quote',jsonb_build_object('subtotal',subtotal,'options',options));
END $$;
REVOKE ALL ON FUNCTION public.vault_checkout_quote_v1(text,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_checkout_quote_v1(text,uuid,uuid,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
