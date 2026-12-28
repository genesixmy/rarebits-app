-- Link existing item identities only. Never resave items or recalculate stock.
CREATE FUNCTION public.group_existing_items(p_group jsonb, p_variants jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  target public.product_groups%ROWTYPE;
  names text[];
  ids uuid[];
  first_position integer := 0;
  locked_count integer;
BEGIN
  IF actor IS NULL OR jsonb_typeof(p_group) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_group->'name') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_group->'attribute_names') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_variants) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Maklumat kumpulan tidak sah.';
  END IF;
  IF jsonb_array_length(p_variants)=0 OR jsonb_array_length(p_group->'attribute_names')=0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_group->'attribute_names') a WHERE jsonb_typeof(a)<>'string') THEN
    RAISE EXCEPTION 'Pilih item dan lengkapkan atribut kumpulan.';
  END IF;
  names := ARRAY(SELECT jsonb_array_elements_text(p_group->'attribute_names'));
  ids := ARRAY(SELECT (v->>'item_id')::uuid FROM jsonb_array_elements(p_variants) v);
  IF cardinality(ids) <> (SELECT count(DISTINCT id) FROM unnest(ids) id) THEN
    RAISE EXCEPTION 'Setiap item hanya boleh dipilih sekali.';
  END IF;

  -- Lock the parent before appending, then lock items in the same order for every request.
  IF p_group->>'id' IS NOT NULL THEN
    SELECT * INTO target FROM public.product_groups
      WHERE user_id=actor AND id=(p_group->>'id')::uuid FOR UPDATE;
    IF NOT FOUND OR target.name IS DISTINCT FROM (p_group->>'name')
       OR target.attribute_names IS DISTINCT FROM names THEN
      RAISE EXCEPTION 'Kumpulan telah berubah. Semak semula pilihan.';
    END IF;
    SELECT coalesce(max(position)+1,0) INTO first_position
      FROM public.product_variants WHERE user_id=actor AND group_id=target.id;
  END IF;
  PERFORM id FROM public.items WHERE user_id=actor AND id=ANY(ids) ORDER BY id FOR UPDATE;
  GET DIAGNOSTICS locked_count = ROW_COUNT;
  IF locked_count <> cardinality(ids)
    OR EXISTS (SELECT 1 FROM public.product_variants WHERE user_id=actor AND item_id=ANY(ids))
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_variants) v
      JOIN public.items i ON i.user_id=actor AND i.id=(v->>'item_id')::uuid
      WHERE v->'expected' IS DISTINCT FROM jsonb_build_object(
        'name',i.name,'sku',i.sku,'quantity',i.quantity,'reserved',i.quantity_reserved,'status',i.status)
    ) THEN
    RAISE EXCEPTION 'Item telah berubah atau sudah berkumpulan. Semak semula pilihan.';
  END IF;

  IF target.id IS NULL THEN
    INSERT INTO public.product_groups(user_id,name,attribute_names)
    VALUES(actor,p_group->>'name',names) RETURNING * INTO target;
  END IF;
  -- Existing triggers enforce complete attributes. Unique indexes reject any
  -- duplicate combination or competing link and roll back the entire request.
  INSERT INTO public.product_variants(user_id,group_id,item_id,attributes,position)
    SELECT actor,target.id,(entry->>'item_id')::uuid,entry->'attributes',first_position+seq-1
    FROM jsonb_array_elements(p_variants) WITH ORDINALITY AS rows_to_link(entry,seq);
  RETURN jsonb_build_object('group_id',target.id,'linked',cardinality(ids));
END
$$;
REVOKE ALL ON FUNCTION public.group_existing_items(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.group_existing_items(jsonb,jsonb) TO authenticated;
