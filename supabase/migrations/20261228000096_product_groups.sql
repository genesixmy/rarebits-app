-- Additive only. Items remain the stock, SKU, reservation and invoice identities.
-- The group owns shared presentation data. An item can belong to at most one group.
CREATE UNIQUE INDEX items_owner_id_for_variants ON public.items(user_id,id);

CREATE TABLE public.product_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '[^[:space:]]'),
  description text,
  category text,
  image_urls text[] NOT NULL DEFAULT '{}',
  attribute_names text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id,id),
  CHECK (cardinality(attribute_names)>0 AND array_ndims(attribute_names)=1),
  CHECK (cardinality(image_urls)<=10 AND coalesce(array_ndims(image_urls),1)=1)
);

CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  group_id uuid NOT NULL,
  item_id uuid NOT NULL,
  attributes jsonb NOT NULL CHECK (jsonb_typeof(attributes)='object'),
  position integer NOT NULL DEFAULT 0 CHECK (position>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id,item_id),
  FOREIGN KEY (user_id,group_id) REFERENCES public.product_groups(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,item_id) REFERENCES public.items(user_id,id) ON DELETE CASCADE
);
CREATE INDEX product_variants_order ON public.product_variants(user_id,group_id,position,id);

ALTER TABLE public.product_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_groups,public.product_variants FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.product_groups,public.product_variants TO authenticated,service_role;
CREATE POLICY own_product_groups ON public.product_groups FOR ALL TO authenticated
  USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY own_product_variants ON public.product_variants FOR ALL TO authenticated
  USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());

-- Preserve display case and compare the complete combination independent of key order.
CREATE FUNCTION public.variant_signature(options jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog AS $$
  SELECT jsonb_object_agg(k, lower(regexp_replace(btrim(v),'[[:space:]]+',' ','g')))
  FROM jsonb_each_text(options) AS pairs(k,v)
$$;
REVOKE ALL ON FUNCTION public.variant_signature(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.variant_signature(jsonb) TO authenticated,service_role;
CREATE UNIQUE INDEX product_variant_combination
  ON public.product_variants(user_id,group_id,public.variant_signature(attributes));

CREATE FUNCTION rarebits_internal.check_product_group() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  IF EXISTS (SELECT 1 FROM unnest(NEW.attribute_names) a
             WHERE a IS NULL OR a ~ '(^[[:space:]]|[[:space:]]$|^$)')
     OR (SELECT count(DISTINCT lower(regexp_replace(a,'[[:space:]]+',' ','g')))
         FROM unnest(NEW.attribute_names) a) <> cardinality(NEW.attribute_names) THEN
    RAISE EXCEPTION 'Nama atribut mesti diisi dan tidak boleh berulang.';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.image_urls) u WHERE u IS NULL OR u !~ '[^[:space:]]') THEN
    RAISE EXCEPTION 'Gambar kumpulan tidak sah.';
  END IF;
  IF TG_OP='UPDATE' AND NOT (NEW.attribute_names @> OLD.attribute_names AND OLD.attribute_names @> NEW.attribute_names)
     AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.user_id=OLD.user_id AND v.group_id=OLD.id) THEN
    RAISE EXCEPTION 'Kumpulan masih mempunyai variasi. Kekalkan nama atribut sedia ada.';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER validate_product_group BEFORE INSERT OR UPDATE ON public.product_groups
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.check_product_group();

CREATE FUNCTION rarebits_internal.check_product_variant() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  names text[];
BEGIN
  SELECT attribute_names INTO names FROM public.product_groups
    WHERE user_id=NEW.user_id AND id=NEW.group_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kumpulan produk tidak ditemui.'; END IF;
  IF jsonb_typeof(NEW.attributes) IS DISTINCT FROM 'object'
     OR NOT (NEW.attributes ?& names)
     OR (NEW.attributes - names) <> '{}'::jsonb
     OR EXISTS (SELECT 1 FROM jsonb_each(NEW.attributes) p
                WHERE jsonb_typeof(p.value)<>'string' OR (p.value #>> '{}') !~ '[^[:space:]]') THEN
    RAISE EXCEPTION 'Lengkapkan setiap atribut variasi mengikut kumpulan.';
  END IF;
  SELECT jsonb_object_agg(k,regexp_replace(v,'^[[:space:]]+|[[:space:]]+$','','g'))
    INTO NEW.attributes FROM jsonb_each_text(NEW.attributes) AS pairs(k,v);
  RETURN NEW;
END
$$;
CREATE TRIGGER validate_product_variant BEFORE INSERT OR UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION rarebits_internal.check_product_variant();
REVOKE ALL ON FUNCTION rarebits_internal.check_product_group(),rarebits_internal.check_product_variant()
  FROM PUBLIC,anon,authenticated;

-- Explicit combinations only. Existing items are linked separately without resaving them.
CREATE FUNCTION public.create_product_group(p_group jsonb,p_variants jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  grp public.product_groups%ROWTYPE;
  entry jsonb;
  payload jsonb;
  saved jsonb;
  holds jsonb;
  photos jsonb;
  result jsonb := '[]'::jsonb;
  row_index int := 0;
BEGIN
  IF actor IS NULL OR jsonb_typeof(p_group) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_variants) IS DISTINCT FROM 'array' OR jsonb_array_length(p_variants)=0 THEN
    RAISE EXCEPTION 'Sediakan kumpulan dan sekurang-kurangnya satu variasi.';
  END IF;
  IF jsonb_typeof(p_group->'name') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_group->'attribute_names') IS DISTINCT FROM 'array'
     OR jsonb_typeof(coalesce(p_group->'image_urls','[]'::jsonb)) <> 'array'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_group->'attribute_names') a WHERE jsonb_typeof(a)<>'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_group->'image_urls') u WHERE jsonb_typeof(u)<>'string') THEN
    RAISE EXCEPTION 'Nama, atribut atau gambar kumpulan tidak sah.';
  END IF;
  INSERT INTO public.product_groups(user_id,name,category,description,attribute_names,image_urls)
    VALUES(actor,p_group->>'name',p_group->>'category',p_group->>'description',
      ARRAY(SELECT jsonb_array_elements_text(p_group->'attribute_names')),
      ARRAY(SELECT jsonb_array_elements_text(p_group->'image_urls')))
    RETURNING * INTO grp;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_variants) LOOP
    row_index := row_index+1;
    payload := entry->'item';
    holds := coalesce(entry->'reservations','[]'::jsonb);
    IF jsonb_typeof(payload) IS DISTINCT FROM 'object' OR payload->>'id' IS NOT NULL
       OR jsonb_typeof(payload->'name') IS DISTINCT FROM 'string'
       OR coalesce(payload->>'name','') !~ '[^[:space:]]'
       OR coalesce(payload->>'quantity','') !~ '^[1-9][0-9]*$'
       OR coalesce(payload->>'status','tersedia') NOT IN ('tersedia','reserved')
       OR coalesce(payload->>'cost_price','') !~ '^[0-9]+([.][0-9]+)?$'
       OR coalesce(payload->>'selling_price','') !~ '^[0-9]+([.][0-9]+)?$' THEN
      RAISE EXCEPTION 'Butiran item baharu tidak sah pada variasi %.',row_index;
    END IF;
    photos := coalesce(entry->'image_urls','[]'::jsonb);
    IF jsonb_typeof(photos)<>'array' OR jsonb_array_length(photos)>10
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(photos) p
                  WHERE jsonb_typeof(p)<>'string' OR (p #>> '{}') !~ '[^[:space:]]') THEN
      RAISE EXCEPTION 'Gambar tidak sah pada variasi %.',row_index;
    END IF;
    IF jsonb_array_length(photos)>0 THEN
      payload := payload || jsonb_build_object('image_url',photos->>0);
    END IF;
    payload := jsonb_build_object('category',grp.category,'description',grp.description) || payload ||
      jsonb_build_object('status',CASE WHEN jsonb_array_length(holds)>0 THEN 'reserved' ELSE 'tersedia' END);
    saved := public.save_item_with_reservations(payload,NULL,holds);
    INSERT INTO public.item_media(item_id,url,position,is_cover)
      SELECT (saved->>'id')::uuid,url,seq-1,seq=1
      FROM jsonb_array_elements_text(photos) WITH ORDINALITY AS media(url,seq);
    INSERT INTO public.product_variants(user_id,group_id,item_id,attributes,position)
      VALUES(actor,grp.id,(saved->>'id')::uuid,entry->'attributes',row_index-1);
    result := result || jsonb_build_array(jsonb_build_object('item_id',saved->'id','sku',saved->'sku'));
  END LOOP;
  RETURN jsonb_build_object('group_id',grp.id,'variants',result);
END
$$;
REVOKE ALL ON FUNCTION public.create_product_group(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_product_group(jsonb,jsonb) TO authenticated;
