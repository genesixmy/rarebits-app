import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { vaultOrderSchema, publish } from './vault-fixture.mjs';

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultOrderSchema);
});
after(() => db.close());

const issuer = 'buyer-staging';
const phone = '012-345 6789';
const email = 'buyer@example.invalid';
const query = async (text, params = []) => (await db.query(text, params)).rows;
const one = async (text, params) => (await query(text, params))[0].v;
const seller = (id = owner) => db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub='${id}';`);
const server = () => db.exec('RESET request.jwt.claim.sub; SET ROLE service_role;');
const seed = async (name, mail = email, mobile = phone) => {
  const client = await one('INSERT INTO clients(user_id,name,email) VALUES(auth.uid(),$1,$2) RETURNING id v',[name,mail]);
  if (mobile) await query('INSERT INTO client_phones(client_id,phone_number) VALUES ($1,$2)',[client,mobile]);
  return client;
};
const invite = (target, action='issue', channel='phone', contact=phone) =>
  one('SELECT vault_invite_v1($1,$2,$3,$4) v',[target,action,channel,contact]);
const link = (store, subject, token=null, tel='+60123456789', mail=null) =>
  one('SELECT vault_buyer_v1($1,$2,$3,$4,$5,$6,$7) v',[store,issuer,subject,'Example',mail,tel,token]);
const history = (store, subject) => one('SELECT vault_buyer_orders_v1($1,$2,$3) v',[store,issuer,subject]);

async function reject(fn, reason) {
  await db.exec('SAVEPOINT attempted');
  await assert.rejects(fn,reason);
  await db.exec('ROLLBACK TO attempted');
}

function scenario(title, fn) {
  test(title, async () => {
    await db.exec('BEGIN');
    try {
      await seller();
      await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
        VALUES (auth.uid(),'Robot','tersedia',2,10,25); ${publish}`);
      const shop = await one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
      await fn(shop);
    } finally {
      await db.exec('ROLLBACK');
    }
  });
}

scenario('Phone-only invitation does not let an email login claim the customer or read orders', async shop => {
  const client = await seed('Phone only', null);
  await reject(() => invite(client, 'issue', 'phone', '+60111111111'), /unique client contact/);
  const ticket = await invite(client, 'issue', 'phone', '+60123456789');
  assert.equal((await invite(client,'status')).channel,'phone');
  await server();
  await reject(() => link(shop,'A',ticket.token,null,email), /unavailable/);
  await reject(() => history(shop,'A'), /no rows|not linked|unavailable/i);
  await seller();
  assert.equal((await invite(client,'status')).state,'pending');
  await invite(client,'revoke');
  assert.equal((await invite(client,'status')).state,'none');
  assert.equal(await one('SELECT email v FROM clients WHERE id=$1',[client]),null);
  await server();
  await reject(() => link(shop,'A',ticket.token), /unavailable/);
});

scenario('Walk-in invitation is single-use, scoped and requires the verified contact', async shop => {
  const client = await seed('Walk-in');
  const first = await invite(client);
  assert.match(first.token,/^[a-f0-9]{64}$/);
  assert.equal(first.store,shop);
  assert.ok(Math.abs(Date.parse(first.expires_at)-Date.now()-30*86400000)<30000);
  const status = await invite(client,'status');
  assert.equal(status.state,'pending');
  assert.equal(status.token,undefined);
  const second = await invite(client);
  assert.notEqual(first.token,second.token);
  await server();
  await reject(()=>link(shop,'A',first.token),/unavailable/);
  await reject(()=>link(shop,'A',second.token,'+60111111111',email),/unavailable/);
  assert.equal((await link(shop,'A')).state,'verification_required');
  assert.equal((await link(shop,'A',second.token)).state,'linked');
  await reject(()=>link(shop,'A',second.token),/unavailable/);
  await reject(()=>link(shop,'B',second.token),/unavailable/);
  assert.deepEqual(await history(shop,'A'),{orders:[]});
  await seller();
  assert.deepEqual(await invite(client,'status'),{state:'linked'});
  assert.equal(await one('SELECT name v FROM clients'),'Walk-in');
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(*)::int v FROM rarebits_internal.vault_invites'),0);
});

scenario('Expiry, revocation and a changed destination leave the client untouched',async shop=>{
  const client=await seed('One');
  const issue=()=>invite(client,'issue','email','  BUYER@EXAMPLE.INVALID ');
  const a=await issue();
  await db.exec("RESET ROLE; UPDATE rarebits_internal.vault_invites SET expires_at=clock_timestamp()-interval '1 second'");
  await seller();
  assert.equal((await invite(client,'status')).state,'expired');
  await server();
  await reject(()=>link(shop,'A',a.token,null,email),/unavailable/);
  await seller();
  const b=await issue();
  await invite(client,'revoke');
  await server();
  await reject(()=>link(shop,'A',b.token,null,email),/unavailable/);
  await seller();
  const c=await issue();
  await query('UPDATE clients SET email=$1 WHERE id=$2',['new@example.invalid',client]);
  await server();
  await reject(()=>link(shop,'A',c.token,phone,email),/unavailable/);
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(*)::int v FROM rarebits_internal.vault_buyers'),0);
  assert.equal(await one('SELECT count(*)::int v FROM clients'),1);
});

scenario('New signup deduplicates normalized contacts without creating seller accounts',async shop=>{
  await server();
  await reject(()=>link(shop,'A',null,null,null),/Verified identity/);
  assert.equal((await link(shop,'A',null,phone,' BUYER@EXAMPLE.INVALID ')).state,'linked');
  assert.equal((await link(shop,'A')).state,'linked');
  assert.equal((await link(shop,'B',null,'60123456789')).state,'verification_required');
  assert.equal((await link(shop,'C',null,null,email)).state,'verification_required');
  await db.exec('RESET ROLE');
  assert.deepEqual(await query('SELECT email,phone_number FROM clients c JOIN client_phones p ON c.id=p.client_id'),
    [{email,phone_number:'+60123456789'}]);
  for (const table of ['auth.users','profiles']) assert.equal(await one('SELECT count(*)::int v FROM '+table),2);
  for (const table of ['wallets','invoices','transactions']) assert.equal(await one('SELECT count(*)::int v FROM '+table),0);
});

scenario('Ambiguous phone and split contact matches cannot claim or merge clients',async shop=>{
  const first=await seed('A');
  const token=(await invite(first)).token;
  await seed('B','b@example.invalid','011-2222 3333');
  await server();
  await reject(()=>link(shop,'A',token,phone,'b@example.invalid'),/unavailable/);
  await seller();
  await seed('C','c@example.invalid','+60 12 345 6789');
  await reject(()=>invite(first),/unique client contact/);
  await server();
  await reject(()=>link(shop,'A',token),/unavailable/);
  assert.equal((await link(shop,'A')).state,'verification_required');
  await seller();
  assert.equal(await one('SELECT count(*)::int v FROM clients'),3);
});

scenario('Same contacts across shops stay independent and browser roles cannot assert an identity',async shop=>{
  const client=await seed('First');
  const ticket=await invite(client);
  await seller(other);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
    VALUES (auth.uid(),'Robot B','tersedia',1,10,25); ${publish}`);
  const second=await one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
  await reject(()=>invite(client),/Access denied/);
  await reject(()=>invite(client,'revoke'),/Access denied/);
  for (const role of ['authenticated','anon']) {
    await db.exec('SET ROLE '+role);
    await reject(()=>link(shop,'A',ticket.token),/permission denied/);
    await reject(()=>history(shop,'A'),/permission denied/);
    await reject(()=>db.query('SELECT * FROM rarebits_internal.vault_invites'),/permission denied/);
  }
  await reject(()=>invite(client),/permission denied/);
  await server();
  await reject(()=>link(second,'A',ticket.token),/unavailable/);
  await reject(()=>db.query('SELECT * FROM rarebits_internal.vault_buyers'),/permission denied/);
  assert.equal((await link(second,'A')).state,'linked');
  assert.equal((await link(shop,'A',ticket.token)).state,'linked');
  await db.exec('RESET ROLE');
  assert.equal(await one('SELECT count(DISTINCT user_id)::int v FROM clients'),2);
});
