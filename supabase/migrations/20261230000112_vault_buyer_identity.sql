-- 4G.5E: validate the caller's own email OTP session on the shared Auth project.
-- Only the trusted buyer gateway calls the existing service-only link/order RPCs.
CREATE FUNCTION public.vault_buyer_identity_v1(p_store uuid) RETURNS jsonb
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
    AND jsonb_typeof(jwt->'amr')='array' AND jwt->'amr' @> '[{"method":"otp"}]'::jsonb
    AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(jwt->'amr')='array'
        THEN jwt->'amr' ELSE '[]'::jsonb END) AS method
      WHERE coalesce(method->>'method','') <> 'otp'
    )
    AND EXISTS (
      SELECT FROM rarebits_internal.vault_stores shop
        JOIN rarebits_internal.sellers seller ON seller.user_id=shop.user_id
        WHERE shop.public_id=p_store AND shop.state='active' AND seller.disabled_at IS NULL
    );
$$;
REVOKE ALL ON FUNCTION public.vault_buyer_identity_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vault_buyer_identity_v1(uuid) TO authenticated;
