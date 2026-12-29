import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { db, initializeDatabase } from './fixture.mjs';
import { vaultOrderSchema, publish, stockSnapshot, checkSnapshot } from './vault-fixture.mjs';

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultOrderSchema);
  // Model a PostgREST service call with no seller JWT.
  await db.exec(`CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
    $$ SELECT current_setting('role') $$;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
});
after(() => db.close());

const request='60000000-0000-4000-8000-000000000001';
const session='cs_test_Vault1';
let shop,order,paid;
const one=async(q,p=[]) => (await db.query(q,p)).rows[0].data;
const act=(action,data={})=>one('SELECT public.vault_order_v1($1,$2,$3,$4) data',[shop,request,action,data]);
const event=(id,payload=paid)=>one('SELECT public.vault_event_v1($1,$2) data',['evt_'+id,payload]);
const refund=(id,amount)=>({kind:'refund',refund_id:'re_'+id,payment_id:'pi_Test1',currency:'MYR',amount_sen:amount});

async function reject(action,reason) {
  await db.exec('SAVEPOINT rejected');
  await assert.rejects(action(),reason);
  await db.exec('ROLLBACK TO rejected');
}

async function snapshot(...expected) {
  await db.exec("RESET ROLE; SET request.jwt.claim.sub='10000000-0000-4000-8000-000000000001'");
  const { rows } = await db.query(stockSnapshot);
  checkSnapshot(assert,rows[0],...expected);
  await db.exec("RESET request.jwt.claim.sub; SET ROLE service_role");
}

function scenario(title,run,shipping=0,beforeBind=null) {
  test(title,async()=>{
    await db.exec('BEGIN');
    try {
      await db.exec(`SET ROLE authenticated;
        INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Test',100);
        INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
          VALUES (auth.uid(),'Robot','tersedia',2,10,25);
        ${publish}
        INSERT INTO inventory_reservations(item_id,quantity_reserved) SELECT id,1 FROM items;
        RESET ROLE; RESET request.jwt.claim.sub;`);
      const {rows:[ids]}=await db.query('SELECT s.public_id,l.id AS variant FROM rarebits_internal.vault_stores s JOIN rarebits_internal.vault_listings l ON l.store_id=s.id');
      shop=ids.public_id;
      await db.exec('SET ROLE service_role');
      await one("SELECT public.vault_checkout_v1('reserve',$1,$2,$3) data",
        [shop,request,[{variant_id:ids.variant,qty:1,price_sen:3100}]]);
      const details={method:shipping?'delivery':'pickup',shipping_sen:shipping};
      order=await act('create',details);
      assert.equal(order.amount_sen,3100+shipping);
      assert.deepEqual(await act('create',details),order);
      paid={kind:'paid',order_id:order.order_id,session_id:session,payment_id:'pi_Test1',currency:'MYR',amount_sen:order.amount_sen};
      if (beforeBind) await beforeBind();
      const bind={order_id:order.order_id,session_id:session,amount_sen:order.amount_sen,currency:'MYR',expires_at:Math.floor(Date.now()/1000)+1800};
      await reject(()=>act('bind',{...bind,session_id:'cs_live_invalid'}),/invalid test session/);
      const bound=await act('bind',bind);
      assert.deepEqual(await act('bind',bind),bound);
      await run();
    } finally { await db.exec('ROLLBACK'); }
  });
}

scenario('Vault price, manual reservation, sale replay and two monetary refunds',async()=>{
  await snapshot('Reserved',0,2,2,100,0);
  await reject(()=>event('early',refund('one',500)),/no rows/);
  const sale=await event('sale');
  assert.equal(sale.state,'paid');
  assert.deepEqual(await event('sale'),sale);
  assert.deepEqual(await event('alias'),sale);
  await snapshot('Reserved',0,1,1,131,1);
  const partial=await event('partial',refund('one',500));
  assert.equal(partial.state,'partially_refunded');
  assert.deepEqual(await event('duplicate',refund('one',500)),partial);
  await reject(()=>event('duplicate',refund('one',505)),/event conflict/);
  await reject(()=>event('over',refund('two',2601)),/reconciliation/);
  await snapshot('Reserved',0,1,1,126,1);
  assert.equal((await event('full',refund('two',2600))).state,'refunded');
  await snapshot('Reserved',0,1,1,100,1);
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(*)::int data FROM invoices'),1);
  assert.equal(await one('SELECT count(*)::int data FROM invoice_refunds'),2);
  assert.equal(await one('SELECT count(*)::int data FROM shipments'),0);
});

scenario('Wrong totals, currency, identity and rebinding do not consume stock',async()=>{
  await reject(()=>event('usd',{...paid,currency:'USD'}),/invalid payment/);
  await reject(()=>event('wrong',{...paid,amount_sen:2500}),/amount mismatch/);
  await reject(()=>event('wrongOrder',{...paid,order_id:request}),/wrong order/);
  await reject(()=>act('cancel'),/expire provider session/);
  await reject(()=>act('bind',{session_id:'cs_test_Other'}),/session conflict/);
  await snapshot('Reserved',0,2,2,100,0);
  for(const role of ['authenticated','anon']) {
    await db.exec('SET ROLE '+role);
    await reject(()=>event('forbidden'),/permission denied/);
    await reject(()=>act('status'),/permission denied/);
  }
  await db.exec('SET ROLE service_role');
  await reject(()=>db.query('SELECT rarebits_internal.vault_core_mark_invoice_as_paid(null,null)'),/permission denied/);
});

scenario('Cancelled session and late payment require review with no sale',async()=>{
  const end={kind:'expired',order_id:order.order_id,session_id:session};
  assert.equal((await event('end',end)).state,'cancelled');
  assert.equal((await event('late')).review_required,true);
  await snapshot('Available',1,2,1,100,0);
});

scenario('Delivery charge is credited once and a different payment is flagged',async()=>{
  assert.equal((await event('sale')).state,'paid');
  assert.equal((await event('other',{...paid,payment_id:'pi_Second'})).review_required,true);
  await snapshot('Reserved',0,1,1,139,1);
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT shipping_state data FROM invoices'),'ready_to_ship');
},800);

scenario('Failed accounting rolls back event and holds, the same event can be retried',async()=>{
  await db.exec("RESET ROLE; UPDATE wallets SET account_type='Personal'; SET ROLE service_role;");
  await reject(()=>event('retry'),/missing business wallet/);
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(*)::int data FROM invoices'),0);
  assert.equal(await one('SELECT count(*)::int data FROM rarebits_internal.vault_events'),0);
  await db.exec("UPDATE wallets SET account_type='Business'; SET ROLE service_role;");
  await snapshot('Reserved',0,2,2,100,0);
  assert.equal((await event('retry')).state,'paid');
  await snapshot('Reserved',0,1,1,131,1);
  const stale={kind:'expired',order_id:order.order_id,session_id:session};
  assert.equal((await event('old',stale)).state,'paid');
  await snapshot('Reserved',0,1,1,131,1);
});

scenario('Paid Vault invoice links after posting, leaving the same buyer\'s manual hold intact', async()=>{
  const list=subject=>one('SELECT vault_buyer_orders_v1($1,$2,$3) data',[shop,'buyer-staging',subject]);
  await reject(()=>one('SELECT vault_buyer_orders_v1($1,$2,$3,$4) data',[shop,'buyer-staging','A',request]),/unavailable/);
  assert.equal((await list('A')).orders[0].state,'held');
  const sale=await event('buyerPaid');
  const receipt=(await list('A')).orders[0];
  assert.equal(receipt.order_id,order.order_id);
  assert.equal(receipt.state,'paid');
  assert.deepEqual(Object.keys(receipt).sort(),['created_at','currency','method','order_id','refunded_sen','state','total_sen']);
  assert.deepEqual(await list('B'),{orders:[]});
  await snapshot('Reserved',0,1,1,131,1);
  await db.exec('RESET ROLE');
  assert.equal(await one(`SELECT EXISTS (
    SELECT FROM invoices i JOIN clients c ON c.id=i.client_id
    JOIN inventory_reservations r ON r.customer_id=c.id
    WHERE i.id=$1 AND i.status='paid' AND c.email='a@example.invalid'
    AND r.quantity_reserved=1 AND r.note='manual'
  ) data`,[sale.invoice_id]),true);
},0,async()=>{
  for(const subject of ['A','B']) {
    await one('SELECT vault_buyer_v1($1,$2,$3,$4,$5) data',[shop,'buyer-staging',subject,subject,subject+'@example.invalid']);
  }
  await db.exec(`RESET ROLE; UPDATE inventory_reservations SET
    customer_id=(SELECT id FROM clients WHERE email='a@example.invalid'),note='manual' WHERE note IS NULL;
    SET ROLE service_role;`);
  const attach=subject=>one('SELECT vault_buyer_orders_v1($1,$2,$3,$4) data',[shop,'buyer-staging',subject,request]);
  assert.deepEqual(await attach('A'),{state:'attached'});
  await reject(()=>attach('B'),/unavailable/);
});
