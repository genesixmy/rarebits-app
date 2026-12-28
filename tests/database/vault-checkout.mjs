// Used only by reservation-race.mjs against its disposable PostgreSQL cluster.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function checkoutRaces({ sql, overlap, verify, auth, walkIn, secondSale }) {
  sql(readFileSync(new URL('./checkout-lab.sql', import.meta.url), 'utf8'));
  const shop = sql('SELECT public_id FROM rarebits_internal.vault_stores');
  const offer = JSON.parse(sql(`SELECT public.vault_read_v1('${shop}',NULL,NULL,NULL,20)#>'{items,0}'`));
  assert.equal(offer.available, 1);
  const cart = [{ variant_id: offer.variant_id, price_sen: offer.price_sen, qty: 1 }];
  const order = n => `'${shop}','60000000-0000-4000-8000-00000000000${n}'`;
  const reserve = (n, lines = cart) => `checkout_lab.reserve(${order(n)},'${JSON.stringify(lines)}')`;
  const hold = n => `DO $$ BEGIN IF ${reserve(n)}<>'held' THEN RAISE EXCEPTION 'not held'; END IF; END $$;`;
  const release = (n, cancel = false) => `checkout_lab.release(${order(n)},${cancel})`;
  const counts = () => sql(`SELECT (SELECT count(*) FROM checkout_lab.requests),
    (SELECT count(*) FROM public.inventory_reservations),
    (SELECT count(*) FROM public.invoices WHERE status='draft')`);

  // Use the same cart from the initial read throughout, including after sale.
  assert.throws(() => sql('SELECT ' + reserve(1, [...cart, ...cart])), /invalid variants/);
  assert.throws(() => sql('SELECT ' + reserve(1, [{ ...cart[0], qty: 0 }])), /invalid quantity/);
  assert.throws(() => sql(`BEGIN; UPDATE rarebits_internal.vault_listings SET price_sen=3200; ${hold(1)}`), /offer changed/);
  assert.throws(() => sql(`BEGIN; UPDATE rarebits_internal.vault_stores SET state='paused'; ${hold(1)}`), /store unavailable/);
  assert.equal(counts(), '0|0|2');
  verify('Available',1,1,0,100,0);
  console.log('PASS invalid carts, stale price and paused shop leave no holds');

  // A second real listing has a lower item UUID. Its hold must roll back
  // when the final line asks for two units and only one remains.
  sql(`BEGIN;
    ${auth}
    INSERT INTO public.items(id,user_id,name,sku,quantity,status,selling_price,cost_price)
      VALUES ('20000000-0000-4000-8000-000000000009',auth.uid(),'Extra','EXTRA',1,'tersedia',25,10);
    WITH inventory AS (SELECT public.vault_inventory_v1(auth.uid(),'EXTRA') AS data)
    SELECT public.vault_manage_v1(auth.uid(),'publish',(data->>'version')::timestamptz,
      jsonb_build_array(jsonb_build_object('item_id',data#>>'{items,0,item_id}',
        'approval',data#>>'{items,0,approval}', 'price_sen',3100))) FROM inventory;
    RESET ROLE;
    DO $$ DECLARE lines jsonb; BEGIN
      SELECT jsonb_agg(jsonb_build_object('variant_id',id,'price_sen',price_sen,
        'qty',CASE WHEN id='${offer.variant_id}' THEN 2 ELSE 1 END) ORDER BY item_id DESC)
        INTO lines FROM rarebits_internal.vault_listings;
      IF jsonb_array_length(lines)<>2 THEN RAISE EXCEPTION 'missing fixture'; END IF;
      BEGIN
        PERFORM checkout_lab.reserve(${order(1)},lines);
        RAISE EXCEPTION 'oversold cart';
      EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'stock unavailable' THEN RAISE; END IF; END;
      IF EXISTS (SELECT FROM public.inventory_reservations) OR EXISTS (SELECT FROM checkout_lab.requests)
        OR EXISTS (SELECT FROM public.items WHERE quantity_reserved<>0)
        THEN RAISE EXCEPTION 'partial cart'; END IF;
    END $$;
    ROLLBACK;`);
  console.log('PASS failed second line rolls back the entire cart');

  await overlap(hold(1), [[hold(2), /stock unavailable/], [auth + walkIn, /Insufficient stock/]]);
  verify('Reserved',0,1,1,100,0);
  assert.equal(counts(), '1|1|2');
  assert.equal(sql('SELECT ' + reserve(1)), 'held');
  assert.throws(() => sql('SELECT ' + reserve(1, [{ ...cart[0], qty: 2 }])), /request conflict/);
  assert.equal(sql('SELECT ' + release(1)), 'held');
  assert.equal(counts(), '1|1|2');
  console.log('PASS checkout wins against another buyer and a walk-in, retry is idempotent');

  // Backdate the deadline in this cluster only. No sleeps or wall clock change.
  sql("UPDATE checkout_lab.requests SET expires_at=clock_timestamp()-interval '1 second'");
  assert.throws(() => sql('SELECT ' + reserve(1)), /expired hold/);
  assert.equal(sql('SELECT ' + release(1)), 'expired');
  assert.equal(sql('SELECT ' + release(1)), 'expired');
  assert.equal(sql('SELECT ' + reserve(1)), 'expired');
  verify('Available',1,1,0,100,0);
  await overlap(hold(3), [[hold(3)]]);
  assert.equal(counts(), '2|1|2');
  assert.equal(sql('SELECT ' + release(1, true)), 'expired');
  verify('Reserved',0,1,1,100,0);
  assert.equal(sql('SELECT ' + release(3, true)), 'cancelled');
  assert.equal(sql('SELECT ' + reserve(3)), 'cancelled');
  verify('Available',1,1,0,100,0);
  console.log('PASS expiry, concurrent duplicate, stale release and cancellation');

  await overlap(auth + walkIn, [
    [hold(4), /stock unavailable/], [hold(5), /stock unavailable/],
    [auth + secondSale, /Insufficient stock/],
  ]);
  assert.equal(counts(), '2|0|1');
  verify('Sold',0,0,0,125,1);
  assert.throws(() => sql(hold(4)), /stock unavailable/);
  assert.equal(counts(), '2|0|1');
  console.log('PASS walk-in wins against two stale carts and another sale, one credit');
}
