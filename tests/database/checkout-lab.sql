-- 4D.4, disposable PostgreSQL only. No migration, API grant or payment handler.
-- Run as the local cluster owner without a seller session.
CREATE SCHEMA checkout_lab;
CREATE TABLE checkout_lab.requests (
  shop uuid NOT NULL,
  request_id uuid NOT NULL,
  cart jsonb NOT NULL,
  holds uuid[] NOT NULL DEFAULT '{}',
  expires_at timestamptz,
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held','expired','cancelled')),
  PRIMARY KEY (shop,request_id)
);

CREATE FUNCTION checkout_lab.reserve(p_shop uuid, p_request uuid, p_cart jsonb)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  existing checkout_lab.requests;
  line record;
  offer record;
  reservation uuid;
  ids uuid[] := '{}';
BEGIN
  IF jsonb_typeof(p_cart) IS DISTINCT FROM 'array' OR jsonb_array_length(p_cart) NOT BETWEEN 1 AND 20
    THEN RAISE EXCEPTION 'invalid cart'; END IF;

  -- Replaying a request must never add a second hold, even after release.
  INSERT INTO checkout_lab.requests(shop,request_id,cart) VALUES(p_shop,p_request,p_cart)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO STRICT existing FROM checkout_lab.requests
      WHERE shop=p_shop AND request_id=p_request FOR UPDATE;
    IF existing.cart<>p_cart THEN RAISE EXCEPTION 'request conflict'; END IF;
    IF existing.state='held' AND existing.expires_at<=clock_timestamp()
      THEN RAISE EXCEPTION 'expired hold'; END IF;
    RETURN existing.state;
  END IF;

  PERFORM 1 FROM rarebits_internal.vault_stores WHERE public_id=p_shop AND state='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'store unavailable'; END IF;
  IF (SELECT count(DISTINCT variant_id) FROM jsonb_to_recordset(p_cart) AS c(variant_id uuid))
     <>jsonb_array_length(p_cart) THEN RAISE EXCEPTION 'invalid variants'; END IF;

  -- Match the core invoice lock order. Re-read the approved offer in a new
  -- statement after each lock wait, never from the original cart snapshot.
  FOR line IN
    SELECT i.id, l.id AS variant_id, c.qty, c.price_sen
    FROM jsonb_to_recordset(p_cart) AS c(variant_id uuid,qty int,price_sen bigint)
    JOIN rarebits_internal.vault_listings l ON l.id=c.variant_id
    JOIN rarebits_internal.vault_stores s ON s.id=l.store_id AND s.public_id=p_shop
    JOIN public.items i ON (i.user_id,i.id)=(l.user_id,l.item_id)
    ORDER BY i.id FOR UPDATE OF i
  LOOP
    IF coalesce(line.qty,0)<1 THEN RAISE EXCEPTION 'invalid quantity'; END IF;
    SELECT * INTO offer FROM rarebits_internal.vault_page(p_shop,NULL,line.variant_id,NULL,1);
    IF NOT FOUND OR offer.currency IS DISTINCT FROM 'MYR' OR offer.price_sen IS DISTINCT FROM line.price_sen
      THEN RAISE EXCEPTION 'offer changed'; END IF;
    IF offer.availability IS DISTINCT FROM 'Available' OR offer.available<line.qty
      THEN RAISE EXCEPTION 'stock unavailable'; END IF;
    INSERT INTO public.inventory_reservations(item_id,quantity_reserved)
      VALUES (line.id,line.qty) RETURNING id INTO reservation;
    ids := array_append(ids,reservation);
  END LOOP;
  IF cardinality(ids)<>jsonb_array_length(p_cart) THEN RAISE EXCEPTION 'missing listing'; END IF;
  UPDATE checkout_lab.requests SET holds=ids, expires_at=clock_timestamp()+interval '10 minutes'
    WHERE shop=p_shop AND request_id=p_request;
  RETURN 'held';
END $$;

-- Explicit cleanup models one tick of an expiry worker, or a cancellation.
CREATE FUNCTION checkout_lab.release(p_shop uuid, p_request uuid, cancel_now boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  req checkout_lab.requests;
  removed int;
BEGIN
  SELECT * INTO STRICT req FROM checkout_lab.requests
    WHERE shop=p_shop AND request_id=p_request FOR UPDATE;
  IF req.state<>'held' THEN RETURN req.state; END IF;
  IF req.expires_at<=clock_timestamp() THEN req.state:='expired';
  ELSIF cancel_now THEN req.state:='cancelled';
  ELSE RETURN 'held';
  END IF;
  PERFORM 1 FROM public.items WHERE id IN (
    SELECT item_id FROM public.inventory_reservations WHERE id=ANY(req.holds)
  ) ORDER BY id FOR UPDATE;
  DELETE FROM public.inventory_reservations WHERE id=ANY(req.holds);
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed<>cardinality(req.holds) THEN RAISE EXCEPTION 'hold mismatch'; END IF;
  UPDATE checkout_lab.requests SET state=req.state WHERE shop=p_shop AND request_id=p_request;
  RETURN req.state;
END $$;
