-- 4F. Backend only, apply in one transaction after 104.
-- A Vault subject is issued outside the seller Auth project. Only the
-- trusted identity adapter can submit verified claims, never the browser.
CREATE TABLE rarebits_internal.vault_buyers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop uuid NOT NULL REFERENCES rarebits_internal.vault_stores(public_id) ON DELETE CASCADE,
  issuer text NOT NULL,
  subject text NOT NULL,
  client_id uuid NOT NULL UNIQUE REFERENCES public.clients(id) ON DELETE CASCADE,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (shop,issuer,subject)
);
CREATE TABLE rarebits_internal.vault_invites (
  client_id uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  shop uuid NOT NULL REFERENCES rarebits_internal.vault_stores(public_id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('phone','email')),
  contact_hash bytea NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX vault_invites_shop ON rarebits_internal.vault_invites(shop);
ALTER TABLE rarebits_internal.vault_buyers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_buyers,rarebits_internal.vault_invites
  FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE rarebits_internal.vault_orders ADD COLUMN buyer_id uuid
  REFERENCES rarebits_internal.vault_buyers(id) ON DELETE SET NULL;
CREATE INDEX vault_orders_buyer ON rarebits_internal.vault_orders(buyer_id,created_at DESC);

-- Local Malaysian mobile numbers and explicit international numbers.
CREATE FUNCTION rarebits_internal.buyer_contact(kind text,raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
DECLARE value text:=btrim(raw);
BEGIN
  IF kind='email' AND length(value)<=254 AND value ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    THEN RETURN lower(value); END IF;
  IF kind='phone' THEN
    value:=regexp_replace(value,'[ ()-]','','g');
    IF value ~ '^01[0-9]{8,9}$' THEN RETURN '+6'||value; END IF;
    IF value ~ '^60[1][0-9]{8,9}$' THEN RETURN '+'||value; END IF;
    IF value ~ '^[+][1-9][0-9]{7,14}$' THEN RETURN value; END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.buyer_contact(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION rarebits_internal.buyer_matches(p_owner uuid,p_email text,p_phone text)
RETURNS uuid[] LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT coalesce(array_agg(c.id),'{}'::uuid[]) FROM public.clients c
  WHERE c.user_id=p_owner AND (
    (p_email IS NOT NULL AND rarebits_internal.buyer_contact('email',c.email)=p_email)
    OR (p_phone IS NOT NULL AND EXISTS (
      SELECT FROM public.client_phones ph WHERE ph.client_id=c.id
        AND rarebits_internal.buyer_contact('phone',ph.phone_number)=p_phone
    )))
$$;
REVOKE ALL ON FUNCTION rarebits_internal.buyer_matches(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Tokens are returned once, never in the status response. Reissue replaces
-- the old digest. Revoke and status remain available while a shop is paused.
CREATE FUNCTION public.vault_invite_v1(p_client uuid,p_action text,p_channel text DEFAULT NULL,p_contact text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid:=auth.uid();
  store rarebits_internal.vault_stores;
  inv rarebits_internal.vault_invites;
  dest text:=rarebits_internal.buyer_contact(p_channel,p_contact);
  token text;
BEGIN
  SELECT * INTO store FROM rarebits_internal.vault_stores WHERE user_id=actor FOR UPDATE;
  IF actor IS NULL OR NOT FOUND OR NOT EXISTS (
    SELECT FROM public.clients WHERE id=p_client AND user_id=actor FOR UPDATE
  ) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT FROM rarebits_internal.vault_buyers WHERE client_id=p_client AND shop=store.public_id)
    THEN RETURN '{"state":"linked"}'; END IF;
  IF p_action='issue' THEN
    IF store.state<>'active' OR dest IS NULL OR rarebits_internal.buyer_matches(actor,
        CASE WHEN p_channel='email' THEN dest END, CASE WHEN p_channel='phone' THEN dest END)
        IS DISTINCT FROM ARRAY[p_client]
      THEN RAISE EXCEPTION 'Check store and unique client contact'; END IF;
    token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    INSERT INTO rarebits_internal.vault_invites(client_id,shop,channel,contact_hash,token_hash,expires_at)
      VALUES(p_client,store.public_id,p_channel,sha256(convert_to(dest,'UTF8')),sha256(convert_to(token,'UTF8')),
        clock_timestamp()+interval '720 hours')
      ON CONFLICT(client_id) DO UPDATE SET channel=excluded.channel,contact_hash=excluded.contact_hash,
        token_hash=excluded.token_hash,expires_at=excluded.expires_at,shop=excluded.shop RETURNING * INTO inv;
    RETURN jsonb_build_object('state','pending','token',token,'store',store.public_id,'expires_at',inv.expires_at);
  ELSIF p_action='revoke' THEN
    DELETE FROM rarebits_internal.vault_invites WHERE client_id=p_client AND shop=store.public_id;
    RETURN '{"state":"none"}';
  ELSIF p_action='status' THEN
    SELECT * INTO inv FROM rarebits_internal.vault_invites WHERE client_id=p_client AND shop=store.public_id;
    IF NOT FOUND THEN RETURN '{"state":"none"}'; END IF;
    RETURN jsonb_build_object('state',CASE WHEN inv.expires_at<=clock_timestamp() THEN 'expired' ELSE 'pending' END,
      'channel',inv.channel,'expires_at',inv.expires_at);
  END IF;
  RAISE EXCEPTION 'Invalid action';
END $$;
REVOKE ALL ON FUNCTION public.vault_invite_v1(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_invite_v1(uuid,text,text,text) TO authenticated;

-- Existing clients require both an invitation and independent proof of its
-- destination. No lookup by name, silent merge or replacement of contact data.
CREATE FUNCTION public.vault_buyer_v1(
  p_store uuid,p_issuer text,p_subject text,p_name text,p_verified_email text DEFAULT NULL,
  p_verified_phone text DEFAULT NULL,p_token text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  seller uuid;
  target uuid;
  ids uuid[];
  inv rarebits_internal.vault_invites;
  email_value text:=rarebits_internal.buyer_contact('email',p_verified_email);
  phone_value text:=rarebits_internal.buyer_contact('phone',p_verified_phone);
  dest text;
BEGIN
  IF coalesce(length(btrim(p_subject)),0) NOT BETWEEN 1 AND 255
    OR coalesce(length(btrim(p_issuer)),0) NOT BETWEEN 1 AND 255
    OR (email_value IS NULL AND phone_value IS NULL)
    OR (p_verified_email IS NOT NULL AND email_value IS NULL)
    OR (p_verified_phone IS NOT NULL AND phone_value IS NULL)
    THEN RAISE EXCEPTION 'Verified identity required'; END IF;
  -- Serialise concurrent registrations and invitation changes for this shop.
  SELECT user_id INTO STRICT seller FROM rarebits_internal.vault_stores
    WHERE public_id=p_store AND state='active' FOR UPDATE;
  SELECT b.client_id INTO target FROM rarebits_internal.vault_buyers b
    JOIN public.clients c ON c.id=b.client_id AND c.user_id=seller
    WHERE b.shop=p_store AND b.issuer=p_issuer AND b.subject=p_subject;
  IF FOUND THEN
    IF p_token IS NOT NULL THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
    RETURN '{"state":"linked"}';
  END IF;

  ids:=rarebits_internal.buyer_matches(seller,email_value,phone_value);
  IF p_token IS NOT NULL THEN
    SELECT * INTO inv FROM rarebits_internal.vault_invites
      WHERE shop=p_store AND token_hash=sha256(convert_to(p_token,'UTF8')) FOR UPDATE;
    IF NOT FOUND OR inv.expires_at<=clock_timestamp() OR ids IS DISTINCT FROM ARRAY[inv.client_id]
      THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
    target:=inv.client_id;
    PERFORM 1 FROM public.clients WHERE user_id=seller AND id=target FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
    dest:=CASE WHEN inv.channel='email' THEN email_value ELSE phone_value END;
    IF sha256(convert_to(dest,'UTF8')) IS DISTINCT FROM inv.contact_hash
       OR rarebits_internal.buyer_matches(seller,
            CASE WHEN inv.channel='email' THEN dest END,CASE WHEN inv.channel='phone' THEN dest END)
          IS DISTINCT FROM ARRAY[target]
       OR inv.expires_at<=clock_timestamp()
       THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
    DELETE FROM rarebits_internal.vault_invites WHERE client_id=target;
  ELSE
    IF cardinality(ids)>0 THEN RETURN '{"state":"verification_required"}'; END IF;
    IF coalesce(length(btrim(p_name)),0) NOT BETWEEN 1 AND 120 OR p_name ~ '[[:cntrl:]]'
      THEN RAISE EXCEPTION 'Buyer name required'; END IF;
    INSERT INTO public.clients(user_id,name,email) VALUES(seller,btrim(p_name),email_value) RETURNING id INTO target;
    IF phone_value IS NOT NULL THEN
      INSERT INTO public.client_phones(client_id,phone_number) VALUES(target,phone_value);
    END IF;
  END IF;
  INSERT INTO rarebits_internal.vault_buyers(shop,issuer,subject,client_id) VALUES(p_store,p_issuer,p_subject,target);
  RETURN '{"state":"linked"}';
END $$;
REVOKE ALL ON FUNCTION public.vault_buyer_v1(uuid,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_v1(uuid,text,text,text,text,text,text) TO service_role;

-- Call after order creation and before binding a Stripe session. The request
-- UUID is a server-side checkout capability, never an input from the browser.
CREATE FUNCTION public.vault_buyer_orders_v1(
  p_store uuid,p_issuer text,p_subject text,p_request uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  buyer uuid;
  ord rarebits_internal.vault_orders;
  result jsonb;
BEGIN
  SELECT b.id INTO STRICT buyer FROM rarebits_internal.vault_buyers b
    JOIN rarebits_internal.vault_stores s ON s.public_id=b.shop
    JOIN public.clients c ON c.id=b.client_id AND c.user_id=s.user_id
    WHERE b.shop=p_store AND b.issuer=p_issuer AND b.subject=p_subject;
  IF p_request IS NOT NULL THEN
    PERFORM 1 FROM rarebits_internal.vault_checkouts
      WHERE shop=p_store AND request_id=p_request AND state='held' AND expires_at>clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable'; END IF;
    SELECT * INTO STRICT ord FROM rarebits_internal.vault_orders
      WHERE shop=p_store AND request_id=p_request FOR UPDATE;
    IF ord.session_id IS NOT NULL OR ord.invoice_id IS NOT NULL OR
      (ord.buyer_id IS NOT NULL AND ord.buyer_id<>buyer) THEN RAISE EXCEPTION 'Order unavailable'; END IF;
    UPDATE rarebits_internal.vault_orders SET buyer_id=buyer WHERE id=ord.id;
    RETURN '{"state":"attached"}';
  END IF;

  SELECT jsonb_build_object('orders',coalesce(jsonb_agg(summary ORDER BY created_at DESC,id),'[]')) INTO result
    FROM (
      SELECT o.created_at,o.id,jsonb_build_object('order_id',o.id,'created_at',o.created_at,
        'currency','MYR','total_sen',o.total_sen,'refunded_sen',o.refunded_sen,'method',o.method,
        'state',CASE WHEN o.refunded_sen=o.total_sen THEN 'refunded'
          WHEN o.refunded_sen>0 THEN 'partially_refunded' WHEN o.invoice_id IS NOT NULL THEN 'paid'
          WHEN c.state='held' AND c.expires_at<=clock_timestamp() THEN 'expired' ELSE c.state END) AS summary
      FROM rarebits_internal.vault_orders o JOIN rarebits_internal.vault_checkouts c USING(shop,request_id)
      WHERE o.shop=p_store AND o.buyer_id=buyer ORDER BY o.created_at DESC,o.id LIMIT 50
    ) recent;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.vault_buyer_orders_v1(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_orders_v1(uuid,text,text,uuid) TO service_role;

-- Link only AFTER the core sale. Setting client_id before payment would
-- consume the same customer's manual holds as well as the checkout stock.
DO $migration$
DECLARE
  body text:=pg_get_functiondef('rarebits_internal.post_vault_sale(rarebits_internal.vault_orders,text)'::regprocedure);
  marker constant text:='THEN RAISE EXCEPTION ''sale not posted''; END IF;';
BEGIN
  IF array_length(string_to_array(body,marker),1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Review the deployed 104 adapter'; END IF;
  EXECUTE replace(body,marker,marker||$link$
  IF ord.buyer_id IS NOT NULL THEN
    UPDATE public.invoices i SET client_id=c.id
      FROM rarebits_internal.vault_buyers b JOIN public.clients c ON c.id=b.client_id
      WHERE b.id=ord.buyer_id AND b.shop=ord.shop AND c.user_id=owner_id
        AND i.id=inv AND i.user_id=owner_id AND i.client_id IS NULL AND i.status='paid';
    IF NOT FOUND THEN RAISE EXCEPTION 'Buyer link unavailable'; END IF;
  END IF;$link$);
END $migration$;
