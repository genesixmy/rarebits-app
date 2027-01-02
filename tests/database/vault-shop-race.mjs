// Only run through reservation-race.mjs --shops or --recovery on its disposable local cluster.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { owner, other } from './fixture.mjs';
import { beforeReview, sellerReview, afterReview, domainSchema } from './seller-fixture.mjs';
import { publish } from './vault-fixture.mjs';

const buyer = '30000000-0000-4000-8000-000000000099';
const issuer = 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
const request = '60000000-0000-4000-8000-000000000001';
const competitor = '60000000-0000-4000-8000-000000000002';
const service = "SET ROLE service_role; SET request.jwt.claims='{\"role\":\"service_role\"}'; ";
const person = { name:'Test', method:'pickup', email:'same@example.invalid', phone:'0123456789' };
const shipping = { version:1, pickup:true, freeEnabled:false, aboveSen:15000,
  zones:Object.fromEntries(['peninsula','sabah','sarawak','labuan'].map(z=>[z,{enabled:true,free:false,rateSen:800}])) };

function seller(user) {
  const claims = { sub:user, role:'authenticated', session_id:user, email:user.slice(-3)+'@example.invalid',
    amr:[{method:'password'}] };
  return `SET ROLE authenticated; SET request.jwt.claim.sub='${user}'; SET request.jwt.claims='${JSON.stringify(claims)}';`;
}

function setup(sql) {
  const users = [owner, other, '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004'];
  const shops = users.map((user,i)=>({user, slug:'shop-'+i, host:'shop-'+i+'.shop.test', i,
    units:i+1, price:3100*(i+1), initial:10000*(i+1)}));
  sql(`BEGIN;
    INSERT INTO auth.users(id) VALUES ('${users[2]}'), ('${users[3]}');
    INSERT INTO profiles(id,username) VALUES ('${users[2]}','SmokeThree'), ('${users[3]}','SmokeFour');
    ${beforeReview}
    SET LOCAL rarebits.reviewed_sellers='{${users.join(',')}}';
    ${sellerReview}
    ${afterReview}
    ${domainSchema}
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
    INSERT INTO auth.sessions(id,user_id) SELECT id,id FROM auth.users;
    INSERT INTO rarebits_internal.vault_address_settings(suffix) VALUES('shop.test');
    ${shops.map(s=>`
      INSERT INTO wallets(user_id,name,balance,account_type) VALUES ('${s.user}','Demo',${s.initial/100},'Business');
      INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ('${s.user}','${JSON.stringify(shipping)}');
      ${seller(s.user)}
      INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
        VALUES(auth.uid(),'Demo','tersedia',${s.units},5,31,'RB-101');
      ${publish}
      SELECT vault_addresses_v1('reserve',0,'${s.slug}');
      RESET ROLE;`).join('\n')}
    SELECT rarebits_internal.apply_vault_domain_check(id,hostname,1,clock_timestamp(),NULL,true,clock_timestamp()+interval '7 days')
      FROM rarebits_internal.vault_domains WHERE kind='platform';
    COMMIT;`);
  const rows = sql(`SELECT s.public_id,l.id FROM rarebits_internal.vault_stores s
    JOIN rarebits_internal.vault_listings l ON s.id=l.store_id ORDER BY s.user_id`).split(/\r?\n/);
  assert.equal(rows.length,shops.length);
  for(const s of shops) {
    [s.shop,s.variant]=rows[s.i].split('|');
    s.cart=JSON.stringify([{variant_id:s.variant,qty:s.units,price_sen:3100}]);
  }
  const ready = sql(service+shops.map(s=>`
    SELECT vault_buyer_v2('${s.shop}','${issuer}','${buyer}','Demo','${person.email}',NULL,NULL,'${s.host}',2)->>'state',
      vault_test_payment_v1('${s.shop}',NULL,NULL,'ready')->>'enabled';`).join('\n'));
  assert.deepEqual(ready.split(/\r?\n/),shops.map(()=>'linked|false'));
  return shops;
}

const perform = call => 'DO $$ BEGIN PERFORM '+call+'; END $$;';
const reserve = (s,id=request,revision=2) => service+perform(
  `vault_checkout_quote_v1('reserve','${s.shop}','${id}','${s.cart}','${s.host}',${revision})`);
const confirm = s => service+perform(
  `vault_checkout_order_v2('${s.shop}','${request}','confirm','${buyer}','pickup',${s.price},'${JSON.stringify(person)}','${s.host}',2)`);
const cancel = s => service+perform(
  `vault_checkout_order_v2('${s.shop}','${request}','cancel','${buyer}',NULL,NULL,NULL,'${s.host}',2)`);

// Synthetic events are injected by the fixture owner only. No demo scope,
// service-role payment access, provider calls or network credentials.
function bind(sql, shops) {
  const ids=sql(`SELECT o.id FROM rarebits_internal.vault_orders o JOIN rarebits_internal.vault_stores s
    ON s.public_id=o.shop ORDER BY s.user_id`).split(/\r?\n/);
  assert.equal(ids.length,shops.length);
  for(const s of shops) {
    s.order=ids[s.i];
    s.paid={kind:'paid',session_id:'cs_test_Shop'+s.i,order_id:s.order,payment_id:'pi_Shop'+s.i,
      currency:'MYR',amount_sen:s.price};
  }
  sql(shops.slice(0,3).map(s=>`
    UPDATE rarebits_internal.vault_orders
      SET test_session_deadline=floor(extract(epoch FROM clock_timestamp()))::bigint+1800
      WHERE id='${s.order}';
    SELECT vault_order_v1('${s.shop}','${request}','bind',jsonb_build_object(
      'session_id','${s.paid.session_id}','order_id','${s.order}','amount_sen',${s.price},'currency','MYR',
      'expires_at',test_session_deadline)) FROM rarebits_internal.vault_orders WHERE id='${s.order}';`).join('\n'));
}
const emit=(s,id,data)=>`SET request.jwt.claims='{"role":"service_role"}'; `+perform(
  `rarebits_internal.vault_stripe_event_v1('${s.shop}','evt_${id}','${JSON.stringify(data)}')`);

export async function shopRaces({sql,overlap,recover}) {
  const shops=setup(sql);
  const [a,b,c,d]=shops;
  console.log('PASS four active shops, one buyer, one SKU, demo payments disabled');
  await overlap(shops.map(s=>reserve(s)),shops.flatMap(s=>[
    [reserve(s,competitor),/stock unavailable/], [reserve(s)],
  ]));
  assert.equal(sql(`SELECT count(*),sum(quantity_reserved) FROM inventory_reservations`),'4|10');
  assert.equal(sql('SELECT count(*) FROM rarebits_internal.vault_checkouts'),'4');
  console.log('PASS four simultaneous reservations, retries and competing requests for the last stock');
  await overlap(shops.map(confirm),shops.map(s=>[confirm(s)]));
  bind(sql,shops);
  const sales=shops.slice(0,3);
  await overlap([...sales.map(s=>emit(s,'Pay'+s.i,s.paid)),cancel(d)],[
    ...sales.map(s=>[emit(s,'Retry'+s.i,s.paid)]),[cancel(d)],
  ]);
  console.log('PASS three sales and one cancellation with simultaneous retries');
  const partial={kind:'refund',payment_id:b.paid.payment_id,refund_id:'re_Partial',amount_sen:500,currency:'MYR'};
  const full={...partial,payment_id:c.paid.payment_id,refund_id:'re_Full',amount_sen:c.price};
  await overlap([emit(b,'Partial',partial),emit(c,'Full',full)],[
    [emit(b,'Partial',partial)],[emit(c,'FullAgain',full)],
  ]);
  assert.throws(()=>sql(emit(a,'Wrong',partial)),/no rows/);
  console.log('PASS simultaneous partial and full refunds, duplicate deliveries and wrong-shop rejection');
  reconcile(sql,shops);
  if (recover) {
    const restored = recover();
    reconcile(restored,shops);
    // Delayed retries after recovery must not double-post a sale or a refund.
    restored(emit(a,'Pay0',a.paid));
    restored(emit(b,'AfterRecovery',partial));
    assert.throws(()=>restored(emit(a,'ForeignAfterRecovery',partial)),/no rows/);
    reconcile(restored,shops);
    const query = readFileSync(new URL('../../tools/vault-reconciliation.sql',import.meta.url),'utf8')
      .trim().replace(/;$/, '');
    const report = setup => JSON.parse(restored(`BEGIN;
      ${setup}
      SELECT row_to_json(result) FROM (
        ${query}
      ) result;
      ROLLBACK;`));
    const expected = {stock_mismatch:0, hold_mismatch:0, conversion_mismatch:0,
      review_orders:0, review_checkouts:0, posted_orders:3, owner_mismatch:0,
      sale_mismatch:0, refund_mismatch:0, invoice_mismatch:0};
    assert.deepEqual(report(''), expected);
    // Simulate a one-sen discrepancy in the restored fixture, then roll it back.
    const mismatch = report("UPDATE rarebits_internal.vault_orders SET refunded_sen=501 WHERE refunded_sen=500;");
    assert.deepEqual(mismatch,{...expected,refund_mismatch:1,invoice_mismatch:1});
    assert.deepEqual(report(''), expected);
    console.log('PASS isolated one-sen mismatch detected and rolled back');
    console.log('PASS restored seller isolation, buyer history, sale and refund replay');
  }
  // Each seller starts their own sequence at 001, even on the same day.
  assert.equal(sql("SELECT count(*) FROM invoices WHERE right(invoice_number,3)='001'"),'3');
  const issue = s => seller(s.user)+`INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required)
    VALUES(auth.uid(),generate_invoice_number(auth.uid()),'draft','walk_in',false);`;
  await overlap([issue(a),issue(b)],[[issue(a)],[issue(b)]]);
  for(const s of [a,b]){
    assert.equal(sql(seller(s.user)+`SELECT string_agg(right(invoice_number,3),',' ORDER BY invoice_number)
      FROM invoices`),'001,002,003');
  }
  console.log('PASS simultaneous per-seller invoice sequences, same-seller writers serialized');
  // Hold a direct manual draft open. An atomic generator must see it after commit.
  const manual = s => seller(s.user)+`INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required)
    VALUES(auth.uid(),'RB-INV-'||to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur','YYYYMMDD')||'-004',
      'draft','walk_in',false);`;
  await overlap([manual(a),manual(b)],[[issue(a)],[issue(b)]]);
  assert.equal(sql("SELECT count(*) FROM invoices WHERE right(invoice_number,3)='005'"),'2');
  console.log('PASS pending manual drafts counted before the next invoice for the same seller');
}

// Read from each authenticated seller session so a missing RLS boundary fails too.
function reconcile(sql,shops) {
  const states=['paid','partially_refunded','refunded','cancelled'];
  const refunds=[0,500,9300,0];
  const rows=sql(shops.map((s,i)=>`
    ${seller(s.user)}
    SELECT json_build_object(
      'item',(SELECT json_build_array(quantity,quantity_reserved) FROM items),
      'wallet',(SELECT (balance*100)::int FROM wallets WHERE account_type='Business'),
      'invoices',(SELECT count(*) FROM invoices),
      'net',(SELECT coalesce(sum(final_total)*100,0)::int FROM invoices),
      'sales',(SELECT coalesce(sum(amount)*100,0)::int FROM transactions WHERE type='sale'),
      'refunds',(SELECT coalesce(sum(amount)*100,0)::int FROM transactions WHERE type='refund'),
      'entries',(SELECT count(*) FROM transactions),
      'orders',(SELECT json_agg(json_build_array(o->>'order_id',o->>'state'))
        FROM jsonb_array_elements(vault_seller_orders_v2()->'orders') o),
      'foreign_order',vault_seller_orders_v2('${shops[(i+1)%shops.length].order}'));
    RESET ROLE;
    ${service}
    SELECT vault_buyer_orders_v2('${s.shop}','${issuer}','${buyer}','${s.host}',2)->'orders';
    RESET ROLE;`).join('\n')).split(/\r?\n/).map(line=>JSON.parse(line));
  assert.equal(rows.length,2*shops.length);
  for(const s of shops) {
    const {i,order,initial,price,units}=s;
    const sales=i===3?0:price;
    const net=sales-refunds[i];
    assert.deepEqual(rows[2*i],{
      item:[i===3?units:0,0], wallet:initial+net,invoices:Number(sales>0),net,sales,refunds:refunds[i],
      entries:Number(sales>0)+Number(refunds[i]>0),orders:[[order,states[i]]],foreign_order:null,
    });
    assert.deepEqual(rows[2*i+1].map(o=>[o.order_id,o.state,o.total_sen,o.refunded_sen]),
      [[order,states[i],price,refunds[i]]]);
    console.log('PASS shop',i+1,states[i],'net sen',net,'wallet sen',initial+net);
  }
  assert.equal(sql(`SELECT (SELECT count(*) FROM rarebits_internal.vault_checkout_holds),
    (SELECT count(*) FROM inventory_reservations),(SELECT count(*) FROM invoice_refunds),
    (SELECT count(*) FROM invoices),(SELECT count(*) FROM transactions)`),'0|0|2|3|5');
}
