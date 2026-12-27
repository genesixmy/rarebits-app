-- Scope CURRENT_DATE to Malaysia only while these invoice and wallet operations run.
-- Keep existing records, function bodies, grants and absolute timestamps intact.
ALTER FUNCTION public.generate_invoice_number(uuid) SET timezone TO 'Asia/Kuala_Lumpur';
ALTER FUNCTION public.create_or_update_invoice_for_sold_item(uuid, uuid) SET timezone TO 'Asia/Kuala_Lumpur';
ALTER FUNCTION public.adjust_wallet_balance_manually(uuid, uuid, numeric) SET timezone TO 'Asia/Kuala_Lumpur';
ALTER FUNCTION public.mark_invoice_as_paid(uuid, uuid) SET timezone TO 'Asia/Kuala_Lumpur';
ALTER FUNCTION public.reverse_invoice_payment(uuid, uuid) SET timezone TO 'Asia/Kuala_Lumpur';
ALTER FUNCTION public.create_invoice_refund(uuid, uuid, text, numeric, text, text, jsonb)
  SET timezone TO 'Asia/Kuala_Lumpur';

ALTER TABLE public.invoices ALTER COLUMN invoice_date
  SET DEFAULT ((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date);
