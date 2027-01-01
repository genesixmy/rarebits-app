-- 4I.7. Apply atomically after 126. Preserve the seller/owner checks,
-- timezone, grants, numbering format and existing rows. Change only lock scope.
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  body text:=pg_get_functiondef('public.generate_invoice_number(uuid)'::regprocedure);
  marker constant text:='LOCK TABLE public.invoices IN SHARE ROW EXCLUSIVE MODE;';
  per_owner constant text:=$lock$PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('rarebits.invoice.' || p_user_id::text, 0));$lock$;
BEGIN
  IF array_length(string_to_array(body,marker),1) IS DISTINCT FROM 2
    OR position('RareBits core owner check' in body)=0
    OR position('RareBits seller session check' in body)=0
    OR position('AND user_id = p_user_id' in body)=0
    OR NOT EXISTS (
      SELECT FROM pg_constraint WHERE conrelid='public.invoices'::regclass
        AND contype='u' AND convalidated
        AND pg_get_constraintdef(oid)='UNIQUE (user_id, invoice_number)'
    ) THEN RAISE EXCEPTION 'Review invoice number generator and owner constraint'; END IF;

  -- Calls inside the sale transaction hold this lock through the insert.
  -- A standalone preview call cannot reserve a number across HTTP requests.
  EXECUTE replace(body,marker,per_owner);
END $migration$;

-- Manual drafts can arrive with a number previewed in a separate request.
-- Take the same transaction lock *before* inserting a numbered row, so the
-- generator cannot race a pending insert. Never rewrite an explicit number.
CREATE FUNCTION rarebits_internal.lock_invoice_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('rarebits.invoice.' || NEW.user_id::text, 0));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION rarebits_internal.lock_invoice_insert() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER lock_numbered_invoice BEFORE INSERT ON public.invoices
  FOR EACH ROW WHEN (NEW.invoice_number LIKE 'RB-INV-%')
  EXECUTE FUNCTION rarebits_internal.lock_invoice_insert();
