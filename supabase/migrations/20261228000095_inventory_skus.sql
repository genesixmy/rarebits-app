-- Existing blank SKUs stay blank until the owner confirms a preview.
-- A duplicate normalized SKU stops the migration. Never rename inventory here.
CREATE SCHEMA IF NOT EXISTS rarebits_internal;
REVOKE ALL ON SCHEMA rarebits_internal FROM PUBLIC, anon, authenticated;
CREATE TABLE rarebits_internal.sku_counters (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);
REVOKE ALL ON rarebits_internal.sku_counters FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.normalized_item_sku(code text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT nullif(upper(regexp_replace(code, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '')
$$;
REVOKE ALL ON FUNCTION public.normalized_item_sku(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalized_item_sku(text) TO authenticated, service_role;

CREATE UNIQUE INDEX items_owner_sku_unique
  ON public.items(user_id, public.normalized_item_sku(sku));

-- Called only by the item trigger and the owner-scoped batch function.
-- Preview never advances the counter. A committed allocation serializes on one owner row.
CREATE FUNCTION rarebits_internal.plan_skus(actor uuid, amount int, allocate boolean)
RETURNS text[] LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  n bigint;
  candidate text;
  codes text[] := ARRAY[]::text[];
BEGIN
  IF allocate THEN
    INSERT INTO rarebits_internal.sku_counters(owner_id) VALUES (actor) ON CONFLICT DO NOTHING;
    SELECT last_number INTO STRICT n FROM rarebits_internal.sku_counters WHERE owner_id=actor FOR UPDATE;
  ELSE
    SELECT coalesce((SELECT last_number FROM rarebits_internal.sku_counters WHERE owner_id=actor),0) INTO n;
  END IF;
  WHILE cardinality(codes) < amount LOOP
    n := n + 1;
    candidate := 'RB-' || lpad(n::text, greatest(6,length(n::text)), '0');
    IF NOT EXISTS (SELECT 1 FROM public.items i WHERE i.user_id=actor
                   AND public.normalized_item_sku(i.sku)=candidate) THEN
      codes := array_append(codes,candidate);
    END IF;
  END LOOP;
  IF allocate THEN
    UPDATE rarebits_internal.sku_counters SET last_number=n WHERE owner_id=actor;
  END IF;
  RETURN codes;
END;
$$;
REVOKE ALL ON FUNCTION rarebits_internal.plan_skus(uuid,int,boolean) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION rarebits_internal.assign_item_sku() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.sku IS NOT DISTINCT FROM OLD.sku THEN RETURN NEW; END IF;
  NEW.sku := public.normalized_item_sku(NEW.sku);
  IF TG_OP='INSERT' AND NEW.sku IS NULL AND auth.uid()=NEW.user_id AND auth.role()='authenticated' THEN
    NEW.sku := (rarebits_internal.plan_skus(NEW.user_id,1,true))[1];
  ELSIF TG_OP='UPDATE' AND NEW.sku IS NULL AND public.normalized_item_sku(OLD.sku) IS NOT NULL THEN
    RAISE EXCEPTION 'SKU sedia ada tidak boleh dikosongkan.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION rarebits_internal.assign_item_sku() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER assign_item_sku BEFORE INSERT OR UPDATE OF sku ON public.items
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.assign_item_sku();

-- Keep the item/reservation save atomic. Pass the supplied code to the initial
-- insert, carry the allocated value forward, and reject an outdated editor.
DO $patch$
DECLARE
  source text := replace(pg_get_functiondef('public.save_item_with_reservations(jsonb,jsonb,jsonb)'::regprocedure),E'\r\n',E'\n');
  old_insert constant text := $src$INSERT INTO public.items(user_id,name,quantity,status) VALUES (actor,input.name,input.quantity,'tersedia')$src$;
  old_branch constant text := $src$input.id := current_item.id;$src$;
  old_check constant text := $src$IF current_item.quantity IS DISTINCT FROM$src$;
BEGIN
  IF strpos(source,old_insert)=0 OR strpos(source,old_branch)=0 OR strpos(source,old_check)=0 THEN
    RAISE EXCEPTION 'Expected save_item_with_reservations from migration 93';
  END IF;
  source := replace(source,old_insert,$src$INSERT INTO public.items(user_id,name,quantity,status,sku) VALUES (actor,input.name,input.quantity,'tersedia',input.sku)$src$);
  source := replace(source,old_branch,old_branch || ' input.sku := current_item.sku;');
  source := replace(source,old_check,$src$IF NOT (p_item ? 'sku') THEN
      input.sku := current_item.sku;
    ELSIF public.normalized_item_sku(input.sku) IS DISTINCT FROM public.normalized_item_sku(current_item.sku)
      AND public.normalized_item_sku(p_expected->>'sku') IS DISTINCT FROM public.normalized_item_sku(current_item.sku) THEN
      RAISE EXCEPTION 'SKU telah berubah. Muat semula item sebelum menyimpan.';
    END IF;
    $src$ || old_check);
  EXECUTE source;
END;
$patch$;

CREATE FUNCTION public.inventory_sku_batch(p_ids uuid[], p_confirm jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  n int := cardinality(p_ids);
  codes text[];
  plan jsonb;
  changed int;
BEGIN
  IF actor IS NULL OR n IS NULL OR n NOT BETWEEN 1 AND 100
     OR n <> (SELECT count(DISTINCT id) FROM unnest(p_ids) AS ids(id)) THEN
    RAISE EXCEPTION 'Pilih 1 hingga 100 item berbeza.';
  END IF;
  IF p_confirm IS NOT NULL THEN
    PERFORM 1 FROM public.items WHERE user_id=actor AND id=ANY(p_ids) ORDER BY id FOR UPDATE;
  END IF;
  codes := rarebits_internal.plan_skus(actor,n,p_confirm IS NOT NULL);
  SELECT jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'status',r.status,
    'category',r.category,'rack_location',r.rack_location,'quantity',r.quantity,'sku',codes[r.pos]) ORDER BY r.pos) INTO plan
  FROM (SELECT id,name,status,quantity,category,rack_location,row_number() OVER (ORDER BY created_at,id)::int AS pos
        FROM public.items WHERE user_id=actor AND id=ANY(p_ids) AND public.normalized_item_sku(sku) IS NULL) r;
  IF coalesce(jsonb_array_length(plan),0) <> n OR (p_confirm IS NOT NULL AND plan IS DISTINCT FROM p_confirm) THEN
    RAISE EXCEPTION 'Senarai item atau SKU telah berubah. Sila pratonton semula.';
  END IF;
  IF p_confirm IS NOT NULL THEN
    UPDATE public.items i SET sku=r.sku FROM jsonb_to_recordset(plan) AS r(id uuid,sku text)
    WHERE i.id=r.id AND i.user_id=actor AND public.normalized_item_sku(i.sku) IS NULL;
    GET DIAGNOSTICS changed=ROW_COUNT;
    IF changed <> n THEN RAISE EXCEPTION 'Sila pratonton semula.'; END IF;
  END IF;
  RETURN plan;
END;
$$;
REVOKE ALL ON FUNCTION public.inventory_sku_batch(uuid[],jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_sku_batch(uuid[],jsonb) TO authenticated;
