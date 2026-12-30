import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { vaultOrderSchema, publish } from './vault-fixture.mjs';

const migration = name => readFileSync(new URL('../../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0].v;
const buyer = '10000000-0000-4000-8000-000000000003';
const mail = id => id.slice(-3) + '@example.invalid';
const session = id => '2' + id.slice(1);
const operator = () => db.exec('RESET ROLE');
const invite = (email = mail(buyer), action = 'issue') =>
  one('SELECT rarebits_internal.seller_invitation_v1($1,$2) v', [email, action]);
const access = () => one('SELECT public.seller_session_v1() v');
const accept = token => one('SELECT public.accept_seller_invite_v1($1) v', [token]);

async function login(id = buyer, overrides = {}) {
  const claims = { sub: id, role: 'authenticated', email: mail(id), session_id: session(id),
    amr: [{ method: 'password' }], ...overrides };
  await db.exec('SET ROLE authenticated');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
    [id, JSON.stringify(claims)]);
}

async function denied(fn, error = /permission denied|row-level security/) {
  await db.exec('SAVEPOINT forbidden');
  await assert.rejects(fn, error);
  await db.exec('ROLLBACK TO forbidden');
}

function scenario(name, fn) {
  test(name, async () => {
    await db.exec('BEGIN');
    try { await fn(); } finally { await db.exec('ROLLBACK'); }
  });
}

async function counts(id = buyer) {
  await operator();
  return one(`SELECT jsonb_build_array(
    (SELECT count(*) FROM rarebits_internal.sellers WHERE user_id=$1),
    (SELECT count(*) FROM profiles WHERE id=$1),
    (SELECT count(*) FROM wallets WHERE user_id=$1)) v`, [id]);
}

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultOrderSchema);
  for (const name of ['20261229000106_shipping_policy','20261229000107_vault_website_drafts',
    '20261229000108_vault_website_publication','20261230000109_vault_checkout_quotes']) {
    await db.exec(migration(name));
  }
  // Reproduce the two Auth triggers missing from a public-only dump.
  await db.exec(`
    ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz DEFAULT now(),
      ADD COLUMN banned_until timestamptz, ADD COLUMN is_anonymous boolean DEFAULT false,
      ADD COLUMN deleted_at timestamptz;
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users(id), not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
    CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.create_default_wallet_on_signup();
    CREATE TRIGGER on_auth_user_created_profile AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.create_profile_on_signup();
    UPDATE auth.users SET email=right(id::text,3)||'@example.invalid';
    INSERT INTO wallets(user_id,name,balance,account_type) VALUES ('${owner}','Legacy',37,'Business');
  `);
  const sql = migration('20261230000110_invite_only_sellers');
  for (const list of ['', '{' + buyer + '}', '{' + owner + ',' + owner + '}']) {
    await db.exec('BEGIN');
    await db.query("SELECT set_config('rarebits.reviewed_sellers',$1,true)", [list]);
    await assert.rejects(db.exec(sql), /Confirm existing seller|Check reviewed seller/);
    await db.exec('ROLLBACK');
  }
  await db.exec('BEGIN');
  await db.query("SELECT set_config('rarebits.reviewed_sellers',$1,true)", ['{' + owner + '}']);
  await db.exec(sql);
  await db.exec('COMMIT');
  await db.query(`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,'{"role":"seller"}')`, [buyer,mail(buyer)]);
  for (const id of [buyer,owner,other]) await db.query('INSERT INTO auth.sessions VALUES ($1,$2,NULL)',[session(id),id]);
});
after(() => db.close());

scenario('Auth signup and user metadata create no seller, profile or wallet', async () => {
  assert.deepEqual(await counts(), [0,0,0]);
  await login(buyer, { user_metadata: { seller:true } });
  assert.equal(await access(), false);
  await denied(() => db.exec('INSERT INTO profiles(id) VALUES (auth.uid())'));
  await denied(() => db.exec("INSERT INTO wallets(user_id,name,account_type) VALUES (auth.uid(),'Demo','Business')"));
});

scenario('only a reviewed seller keeps access and the old wallet is unchanged', async () => {
  await login(owner);
  assert.equal(await access(), true);
  assert.equal(await one("SELECT balance::int v FROM wallets WHERE name='Legacy'"), 37);
  await login(other);
  assert.equal(await access(), false);
  await operator();
  await db.exec('UPDATE rarebits_internal.sellers SET disabled_at=now()');
  await login(owner);
  assert.equal(await access(), false);
});

scenario('issuance is private and non-user roles cannot redeem', async () => {
  for (const role of ['anon','authenticated','service_role']) {
    await db.exec('SET ROLE ' + role);
    await denied(() => invite());
    await denied(() => db.exec('SELECT * FROM rarebits_internal.seller_invitations'));
    await denied(() => db.exec('SELECT * FROM rarebits_internal.sellers'));
    if (role !== 'authenticated') await denied(() => accept('a'.repeat(64)));
  }
});

scenario('replace, revoke, expire and reject wrong recipient without consuming a valid invite', async () => {
  const first = await invite();
  const second = await invite();
  await login();
  assert.equal(await accept(first), false);
  await login(other);
  assert.equal(await accept(second), false);
  await operator();
  await invite(mail(buyer),'revoke');
  await login();
  assert.equal(await accept(second), false);
  await operator();
  const expired = await invite();
  await db.exec("UPDATE rarebits_internal.seller_invitations SET expires_at=now()-interval '1 day'");
  await login();
  assert.equal(await accept(expired), false);
  assert.deepEqual(await counts(), [0,0,0]);
});

scenario('one-time acceptance creates exactly one seller, profile and zero-balance wallet', async () => {
  const token = await invite('  ' + mail(buyer).toUpperCase() + '  ');
  await login(buyer,{ amr: [{ method:'otp' }] });
  assert.equal(await accept(token), false);
  await login();
  assert.equal(await accept(token), true);
  assert.equal(await accept(token), false);
  assert.equal(await access(), true);
  assert.equal(await one("SELECT balance::int v FROM wallets WHERE name='Dompet Utama'"), 0);
  assert.deepEqual(await counts(), [1,1,1]);
  await login(buyer,{ amr: [{ method:'otp' }] });
  assert.equal(await access(), false);
});

scenario('rollback retains the invite and prevents partially provisioned sellers', async () => {
  const token = await invite();
  await db.exec("ALTER TABLE wallets ADD CONSTRAINT simulate_failure CHECK (name <> 'Dompet Utama') NOT VALID");
  await login();
  await denied(() => accept(token), /simulate_failure/);
  assert.deepEqual(await counts(), [0,0,0]);
  await db.exec('ALTER TABLE wallets DROP CONSTRAINT simulate_failure');
  await login();
  assert.equal(await accept(token), true);
});

scenario('invalid, mixed, non-password, stale and signed-out sessions do not authorize a seller', async () => {
  for (const claims of [{ amr:null }, { amr:[] }, { amr:[{method:'recovery'}] },
    { amr:[{method:'otp'},{method:'password'}] }, { session_id:session(other) },
    { email:mail(other) }, { sub: other }, { role:'anon' }]) {
    await login(owner,claims);
    assert.equal(await access(), false);
  }
  await operator();
  await db.query("UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE user_id=$1", [owner]);
  await login(owner);
  assert.equal(await access(), false);
  await operator();
  await db.query('DELETE FROM auth.sessions WHERE user_id=$1', [owner]);
  await login(owner);
  assert.equal(await access(), false);
});

scenario('unverified or changed addresses cannot redeem a seller invitation', async () => {
  const token = await invite();
  await db.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1', [buyer]);
  await login();
  assert.equal(await accept(token), false);
  await operator();
  await db.query('UPDATE auth.users SET email=$1,email_confirmed_at=now() WHERE id=$2', ['new@example.invalid',buyer]);
  await login(buyer,{email:'new@example.invalid'});
  assert.equal(await accept(token), false);
});

scenario('buyer registration and seller activation preserve separate shop/customer records', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
    VALUES (auth.uid(),'Robot','tersedia',2,10,25); ${publish}`);
  await operator();
  const shop = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  await db.exec('SET ROLE service_role');
  const result = await one("SELECT vault_buyer_v1($1,'lab',$2,'Demo',$3) v",[shop,buyer,mail(buyer)]);
  assert.equal(result.state,'linked');
  assert.deepEqual(await counts(),[0,0,0]);
  const token = await invite();
  await login();
  assert.equal(await accept(token), true);
  await operator();
  assert.equal(await one(`SELECT count(*)::int v FROM rarebits_internal.vault_buyers b
    JOIN public.clients c ON c.id=b.client_id WHERE b.shop=$1 AND b.subject=$2 AND c.user_id=$3`,
    [shop,buyer,owner]),1);
});

scenario('an invite issued before signup works after a confirmed password login', async () => {
  const fresh = '10000000-0000-4000-8000-000000000004';
  const token = await invite(mail(fresh));
  await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[fresh,mail(fresh)]);
  await db.query('INSERT INTO auth.sessions VALUES ($1,$2,NULL)',[session(fresh),fresh]);
  assert.deepEqual(await counts(fresh),[0,0,0]);
  await login(fresh);
  assert.equal(await accept(token),true);
  assert.deepEqual(await counts(fresh),[1,1,1]);
});

scenario('a pending invitation for an existing account cannot transfer to a replacement ID', async () => {
  const token = await invite();
  await db.query('UPDATE auth.users SET email=$1 WHERE id=$2',['changed@example.invalid',buyer]);
  await db.query('UPDATE auth.users SET email=$1 WHERE id=$2',[mail(buyer),other]);
  await login(other,{ email:mail(buyer) });
  assert.equal(await accept(token),false);
});

scenario('reviewed sellers can still add their own wallet while disabled sellers cannot rejoin', async () => {
  await login(owner);
  await db.exec("INSERT INTO wallets(user_id,name,balance,account_type) VALUES (auth.uid(),'Second',0,'Business')");
  assert.deepEqual(await counts(owner), [1,1,2]);
  await db.exec('UPDATE rarebits_internal.sellers SET disabled_at=now()');
  await denied(() => invite(mail(owner)), /Review existing seller/);
  await login(owner);
  await denied(() => db.exec("INSERT INTO wallets(user_id,name,balance,account_type) VALUES (auth.uid(),'Denied',0,'Business')"));
});
