-- Phone invitations require an independent decision by the owning seller.
-- Request lifetime is bounded by the original invite. Revoke deletes both.
ALTER TABLE rarebits_internal.vault_invites
  ADD COLUMN request_id uuid UNIQUE,
  ADD COLUMN request_subject uuid,
  ADD COLUMN request_email text,
  ADD COLUMN requested_at timestamptz,
  ADD CONSTRAINT complete_request CHECK (
    num_nonnulls(request_id,request_subject,request_email,requested_at)=0 OR
    (channel='phone' AND num_nonnulls(request_id,request_subject,request_email,requested_at)=4)
  );

CREATE FUNCTION rarebits_internal.reset_vault_request() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  NEW.request_id:=NULL;
  NEW.request_subject:=NULL;
  NEW.request_email:=NULL;
  NEW.requested_at:=NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.reset_vault_request() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER reset_vault_request BEFORE UPDATE OF token_hash ON rarebits_internal.vault_invites
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.reset_vault_request();

-- Resolve only the number originally selected, even on multi-number clients.
CREATE FUNCTION rarebits_internal.vault_request_phone(p_client uuid,p_hash bytea) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT number FROM (
    SELECT rarebits_internal.buyer_contact('phone',phone_number) AS number
    FROM public.client_phones WHERE client_id=p_client
  ) contacts WHERE sha256(convert_to(number,'UTF8'))=p_hash LIMIT 1
$$;
REVOKE ALL ON FUNCTION rarebits_internal.vault_request_phone(uuid,bytea) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION rarebits_internal.check_vault_request(
  p_owner uuid, inv rarebits_internal.vault_invites, subject_id uuid, verified text
) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  saved text;
  phone text;
BEGIN
  SELECT email INTO STRICT saved FROM public.clients WHERE id=inv.client_id AND user_id=p_owner FOR UPDATE;
  PERFORM 1 FROM public.client_phones WHERE client_id=inv.client_id FOR UPDATE;
  phone:=rarebits_internal.vault_request_phone(inv.client_id,inv.contact_hash);
  IF inv.channel<>'phone' OR inv.expires_at<=clock_timestamp() OR verified IS NULL OR phone IS NULL
    OR (nullif(btrim(saved),'') IS NOT NULL AND rarebits_internal.buyer_contact('email',saved) IS DISTINCT FROM verified)
    OR rarebits_internal.buyer_matches(p_owner,verified,phone) IS DISTINCT FROM ARRAY[inv.client_id]
    OR NOT EXISTS (SELECT FROM auth.users u WHERE u.id=subject_id AND u.email_confirmed_at IS NOT NULL
      AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
      AND lower(btrim(u.email))=verified)
    OR EXISTS (SELECT FROM rarebits_internal.vault_buyers b WHERE b.shop=inv.shop
      AND (b.client_id=inv.client_id OR b.subject=subject_id::text))
  THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.check_vault_request(uuid,rarebits_internal.vault_invites,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.vault_buyer_v2(
  p_store uuid,p_issuer text,p_subject text,p_name text,p_verified_email text,
  p_verified_phone text,p_token text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  seller uuid;
  inv rarebits_internal.vault_invites;
  verified text:=rarebits_internal.buyer_contact('email',p_verified_email);
BEGIN
  IF p_issuer IS DISTINCT FROM 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1'
     OR p_subject IS NULL OR verified IS NULL OR p_verified_phone IS NOT NULL
    THEN RAISE EXCEPTION 'Verified buyer required'; END IF;
  SELECT user_id INTO STRICT seller FROM rarebits_internal.vault_stores
    WHERE public_id=p_store AND state='active' FOR UPDATE;
  IF EXISTS (SELECT FROM rarebits_internal.vault_invites i WHERE i.shop=p_store
    AND i.request_subject=p_subject::uuid AND i.expires_at>clock_timestamp()) THEN
    IF p_token IS NULL THEN RETURN '{"state":"pending_approval"}'; END IF;
    RAISE EXCEPTION 'Invitation unavailable';
  END IF;
  IF p_token IS NOT NULL THEN
    SELECT * INTO STRICT inv FROM rarebits_internal.vault_invites
      WHERE shop=p_store AND token_hash=sha256(convert_to(p_token,'UTF8')) FOR UPDATE;
    IF inv.channel='phone' THEN
      IF inv.request_id IS NOT NULL THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
      PERFORM rarebits_internal.check_vault_request(seller,inv,p_subject::uuid,verified);
      UPDATE rarebits_internal.vault_invites SET request_id=gen_random_uuid(),request_subject=p_subject::uuid,
        request_email=verified,requested_at=clock_timestamp() WHERE client_id=inv.client_id;
      RETURN '{"state":"pending_approval"}';
    END IF;
  END IF;
  RETURN public.vault_buyer_v1(p_store,p_issuer,p_subject,p_name,verified,NULL,p_token);
END $$;
REVOKE ALL ON FUNCTION public.vault_buyer_v2(uuid,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_v2(uuid,text,text,text,text,text,text) TO service_role;

CREATE FUNCTION public.vault_link_requests_v1(p_action text,p_request uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  shop_row rarebits_internal.vault_stores;
  inv rarebits_internal.vault_invites;
  results jsonb;
BEGIN
  IF public.seller_session_v1() IS NOT TRUE THEN RAISE EXCEPTION 'seller required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT shop_row FROM rarebits_internal.vault_stores WHERE user_id=auth.uid() FOR UPDATE;
  IF p_action='list' AND p_request IS NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.request_id,'client_id',i.client_id,'name',c.name,'email',i.request_email,
      'phone',rarebits_internal.vault_request_phone(i.client_id,i.contact_hash),
      'expires_at',i.expires_at) ORDER BY i.requested_at),'[]'::jsonb)
    INTO results FROM rarebits_internal.vault_invites i
    JOIN public.clients c ON c.id=i.client_id AND c.user_id=auth.uid()
    WHERE i.shop=shop_row.public_id AND i.request_id IS NOT NULL AND i.expires_at>clock_timestamp();
    RETURN results;
  END IF;
  SELECT * INTO STRICT inv FROM rarebits_internal.vault_invites WHERE shop=shop_row.public_id
    AND request_id=p_request AND expires_at>clock_timestamp() FOR UPDATE;
  IF p_action='approve' AND shop_row.state='active' THEN
    PERFORM rarebits_internal.check_vault_request(auth.uid(),inv,inv.request_subject,inv.request_email);
    INSERT INTO rarebits_internal.vault_buyers(shop,issuer,subject,client_id)
      VALUES(inv.shop,'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1',inv.request_subject::text,inv.client_id);
  ELSIF p_action IS DISTINCT FROM 'reject' THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  DELETE FROM rarebits_internal.vault_invites WHERE request_id=p_request;
  RETURN jsonb_build_object('state',CASE WHEN p_action='approve' THEN 'linked' ELSE 'rejected' END);
END $$;
REVOKE ALL ON FUNCTION public.vault_link_requests_v1(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_link_requests_v1(text,uuid) TO authenticated;
