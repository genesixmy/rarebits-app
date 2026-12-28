-- Roll back the enclosing transaction. Use two synthetic identities only.
DO $test$
DECLARE
  seller uuid;
  stranger uuid;
  sale uuid;
  foreign_item uuid;
  store_key uuid;
  snapshot jsonb;
  chosen jsonb;
  version_at timestamptz;
  sku_code text := upper(gen_random_uuid()::text);
BEGIN
  SELECT id INTO STRICT seller FROM auth.users ORDER BY id LIMIT 1;
  SELECT id INTO STRICT stranger FROM auth.users WHERE id<>seller ORDER BY id LIMIT 1;
  IF has_function_privilege('anon','public.vault_inventory_v1(uuid,text,text,integer)','EXECUTE')
    OR has_function_privilege('anon','public.vault_manage_v1(uuid,text,timestamp with time zone,jsonb)','EXECUTE')
    OR has_table_privilege('authenticated','rarebits_internal.vault_selection','SELECT')
    THEN RAISE EXCEPTION 'Invalid grants'; END IF;
  PERFORM set_config('request.jwt.claim.sub',seller::text,true);
  IF public.vault_inventory_v1(seller)->>'state' IS DISTINCT FROM 'new' THEN RAISE EXCEPTION 'Expected setup'; END IF;
  BEGIN
    PERFORM public.vault_inventory_v1(stranger);
    RAISE EXCEPTION 'Read crossed accounts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.vault_manage_v1(stranger,'create');
    RAISE EXCEPTION 'Write crossed accounts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.items(user_id,name,quantity,status,sku,selling_price)
    VALUES (seller,'Robot',2,'tersedia',sku_code,50) RETURNING id INTO sale;
  INSERT INTO public.items(user_id,name,quantity,status,sku,selling_price)
    VALUES (stranger,'Other',1,'tersedia',sku_code,50) RETURNING id INTO foreign_item;
  PERFORM public.vault_manage_v1(seller,'create');
  snapshot:=public.vault_inventory_v1(seller,sku_code,'hidden');
  store_key:=(snapshot->>'public_id')::uuid;
  version_at:=(snapshot->>'version')::timestamptz;
  IF snapshot->>'state' IS DISTINCT FROM 'draft' OR snapshot->>'matches' IS DISTINCT FROM '1'
    THEN RAISE EXCEPTION 'Incorrect isolation'; END IF;
  chosen:=jsonb_build_object('item_id',sale,'approval',snapshot#>>'{items,0,approval}','price_sen',5555);
  BEGIN
    PERFORM public.vault_manage_v1(seller,'publish',version_at,
      jsonb_build_array(chosen,chosen||jsonb_build_object('item_id',foreign_item)));
    RAISE EXCEPTION 'Accepted foreign item';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'VAULT_STALE' THEN RAISE; END IF; END;
  IF EXISTS(SELECT FROM rarebits_internal.vault_listings WHERE user_id=seller) THEN RAISE EXCEPTION 'Partial write'; END IF;
  BEGIN
    PERFORM public.vault_manage_v1(seller,'publish',version_at,jsonb_build_array(chosen||'{"price_sen":-1}'::jsonb));
    RAISE EXCEPTION 'Negative price';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'VAULT_PRICE' THEN RAISE; END IF; END;
  PERFORM public.vault_manage_v1(seller,'publish',version_at,jsonb_build_array(chosen));
  IF EXISTS(SELECT FROM rarebits_internal.vault_catalog(store_key)) THEN RAISE EXCEPTION 'Draft visible'; END IF;
  BEGIN
    PERFORM public.vault_manage_v1(seller,'activate',version_at);
    RAISE EXCEPTION 'Accepted stale version';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'VAULT_STALE' THEN RAISE; END IF; END;
  PERFORM public.vault_manage_v1(seller,'activate',(public.vault_inventory_v1(seller)->>'version')::timestamptz);
  IF (SELECT price_sen FROM rarebits_internal.vault_catalog(store_key)) IS DISTINCT FROM 5555
    THEN RAISE EXCEPTION 'Incorrect override'; END IF;
  UPDATE public.items SET description='Changed' WHERE id=sale;
  snapshot:=public.vault_inventory_v1(seller,sku_code,'review');
  IF snapshot->>'matches' IS DISTINCT FROM '1' OR EXISTS (SELECT FROM rarebits_internal.vault_catalog(store_key))
    THEN RAISE EXCEPTION 'Unapproved content'; END IF;
  BEGIN
    PERFORM public.vault_manage_v1(seller,'publish',(snapshot->>'version')::timestamptz,jsonb_build_array(chosen));
    RAISE EXCEPTION 'Stale preview';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'VAULT_STALE' THEN RAISE; END IF; END;
  chosen:=chosen||jsonb_build_object('approval',snapshot#>>'{items,0,approval}','price_sen',null,'base_price',50);
  PERFORM public.vault_manage_v1(seller,'publish',(snapshot->>'version')::timestamptz,jsonb_build_array(chosen));
  IF (SELECT price_sen FROM rarebits_internal.vault_catalog(store_key)) IS DISTINCT FROM 5000
    THEN RAISE EXCEPTION 'Base price mismatch'; END IF;
  PERFORM public.vault_manage_v1(seller,'pause',(public.vault_inventory_v1(seller)->>'version')::timestamptz);
  IF EXISTS(SELECT FROM rarebits_internal.vault_catalog(store_key)) THEN RAISE EXCEPTION 'Pause failed'; END IF;
  PERFORM public.vault_manage_v1(seller,'unpublish',(public.vault_inventory_v1(seller)->>'version')::timestamptz,jsonb_build_array(chosen));
  IF public.vault_inventory_v1(seller)->>'ready' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'Unpublish failed'; END IF;
END
$test$;
