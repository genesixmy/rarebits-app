-- Disposable local PostgreSQL only. Simulate storage metadata without any uploads.
DO $gallery$
DECLARE
  a uuid;
  b uuid;
  g uuid;
  x uuid;
  k uuid;
  root text:='https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/item_images/';
  info jsonb;
  row_data jsonb;
  payload jsonb;
  v uuid;
  token text;
  data jsonb;
BEGIN
  SELECT id INTO a FROM auth.users ORDER BY id LIMIT 1;
  SELECT id INTO b FROM auth.users WHERE id<>a LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  IF has_function_privilege('authenticated','public.vault_image_v1(uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('anon','public.vault_image_v1(uuid,uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','rarebits_internal.vault_manage_v1(uuid,text,timestamptz,jsonb)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected grants'; END IF;
  INSERT INTO rarebits_internal.vault_media_source(project_ref) VALUES('abcdefghijklmnopqrst');
  INSERT INTO storage.objects SELECT 'item_images',a||'/'||n||'.png',a::text,'v1',
    jsonb_build_object('mimetype','image/png','eTag',repeat('a',32),'size',100) FROM generate_series(1,14)n;
  UPDATE storage.objects SET owner_id=b::text WHERE name=a||'/14.png';
  INSERT INTO public.items(user_id,name,sku,quantity,status,selling_price)
    VALUES(a,'Demo','TEST-PHOTO',1,'tersedia',10) RETURNING id INTO x;
  INSERT INTO public.product_groups(user_id,name,attribute_names,image_urls)
    VALUES(a,'Robots',ARRAY['Type'],ARRAY[root||a||'/1.png',root||a||'/14.png','https://other.invalid/p.png'])
    RETURNING id INTO g;
  INSERT INTO public.product_variants(user_id,group_id,item_id,attributes) VALUES(a,g,x,'{"Type":"A"}');
  INSERT INTO public.item_media(item_id,url,position,is_cover) SELECT x,root||a||'/'||n||'.png',n-2,n=5 FROM generate_series(2,11)n;
  PERFORM public.vault_manage_v1(a,'create');
  info:=public.vault_inventory_v1(a);
  k:=(info->>'public_id')::uuid;
  row_data:=info#>'{items,0}';
  IF jsonb_array_length(row_data#>'{content,gallery,group}') IS DISTINCT FROM 1
    OR row_data#>>'{content,gallery,excluded}' IS DISTINCT FROM '2'
    OR row_data#>>'{content,gallery,variant,0,path}' IS DISTINCT FROM a||'/5.png'
    THEN RAISE EXCEPTION 'Bad media validation or order'; END IF;
  payload:=jsonb_build_object('item_id',x,'price_sen',1000,'approval',row_data->>'approval');
  PERFORM public.vault_manage_v1(a,'publish',(info->>'version')::timestamptz,jsonb_build_array(payload));
  PERFORM public.vault_manage_v1(a,'activate',(public.vault_inventory_v1(a)->>'version')::timestamptz);
  IF public.vault_read_v1(k,NULL,NULL,NULL,10)#>'{items,0,variant_images}' IS DISTINCT FROM '[]'::jsonb
    THEN RAISE EXCEPTION 'Implicit publication'; END IF;
  payload:=payload||jsonb_build_object('media_approval',row_data#>>'{content,media_hash}');
  PERFORM public.vault_manage_v1(a,'publish',(public.vault_inventory_v1(a)->>'version')::timestamptz,jsonb_build_array(payload));
  data:=public.vault_read_v1(k,NULL,NULL,NULL,10);
  v:=(data#>>'{items,0,variant_id}')::uuid;
  token:=data#>>'{items,0,variant_images,0}';
  IF jsonb_array_length(data#>'{items,0,variant_images}') IS DISTINCT FROM 10 OR data::text LIKE '%'||a::text||'%'
    OR public.vault_image_v1(k,v,token)->>'path' IS DISTINCT FROM a||'/5.png'
    OR public.vault_image_v1(k,v,repeat('f',64))->>'error' IS DISTINCT FROM 'not_found'
    THEN RAISE EXCEPTION 'Bad public gallery'; END IF;
  UPDATE storage.objects SET version='v2' WHERE name=a||'/5.png';
  IF public.vault_image_v1(k,v,token)->>'error' IS DISTINCT FROM 'not_found'
    OR EXISTS (SELECT FROM rarebits_internal.vault_catalog(k))
    OR public.vault_inventory_v1(a)->>'review' IS DISTINCT FROM '1'
    THEN RAISE EXCEPTION 'Version drift'; END IF;
  BEGIN
    PERFORM public.vault_manage_v1(a,'publish',(public.vault_inventory_v1(a)->>'version')::timestamptz,jsonb_build_array(payload));
    RAISE EXCEPTION 'Stale approval accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'VAULT_STALE' THEN RAISE; END IF; END;
END
$gallery$;
