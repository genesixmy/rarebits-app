-- 4D.5. Run transactionally after 102. Schedule the private sweeper separately.
-- Only a trusted backend can supply the store-scoped request UUID.
CREATE TABLE rarebits_internal.vault_checkouts (
  shop uuid NOT NULL REFERENCES rarebits_internal.vault_stores(public_id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  cart jsonb NOT NULL CHECK (jsonb_array_length(cart) BETWEEN 1 AND 20),
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held','expired','cancelled')),
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '10 minutes'),
  released_at timestamptz,
  review_required boolean NOT NULL DEFAULT false,
  PRIMARY KEY (shop,request_id),
  CHECK ((state='held')=(released_at IS NULL)),
  CHECK (NOT review_required OR state<>'held')
);
CREATE INDEX vault_due ON rarebits_internal.vault_checkouts(expires_at) WHERE state='held';

-- Active links only. A core item/reservation or its shop cannot disappear
-- while held. No buyer identity or request token goes into the seller record.
CREATE TABLE rarebits_internal.vault_checkout_holds (
  shop uuid NOT NULL,
  request_id uuid NOT NULL,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  reservation_id uuid PRIMARY KEY REFERENCES public.inventory_reservations(id) ON DELETE RESTRICT,
  UNIQUE (shop,request_id,item_id),
  FOREIGN KEY (shop,request_id) REFERENCES rarebits_internal.vault_checkouts ON DELETE RESTRICT
);
CREATE INDEX vault_held_item ON rarebits_internal.vault_checkout_holds(item_id);
ALTER TABLE rarebits_internal.vault_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_checkout_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_checkouts, rarebits_internal.vault_checkout_holds
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION rarebits_internal.guard_checkout_hold() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='inventory_reservations' THEN
    IF EXISTS (SELECT FROM rarebits_internal.vault_checkout_holds WHERE reservation_id=OLD.id)
      THEN RAISE EXCEPTION 'Tempahan checkout aktif tidak boleh diubah atau dipadam.'; END IF;
  ELSIF EXISTS (SELECT FROM rarebits_internal.vault_checkout_holds WHERE item_id=OLD.id) AND
    (NEW.status IS DISTINCT FROM 'reserved' OR NEW.quantity_reserved IS DISTINCT FROM
      (SELECT sum(quantity_reserved) FROM public.inventory_reservations WHERE item_id=OLD.id))
    THEN RAISE EXCEPTION 'Baki tempahan checkout tidak sepadan.';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.guard_checkout_hold() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER protect_checkout_reservation BEFORE UPDATE OR DELETE ON public.inventory_reservations
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.guard_checkout_hold();
CREATE TRIGGER protect_checkout_counter BEFORE UPDATE OF status,quantity_reserved ON public.items
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.guard_checkout_hold();

-- Shared by cancellation, inline expiry and the scheduled job. Lock the
-- request first and then its items in the same UUID order as the sales RPC.
CREATE FUNCTION rarebits_internal.release_checkout(p_shop uuid,p_request uuid,p_cancel boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  req rarebits_internal.vault_checkouts;
  removed int;
  ids uuid[];
BEGIN
  SELECT * INTO STRICT req FROM rarebits_internal.vault_checkouts
    WHERE shop=p_shop AND request_id=p_request FOR UPDATE;
  IF req.state<>'held' THEN RETURN; END IF;
  IF req.expires_at<=clock_timestamp() THEN req.state:='expired';
  ELSIF p_cancel THEN req.state:='cancelled';
  ELSE RETURN;
  END IF;
  PERFORM 1 FROM public.items i JOIN rarebits_internal.vault_checkout_holds h ON i.id=h.item_id
    WHERE h.shop=p_shop AND h.request_id=p_request ORDER BY i.id FOR UPDATE OF i;
  WITH links AS (
    DELETE FROM rarebits_internal.vault_checkout_holds WHERE shop=p_shop AND request_id=p_request
      RETURNING reservation_id
  ) SELECT array_agg(reservation_id) INTO ids FROM links;
  DELETE FROM public.inventory_reservations WHERE id=ANY(ids);
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed<>jsonb_array_length(req.cart) THEN RAISE EXCEPTION 'checkout hold mismatch'; END IF;
  UPDATE rarebits_internal.vault_checkouts SET state=req.state,released_at=clock_timestamp()
    WHERE shop=p_shop AND request_id=p_request;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.release_checkout(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION rarebits_internal.expire_checkouts() RETURNS integer
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  req record;
  n integer := 0;
BEGIN
  FOR req IN SELECT shop,request_id FROM rarebits_internal.vault_checkouts
    WHERE state='held' AND expires_at<=statement_timestamp()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM rarebits_internal.release_checkout(req.shop,req.request_id,false);
    n:=n+1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.expire_checkouts() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION rarebits_internal.reserve_checkout(p_shop uuid,p_request uuid,p_cart jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  line record;
  offer record;
  reservation uuid;
  n integer:=0;
BEGIN
  IF jsonb_typeof(p_cart) IS DISTINCT FROM 'array' OR jsonb_array_length(p_cart) NOT BETWEEN 1 AND 20
    OR pg_column_size(p_cart)>16384 THEN RAISE EXCEPTION 'invalid cart'; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_cart) e
      WHERE jsonb_typeof(e)<>'object' OR (e - 'variant_id' - 'qty' - 'price_sen')<>'{}'::jsonb
        OR jsonb_typeof(e->'qty') IS DISTINCT FROM 'number'
        OR jsonb_typeof(e->'price_sen') IS DISTINCT FROM 'number')
    THEN RAISE EXCEPTION 'invalid cart'; END IF;
  IF (SELECT count(DISTINCT variant_id) FROM jsonb_to_recordset(p_cart) AS c(variant_id uuid))
     <>jsonb_array_length(p_cart) THEN RAISE EXCEPTION 'invalid variants'; END IF;

  INSERT INTO rarebits_internal.vault_checkouts(shop,request_id,cart) VALUES(p_shop,p_request,p_cart)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    IF (SELECT cart FROM rarebits_internal.vault_checkouts WHERE shop=p_shop AND request_id=p_request
        FOR UPDATE) IS DISTINCT FROM p_cart THEN RAISE EXCEPTION 'request conflict'; END IF;
    RETURN;
  END IF;

  -- Seller publication, pause and price updates serialize on the shop.
  PERFORM 1 FROM rarebits_internal.vault_stores WHERE public_id=p_shop AND state='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'store unavailable'; END IF;
  FOR line IN
    SELECT i.id,l.id AS variant_id,c.qty,c.price_sen
    FROM jsonb_to_recordset(p_cart) AS c(variant_id uuid,qty int,price_sen bigint)
    JOIN rarebits_internal.vault_listings l ON l.id=c.variant_id
    JOIN rarebits_internal.vault_stores s ON s.id=l.store_id AND s.public_id=p_shop
    JOIN public.items i ON (i.user_id,i.id)=(l.user_id,l.item_id)
    ORDER BY i.id FOR UPDATE OF i
  LOOP
    IF coalesce(line.qty,0)<1 THEN RAISE EXCEPTION 'invalid quantity'; END IF;
    -- A new statement after waiting sees the committed sale or reservation.
    SELECT * INTO offer FROM rarebits_internal.vault_page(p_shop,NULL,line.variant_id,NULL,1);
    IF NOT FOUND OR offer.currency IS DISTINCT FROM 'MYR' OR offer.price_sen IS DISTINCT FROM line.price_sen
      THEN RAISE EXCEPTION 'offer changed'; END IF;
    IF offer.availability IS DISTINCT FROM 'Available' OR offer.available<line.qty
      THEN RAISE EXCEPTION 'stock unavailable'; END IF;
    INSERT INTO public.inventory_reservations(item_id,quantity_reserved,note)
      VALUES (line.id,line.qty,'Checkout web') RETURNING id INTO reservation;
    INSERT INTO rarebits_internal.vault_checkout_holds(shop,request_id,item_id,reservation_id)
      VALUES(p_shop,p_request,line.id,reservation);
    n:=n+1;
  END LOOP;
  IF n<>jsonb_array_length(p_cart) THEN RAISE EXCEPTION 'missing listing'; END IF;
  UPDATE rarebits_internal.vault_checkouts SET expires_at=clock_timestamp()+interval '10 minutes'
    WHERE shop=p_shop AND request_id=p_request;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.reserve_checkout(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- No browser access. The caller must authenticate the checkout owner before
-- using the server-generated request UUID. No payment or financial writes.
CREATE FUNCTION public.vault_checkout_v1(p_action text,p_store uuid,p_request uuid,p_cart jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  req rarebits_internal.vault_checkouts;
BEGIN
  IF p_store IS NULL OR p_request IS NULL OR p_action IS NULL
    OR p_action NOT IN ('reserve','status','cancel','report_late_payment')
    OR (p_action<>'reserve' AND p_cart IS NOT NULL) THEN RAISE EXCEPTION 'invalid checkout request'; END IF;
  IF p_action='reserve' THEN
    PERFORM rarebits_internal.reserve_checkout(p_store,p_request,p_cart);
  END IF;
  PERFORM rarebits_internal.release_checkout(p_store,p_request,p_action='cancel');
  IF p_action='report_late_payment' THEN
    UPDATE rarebits_internal.vault_checkouts SET review_required=true
      WHERE shop=p_store AND request_id=p_request AND state IN ('expired','cancelled');
    IF NOT FOUND THEN RAISE EXCEPTION 'checkout still active'; END IF;
  END IF;
  SELECT * INTO STRICT req FROM rarebits_internal.vault_checkouts WHERE shop=p_store AND request_id=p_request;
  RETURN jsonb_build_object('state',req.state,'expires_at',req.expires_at,'review_required',req.review_required);
END $$;
REVOKE ALL ON FUNCTION public.vault_checkout_v1(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_checkout_v1(text,uuid,uuid,jsonb) TO service_role;
