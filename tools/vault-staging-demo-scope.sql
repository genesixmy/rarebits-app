-- Staging only. Run inside the migration transaction after 124.
-- Supply the independently confirmed public shop ID in a transaction-local setting.
-- No default store, owner change, or activation of new payments.
DO $scope$
DECLARE
  expected uuid := nullif(current_setting('rarebits.reviewed_demo_shop',true),'')::uuid;
  candidate rarebits_internal.vault_stores;
BEGIN
  IF expected IS NULL THEN RAISE EXCEPTION 'Review the sandbox store first'; END IF;
  SELECT * INTO STRICT candidate FROM rarebits_internal.vault_stores
    WHERE public_id=expected AND state='active' FOR UPDATE;
  IF NOT EXISTS (SELECT FROM rarebits_internal.vault_orders WHERE shop=expected AND test_session_deadline IS NOT NULL)
    OR EXISTS (
      SELECT FROM rarebits_internal.vault_orders o
      WHERE (test_session_deadline IS NOT NULL OR session_id IS NOT NULL OR payment_id IS NOT NULL OR invoice_id IS NOT NULL)
        AND (shop IS DISTINCT FROM expected OR test_session_deadline IS NULL
          OR NOT EXISTS (SELECT FROM rarebits_internal.vault_order_details d WHERE d.order_id=o.id)
          OR (session_id IS NOT NULL AND session_end IS DISTINCT FROM to_timestamp(test_session_deadline)))
    ) THEN RAISE EXCEPTION 'Review historical sandbox ownership'; END IF;
  INSERT INTO rarebits_internal.vault_demo_scope(store_id,seller_id,enabled)
    VALUES(candidate.id,candidate.user_id,false);
END $scope$;
