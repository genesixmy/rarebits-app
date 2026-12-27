-- Preserve each deployed overload, return type, grants for authenticated callers,
-- and per-function settings such as Malaysia time. Public sharing RPCs and
-- service-only restore helpers are outside this explicit list.
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  fn record;
  definition text;
  guarded text;
  inspected integer := 0;
  owner_check constant text := $guard$
  -- RareBits core owner check
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND (auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id) THEN
    RAISE EXCEPTION 'Account does not match the signed-in user' USING ERRCODE = '42501';
  END IF;
$guard$;
BEGIN
  FOR fn IN
    SELECT p.oid, p.oid::regprocedure AS signature, p.prosrc
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind = 'f' AND p.prosecdef
      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
      AND 'p_user_id' = ANY(p.proargnames)
      AND p.proname IN (
        'add_item_to_invoice', 'add_manual_item_to_invoice', 'add_transaction_and_update_wallet',
        'adjust_wallet_balance_manually', 'create_item_reservation', 'create_or_update_invoice_for_sold_item',
        'delete_transaction_and_adjust_wallet', 'delete_transfer_transactions',
        'ensure_user_profile_exists', 'ensure_user_wallet_exists', 'finalize_invoice',
        'generate_invoice_number', 'handle_item_sale', 'handle_item_sale_reversal',
        'process_invoice_return', 'process_refund', 'release_item_reservation',
        'release_reservation', 'remove_item_from_invoice', 'transfer_funds_between_wallets',
        'update_invoice_status', 'update_item_reservation', 'update_transaction_and_adjust_wallets'
      )
  LOOP
    inspected := inspected + 1;
    IF position(owner_check in fn.prosrc) = 0 THEN
      definition := pg_get_functiondef(fn.oid);
      -- Insert once, at the first standalone PL/pgSQL BEGIN. Abort if the
      -- deployed body differs from the reviewed structure.
      guarded := regexp_replace(definition, E'\nBEGIN\r?\n', E'\nBEGIN\n' || owner_check);
      IF guarded = definition OR fn.prosrc LIKE '%RareBits core owner check%' THEN
        RAISE EXCEPTION 'Review changed function %', fn.signature;
      END IF;
      EXECUTE guarded;
    END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.signature);
    -- Older PostgreSQL installs relied on PUBLIC for the signed-in grant.
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.signature);
  END LOOP;
  IF inspected <> 27 THEN
    RAISE EXCEPTION 'Expected 27 core overloads, found %', inspected;
  END IF;
END
$migration$;
