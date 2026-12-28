-- Read-only inventory readiness counts. Run as the database owner on an approved target.
-- No item identifiers, customer details or SKU values are returned.
WITH holds AS (
  SELECT item_id, sum(quantity_reserved) AS units,
         bool_or(quantity_reserved IS NULL OR quantity_reserved <= 0) AS invalid
  FROM public.inventory_reservations GROUP BY item_id
), inventory AS (
  SELECT i.user_id, i.sku, nullif(upper(regexp_replace(i.sku, '^[[:space:]]+|[[:space:]]+$', '', 'g')), '') AS code,
         i.status, i.quantity, coalesce(i.quantity_reserved, 0) AS counter,
         coalesce(h.units, 0) AS held, coalesce(h.invalid, false) AS invalid_hold
  FROM public.items i LEFT JOIN holds h ON h.item_id = i.id
), checked AS (
  SELECT *, count(*) OVER (PARTITION BY user_id, code) AS copies,
         coalesce(status IN ('tersedia','reserved') AND quantity > greatest(held,counter)
           AND held = counter AND held >= 0 AND NOT invalid_hold
           AND (status = 'reserved') = (held > 0), false) AS free
  FROM inventory
)
SELECT count(*) AS items,
       count(*) FILTER (WHERE code IS NULL) AS missing_sku,
       count(*) FILTER (WHERE code IS NOT NULL AND sku <> code) AS noncanonical,
       count(*) FILTER (WHERE code IS NOT NULL AND copies > 1) AS duplicate_rows,
       (SELECT count(*) FROM (SELECT user_id, code FROM checked WHERE code IS NOT NULL AND copies > 1 GROUP BY user_id, code) d) AS duplicate_groups,
       count(*) FILTER (WHERE quantity IS NULL OR quantity < 0 OR counter < 0 OR invalid_hold) AS invalid_quantity,
       count(*) FILTER (WHERE counter <> held) AS counter_mismatch,
       count(*) FILTER (WHERE greatest(held,counter) > quantity) AS overbooked,
       count(*) FILTER (WHERE status = 'terjual' AND quantity > 0) AS sold_positive,
       count(*) FILTER (WHERE status IS NULL OR status NOT IN ('tersedia','reserved','terjual')
         OR (status = 'reserved') <> (greatest(held,counter) > 0)) AS status_mismatch,
       coalesce(sum(quantity - held) FILTER (WHERE free), 0) AS free_units,
       count(*) FILTER (WHERE free) AS free_rows,
       count(*) FILTER (WHERE free AND code IS NULL) AS free_missing_sku,
       count(*) FILTER (WHERE free AND code IS NOT NULL AND copies = 1) AS free_unique_sku,
       (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename='items'
          AND indexdef ILIKE 'CREATE UNIQUE INDEX%' AND indexdef ~* '\msku\M') AS unique_sku_indexes,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='items'
          AND column_name IN ('variant_id','parent_product_id','product_id','external_variant_id','vault_variant_id')) AS known_variant_columns
FROM checked;
