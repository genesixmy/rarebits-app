-- 4G.5C. Apply in one owner transaction with the reviewed legacy seller list.
-- Keep shared buyer login disabled until the remaining API gates in 4G.5D.
SET LOCAL lock_timeout = '5s';

-- Supabase owns auth.users. Only replace the two RareBits-owned handlers.
-- Stop if they have unexpected callers or the signup wiring changed.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass
    AND tgname = 'on_auth_user_created' AND tgfoid = 'public.create_default_wallet_on_signup()'::regprocedure)
  OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass
    AND tgname = 'on_auth_user_created_profile' AND tgfoid = 'public.create_profile_on_signup()'::regprocedure)
  OR (SELECT count(*) FROM pg_trigger WHERE tgfoid IN (
    'public.create_default_wallet_on_signup()'::regprocedure, 'public.create_profile_on_signup()'::regprocedure)) <> 2
  THEN RAISE EXCEPTION 'Review Auth signup triggers before applying seller migration';
  END IF;
END $$;
-- Leave the managed Auth table and trigger bindings intact. Provision both
-- objects only in accept_seller_invite_v1 below.
CREATE OR REPLACE FUNCTION public.create_default_wallet_on_signup() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.create_profile_on_signup() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN RETURN NEW; END $$;

-- A profile or an Auth signup alone is never evidence of seller approval.
CREATE TABLE rarebits_internal.sellers (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('reviewed','invite')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz
);
CREATE TABLE rarebits_internal.seller_invitations (
  email_hash bytea PRIMARY KEY,
  token_hash bytea NOT NULL UNIQUE,
  -- Pin an existing identity. Deleting it cancels its outstanding invitation.
  recipient uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
ALTER TABLE rarebits_internal.sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.seller_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.sellers, rarebits_internal.seller_invitations
  FROM PUBLIC, anon, authenticated, service_role;

-- One-time input from the migration operator, never consulted by application RPCs.
-- Reject typos, duplicate UUIDs and an omitted review on an existing installation.
DO $$
DECLARE
  approved uuid[] := nullif(current_setting('rarebits.reviewed_sellers',true),'')::uuid[];
  inserted integer;
BEGIN
  IF coalesce(cardinality(approved),0)=0 AND EXISTS (SELECT FROM public.profiles)
    THEN RAISE EXCEPTION 'Confirm existing seller IDs before migration'; END IF;
  INSERT INTO rarebits_internal.sellers(user_id,source)
    SELECT p.id,'reviewed' FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=ANY(approved) AND u.deleted_at IS NULL AND u.is_anonymous IS FALSE
      AND u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email),'') IS NOT NULL
      AND (u.banned_until IS NULL OR u.banned_until<=now());
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted<>coalesce(cardinality(approved),0)
    THEN RAISE EXCEPTION 'Check reviewed seller IDs and verified emails'; END IF;
END $$;

-- Operator-only. A replacement invalidates the previous token. No mail is sent.
CREATE FUNCTION rarebits_internal.seller_invitation_v1(p_email text, p_action text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  address text := lower(btrim(p_email));
  dest bytea := sha256(convert_to(address,'UTF8'));
  target uuid;
  token text;
BEGIN
  IF address IS NULL OR length(address)>254 OR address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    THEN RAISE EXCEPTION 'Invalid seller email'; END IF;
  IF p_action='revoke' THEN
    DELETE FROM rarebits_internal.seller_invitations WHERE email_hash=dest;
    RETURN NULL;
  END IF;
  IF p_action IS DISTINCT FROM 'issue' THEN RAISE EXCEPTION 'Invalid invitation action'; END IF;
  -- A non-unique email match is ambiguous and must stop issuance.
  target := (SELECT id FROM auth.users WHERE lower(btrim(email))=address AND deleted_at IS NULL);
  IF EXISTS (SELECT FROM rarebits_internal.sellers WHERE user_id=target)
    THEN RAISE EXCEPTION 'Review existing seller'; END IF;
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  INSERT INTO rarebits_internal.seller_invitations(email_hash,token_hash,recipient,expires_at)
    VALUES (dest,sha256(convert_to(token,'UTF8')),target,clock_timestamp()+interval '30 days')
    ON CONFLICT (email_hash) DO UPDATE SET token_hash=excluded.token_hash,
      recipient=excluded.recipient, expires_at=excluded.expires_at;
  RETURN token;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.seller_invitation_v1(text,text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Only PostgREST-verified claims. Reject buyer OTP even for a dual-role account.
-- Check the active session and confirmed address against Auth, never user_metadata.
CREATE FUNCTION rarebits_internal.seller_login_v1() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH claims AS (SELECT auth.jwt() AS jwt)
  SELECT u.id FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id CROSS JOIN claims
  WHERE u.id=auth.uid() AND u.id::text=jwt->>'sub'
    AND jwt->>'role'='authenticated' AND s.id::text=jwt->>'session_id'
    AND (s.not_after IS NULL OR s.not_after>now())
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND u.is_anonymous IS FALSE AND u.email_confirmed_at IS NOT NULL
    AND nullif(lower(btrim(u.email)),'')=lower(btrim(jwt->>'email'))
    AND jwt->'amr' @> '[{"method":"password"}]'::jsonb
    AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(jwt->'amr')='array'
        THEN jwt->'amr' ELSE '[]'::jsonb END) AS m
      WHERE coalesce(m->>'method','') NOT IN ('password','totp','mfa/totp')
    );
$$;
REVOKE ALL ON FUNCTION rarebits_internal.seller_login_v1() FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.seller_session_v1() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT FROM rarebits_internal.sellers
    WHERE user_id=rarebits_internal.seller_login_v1() AND disabled_at IS NULL);
$$;
REVOKE ALL ON FUNCTION public.seller_session_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seller_session_v1() TO authenticated;

-- Atomic, one-time acceptance. Provisioning errors roll back token consumption.
CREATE FUNCTION public.accept_seller_invite_v1(p_token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := rarebits_internal.seller_login_v1();
  dest bytea;
BEGIN
  IF actor IS NULL OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  SELECT sha256(convert_to(lower(btrim(email)),'UTF8')) INTO dest
    FROM auth.users WHERE id=actor FOR UPDATE;
  IF actor IS DISTINCT FROM rarebits_internal.seller_login_v1()
    OR EXISTS (SELECT FROM rarebits_internal.sellers WHERE user_id=actor) THEN RETURN false; END IF;
  DELETE FROM rarebits_internal.seller_invitations
    WHERE email_hash=dest AND (recipient IS NULL OR recipient=actor)
      AND token_hash=sha256(convert_to(p_token,'UTF8')) AND expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO rarebits_internal.sellers(user_id,source) VALUES (actor,'invite');
  INSERT INTO public.profiles(id) VALUES (actor) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.wallets(user_id,name,balance,account_type,created_at)
    SELECT actor,'Dompet Utama',0,'Business',now()
    WHERE NOT EXISTS (SELECT FROM public.wallets WHERE user_id=actor);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.accept_seller_invite_v1(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_seller_invite_v1(text) TO authenticated;

-- Keep the existing ownership checks. Also require approval on direct creation.
CREATE POLICY seller_profile_insert ON public.profiles AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.seller_session_v1()));
CREATE POLICY seller_wallet_insert ON public.wallets AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.seller_session_v1()));
