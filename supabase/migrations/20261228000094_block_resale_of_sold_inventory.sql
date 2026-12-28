-- Apply after 93. Preserve legacy sale history and block a second invoice
-- payment even when an older manual sale kept its original positive quantity.
DO $migration$
DECLARE
  target regprocedure := 'public.mark_invoice_as_paid(uuid,uuid)'::regprocedure;
  definition text := pg_get_functiondef(target);
  original constant text := $match$SELECT items.name, items.quantity, items.quantity_reserved
    INTO v_item_name, v_total_quantity, v_reserved_legacy$match$;
  guarded constant text := $guard$SELECT items.name,
           CASE WHEN items.status = 'terjual' THEN 0 ELSE items.quantity END,
           items.quantity_reserved
    INTO v_item_name, v_total_quantity, v_reserved_legacy$guard$;
BEGIN
  -- Change only the stock read performed under FOR UPDATE. Refuse schema drift.
  definition := replace(definition, E'\r\n', E'\n');
  IF strpos(definition, 'reservation_debits') = 0
     OR array_length(string_to_array(definition, original), 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Expected the reservation-aware payment function from migration 93';
  END IF;
  EXECUTE replace(definition, original, guarded);
END
$migration$;

-- The two draft overloads and catalog also read the original quantity directly.
DO $migration$
DECLARE
  patch record;
  definition text;
BEGIN
  FOR patch IN SELECT * FROM (VALUES
    ('public.add_item_to_invoice(uuid,uuid,uuid)'::regprocedure,
     'items.quantity,', 'CASE WHEN items.status = ''terjual'' THEN 0 ELSE items.quantity END,'),
    ('public.add_item_to_invoice(uuid,uuid,integer,numeric,uuid)'::regprocedure,
     'items.quantity,', 'CASE WHEN items.status = ''terjual'' THEN 0 ELSE items.quantity END,'),
    ('public.get_catalog_rule_items(uuid)'::regprocedure,
     'COALESCE(i.quantity, 0) - GREATEST', '(CASE WHEN i.status = ''terjual'' THEN 0 ELSE COALESCE(i.quantity, 0) END) - GREATEST')
  ) AS patches(target, original, guarded)
  LOOP
    definition := pg_get_functiondef(patch.target);
    IF array_length(string_to_array(definition, patch.original), 1) IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Unexpected item stock source in %', patch.target;
    END IF;
    EXECUTE replace(definition, patch.original, patch.guarded);
  END LOOP;
END
$migration$;
