-- Run in a transaction in the private fixture or isolated synthetic staging only.
-- Uses two existing test identities. Always roll back the test transaction.
DO $check$
DECLARE
  a uuid;
  b uuid;
  shop uuid;
  store_key uuid;
  other_shop uuid;
  other_key uuid;
  outsider uuid;
  first_item uuid;
  second_item uuid;
  grp uuid;
  prefix text := upper(gen_random_uuid()::text);
  cursor_id uuid;
  role_name text;
  resource text;
BEGIN
  SELECT id INTO STRICT a FROM auth.users ORDER BY id LIMIT 1;
  SELECT id INTO STRICT b FROM auth.users WHERE id<>a ORDER BY id LIMIT 1;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    FOREACH resource IN ARRAY ARRAY['vault_listings','vault_stores','vault_candidates'] LOOP
      IF has_table_privilege(role_name,'rarebits_internal.'||resource,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      THEN RAISE EXCEPTION 'Unexpected access for % on %',role_name,resource; END IF;
    END LOOP;
    IF has_function_privilege(role_name,'rarebits_internal.vault_catalog(uuid,uuid,integer)','EXECUTE')
      OR has_function_privilege(role_name,'rarebits_internal.vault_stock(text,bigint,bigint,bigint,boolean)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected function access for %',role_name; END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('rarebits_internal.vault_listings'::regclass,
      'rarebits_internal.vault_stores'::regclass) AND relrowsecurity)<>2 THEN RAISE EXCEPTION 'Missing RLS'; END IF;

  INSERT INTO rarebits_internal.vault_stores(user_id) VALUES(a) RETURNING id,public_id INTO shop,store_key;
  INSERT INTO rarebits_internal.vault_stores(user_id,state) VALUES(b,'active') RETURNING id,public_id INTO other_shop,other_key;
  INSERT INTO public.items(user_id,name,status,quantity,sku,selling_price)
    VALUES (b,'Other','tersedia',1,prefix||'-1',100) RETURNING id INTO outsider;
  BEGIN
    INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id) VALUES(a,shop,outsider);
    RAISE EXCEPTION 'Cross-owner item allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id) VALUES(b,shop,outsider);
    RAISE EXCEPTION 'Cross-owner store allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id) VALUES(b,other_shop,outsider);
  INSERT INTO public.product_groups(user_id,name,attribute_names) VALUES(a,'Robot',ARRAY['Model']) RETURNING id INTO grp;
  WITH made AS (
    INSERT INTO public.items(user_id,name,sku,status,quantity,selling_price,cost_price,rack_location)
    SELECT a,'Robot '||n,prefix||'-'||n,CASE WHEN n=3 THEN 'terjual' ELSE 'tersedia' END,
      CASE WHEN n=3 THEN 0 ELSE 1 END,125,42,'PRIVATE' FROM generate_series(1,20) n
    RETURNING id,name
  )
  INSERT INTO public.product_variants(user_id,group_id,item_id,attributes)
    SELECT a,grp,id,jsonb_build_object('Model',name) FROM made;
  SELECT id INTO STRICT first_item FROM public.items WHERE user_id=a AND sku=prefix||'-1';
  SELECT id INTO STRICT second_item FROM public.items WHERE user_id=a AND sku=prefix||'-2';
  INSERT INTO public.inventory_reservations(item_id,quantity_reserved,customer_name)
    VALUES(second_item,1,'PRIVATE');
  INSERT INTO rarebits_internal.vault_listings(user_id,store_id,item_id,price_sen)
    SELECT a,shop,item_id,CASE attributes->>'Model' WHEN 'Robot 2' THEN 11000 WHEN 'Robot 3' THEN 9500 END
    FROM public.product_variants WHERE group_id=grp;
  IF EXISTS (SELECT FROM rarebits_internal.vault_listings WHERE store_id=shop AND published)
    THEN RAISE EXCEPTION 'Published by default'; END IF;
  UPDATE rarebits_internal.vault_listings l SET approved_content_hash=c.content_hash,published=true
    FROM rarebits_internal.vault_candidates c WHERE l.id=c.id AND
    (c.store_id=other_shop OR (c.store_id=shop AND c.content#>>'{attributes,Model}' IN ('Robot 1','Robot 2','Robot 3')));
  IF EXISTS (SELECT FROM rarebits_internal.vault_catalog(store_key)) THEN RAISE EXCEPTION 'Draft leak'; END IF;
  UPDATE rarebits_internal.vault_stores SET state='active' WHERE id=shop;
  IF (SELECT count(*) FROM rarebits_internal.vault_catalog(other_key) WHERE product_id=variant_id
      AND content->>'name'='Other')<>1 THEN RAISE EXCEPTION 'Standalone missing'; END IF;
  IF NOT (SELECT count(*)=3 AND count(DISTINCT product_id)=1
      AND count(*) FILTER (WHERE price_sen=12500 AND availability='Available' AND available=1)=1
      AND count(*) FILTER (WHERE price_sen=11000 AND availability='Reserved' AND available=0)=1
      AND count(*) FILTER (WHERE price_sen=9500 AND availability='Sold' AND available=0)=1
      AND bool_and(currency='MYR' AND content->>'name'='Robot' AND to_jsonb(r)::text NOT LIKE '%PRIVATE%'
        AND NOT (content ?| ARRAY['user_id','cost_price','sku','item_id','rack_location']))
      FROM rarebits_internal.vault_catalog(store_key) r)
    THEN RAISE EXCEPTION 'Visibility, price, projection or availability mismatch'; END IF;
  SELECT variant_id INTO STRICT cursor_id FROM rarebits_internal.vault_catalog(store_key,NULL,1);
  IF (SELECT count(*) FROM rarebits_internal.vault_catalog(store_key,cursor_id)
      WHERE product_id=cursor_id AND variant_id<>cursor_id)<>2 THEN RAISE EXCEPTION 'Cursor split'; END IF;
  DELETE FROM public.inventory_reservations WHERE item_id=second_item;
  UPDATE public.items SET quantity=5,selling_price=12.34 WHERE id=first_item;
  INSERT INTO public.inventory_reservations(item_id,quantity_reserved) VALUES(first_item,4);
  IF (SELECT count(*) FROM rarebits_internal.vault_catalog(store_key)
    WHERE price_sen IN (1234,11000) AND available=1 AND availability='Available')<>2
    THEN RAISE EXCEPTION 'Partial reservation, price or release stale'; END IF;
  UPDATE public.items SET sku=prefix||'-NEW' WHERE id=first_item;
  IF (SELECT count(*) FROM rarebits_internal.vault_catalog(store_key))<>2 THEN RAISE EXCEPTION 'SKU drift'; END IF;
  UPDATE rarebits_internal.vault_listings SET published=false WHERE item_id=second_item;
  IF (SELECT count(*) FROM rarebits_internal.vault_catalog(store_key))<>1 THEN RAISE EXCEPTION 'Unpublish'; END IF;
  UPDATE public.product_groups SET name='Changed' WHERE id=grp;
  IF EXISTS (SELECT FROM rarebits_internal.vault_catalog(store_key)) THEN RAISE EXCEPTION 'Approval drift'; END IF;
  UPDATE rarebits_internal.vault_stores SET state='paused' WHERE id=other_shop;
  IF EXISTS (SELECT FROM rarebits_internal.vault_catalog(other_key)) THEN RAISE EXCEPTION 'Paused store'; END IF;

  IF EXISTS (SELECT FROM (VALUES ('terjual',1,0,0,false),('reserved',2,1,0,false),
    ('tersedia',1,1,1,false),('reserved',1,2,2,false),('tersedia',2,0,0,true),
    ('reserved',2,0,0,false),('tersedia',NULL,0,0,false),(NULL,2,0,0,false)) bad(s,q,c,h,i)
    CROSS JOIN LATERAL rarebits_internal.vault_stock(s,q,c,h,i) r
    WHERE r.available IS DISTINCT FROM 0 OR r.availability IS DISTINCT FROM 'Unavailable')
    THEN RAISE EXCEPTION 'Invalid stock exposed'; END IF;
END
$check$;
