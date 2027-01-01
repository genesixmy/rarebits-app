-- 4I.6B. Keep the original loopback flow for shops without domain mappings.
-- No addresses, credentials, buyers or invitations are seeded.
CREATE FUNCTION rarebits_internal.require_vault_origin(
  p_store uuid,p_hostname text,p_revision bigint
) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  shop uuid;
  route jsonb;
BEGIN
  -- Same lock order as publishing, invitation issuance and DNS workers.
  SELECT id INTO shop FROM rarebits_internal.vault_stores WHERE public_id=p_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buyer scope unavailable'; END IF;
  IF p_hostname IS NULL AND p_revision IS NULL AND NOT EXISTS (
    SELECT FROM rarebits_internal.vault_store_addresses WHERE store_id=shop
  ) THEN RETURN; END IF;
  route:=public.vault_resolve_host_v1(p_hostname);
  IF route IS NULL OR (route->>'public_id')::uuid IS DISTINCT FROM p_store
    OR route->>'primary_host' IS DISTINCT FROM p_hostname
    OR (route->>'revision')::bigint IS DISTINCT FROM p_revision
    THEN RAISE EXCEPTION 'Buyer scope unavailable'; END IF;
END $$;

-- A new revision expires unused links, including pre-domain loopback links.
-- Keep phone requests already submitted for the seller's independent decision.
CREATE FUNCTION rarebits_internal.expire_vault_origin_invites()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  UPDATE rarebits_internal.vault_invites SET expires_at=clock_timestamp()
    WHERE shop=(SELECT public_id FROM rarebits_internal.vault_stores WHERE id=NEW.store_id)
      AND request_id IS NULL AND expires_at>clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER expire_vault_origin_invites AFTER INSERT OR UPDATE OF revision
  ON rarebits_internal.vault_store_addresses FOR EACH ROW
  EXECUTE FUNCTION rarebits_internal.expire_vault_origin_invites();

-- Pausing must not revive an old login when the same hostname reopens.
CREATE FUNCTION rarebits_internal.pause_vault_origin()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (SELECT FROM rarebits_internal.vault_store_addresses WHERE store_id=NEW.id) THEN
    PERFORM rarebits_internal.vault_address_changed(NEW.id,NULL,'paused');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pause_vault_origin AFTER UPDATE OF state ON rarebits_internal.vault_stores
  FOR EACH ROW WHEN (OLD.state='active' AND NEW.state<>'active')
  EXECUTE FUNCTION rarebits_internal.pause_vault_origin();

REVOKE ALL ON FUNCTION rarebits_internal.require_vault_origin(uuid,text,bigint),
  rarebits_internal.expire_vault_origin_invites(),rarebits_internal.pause_vault_origin()
  FROM PUBLIC,anon,authenticated,service_role;

-- Keep the existing contact, one-time token, approval and ownership checks.
REVOKE ALL ON FUNCTION public.vault_invite_v1(uuid,text,text,text),
  public.vault_buyer_v1(uuid,text,text,text,text,text,text),public.vault_buyer_orders_v1(uuid,text,text,uuid),
  public.vault_buyer_v2(uuid,text,text,text,text,text,text),public.vault_buyer_orders_v2(uuid,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.vault_invite_v1(uuid,text,text,text) SET SCHEMA rarebits_internal;
ALTER FUNCTION public.vault_buyer_v2(uuid,text,text,text,text,text,text) SET SCHEMA rarebits_internal;
ALTER FUNCTION public.vault_buyer_orders_v2(uuid,text,text) SET SCHEMA rarebits_internal;

-- Scope is derived on the server. A seller cannot choose the callback host.
CREATE FUNCTION public.vault_invite_v1(
  p_client uuid,p_action text,p_channel text DEFAULT NULL,p_contact text DEFAULT NULL,
  p_revision bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result jsonb;
  hostname text;
  rev bigint;
BEGIN
  result:=rarebits_internal.vault_invite_v1(p_client,p_action,p_channel,p_contact);
  IF p_action='status' AND EXISTS (
    SELECT FROM rarebits_internal.vault_store_addresses a
    JOIN rarebits_internal.vault_stores s ON s.id=a.store_id WHERE s.user_id=auth.uid()
  ) THEN RETURN result||'{"scoped":true}'::jsonb; END IF;
  IF p_action='issue' AND result->>'state'='pending' THEN
    SELECT d.hostname,a.revision INTO hostname,rev FROM rarebits_internal.vault_stores s
      JOIN rarebits_internal.vault_store_addresses a ON a.store_id=s.id
      LEFT JOIN rarebits_internal.vault_domains d ON d.store_id=s.id AND d.state='active'
        AND CASE WHEN a.primary_domain_id IS NULL THEN d.kind='platform' ELSE d.id=a.primary_domain_id END
      WHERE s.public_id=(result->>'store')::uuid;
    -- Refuse stale issuance and roll back any rotation by the loopback UI.
    IF rev IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Buyer scope unavailable'; END IF;
    IF FOUND THEN
      PERFORM rarebits_internal.require_vault_origin((result->>'store')::uuid,hostname,rev);
      result:=result||jsonb_build_object('hostname',hostname,'revision',rev);
    END IF;
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.vault_invite_v1(uuid,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_invite_v1(uuid,text,text,text,bigint) TO authenticated;

-- Optional parameters preserve the v2 contract only for the unaddressed demo.
-- The trusted gateway supplies the origin and verified buyer, never browser fields.
CREATE FUNCTION public.vault_buyer_v2(
  p_store uuid,p_issuer text,p_subject text,p_name text,p_verified_email text,
  p_verified_phone text,p_token text,p_hostname text DEFAULT NULL,p_revision bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM rarebits_internal.require_vault_origin(p_store,p_hostname,p_revision);
  RETURN rarebits_internal.vault_buyer_v2(p_store,p_issuer,p_subject,p_name,p_verified_email,p_verified_phone,p_token);
END $$;
CREATE FUNCTION public.vault_buyer_orders_v2(
  p_store uuid,p_issuer text,p_subject text,p_hostname text DEFAULT NULL,p_revision bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM rarebits_internal.require_vault_origin(p_store,p_hostname,p_revision);
  RETURN rarebits_internal.vault_buyer_orders_v2(p_store,p_issuer,p_subject);
END $$;
REVOKE ALL ON FUNCTION public.vault_buyer_v2(uuid,text,text,text,text,text,text,text,bigint),
  public.vault_buyer_orders_v2(uuid,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_v2(uuid,text,text,text,text,text,text,text,bigint),
  public.vault_buyer_orders_v2(uuid,text,text,text,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
