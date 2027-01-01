-- 4I.6A: fence the historical single-account sandbox. Empty on install.
-- This is not a merchant onboarding or funds-management interface.
CREATE TABLE rarebits_internal.vault_demo_scope (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  store_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  FOREIGN KEY(seller_id,store_id) REFERENCES rarebits_internal.vault_stores(user_id,id) ON DELETE RESTRICT
);
ALTER TABLE rarebits_internal.vault_demo_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_demo_scope FROM PUBLIC,anon,authenticated,service_role;

-- Switching the sandbox to a second seller could misattribute historical events.
CREATE FUNCTION rarebits_internal.keep_vault_demo_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  RAISE EXCEPTION 'Demo identity is fixed';
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.keep_vault_demo_owner() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER keep_vault_demo_owner BEFORE DELETE OR UPDATE OF store_id,seller_id
  ON rarebits_internal.vault_demo_scope FOR EACH ROW EXECUTE FUNCTION rarebits_internal.keep_vault_demo_owner();

-- The original posting routines remain callable by their owner only.
-- No direct service RPC can bypass the storefront/shop check.
REVOKE ALL ON FUNCTION public.vault_order_v1(uuid,uuid,text,jsonb),
  public.vault_event_v1(text,jsonb),public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb),
  public.vault_stripe_event_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb) SET SCHEMA rarebits_internal;
ALTER FUNCTION public.vault_stripe_event_v1(uuid,text,jsonb) SET SCHEMA rarebits_internal;

CREATE FUNCTION public.vault_test_payment_v1(
  p_store uuid,p_request uuid,p_subject uuid,p_action text,p_session jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  available boolean;
BEGIN
  SELECT scope.enabled AND s.state='active' INTO available
    FROM rarebits_internal.vault_demo_scope scope
    JOIN rarebits_internal.vault_stores s ON (s.id,s.user_id)=(scope.store_id,scope.seller_id)
    WHERE s.public_id=p_store FOR SHARE OF scope;
  IF p_action='ready' THEN
    IF p_request IS NOT NULL OR p_subject IS NOT NULL OR p_session IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid readiness request';
    END IF;
    RETURN jsonb_build_object('enabled',available IS TRUE);
  END IF;
  IF available IS NULL OR (p_action<>'status' AND NOT available) THEN
    RAISE EXCEPTION 'Demo checkout unavailable';
  END IF;
  RETURN rarebits_internal.vault_test_payment_v1(p_store,p_request,p_subject,p_action,p_session);
END $$;

-- Disabling new checkout must not drop a verified late payment or refund.
-- The original handler still matches a bound test order and deduplicates.
CREATE FUNCTION public.vault_stripe_event_v1(p_store uuid,p_event_id text,p_event jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM rarebits_internal.vault_demo_scope scope
    JOIN rarebits_internal.vault_stores s ON (s.id,s.user_id)=(scope.store_id,scope.seller_id)
    WHERE s.public_id=p_store
  ) THEN RAISE EXCEPTION 'Demo event unavailable'; END IF;
  PERFORM rarebits_internal.vault_stripe_event_v1(p_store,p_event_id,p_event);
END $$;

REVOKE ALL ON FUNCTION public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb),
  public.vault_stripe_event_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_test_payment_v1(uuid,uuid,uuid,text,jsonb),
  public.vault_stripe_event_v1(uuid,text,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
