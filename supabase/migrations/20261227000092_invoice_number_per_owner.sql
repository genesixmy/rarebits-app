-- The number generator counts each owner's daily invoices. The older global
-- constraint conflicts with the existing owner-scoped unique constraint.
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.invoices'::regclass AND contype = 'u'
      AND convalidated AND pg_get_constraintdef(oid) = 'UNIQUE (user_id, invoice_number)'
  ) THEN
    RAISE EXCEPTION 'Missing unique invoice number per owner';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.invoices'::regclass AND conname = 'invoices_invoice_number_key'
      AND pg_get_constraintdef(oid) <> 'UNIQUE (invoice_number)'
  ) THEN
    RAISE EXCEPTION 'Unexpected global invoice constraint';
  END IF;
END $$;

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key;
