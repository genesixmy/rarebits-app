-- Read-only operator checks for staging immediately after 121–127.
-- Review alongside vault-reconciliation.sql. Never return identifiers or customer records.
WITH expected(name,allowed) AS (VALUES
  ('vault_addresses_v1','authenticated'), ('vault_invite_v1','authenticated'),
  ('vault_buyer_v2','service_role'), ('vault_buyer_orders_v2','service_role'),
  ('vault_checkout_quote_v1','service_role'), ('vault_checkout_order_v2','service_role'),
  ('vault_stripe_event_v1','service_role'), ('vault_test_payment_v1','service_role'),
  ('vault_resolve_host_v1','service_role'), ('vault_order_v1',NULL), ('vault_event_v1',NULL),
  ('vault_checkout_v1',NULL), ('vault_checkout_order_v1',NULL),
  ('vault_buyer_v1',NULL), ('vault_buyer_orders_v1',NULL)
), roles AS (
  SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
), public_checks AS (
  SELECT e.name, count(p.oid)=1 AND bool_and(p.prosecdef AND NOT EXISTS (
    SELECT FROM roles r WHERE has_function_privilege(r.rolname,p.oid,'EXECUTE')
      IS DISTINCT FROM coalesce(r.rolname=e.allowed,false))) AS ok
  FROM expected e LEFT JOIN pg_proc p ON p.proname=e.name AND p.pronamespace='public'::regnamespace
  GROUP BY e.name
), private_checks AS (
  SELECT p.oid FROM pg_proc p
  WHERE p.pronamespace='rarebits_internal'::regnamespace
    AND p.proname IN ('vault_invite_v1','vault_buyer_v2','vault_buyer_orders_v2',
      'vault_checkout_quote_v1','vault_checkout_order_v2','vault_test_payment_v1','vault_stripe_event_v1')
), tables AS (
  SELECT oid,relrowsecurity FROM pg_class
  WHERE relnamespace='rarebits_internal'::regnamespace AND relkind='r' AND left(relname,6)='vault_'
), scope AS (
  SELECT s.public_id FROM rarebits_internal.vault_demo_scope d
    JOIN rarebits_internal.vault_stores s ON (s.id,s.user_id)=(d.store_id,d.seller_id)
    WHERE NOT d.enabled AND s.state='active'
)
SELECT
  (SELECT count(*) FROM roles)=3 AS api_roles_present,
  (SELECT count(*) FROM public_checks WHERE ok IS NOT TRUE) AS public_rpc_mismatches,
  (SELECT count(*) FROM private_checks) AS moved_functions,
  (SELECT count(*) FROM private_checks p CROSS JOIN roles r
    WHERE has_function_privilege(r.rolname,p.oid,'EXECUTE')) AS exposed_private_grants,
  (SELECT count(*) FROM tables) AS vault_tables,
  (SELECT count(*) FROM tables WHERE NOT relrowsecurity OR has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE')) AS table_mismatches,
  (SELECT count(*) FROM scope)=1 AND EXISTS (SELECT FROM rarebits_internal.vault_orders WHERE test_session_deadline IS NOT NULL)
    AND NOT EXISTS (SELECT FROM rarebits_internal.vault_orders o WHERE o.test_session_deadline IS NOT NULL
      AND NOT EXISTS (SELECT FROM scope s WHERE s.public_id=o.shop)) AS historical_shop_disabled,
  (SELECT count(*) FROM rarebits_internal.vault_domains) AS domains,
  EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.invoices'::regclass AND tgname='lock_numbered_invoice'
    AND tgenabled='O' AND tgfoid='rarebits_internal.lock_invoice_insert()'::regprocedure) AS invoice_lock;
