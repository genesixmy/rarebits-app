-- create_invoice_refund supplies refund_type. A second default on "type"
-- previously masked that explicit value in the BEFORE INSERT trigger.
-- Retain the refund_type default ('goodwill') for inserts omitting both.
-- The trigger still accepts legacy inserts specifying only "type".
-- Existing records and balances stay unchanged.
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.invoice_refunds'::regclass
      AND tgname = 'trg_normalize_invoice_refund_type_columns'
      AND tgfoid = 'public.normalize_invoice_refund_type_columns()'::regprocedure
      AND tgenabled IN ('O', 'A')
  ) THEN
    RAISE EXCEPTION 'Expected invoice refund normalization trigger is missing or disabled';
  END IF;
END;
$$;

ALTER TABLE public.invoice_refunds ALTER COLUMN type DROP DEFAULT;
