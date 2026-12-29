-- One optional, versioned shipping policy per seller. The existing owner RLS
-- and backup row for invoice_settings cover this column. No historical repricing.
CREATE OR REPLACE FUNCTION rarebits_internal.valid_shipping_policy_v1(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  zones constant text[] := ARRAY['peninsula','sabah','sarawak','labuan'];
  region text;
  zone jsonb;
  eligible boolean := false;
BEGIN
  IF jsonb_typeof(p) <> 'object' OR NOT p ?& ARRAY['version','pickup','freeEnabled','aboveSen','zones']
    OR p - ARRAY['version','pickup','freeEnabled','aboveSen','zones'] <> '{}'::jsonb
    OR p->'version' <> '1'::jsonb
    OR jsonb_typeof(p->'pickup') <> 'boolean' OR jsonb_typeof(p->'freeEnabled') <> 'boolean'
    OR jsonb_typeof(p->'zones') <> 'object'
    OR NOT (p->'zones' ?& zones) OR (p->'zones') - zones <> '{}'::jsonb
  THEN RETURN false; END IF;
  IF p->'aboveSen' <> 'null'::jsonb AND (
    jsonb_typeof(p->'aboveSen') <> 'number' OR p->>'aboveSen' !~ '^[1-9][0-9]{0,8}$'
  ) THEN RETURN false; END IF;
  FOREACH region IN ARRAY zones LOOP
    zone := p->'zones'->region;
    IF jsonb_typeof(zone) <> 'object' OR NOT zone ?& ARRAY['enabled','rateSen','free']
      OR zone - ARRAY['enabled','rateSen','free'] <> '{}'::jsonb
      OR jsonb_typeof(zone->'enabled') <> 'boolean' OR jsonb_typeof(zone->'free') <> 'boolean'
    THEN RETURN false; END IF;
    IF zone->'rateSen' = 'null'::jsonb THEN
      IF zone->>'enabled' = 'true' THEN RETURN false; END IF;
    ELSIF jsonb_typeof(zone->'rateSen') <> 'number' OR zone->>'rateSen' !~ '^[0-9]{1,6}$'
      OR (zone->>'rateSen')::numeric > 999900
    THEN RETURN false; END IF;
    eligible := eligible OR (zone->>'enabled' = 'true' AND zone->>'free' = 'true');
  END LOOP;
  RETURN p->>'freeEnabled' = 'false' OR (p->'aboveSen' <> 'null'::jsonb AND eligible);
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.valid_shipping_policy_v1(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION rarebits_internal.valid_shipping_policy_v1(jsonb) TO authenticated, service_role;

ALTER TABLE public.invoice_settings
  ADD COLUMN shipping_policy jsonb
  CONSTRAINT invoice_settings_shipping_policy_v1 CHECK (
    shipping_policy IS NULL OR rarebits_internal.valid_shipping_policy_v1(shipping_policy) IS TRUE
  );
NOTIFY pgrst, 'reload schema';
