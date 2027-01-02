-- Disposable restore only. No real sessions, OAuth codes or Auth passwords.
BEGIN;
DO $check$
DECLARE
  person record;
  sid uuid;
  rights boolean;
  history jsonb;
  expected jsonb;
BEGIN
  IF current_setting('rarebits.recovery_fixture',true) IS DISTINCT FROM 'local-4L4'
    OR inet_server_addr() <> '127.0.0.1'::inet OR EXISTS (SELECT FROM auth.sessions)
  THEN RAISE EXCEPTION 'Use an empty local session fixture'; END IF;
  FOR person IN
    SELECT u.id,u.email,'password' AS method,NULL::uuid AS shop,NULL::uuid AS buyer,NULL::text AS issuer
    FROM auth.users u JOIN rarebits_internal.sellers a ON u.id=a.user_id WHERE a.disabled_at IS NULL
    UNION ALL
    SELECT u.id,u.email,'oauth',b.shop,b.id,b.issuer FROM rarebits_internal.vault_buyers b
    JOIN auth.users u ON u.id::text=b.subject
  LOOP
    sid:=gen_random_uuid();
    PERFORM set_config('request.jwt.claim.sub',person.id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',person.id,'role','authenticated',
      'email',person.email,'session_id',sid,'amr',jsonb_build_array(jsonb_build_object('method',person.method)))::text,true);
    IF public.seller_session_v1() THEN RAISE EXCEPTION 'Missing session accepted'; END IF;
    INSERT INTO auth.sessions(id,user_id,created_at) VALUES(sid,person.id,now());
    SET LOCAL ROLE authenticated;
    rights:=public.seller_session_v1();
    IF rights IS DISTINCT FROM (person.method='password') THEN RAISE EXCEPTION 'Incorrect role'; END IF;
    IF EXISTS (SELECT FROM public.items WHERE user_id<>person.id)
      OR EXISTS (SELECT FROM public.wallets WHERE user_id<>person.id)
      OR EXISTS (SELECT FROM public.invoices WHERE user_id<>person.id)
    THEN RAISE EXCEPTION 'Unexpected seller rows'; END IF;
    IF rights THEN
      IF NOT EXISTS (SELECT FROM public.profiles WHERE id=person.id)
        OR NOT EXISTS (SELECT FROM public.wallets WHERE user_id=person.id)
      THEN RAISE EXCEPTION 'Seller records missing'; END IF;
    ELSE
      IF EXISTS (SELECT FROM public.items) OR EXISTS (SELECT FROM public.wallets)
        OR (public.vault_buyer_identity_v1(person.shop)->>'subject') IS DISTINCT FROM person.id::text
      THEN RAISE EXCEPTION 'Invalid buyer identity'; END IF;
    END IF;
    RESET ROLE;
    IF person.buyer IS NOT NULL THEN
      SELECT coalesce(jsonb_agg(o.id ORDER BY o.created_at DESC,o.id),'[]') INTO expected
        FROM (SELECT id,created_at FROM rarebits_internal.vault_orders
          WHERE buyer_id=person.buyer AND shop=person.shop ORDER BY created_at DESC,id LIMIT 50) o;
      SET LOCAL ROLE service_role;
      SELECT public.vault_buyer_orders_v2(person.shop,person.issuer,person.id::text)->'orders' INTO history;
      RESET ROLE;
      IF jsonb_path_query_array(history,'$[*].order_id') IS DISTINCT FROM expected
      THEN RAISE EXCEPTION 'Incorrect order history'; END IF;
    END IF;
    UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE id=sid;
    IF public.seller_session_v1() OR (person.buyer IS NOT NULL AND public.vault_buyer_identity_v1(person.shop) IS NOT NULL)
    THEN RAISE EXCEPTION 'Expired session accepted'; END IF;
  END LOOP;
END $check$;
ROLLBACK;
