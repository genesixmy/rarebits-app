import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, after, before } from 'node:test';
import { db, initializeDatabase, other } from './fixture.mjs';
import { vaultOrderSchema, publish } from './vault-fixture.mjs';
import { shippingQuote } from '../../src/lib/shippingPolicy.js';

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultOrderSchema);
  for (const name of ['20261229000106_shipping_policy','20261230000109_vault_checkout_quotes','20261230000114_vault_checkout_order']) {
    await db.exec(readFileSync(new URL('../../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8'));
  }
});
after(() => db.close());
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0].v;

test('only live holds receive seller-specific quotes, with no order or buyer writes', async () => {
  const id = '60000000-0000-4000-8000-000000000101';
  const quote = (shop, action = 'status', cart = null) =>
    one('SELECT vault_checkout_quote_v1($1,$2,$3,$4) v', [action, shop, id, cart]);
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE ' + role);
    await assert.rejects(quote(other), /permission denied/);
  }
  await db.exec(`
    INSERT INTO items(user_id,name,quantity,status,sku,selling_price)
    VALUES (auth.uid(),'Robot',5,'tersedia','RB-Q',31);
    ${publish}
    RESET ROLE;
  `);
  const shop = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  const variant = await one('SELECT id v FROM rarebits_internal.vault_listings');
  const cart = [{ variant_id: variant, qty: 2, price_sen: 3100 }];
  const policy = {"version":1,"pickup":true,"freeEnabled":true,"aboveSen":15000,"zones":{"peninsula":{"enabled":true,"free":true,"rateSen":800},"sabah":{"enabled":true,"free":false,"rateSen":1500},"sarawak":{"enabled":true,"free":false,"rateSen":1500},"labuan":{"enabled":true,"free":false,"rateSen":1500}}};
  await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[other,policy]);
  await db.exec('SET ROLE service_role');
  await assert.rejects(quote(shop,'report_late_payment'), /invalid checkout/);
  const first = await quote(shop,'reserve',cart);
  const lifetime = Date.parse(first.expires_at) - Date.parse(first.server_now);
  assert(lifetime > 0 && lifetime <= 600000);
  assert.deepEqual(first.quote,{ subtotal: 6200, options: {} });
  await assert.rejects(quote(shop,'status',cart), /invalid checkout/);
  await assert.rejects(quote(other), /no rows/);
  await db.exec('RESET ROLE; INSERT INTO invoice_settings(user_id) VALUES(auth.uid())');
  policy.zones.sarawak.enabled = false;
  policy.zones.labuan.rateSen = 0;
  for (const aboveSen of [6201,6200,6199]) {
    policy.aboveSen = aboveSen;
    await db.exec('RESET ROLE');
    await db.query('UPDATE invoice_settings SET shipping_policy=$1 WHERE user_id=auth.uid()', [policy]);
    await db.exec('SET ROLE service_role');
    const { quote: result, expires_at } = await quote(shop);
    assert.equal(expires_at, first.expires_at);
    assert.equal(result.subtotal, 6200);
    for (const key of ['pickup', ...Object.keys(policy.zones)]) {
      const expected = shippingQuote(policy, key, 6200);
      assert.deepEqual(result.options[key], expected ? {
        fee: expected.feeSen, total: 6200 + expected.feeSen, promotion: expected.reason === 'promotion',
      } : undefined);
    }
  }
  await db.exec("RESET ROLE; UPDATE rarebits_internal.vault_stores SET state='paused'; SET ROLE service_role");
  assert.deepEqual((await quote(shop)).quote.options, {});
  assert.equal((await quote(shop,'cancel')).state, 'cancelled');
  assert.equal((await quote(shop)).quote, undefined);
  await db.exec('RESET ROLE');
  for (const table of ['rarebits_internal.vault_orders','public.inventory_reservations','public.invoices']) {
    assert.equal(await one('SELECT count(*)::int v FROM ' + table),0);
  }
});

test('checkout confirmation pins one buyer, never adopts guests and respects current shipping and expiry', async () => {
  const issuer = 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const a = '40000000-0000-4000-8000-000000000001';
  const b = '40000000-0000-4000-8000-000000000002';
  const id = n => '70000000-0000-4000-8000-00000000000' + n;
  await db.exec("RESET ROLE; UPDATE rarebits_internal.vault_stores SET state='active'");
  const shop = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  const variant = await one('SELECT id v FROM rarebits_internal.vault_listings');
  const cart = [{variant_id:variant,qty:1,price_sen:3100}];
  const reserve = n => one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",[shop,id(n),cart]);
  const submit = (n,who,action='confirm',zone=null,total=null) =>
    one('SELECT vault_checkout_order_v1($1,$2,$3,$4,$5,$6) v',[shop,id(n),action,who,zone,total]);
  const history = async who => (await one('SELECT vault_buyer_orders_v1($1,$2,$3) v',[shop,issuer,who])).orders;
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE '+role);
    await assert.rejects(submit(1,a,'confirm','pickup',3100),/permission denied/);
  }
  await db.exec('SET ROLE service_role');
  for (const subject of [a,b]) {
    await one("SELECT vault_buyer_v1($1,$2,$3,'Test',$4) v",[shop,issuer,subject,subject+'@example.invalid']);
  }
  await reserve(1);
  await assert.rejects(submit(1,other,'confirm','pickup',3100),/buyer unavailable/);
  await assert.rejects(submit(1,a,'confirm','foreign',3100),/invalid submission/);
  assert.equal((await submit(1,a,'confirm','sarawak',4600)).requote,true);
  assert.equal((await submit(1,a,'confirm','peninsula',3100)).requote,true);
  assert.deepEqual(await history(a),[]);
  const first = await submit(1,a,'confirm','peninsula',3900);
  assert.deepEqual(first.order,{linked:true,method:'delivery',shipping_sen:800,total_sen:3900});
  assert.deepEqual((await submit(1,a,'confirm','peninsula',3900)).order,first.order);
  assert.deepEqual((await submit(1,a,'status')).order,first.order);
  await assert.rejects(submit(1,b,'confirm','peninsula',3900),/different buyer/);
  await assert.rejects(submit(1,null,'cancel'),/different buyer/);
  await assert.rejects(submit(1,a,'confirm','pickup',3100),/order conflict/);
  assert.equal((await history(a)).length,1);
  assert.equal((await history(a))[0].state,'held');
  assert.deepEqual(await history(b),[]);
  assert.equal((await submit(1,a,'cancel')).state,'cancelled');
  assert.equal((await history(a))[0].state,'cancelled');
  await reserve(2);
  assert.equal((await submit(2,null,'confirm','pickup',3100)).order.linked,false);
  await assert.rejects(submit(2,b,'confirm','pickup',3100),/different buyer/);
  assert.deepEqual(await history(b),[]);
  await submit(2,null,'cancel');
  await reserve(3);
  await db.query("RESET ROLE");
  await db.query("UPDATE rarebits_internal.vault_checkouts SET expires_at=now()-interval '1 second' WHERE request_id=$1",[id(3)]);
  await db.exec('SET ROLE service_role');
  assert.equal((await submit(3,a,'confirm','pickup',3100)).state,'expired');
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(*)::int v FROM rarebits_internal.vault_orders'),2);
  assert.equal(await one('SELECT count(*)::int v FROM public.clients'),2);
  for (const table of ['public.inventory_reservations','public.invoices','public.transactions']) {
    assert.equal(await one('SELECT count(*)::int v FROM '+table),0);
  }
});
