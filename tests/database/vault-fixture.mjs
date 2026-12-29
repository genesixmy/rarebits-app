// Local fixture only. Both PGlite and the disposable PostgreSQL race runner
// use the same reader, seller RPCs and simulated Storage schema.
import { readFileSync } from 'node:fs';

const sql = path => readFileSync(new URL(path, import.meta.url), 'utf8');
export const vaultSchema = [
  '../../supabase/migrations/20261229000099_vault_catalog.sql',
  '../../supabase/migrations/20261229000100_vault_read_api.sql',
  '../../supabase/migrations/20261229000101_vault_management.sql',
  './vault-storage-fixture.sql',
  '../../supabase/migrations/20261229000102_vault_gallery.sql',
  '../../supabase/migrations/20261229000103_vault_checkout_holds.sql',
].map(sql).join('\n');

export const vaultOrderSchema = [
  vaultSchema,
  sql('../../supabase/migrations/20261229000104_vault_orders.sql'),
  sql('../../supabase/migrations/20261229000105_vault_buyers.sql'),
].join('\n');

// Call as the seller on an empty fixture with one inventory item.
export const publish = `
  SELECT public.vault_manage_v1(auth.uid(),'create');
  WITH inventory AS (SELECT public.vault_inventory_v1(auth.uid()) AS data)
  SELECT public.vault_manage_v1(auth.uid(),'publish',(data->>'version')::timestamptz,
    jsonb_build_array(jsonb_build_object(
      'item_id',data#>>'{items,0,item_id}', 'approval',data#>>'{items,0,approval}',
      'base_price',data#>'{items,0,base_price}', 'price_sen',3100
    ))) FROM inventory;
  SELECT public.vault_manage_v1(auth.uid(),'activate',
    (public.vault_inventory_v1(auth.uid())->>'version')::timestamptz);
`;

// Run as the lab owner to inspect the same result used by the Edge worker.
export const stockSnapshot = `
  SELECT public.vault_read_v1(s.public_id,NULL,l.id,NULL,1)#>'{items,0}' AS stock,
    public.vault_read_v1(s.public_id,NULL,NULL,NULL,20)#>'{items,0}' AS catalog,
    public.vault_inventory_v1(s.user_id)#>'{items,0}' AS seller,
    i.quantity,i.quantity_reserved,
    (SELECT balance::int FROM public.wallets WHERE user_id=s.user_id AND account_type='Business') AS balance,
    (SELECT count(*)::int FROM public.transactions WHERE type='sale' AND user_id=s.user_id) AS credits
  FROM rarebits_internal.vault_stores s JOIN rarebits_internal.vault_listings l ON l.store_id=s.id
  JOIN public.items i ON i.id=l.item_id
`;

export function checkSnapshot(assert, result, status, free, quantity, held, balance, credits) {
  const { stock, catalog, seller } = result;
  for (const view of [stock, catalog, seller]) {
    assert.deepEqual([view?.availability, view?.available], [status, free]);
  }
  assert.equal(stock.price_sen, 3100);
  assert.equal(stock.variant_id, catalog.variant_id);
  assert.deepEqual([result.quantity, result.quantity_reserved, result.balance, result.credits],
    [quantity, held, balance, credits]);
}
