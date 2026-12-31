-- 4G.7C. Google sign-in for buyers only. Keep all email and session checks.
CREATE OR REPLACE FUNCTION public.vault_buyer_identity_v1(p_store uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH claims AS (SELECT auth.jwt() AS jwt)
  SELECT jsonb_build_object('subject',u.id,'email',lower(btrim(u.email)))
  FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id CROSS JOIN claims
  WHERE u.id=auth.uid() AND jwt->>'sub'=u.id::text AND jwt->>'role'='authenticated'
    AND s.id::text=jwt->>'session_id' AND s.created_at > now() - interval '30 minutes'
    AND (s.not_after IS NULL OR s.not_after>now())
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND u.is_anonymous IS FALSE AND u.email_confirmed_at IS NOT NULL
    AND nullif(lower(btrim(u.email)),'')=lower(btrim(jwt->>'email'))
    AND CASE WHEN jsonb_typeof(jwt->'amr')='array' THEN
      jsonb_array_length(jwt->'amr')=1
      AND (
        jwt->'amr'->0->>'method' IN ('otp','magiclink','email/signup')
        OR (
          jwt->'amr'->0->>'method'='oauth'
          AND EXISTS (
            SELECT FROM auth.identities i
            WHERE i.user_id=u.id AND i.provider='google'
              AND i.identity_data->'email_verified'='true'::jsonb
              AND lower(btrim(i.identity_data->>'email'))=lower(btrim(u.email))
          )
          -- OAuth AMR alone does not name the provider. Fail closed if
          -- another social identity could have opened this session.
          AND NOT EXISTS (
            SELECT FROM auth.identities i
            WHERE i.user_id=u.id AND i.provider NOT IN ('email','google')
          )
        )
      )
    ELSE false END
    AND EXISTS (
      SELECT FROM rarebits_internal.vault_stores shop
        JOIN rarebits_internal.sellers seller ON seller.user_id=shop.user_id
        WHERE shop.public_id=p_store AND shop.state='active' AND seller.disabled_at IS NULL
    );
$$;
REVOKE ALL ON FUNCTION public.vault_buyer_identity_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_identity_v1(uuid) TO authenticated;
