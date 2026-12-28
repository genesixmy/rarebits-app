-- CORE-LINT-73
-- Compatibility views should respect caller RLS, not creator privileges.

DO $$
BEGIN
  IF to_regclass('public.customers') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.customers SET (security_invoker = true)';
  END IF;

  IF to_regclass('public.wallet_transactions') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.wallet_transactions SET (security_invoker = true)';
  END IF;
END $$;
