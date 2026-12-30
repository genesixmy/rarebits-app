-- 4G.5D. Apply after 110 in one transaction. Preserve per-owner policies,
-- public capability links and server-only order processing.
SET LOCAL lock_timeout = '5s';

-- The old policies still decide which records an approved seller owns.
DROP POLICY seller_profile_insert ON public.profiles;
DROP POLICY seller_wallet_insert ON public.wallets;
ALTER TABLE public.restore_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.restore_locks FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
  relation regclass;
  name text;
  seller_tables CONSTANT text[] := ARRAY[
    'business_snapshots','catalog_cover_media','catalog_items','catalogs','categories',
    'client_addresses','client_phones','clients','inventory_reservations','invoice_fees',
    'invoice_item_returns','invoice_items','invoice_refunds','invoice_settings','invoice_share_links',
    'invoices','item_media','item_tags','items','locations','media_assets','media_library',
    'participant_profile_badges','participant_profile_stats','participant_profiles','platform_fee_rules',
    'product_groups','product_variants','profiles','refunds','reminder_occurrences','reminders',
    'reservations','restore_events','sales_channels','shipment_invoices','shipments','tags','tasks',
    'tournament_bracket_matches','tournament_bracket_runs','tournament_bracket_snapshots',
    'tournament_group_matches','tournament_group_pool_members','tournament_group_pools',
    'tournament_participants','tournament_run_audit_events','tournament_stages',
    'tournament_team_bracket_matches','tournament_team_bracket_runs','tournament_team_bracket_snapshots',
    'tournament_team_members','tournament_teams','tournament_templates','tournaments',
    'transactions','user_settings','wallets'
  ];
BEGIN
  FOREACH name IN ARRAY seller_tables LOOP
    relation := format('public.%I',name)::regclass;
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon',relation);
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE %s FROM authenticated',relation);
    EXECUTE format('CREATE POLICY seller_access ON %s AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.seller_session_v1())) WITH CHECK ((SELECT public.seller_session_v1()))',relation);
  END LOOP;
  FOREACH name IN ARRAY ARRAY['customers','snapshot_health_monitor','wallet_transactions'] LOOP
    EXECUTE format('ALTER VIEW public.%I SET (security_invoker=true)',name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon',name);
  END LOOP;
END $migration$;

-- Restrict Storage metadata and writes. Public bucket delivery uses the
-- public object endpoint. Existing bucket and owner predicates still apply.
CREATE POLICY seller_storage ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.seller_session_v1())) WITH CHECK ((SELECT public.seller_session_v1()));
CREATE POLICY seller_storage_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
  USING (false) WITH CHECK (false);

-- View-like tag lookup now follows the caller's table RLS like the wallet reports.
ALTER FUNCTION public.get_user_tags() SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.get_user_tags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_tags() TO authenticated;

-- Modify only reviewed routines. Retain signatures, overloads, function owner,
-- existing actor checks, transaction logic, ACLs and per-function settings.
-- The seven public sharing overloads do not appear here.
DO $migration$
DECLARE
  fn record;
  definition text;
  guarded text;
  inspected integer := 0;
  gate CONSTANT text := $gate$
  -- RareBits seller session check
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.seller_session_v1() THEN
    RAISE EXCEPTION 'Seller session required' USING ERRCODE='42501';
  END IF;
$gate$;
BEGIN
  FOR fn IN
    SELECT p.oid,p.oid::regprocedure AS signature,p.prosrc,
      has_function_privilege('authenticated',p.oid,'execute') AS signed,
      has_function_privilege('service_role',p.oid,'execute') AS server
    FROM pg_proc p
    WHERE p.pronamespace='public'::regnamespace AND p.prokind='f'
      AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
      AND p.proname IN (
        'add_item_to_invoice','add_manual_item_to_invoice','add_transaction_and_update_wallet',
        'adjust_wallet_balance_manually','create_invoice_refund','create_item_reservation',
        'create_or_update_invoice_for_sold_item','delete_invoice','delete_transaction_and_adjust_wallet',
        'delete_transfer_transactions','ensure_user_profile_exists','ensure_user_wallet_exists',
        'finalize_invoice','generate_invoice_number','handle_item_sale','handle_item_sale_reversal',
        'inventory_sku_batch','mark_invoice_as_paid','process_invoice_return','process_refund',
        'recalculate_invoice_totals','release_item_reservation','release_reservation',
        'remove_item_from_invoice','reverse_invoice_payment','transfer_funds_between_wallets',
        'update_invoice_status','update_item_reservation','update_transaction_and_adjust_wallets',
        'vault_inventory_v1','vault_invite_v1','vault_manage_v1','vault_publish_website_v1','vault_website_v1',
        'calculate_sales_channel_fee','create_product_group','create_tournament_team',
        'group_existing_items','handle_wallet_upsert','merge_tournament_participant_profiles',
        'save_item_with_reservations','update_tournament_team'
      )
  LOOP
    definition := pg_get_functiondef(fn.oid);
    guarded := regexp_replace(definition, '(?in)^([[:blank:]]*BEGIN)\y', '\1' || gate);
    IF guarded=definition OR position(gate in fn.prosrc)>0 THEN
      RAISE EXCEPTION 'Review changed function %',fn.signature;
    END IF;
    EXECUTE guarded;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',fn.signature);
    IF fn.signed THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',fn.signature); END IF;
    IF fn.server THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',fn.signature); END IF;
    inspected := inspected + 1;
  END LOOP;
  IF inspected<>47 THEN RAISE EXCEPTION 'Review seller RPC list, found % overloads',inspected; END IF;
END $migration$;
