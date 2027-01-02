// Run in the private schema lab. No linked database, credentials or archive.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { beforeReview, sellerReview, afterReview, domainSchema } from './seller-fixture.mjs';
import { publish } from './vault-fixture.mjs';

const tool = name => readFileSync(new URL('../../tools/' + name + '.sql',import.meta.url),'utf8');
const check = async () => (await db.query(tool('vault-staging-preflight'))).rows[0];
const bind = tool('vault-staging-demo-scope');
const scalar = async (sql,args=[]) => (await db.query(sql,args)).rows[0].v;
const setShop = shop => db.query("SELECT set_config('rarebits.reviewed_demo_shop',$1,true)",[shop]);
const service = `SET request.jwt.claims='{"role":"service_role"}'; SET ROLE service_role;`;
after(() => db.close());

test('upgrade a populated 120 shop, roll back, then retain historical events with checkout disabled',async()=>{
  await initializeDatabase();
  await db.exec(beforeReview);
  const policy={version:1,pickup:true,freeEnabled:false,aboveSen:15000,zones:Object.fromEntries(
    ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:false,rateSen:800}]))};
  const claims={sub:owner,role:'authenticated',session_id:owner,email:owner.slice(-3)+'@example.invalid',
    amr:[{method:'password'}]};
  await db.exec(`BEGIN;
    SET LOCAL rarebits.reviewed_sellers='{${owner}}';
    ${sellerReview}
    ${afterReview}
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
    INSERT INTO auth.sessions(id,user_id) VALUES ('${owner}','${owner}');
    INSERT INTO wallets(user_id,name,balance,account_type) VALUES ('${owner}','Demo',100,'Business');
    INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ('${owner}','${JSON.stringify(policy)}');
    SET ROLE authenticated;
    SET request.jwt.claim.sub='${owner}';
    SET request.jwt.claims='${JSON.stringify(claims)}';
    INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
      VALUES(auth.uid(),'Robot','tersedia',2,5,31,'RB-103');
    ${publish}
    RESET ROLE; RESET request.jwt.claim.sub; COMMIT;`);
  const shop=await scalar('SELECT public_id v FROM rarebits_internal.vault_stores');
  const variant=await scalar('SELECT id v FROM rarebits_internal.vault_listings');
  const id=await scalar('SELECT gen_random_uuid() v');
  assert.equal((await check()).ready_for_rehearsal,false);
  await db.exec(service);
  await scalar("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",
    [shop,id,[{variant_id:variant,qty:1,price_sen:3100}]]);
  const person={name:'Demo',method:'pickup',phone:'0123456789',email:'demo@example.invalid'};
  await scalar("SELECT vault_checkout_order_v2($1,$2,'confirm',NULL,'pickup',3100,$3) v",[shop,id,person]);
  const quote=await scalar("SELECT vault_test_payment_v1($1,$2,NULL,'start') v",[shop,id]);
  const session={order_id:quote.order_id,session_id:'cs_test_First',currency:'MYR',amount_sen:3100,expires_at:quote.session_deadline};
  await scalar("SELECT vault_test_payment_v1($1,$2,NULL,'bind',$3) v",[shop,id,session]);
  await db.exec('RESET ROLE');
  assert.equal((await check()).busy_checkouts,1);
  const paid={kind:'paid',order_id:quote.order_id,session_id:session.session_id,payment_id:'pi_First',currency:'MYR',amount_sen:3100};
  const event=(key,data)=>scalar('SELECT vault_stripe_event_v1($1,$2,$3) v',[shop,key,data]);
  await db.exec(service);
  await event('evt_First',paid);
  await db.exec('RESET ROLE');
  assert.equal((await check()).ready_for_rehearsal,true);
  for(const reviewed of [null,other,shop]){
    await db.exec('BEGIN');
    await db.exec(domainSchema);
    if(reviewed) await setShop(reviewed);
    if(reviewed===shop) await db.exec(bind);
    else await assert.rejects(db.exec(bind),/Review the sandbox store|no rows/);
    await db.exec('ROLLBACK');
    assert.equal((await check()).ready_for_rehearsal,true);
  }
  await db.exec('BEGIN');
  await db.exec(domainSchema);
  await setShop(shop);
  await db.exec(bind);
  await db.exec('COMMIT');
  assert.equal((await check()).ready_for_rehearsal,false);
  const audit = async () => (await db.query(tool('vault-staging-postflight'))).rows[0];
  const expected = {api_roles_present:true,public_rpc_mismatches:0,moved_functions:7,
    exposed_private_grants:0,vault_tables:20,table_mismatches:0,historical_shop_disabled:true,
    domains:0,invoice_lock:true};
  assert.deepEqual(await audit(),expected);
  await db.exec(`BEGIN;
    REVOKE EXECUTE ON FUNCTION public.vault_resolve_host_v1(text) FROM service_role;
    GRANT EXECUTE ON FUNCTION rarebits_internal.vault_stripe_event_v1(uuid,text,jsonb) TO authenticated;
    ALTER TABLE rarebits_internal.vault_domains DISABLE ROW LEVEL SECURITY;
    UPDATE rarebits_internal.vault_demo_scope SET enabled=true;`);
  assert.deepEqual(await audit(),{...expected,public_rpc_mismatches:1,exposed_private_grants:1,
    table_mismatches:1,historical_shop_disabled:false});
  await db.exec('ROLLBACK');
  assert.deepEqual(await audit(),expected);
  await db.exec(service);
  assert.deepEqual(await scalar("SELECT vault_test_payment_v1($1,NULL,NULL,'ready') v",[shop]),{enabled:false});
  await event('evt_First',paid);
  const refund={kind:'refund',payment_id:'pi_First',refund_id:'re_Late',currency:'MYR',amount_sen:500};
  await event('evt_Late',refund);
  await event('evt_Retry',refund);
  assert.equal((await scalar('SELECT vault_payment_status_v1($1,$2,NULL) v',[shop,id])).state,'partially_refunded');
  await db.exec('RESET ROLE');
  assert.equal(await scalar('SELECT balance::integer v FROM wallets WHERE user_id=$1',[owner]),126);
  assert.equal(await scalar('SELECT count(*)::int v FROM transactions'),2);
});
