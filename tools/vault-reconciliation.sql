-- Read-only aggregate for a trusted operator, after migration 120.
-- Refund postings link through invoice_refunds.wallet_transaction_id.
-- Review counters require investigation, not an automatic data correction.
WITH refunds AS (
  SELECT r.invoice_id, sum(r.amount)*100 AS refund_sen,
    bool_or(r.user_id IS DISTINCT FROM t.user_id OR w.user_id IS DISTINCT FROM r.user_id
      OR i.user_id IS DISTINCT FROM r.user_id) AS foreign_post,
    bool_or(t.id IS NULL OR t.type IS DISTINCT FROM 'refund' OR t.amount IS DISTINCT FROM r.amount)
      OR count(*) <> count(DISTINCT r.wallet_transaction_id) AS bad_link
  FROM public.invoice_refunds r
  JOIN public.invoices i ON i.id=r.invoice_id
  LEFT JOIN public.transactions t ON t.id=r.wallet_transaction_id
  LEFT JOIN public.wallets w ON w.id=t.wallet_id
  GROUP BY r.invoice_id
), posted AS (
  SELECT o.id, o.total_sen, o.refunded_sen, s.user_id, i.final_total, i.user_id AS invoice_owner,
    count(t.id) AS sales, coalesce(sum(t.amount),0)*100 AS sale_sen,
    coalesce(r.refund_sen,0) AS refund_sen, r.bad_link,
    coalesce(r.foreign_post,false) OR
      bool_or(t.user_id IS DISTINCT FROM s.user_id OR w.user_id IS DISTINCT FROM s.user_id) AS foreign_post
  FROM rarebits_internal.vault_orders o
  JOIN rarebits_internal.vault_stores s ON s.public_id=o.shop
  LEFT JOIN public.invoices i ON i.id=o.invoice_id
  LEFT JOIN public.transactions t ON t.invoice_id=i.id AND t.type='sale'
  LEFT JOIN public.wallets w ON w.id=t.wallet_id
  LEFT JOIN refunds r ON r.invoice_id=i.id
  WHERE o.invoice_id IS NOT NULL
  GROUP BY o.id,s.user_id,i.id,r.foreign_post,r.refund_sen,r.bad_link
)
SELECT
 (SELECT count(*) FROM public.items i WHERE coalesce(i.quantity_reserved,0) <>
   (SELECT coalesce(sum(r.quantity_reserved),0) FROM public.inventory_reservations r WHERE r.item_id=i.id)
   OR i.quantity_reserved>i.quantity) AS stock_mismatch,
 (SELECT count(*) FROM rarebits_internal.vault_checkouts c WHERE (c.state='held') IS DISTINCT FROM
   EXISTS(SELECT 1 FROM rarebits_internal.vault_checkout_holds h WHERE (h.shop,h.request_id)=(c.shop,c.request_id))) AS hold_mismatch,
 (SELECT count(*) FROM rarebits_internal.vault_checkouts c LEFT JOIN rarebits_internal.vault_orders o USING(shop,request_id)
   WHERE (c.state='converted') IS DISTINCT FROM (o.invoice_id IS NOT NULL)) AS conversion_mismatch,
 (SELECT count(*) FROM rarebits_internal.vault_orders WHERE review_required) AS review_orders,
 (SELECT count(*) FROM rarebits_internal.vault_checkouts WHERE review_required) AS review_checkouts,
 count(*) AS posted_orders,
 count(*) FILTER(WHERE user_id IS DISTINCT FROM invoice_owner OR foreign_post) AS owner_mismatch,
 count(*) FILTER(WHERE sales<>1 OR sale_sen<>total_sen) AS sale_mismatch,
 count(*) FILTER(WHERE bad_link OR refund_sen<>refunded_sen) AS refund_mismatch,
 count(*) FILTER(WHERE final_total*100 IS DISTINCT FROM total_sen-refunded_sen) AS invoice_mismatch
FROM posted;
