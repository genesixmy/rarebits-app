-- Read-only. Run before migrations 121–127 on a verified staging project.
-- The caller must separately confirm the historical shop and its seller.
WITH expected(signature) AS (VALUES
  ('vault_test_payment_v1(uuid,uuid,uuid,text,jsonb)'),
  ('vault_stripe_event_v1(uuid,text,jsonb)'),
  ('vault_order_v1(uuid,uuid,text,jsonb)'),
  ('vault_event_v1(text,jsonb)'),
  ('vault_invite_v1(uuid,text,text,text)'),
  ('vault_buyer_v1(uuid,text,text,text,text,text,text)'),
  ('vault_buyer_orders_v1(uuid,text,text,uuid)'),
  ('vault_buyer_v2(uuid,text,text,text,text,text,text)'),
  ('vault_buyer_orders_v2(uuid,text,text)'),
  ('vault_checkout_v1(text,uuid,uuid,jsonb)'),
  ('vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint)'),
  ('vault_checkout_quote_v1(text,uuid,uuid,jsonb)'),
  ('vault_checkout_order_v2(uuid,uuid,text,uuid,text,bigint,jsonb)'),
  ('generate_invoice_number(uuid)')
), bodies AS (
  SELECT pg_get_functiondef(to_regprocedure('public.generate_invoice_number(uuid)')) AS invoice,
    pg_get_functiondef(to_regprocedure('public.vault_checkout_order_v1(uuid,uuid,text,uuid,text,bigint)')) AS checkout
), history AS (
  SELECT o.*,s.id AS store_id,s.state AS shop_state
  FROM rarebits_internal.vault_orders o
  LEFT JOIN rarebits_internal.vault_stores s ON s.public_id=o.shop
  WHERE o.test_session_deadline IS NOT NULL OR o.session_id IS NOT NULL
    OR o.payment_id IS NOT NULL OR o.invoice_id IS NOT NULL
), checks AS (
  SELECT
    (SELECT count(*) FROM expected WHERE to_regprocedure('public.'||signature) IS NULL) AS missing_rpcs,
    (SELECT count(*) FROM expected WHERE to_regprocedure('rarebits_internal.'||signature) IS NOT NULL) AS private_conflicts,
    (SELECT count(*) FROM pg_class WHERE relnamespace='rarebits_internal'::regnamespace AND relname IN
      ('vault_address_settings','vault_store_addresses','vault_domains','vault_domain_challenges','vault_address_events','vault_demo_scope'))
    + (SELECT count(*) FROM pg_attribute WHERE attrelid='rarebits_internal.vault_checkouts'::regclass
      AND attname='address_revision' AND NOT attisdropped)
    + (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.invoices'::regclass AND tgname='lock_numbered_invoice')
    + (SELECT count(*) FROM pg_proc WHERE pronamespace IN ('public'::regnamespace,'rarebits_internal'::regnamespace)
      AND proname IN ('vault_addresses_v1','vault_resolve_host_v1','apply_vault_domain_check','require_vault_origin',
        'check_vault_checkout_origin','lock_invoice_insert')) AS installed_markers,
    array_length(string_to_array(checkout,'public.vault_checkout_quote_v1('),1)=2 AS quote_marker,
    array_length(string_to_array(invoice,'LOCK TABLE public.invoices IN SHARE ROW EXCLUSIVE MODE;'),1)=2
      AND position('RareBits core owner check' in invoice)>0
      AND position('RareBits seller session check' in invoice)>0
      AND position('AND user_id = p_user_id' in invoice)>0
      AND EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.invoices'::regclass
        AND contype='u' AND convalidated AND pg_get_constraintdef(oid)='UNIQUE (user_id, invoice_number)') AS invoice_guard,
    (SELECT count(*) FROM rarebits_internal.vault_checkouts WHERE state='held' OR review_required) AS busy_checkouts,
    (SELECT count(*) FROM rarebits_internal.vault_checkout_holds) AS holds,
    (SELECT count(*) FROM rarebits_internal.vault_orders WHERE review_required) AS reviews,
    (SELECT count(DISTINCT shop) FROM history) AS historical_shops,
    (SELECT count(*) FROM history h WHERE store_id IS NULL OR shop_state<>'active' OR test_session_deadline IS NULL
      OR NOT EXISTS (SELECT FROM rarebits_internal.vault_order_details d WHERE d.order_id=h.id)
      OR (session_id IS NOT NULL AND session_end IS DISTINCT FROM to_timestamp(test_session_deadline))) AS invalid_history
  FROM bodies
)
SELECT checks.*, coalesce(missing_rpcs=0 AND private_conflicts=0 AND installed_markers=0
  AND quote_marker AND invoice_guard AND busy_checkouts=0 AND holds=0 AND reviews=0
  AND historical_shops=1 AND invalid_history=0,false) AS ready_for_rehearsal
FROM checks;
