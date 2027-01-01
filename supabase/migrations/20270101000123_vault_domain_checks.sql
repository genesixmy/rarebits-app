-- 4I.5. Commit one observation from a trusted checker. No API role can
-- submit results. The local runner uses synthetic DNS and TLS evidence only.
-- NULL proof for a custom hostname means inconclusive (do not apply).
-- Empty bytea means authoritative absence. A valid TLS observation must
-- already match the hostname and chain. Only its expiry is retained.
CREATE FUNCTION rarebits_internal.apply_vault_domain_check(
  p_domain uuid, p_host text, p_revision bigint, p_observed timestamptz,
  p_proof_hash bytea, p_target_ok boolean, p_tls_until timestamptz
) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  shop uuid;
  address rarebits_internal.vault_store_addresses;
  d rarebits_internal.vault_domains;
  c rarebits_internal.vault_domain_challenges;
  base text;
  current_time_utc timestamptz;
  next_state text;
  ready_until timestamptz;
BEGIN
  -- Same lock order as the seller RPC. Re-read all mutable data after waiting.
  SELECT s.id INTO shop FROM rarebits_internal.vault_stores s
    JOIN rarebits_internal.vault_domains candidate ON candidate.store_id=s.id
    WHERE candidate.id=p_domain FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable domain'; END IF;
  SELECT * INTO STRICT address FROM rarebits_internal.vault_store_addresses WHERE store_id=shop;
  IF p_revision IS DISTINCT FROM address.revision THEN RAISE EXCEPTION 'Stale address revision'; END IF;
  SELECT suffix INTO base FROM rarebits_internal.vault_address_settings WHERE singleton FOR SHARE;
  SELECT * INTO d FROM rarebits_internal.vault_domains
    WHERE store_id=shop AND id=p_domain AND hostname=p_host AND state<>'quarantined' FOR UPDATE;
  IF NOT FOUND OR base IS NULL
    OR (d.kind='platform' AND (d.hostname<>address.slug||'.'||base OR p_proof_hash IS NOT NULL))
    OR (d.kind='custom' AND (d.hostname=base OR right(d.hostname,length(base)+1)='.'||base))
    THEN RAISE EXCEPTION 'Unavailable domain'; END IF;

  current_time_utc:=clock_timestamp();
  IF p_observed IS NULL OR p_observed>current_time_utc OR p_observed<current_time_utc-interval '5 minutes'
    OR p_observed<=d.checked_at OR p_observed<d.updated_at
    THEN RAISE EXCEPTION 'Stale observation'; END IF;
  IF p_target_ok IS NULL OR (p_tls_until IS NOT NULL AND NOT isfinite(p_tls_until))
    THEN RAISE EXCEPTION 'Incomplete observation'; END IF;

  IF d.kind='custom' THEN
    SELECT * INTO c FROM rarebits_internal.vault_domain_challenges WHERE domain_id=d.id FOR UPDATE;
    IF NOT FOUND OR p_proof_hash IS NULL OR octet_length(p_proof_hash) NOT IN (0,32)
      THEN RAISE EXCEPTION 'Incomplete observation'; END IF;
    IF d.state='pending' THEN
      IF c.used_at IS NOT NULL OR c.expires_at<=current_time_utc THEN RETURN 'expired'; END IF;
      IF c.proof_hash<>p_proof_hash THEN
        UPDATE rarebits_internal.vault_domains SET checked_at=p_observed WHERE id=d.id;
        RETURN 'pending';
      END IF;
      UPDATE rarebits_internal.vault_domain_challenges SET used_at=current_time_utc WHERE domain_id=d.id;
    ELSIF c.used_at IS NULL THEN
      RAISE EXCEPTION 'Incomplete observation';
    ELSIF c.proof_hash<>p_proof_hash THEN
      UPDATE rarebits_internal.vault_domains SET state='quarantined',checked_at=p_observed,
        ownership_lost_at=current_time_utc,target_ok=false,tls_ready_at=NULL,valid_until=NULL WHERE id=d.id;
      DELETE FROM rarebits_internal.vault_domain_challenges WHERE domain_id=d.id;
      RETURN 'quarantined';
    END IF;
  END IF;

  -- Retain proven ownership while routing or certificate issues are resolved.
  -- A checker outage cannot leave a stale mapping open indefinitely.
  IF p_target_ok AND p_tls_until>current_time_utc THEN
    ready_until:=least(p_tls_until,p_observed+interval '24 hours');
  END IF;
  next_state:=CASE WHEN ready_until IS NULL THEN 'verified' ELSE 'active' END;
  UPDATE rarebits_internal.vault_domains SET
    state=next_state,verified_at=coalesce(verified_at,current_time_utc),
    checked_at=p_observed,target_ok=p_target_ok,valid_until=ready_until,
    tls_ready_at=CASE WHEN ready_until IS NOT NULL THEN coalesce(tls_ready_at,current_time_utc) END
    WHERE id=d.id;
  -- State changes already increment revision and revoke a lost primary via trigger.
  IF d.state='active' AND next_state='active' AND d.valid_until<=current_time_utc THEN
    PERFORM rarebits_internal.vault_address_changed(shop,d.id,'revalidated');
  END IF;
  RETURN next_state;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.apply_vault_domain_check(uuid,text,bigint,timestamptz,bytea,boolean,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role;
