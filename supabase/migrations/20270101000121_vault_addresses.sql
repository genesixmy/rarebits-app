-- 4I.2: no seed, backfill, publication, DNS lookup or routing.
-- A trusted operator configures the platform suffix per environment.
CREATE FUNCTION rarebits_internal.valid_vault_slug(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT value COLLATE "C" ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
    AND value NOT IN ('www','app','api','admin','auth','help','support','mail','cdn','assets','static',
                      'status','dashboard','login','billing','checkout','shop','store','staging','dev','test','preview')
    AND value COLLATE "C" !~ '^(xn--|staging-|dev-|test-|preview-)'
$$;
CREATE FUNCTION rarebits_internal.valid_vault_host(value text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT octet_length(value) <= 253
    AND value COLLATE "C" ~ '^[a-z0-9.-]+[.][a-z]{2,63}$'
    AND NOT EXISTS (
      SELECT FROM unnest(string_to_array(value,'.')) AS labels(label)
      WHERE label COLLATE "C" !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$' OR label LIKE 'xn--%'
    )
$$;

CREATE TABLE rarebits_internal.vault_address_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  suffix text NOT NULL CHECK(rarebits_internal.valid_vault_host(suffix) AND length(suffix)<=212)
);
CREATE TABLE rarebits_internal.vault_store_addresses (
  store_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_stores(id) ON DELETE RESTRICT,
  slug text NOT NULL UNIQUE CHECK(rarebits_internal.valid_vault_slug(slug)),
  primary_domain_id uuid,
  revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0)
);
CREATE TABLE rarebits_internal.vault_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES rarebits_internal.vault_store_addresses(store_id),
  hostname text NOT NULL UNIQUE CHECK(rarebits_internal.valid_vault_host(hostname)),
  kind text NOT NULL CHECK(kind IN ('platform','custom')),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','verified','active','quarantined')),
  verified_at timestamptz,
  tls_ready_at timestamptz,
  checked_at timestamptz,
  target_ok boolean,
  valid_until timestamptz,
  ownership_lost_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  active_custom_id uuid GENERATED ALWAYS AS (
    CASE WHEN kind='custom' AND state='active' THEN id END
  ) STORED,
  UNIQUE(store_id,active_custom_id),
  CHECK(state NOT IN ('verified','active') OR verified_at IS NOT NULL),
  CHECK(state<>'active' OR (tls_ready_at IS NOT NULL AND target_ok IS TRUE
    AND checked_at IS NOT NULL AND valid_until IS NOT NULL AND valid_until>checked_at))
);
CREATE UNIQUE INDEX vault_current_platform ON rarebits_internal.vault_domains(store_id)
  WHERE kind='platform' AND state<>'quarantined';
-- A null selection uses the platform address. No implicit fallback to a different shop.
ALTER TABLE rarebits_internal.vault_store_addresses ADD CONSTRAINT vault_primary_owned_active
  FOREIGN KEY(store_id,primary_domain_id)
  REFERENCES rarebits_internal.vault_domains(store_id,active_custom_id);
CREATE TABLE rarebits_internal.vault_domain_challenges (
  domain_id uuid PRIMARY KEY REFERENCES rarebits_internal.vault_domains(id) ON DELETE CASCADE,
  proof_hash bytea NOT NULL UNIQUE CHECK(octet_length(proof_hash)=32),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK(used_at IS NULL OR used_at<=expires_at)
);
CREATE INDEX vault_pending_expiry ON rarebits_internal.vault_domain_challenges(expires_at)
  WHERE used_at IS NULL;
CREATE TABLE rarebits_internal.vault_address_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL,
  domain_id uuid,
  actor uuid,
  action text NOT NULL,
  revision bigint NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX vault_address_history ON rarebits_internal.vault_address_events(store_id,revision);

ALTER TABLE rarebits_internal.vault_address_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_store_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_domain_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE rarebits_internal.vault_address_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rarebits_internal.vault_address_settings, rarebits_internal.vault_store_addresses,
  rarebits_internal.vault_domains, rarebits_internal.vault_domain_challenges,
  rarebits_internal.vault_address_events FROM PUBLIC,anon,authenticated,service_role;

-- All writes take the store lock first. Later DNS workers must use the same order.
CREATE FUNCTION rarebits_internal.vault_address_changed(shop uuid, domain_key uuid, operation text)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE next_revision bigint;
BEGIN
  UPDATE rarebits_internal.vault_store_addresses SET revision=revision+1
    WHERE store_id=shop RETURNING revision INTO STRICT next_revision;
  INSERT INTO rarebits_internal.vault_address_events(store_id,domain_id,actor,action,revision)
    VALUES(shop,domain_key,auth.uid(),operation,next_revision);
END $$;

-- A trusted state transition cannot leave a revoked domain selected.
CREATE FUNCTION rarebits_internal.vault_domain_transition()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF (NEW.id,NEW.store_id,NEW.hostname,NEW.kind) IS DISTINCT FROM (OLD.id,OLD.store_id,OLD.hostname,OLD.kind)
     OR OLD.state='quarantined' THEN RAISE EXCEPTION 'Immutable domain'; END IF;
  IF NEW.state<>OLD.state THEN
    IF NEW.state<>'active' THEN
      UPDATE rarebits_internal.vault_store_addresses SET primary_domain_id=NULL
        WHERE store_id=OLD.store_id AND primary_domain_id=OLD.id;
    END IF;
    PERFORM rarebits_internal.vault_address_changed(OLD.store_id,OLD.id,NEW.state);
  END IF;
  NEW.updated_at:=clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER vault_domain_transition BEFORE UPDATE ON rarebits_internal.vault_domains
FOR EACH ROW EXECUTE FUNCTION rarebits_internal.vault_domain_transition();

-- Only never-verified, unused, expired claims may be released. No ownership transfer.
CREATE FUNCTION rarebits_internal.expire_vault_domain_claims()
RETURNS integer LANGUAGE plpgsql SET search_path='' AS $$
DECLARE candidate record; removed integer:=0;
BEGIN
  FOR candidate IN
    SELECT s.id AS shop,d.id AS domain_id FROM rarebits_internal.vault_domain_challenges c
    JOIN rarebits_internal.vault_domains d ON d.id=c.domain_id
    JOIN rarebits_internal.vault_stores s ON s.id=d.store_id
    WHERE c.used_at IS NULL AND c.expires_at<=statement_timestamp() AND d.kind='custom'
      AND d.state='pending' AND d.verified_at IS NULL
    ORDER BY s.id,d.id LIMIT 100 FOR UPDATE OF s SKIP LOCKED
  LOOP
    DELETE FROM rarebits_internal.vault_domains d USING rarebits_internal.vault_domain_challenges c
      WHERE d.id=candidate.domain_id AND d.store_id=candidate.shop AND c.domain_id=d.id
      AND d.state='pending' AND d.verified_at IS NULL AND c.used_at IS NULL AND c.expires_at<=statement_timestamp();
    IF FOUND THEN
      PERFORM rarebits_internal.vault_address_changed(candidate.shop,candidate.domain_id,'expired');
      removed:=removed+1;
    END IF;
  END LOOP;
  RETURN removed;
END $$;

CREATE FUNCTION public.vault_addresses_v1(
  p_action text DEFAULT 'list', p_revision bigint DEFAULT NULL, p_value text DEFAULT NULL, p_domain uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  shop uuid;
  address rarebits_internal.vault_store_addresses;
  domain_row rarebits_internal.vault_domains;
  base text;
  value text:=lower(btrim(p_value) COLLATE "C");
  target uuid;
  proof text;
  result jsonb;
BEGIN
  IF public.seller_session_v1() IS NOT TRUE THEN
    RAISE EXCEPTION 'seller required' USING ERRCODE='42501';
  END IF;
  SELECT id INTO STRICT shop FROM rarebits_internal.vault_stores WHERE user_id=auth.uid() FOR UPDATE;
  SELECT * INTO address FROM rarebits_internal.vault_store_addresses WHERE store_id=shop;
  SELECT suffix INTO base FROM rarebits_internal.vault_address_settings WHERE singleton FOR SHARE;
  IF p_action IS NULL OR p_action NOT IN ('list','reserve','add','renew','primary','detach')
    OR (p_action IN ('reserve','add')) IS DISTINCT FROM (p_value IS NOT NULL)
    OR (p_action IN ('renew','primary','detach')) IS DISTINCT FROM (p_domain IS NOT NULL)
    OR (p_action='list' AND p_revision IS NOT NULL) THEN RAISE EXCEPTION 'Invalid address request'; END IF;
  IF p_action<>'list' THEN
    IF base IS NULL THEN RAISE EXCEPTION 'Platform not configured'; END IF;
    IF p_revision IS DISTINCT FROM coalesce(address.revision,0) THEN RAISE EXCEPTION 'Stale address revision'; END IF;
    IF p_action<>'reserve' AND address.store_id IS NULL THEN RAISE EXCEPTION 'Reserve slug first'; END IF;
  END IF;

  IF p_action='reserve' THEN
    IF NOT rarebits_internal.valid_vault_slug(value) THEN RAISE EXCEPTION 'Invalid slug'; END IF;
    IF address.store_id IS NOT NULL THEN RAISE EXCEPTION 'Slug already reserved'; END IF;
    INSERT INTO rarebits_internal.vault_store_addresses(store_id,slug) VALUES(shop,value);
    INSERT INTO rarebits_internal.vault_domains(store_id,hostname,kind)
      VALUES(shop,value||'.'||base,'platform') RETURNING id INTO target;
    PERFORM rarebits_internal.vault_address_changed(shop,target,p_action);
  ELSIF p_action='add' THEN
    IF NOT rarebits_internal.valid_vault_host(value) OR value=base OR right(value,length(base)+1)='.'||base
      THEN RAISE EXCEPTION 'Invalid custom domain'; END IF;
    INSERT INTO rarebits_internal.vault_domains(store_id,hostname,kind)
      VALUES(shop,value,'custom') RETURNING id INTO target;
  ELSIF p_domain IS NOT NULL THEN
    SELECT * INTO domain_row FROM rarebits_internal.vault_domains
      WHERE id=p_domain AND store_id=shop AND state<>'quarantined' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Domain unavailable'; END IF;
    target:=domain_row.id;
    IF p_action='primary' THEN
      IF domain_row.state<>'active' OR domain_row.valid_until<=clock_timestamp() THEN RAISE EXCEPTION 'Domain not active'; END IF;
      UPDATE rarebits_internal.vault_store_addresses
        SET primary_domain_id=CASE WHEN domain_row.kind='custom' THEN target END WHERE store_id=shop;
      PERFORM rarebits_internal.vault_address_changed(shop,target,p_action);
    ELSIF domain_row.kind<>'custom' THEN RAISE EXCEPTION 'Platform address protected';
    ELSIF p_action='detach' THEN
      IF domain_row.state='pending' AND domain_row.verified_at IS NULL THEN
        DELETE FROM rarebits_internal.vault_domains WHERE id=target;
        PERFORM rarebits_internal.vault_address_changed(shop,target,p_action);
      ELSE
        UPDATE rarebits_internal.vault_domains SET state='quarantined',tls_ready_at=NULL,valid_until=NULL WHERE id=target;
        DELETE FROM rarebits_internal.vault_domain_challenges WHERE domain_id=target;
      END IF;
    ELSIF domain_row.state<>'pending' OR domain_row.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'Domain unavailable';
    END IF;
  END IF;
  IF p_action IN ('add','renew') THEN
    proof:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    INSERT INTO rarebits_internal.vault_domain_challenges(domain_id,proof_hash,expires_at)
      VALUES(target,sha256(convert_to(proof,'UTF8')),clock_timestamp()+interval '24 hours')
      ON CONFLICT(domain_id) DO UPDATE SET proof_hash=excluded.proof_hash,expires_at=excluded.expires_at,used_at=NULL;
    PERFORM rarebits_internal.vault_address_changed(shop,target,p_action);
  END IF;
  SELECT jsonb_build_object('configured',base IS NOT NULL,'suffix',base,'slug',a.slug,'revision',coalesce(a.revision,0),
    'primary_domain_id',a.primary_domain_id,'domains',coalesce((
      SELECT jsonb_agg(jsonb_build_object('id',d.id,'hostname',d.hostname,'kind',d.kind,'state',d.state,
        'target_ok',d.target_ok,'checked_at',d.checked_at,'valid_until',d.valid_until,
        'expires_at',CASE WHEN d.state='pending' THEN c.expires_at END)
        ORDER BY d.kind DESC,d.hostname)
      FROM rarebits_internal.vault_domains d LEFT JOIN rarebits_internal.vault_domain_challenges c ON c.domain_id=d.id
      WHERE d.store_id=shop AND (d.state<>'quarantined' OR d.ownership_lost_at IS NOT NULL)
    ),'[]'::jsonb)) INTO result
    FROM (SELECT 1) seed LEFT JOIN rarebits_internal.vault_store_addresses a ON a.store_id=shop;
  IF proof IS NOT NULL THEN result:=result||jsonb_build_object('challenge',proof,'domain_id',target); END IF;
  RETURN result;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Address unavailable';
END $$;

REVOKE ALL ON FUNCTION rarebits_internal.valid_vault_slug(text), rarebits_internal.valid_vault_host(text),
  rarebits_internal.vault_address_changed(uuid,uuid,text), rarebits_internal.vault_domain_transition(),
  rarebits_internal.expire_vault_domain_claims(),public.vault_addresses_v1(text,bigint,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_addresses_v1(text,bigint,text,uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
