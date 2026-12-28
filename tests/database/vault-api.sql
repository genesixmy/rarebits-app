-- Run only with synthetic owners and inside a transaction that will roll back.
DO $check$
DECLARE
  a uuid;
  b uuid;
  shop uuid;
  key_a uuid;
  key_b uuid;
  grp uuid;
  target uuid;
  listing uuid;
  first_id uuid;
  answer jsonb;
  role_name text;
BEGIN
  SELECT id INTO STRICT a FROM auth.users ORDER BY id LIMIT 1;
  SELECT id INTO STRICT b FROM auth.users WHERE id<>a ORDER BY id LIMIT 1;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_function_privilege(role_name,'public.vault_read_v1(uuid,uuid,uuid,uuid,integer)','EXECUTE')
         IS DISTINCT FROM (role_name='service_role')
       OR has_function_privilege(role_name,'rarebits_internal.vault_page(uuid,uuid,uuid,uuid,integer)','EXECUTE')
       OR has_table_privilege(role_name,'rarebits_internal.vault_read_windows','SELECT,INSERT,UPDATE,DELETE')
    THEN RAISE EXCEPTION 'Invalid grant for %',role_name; END IF;
  END LOOP;
  INSERT INTO rarebits_internal.vault_stores(user_id,state) VALUES(a,'active') RETURNING id,public_id INTO shop,key_a;
  INSERT INTO rarebits_internal.vault_stores(user_id,state) VALUES(b,'active') RETURNING public_id INTO key_b;
  INSERT INTO public.product_groups(user_id,name,attribute_names) VALUES(a,'Test',ARRAY['Kind']) RETURNING id INTO grp;
  WITH made AS (
    INSERT INTO public.items(user_id,name,status,quantity,sku,selling_price,cost_price,rack_location)
      SELECT a,'Variant '||n,'tersedia',2,gen_random_uuid()::text,100.25,10,'PRIVATE'
      FROM generate_series(1,3) n RETURNING id,name
  )
  INSERT INTO public.product_variants(user_id,group_id,item_id,attributes)
    SELECT a,grp,id,jsonb_build_object('Kind',name) FROM made;
  INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id)
    SELECT a,shop,item_id FROM public.product_variants WHERE group_id=grp;
  UPDATE rarebits_internal.vault_listings l SET published=true,approved_content_hash=c.content_hash
    FROM rarebits_internal.vault_candidates c WHERE l.id=c.id AND l.store_id=shop;
  SELECT id,item_id INTO STRICT listing,target FROM rarebits_internal.vault_listings
    WHERE store_id=shop ORDER BY id DESC LIMIT 1;
  answer:=public.vault_read_v1(key_a,NULL,NULL,NULL,1);
  first_id:=(answer->>'next_after')::uuid;
  IF first_id IS NULL OR answer#>>'{items,0,product_id}' IS DISTINCT FROM first_id::text
    OR answer::text LIKE '%PRIVATE%' OR answer::text LIKE '%'||a::text||'%'
    OR answer#>>'{items,0,price_sen}' IS DISTINCT FROM '10025'
    THEN RAISE EXCEPTION 'Invalid first page'; END IF;
  answer:=public.vault_read_v1(key_a,first_id,NULL,first_id,2);
  IF jsonb_array_length(answer->'items') IS DISTINCT FROM 2 OR answer->>'next_after' IS NOT NULL
    OR answer#>>'{items,1,variant_id}' IS DISTINCT FROM listing::text THEN RAISE EXCEPTION 'Product paging'; END IF;
  IF public.vault_read_v1(key_b,NULL,listing,NULL,1)->>'error' IS DISTINCT FROM 'not_found'
    OR public.vault_read_v1(key_b,first_id,NULL,NULL,20)->>'error' IS DISTINCT FROM 'not_found'
    OR public.vault_read_v1(key_a,NULL,NULL,NULL,51)->>'error' IS DISTINCT FROM 'invalid_request'
    OR public.vault_read_v1(key_a,first_id,listing,NULL,1)->>'error' IS DISTINCT FROM 'invalid_request'
    THEN RAISE EXCEPTION 'Invalid scope'; END IF;
  INSERT INTO public.inventory_reservations(item_id,quantity_reserved) VALUES(target,2);
  answer:=public.vault_read_v1(key_a,NULL,listing,NULL,1);
  IF answer#>>'{items,0,availability}' IS DISTINCT FROM 'Reserved' OR answer#>>'{items,0,available}' IS DISTINCT FROM '0'
    OR (answer#>'{items,0}') ? 'name' THEN RAISE EXCEPTION 'Stock snapshot'; END IF;
  DELETE FROM public.inventory_reservations WHERE item_id=target;
  IF public.vault_read_v1(key_a,NULL,listing,NULL,1)#>>'{items,0,available}' IS DISTINCT FROM '2'
    THEN RAISE EXCEPTION 'Stale stock'; END IF;
  UPDATE rarebits_internal.vault_listings SET published=false WHERE id=listing;
  IF public.vault_read_v1(key_a,NULL,listing,NULL,1)->>'error' IS DISTINCT FROM 'not_found'
    THEN RAISE EXCEPTION 'Unpublish leak'; END IF;
  UPDATE rarebits_internal.vault_read_windows SET requests=119 WHERE store_id=shop;
  IF NOT (public.vault_read_v1(key_a,NULL,NULL,NULL,1) ? 'items') THEN RAISE EXCEPTION 'Early limit'; END IF;
  IF public.vault_read_v1(key_a,NULL,NULL,NULL,1)->>'error' IS DISTINCT FROM 'rate_limited'
    OR NOT (public.vault_read_v1(key_b,NULL,NULL,NULL,1) ? 'items') THEN RAISE EXCEPTION 'Quota isolation'; END IF;
  UPDATE rarebits_internal.vault_read_windows SET window_start=window_start-interval '1 minute' WHERE store_id=shop;
  IF NOT (public.vault_read_v1(key_a,NULL,NULL,NULL,1) ? 'items') THEN RAISE EXCEPTION 'Window reset'; END IF;
  UPDATE rarebits_internal.vault_stores SET state='paused' WHERE id=shop;
  IF public.vault_read_v1(key_a,NULL,NULL,NULL,1)->>'error' IS DISTINCT FROM 'not_found'
    THEN RAISE EXCEPTION 'Paused store'; END IF;
END
$check$;
