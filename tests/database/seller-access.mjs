import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { observe } from './vault-check-fixture.mjs';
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
  // Model Storage owner policies and a permissive legacy image policy.
  await db.exec(`
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('role') $$;
    -- The public-only dump omits hosted service grants.
    GRANT USAGE ON SCHEMA public,auth TO service_role;
    GRANT EXECUTE ON FUNCTION public.generate_invoice_number(uuid) TO service_role;
    GRANT USAGE ON SCHEMA storage TO authenticated,anon;
    GRANT ALL ON storage.objects TO authenticated,anon;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY legacy_image ON storage.objects FOR ALL TO authenticated,anon
      USING (owner_id=auth.uid()::text) WITH CHECK (owner_id=auth.uid()::text);
    GRANT USAGE ON SCHEMA public,auth TO anon;
  `);
  await db.exec(migration('20261230000111_seller_access'));
  await db.exec('ALTER TABLE auth.sessions ADD COLUMN created_at timestamptz DEFAULT now()');
  await db.exec(migration('20261230000112_vault_buyer_identity'));
  await db.exec(migration('20261230000113_vault_buyer_email_methods'));
  await db.exec(migration('20261230000114_vault_checkout_order'));
  await db.exec(migration('20261230000115_vault_order_details'));
  await db.exec(migration('20261230000116_vault_test_payment'));
  await db.exec(migration('20261230000117_vault_stripe_events'));
  await db.exec(migration('20261230000118_vault_fulfillment'));
  await db.exec('CREATE TABLE auth.identities(user_id uuid REFERENCES auth.users(id), provider text, identity_data jsonb)');
  await db.exec(migration('20261231000119_vault_google_identity'));
  await db.exec(migration('20261231000120_vault_buyer_approval'));
  await db.exec('SAVEPOINT addresses');
  await db.exec(migration('20270101000121_vault_addresses'));
  await db.exec(migration('20270101000122_vault_host_resolution'));
  await db.exec(migration('20270101000123_vault_domain_checks'));
  await db.exec(migration('20270101000124_vault_demo_scope'));
  await db.exec(migration('20270101000125_vault_buyer_origins'));
  await db.exec(migration('20270102000126_vault_checkout_origins'));
  await db.exec('ROLLBACK TO addresses');
  assert.equal(await one("SELECT to_regprocedure('rarebits_internal.check_vault_checkout_origin(uuid,uuid,text,bigint)') v"),null);
  assert.equal(await one("SELECT to_regprocedure('rarebits_internal.require_vault_origin(uuid,text,bigint)') v"),null);
  assert.equal(await one("SELECT to_regclass('rarebits_internal.vault_demo_scope') v"),null);
  assert.equal(await one("SELECT has_function_privilege('service_role','public.vault_event_v1(text,jsonb)','EXECUTE') v"),true);
  assert.equal(await one("SELECT to_regprocedure('rarebits_internal.apply_vault_domain_check(uuid,text,bigint,timestamptz,bytea,boolean,timestamptz)') v"),null);
  assert.equal(await one("SELECT to_regprocedure('public.vault_resolve_host_v1(text)') v"),null);
  assert.equal(await one("SELECT to_regclass('rarebits_internal.vault_domains') v"),null);
  await db.exec(migration('20270101000121_vault_addresses'));
  await db.exec(migration('20270101000122_vault_host_resolution'));
  await db.exec(migration('20270101000123_vault_domain_checks'));
  await db.exec(migration('20270101000124_vault_demo_scope'));
  await db.exec(migration('20270101000125_vault_buyer_origins'));
  await db.exec(migration('20270102000126_vault_checkout_origins'));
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
  const result = await one("SELECT vault_buyer_v2($1,'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1',$2,'Demo',$3,NULL,NULL) v",[shop,buyer,mail(buyer)]);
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

scenario('OTP for a seller cannot read, edit, delete or create seller data', async () => {
  await login(owner);
  await db.exec("INSERT INTO items(user_id,name,status,quantity) VALUES (auth.uid(),'Robot','tersedia',1)");
  await login(owner,{ amr:[{method:'otp'}] });
  for (const table of ['items','profiles','wallets','wallet_transactions']) {
    assert.equal(await one('SELECT count(*)::int v FROM public.' + table),0);
  }
  assert.equal((await db.query("UPDATE items SET name='Changed' RETURNING id")).rows.length,0);
  assert.equal((await db.query('DELETE FROM items RETURNING id')).rows.length,0);
  await denied(() => db.exec("INSERT INTO items(user_id,name) VALUES (auth.uid(),'Rejected')"));
  await denied(() => db.exec('SELECT * FROM restore_locks'));
  await login(owner);
  assert.equal(await one('SELECT name v FROM items'),'Robot');
  await denied(() => db.query('INSERT INTO clients(user_id,name) VALUES ($1,$2)',[other,'Wrong owner']));
});

scenario('seller RPCs require an approved password session and retain owner checks', async () => {
  for (const id of [owner,buyer]) {
    await login(id, id===owner ? { amr:[{method:'otp'}] } : {});
    for (const rpc of ['ensure_user_wallet_exists','generate_invoice_number','vault_inventory_v1']) {
      await denied(() => db.query('SELECT public.'+rpc+'($1)',[id]), /Seller session required/);
    }
  }
  await login(owner);
  assert.ok(await one('SELECT generate_invoice_number($1) v',[owner]));
  await denied(() => db.query('SELECT ensure_user_wallet_exists($1)',[other]), /Account does not match/);
  await db.exec('SET ROLE service_role');
  assert.ok(await one('SELECT generate_invoice_number($1) v',[owner]));
});

scenario('Storage access requires seller session plus the original owner predicate', async () => {
  const put = id => db.query("INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('wallet_receipts',$1,$2)",[id+'/receipt.jpg',id]);
  await login(owner);
  await put(owner);
  await denied(() => put(other));
  await login(owner,{ amr:[{method:'otp'}] });
  assert.equal(await one('SELECT count(*)::int v FROM storage.objects'),0);
  await denied(() => db.exec("INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('avatars','demo',auth.uid()::text)"));
  assert.equal((await db.query('DELETE FROM storage.objects RETURNING name')).rows.length,0);
  await login(owner);
  assert.equal(await one('SELECT count(*)::int v FROM storage.objects'),1);
});

scenario('catalogue and invoice links still resolve for a guest and a buyer', async () => {
  await login(owner);
  const code = await one(`INSERT INTO catalogs(user_id,title,selection_type,include_all_items,only_available,is_active)
    VALUES(auth.uid(),'Public demo','all',true,true,true) RETURNING public_code v`);
  await db.exec(`RESET search_path; INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required)
    VALUES (auth.uid(),'DEMO','draft','walk_in',false);
    INSERT INTO invoice_share_links(short_code,user_id,invoice_id,target_url,expires_at)
      SELECT 'demo-valid',auth.uid(),id,'https://example.invalid/demo.pdf',now()+interval '1 day' FROM invoices;`);
  for (const guest of [true,false]) {
    if (guest) await db.exec('SET ROLE anon');
    else await login(buyer);
    assert.equal(await one('SELECT title v FROM get_catalog_public($1,NULL)',[code]),'Public demo');
    assert.equal((await db.query("SELECT * FROM resolve_invoice_share_link('demo-valid')")).rows.length,1);
    if (guest) await denied(() => db.exec('SELECT * FROM invoices'));
  }
});

for (const decision of ['approve','reject','reissue','expire','changed phone','changed email','revoke']) {
  scenario('phone request remains private until valid seller approval: ' + decision, async () => {
    await login(owner);
    await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
      VALUES (auth.uid(),'Demo','tersedia',1,5,10); ${publish}`);
    const shop = await one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
    const client = await one("INSERT INTO clients(user_id,name) VALUES(auth.uid(),'Customer') RETURNING id v");
    await db.query("INSERT INTO client_phones(client_id,phone_number) VALUES ($1,'012-3456789')",[client]);
    const issue = () => one("SELECT vault_invite_v1($1,'issue','phone','+60123456789') v",[client]);
    const token = (await issue()).token;
    const issuer='https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
    const request = (id=buyer,code=token) => one("SELECT vault_buyer_v2($1,$2,$3,'Demo',$4,NULL,$5) v",
      [shop,issuer,id,mail(id),code]);
    const list = () => one("SELECT vault_link_requests_v1('list') v");
    const history = () => one("SELECT vault_buyer_orders_v2($1,$2,$3) v",[shop,issuer,buyer]);
    await denied(() => request());
    await db.exec('SET ROLE service_role');
    assert.deepEqual(await request(),{state:'pending_approval'});
    await denied(() => request(other), /unavailable/);
    await denied(() => request(), /unavailable/);
    assert.deepEqual(await request(buyer,null),{state:'pending_approval'});
    await denied(history,/no rows|unavailable/);
    await login(owner,{amr:[{method:'oauth'}]});
    await denied(list,/seller required/);
    await login(owner);
    const rows=await list();
    assert.equal(rows.length,1);
    assert.equal(rows[0].phone,'+60123456789');
    assert.equal(rows[0].email,mail(buyer));
    assert.ok(!JSON.stringify(rows).includes(token));
    const decide = action => one('SELECT vault_link_requests_v1($1,$2) v',[action,rows[0].id]);
    await login(other);
    await denied(() => decide('approve'),/no rows|seller required/);
    await login(owner);
    if (decision==='approve' || decision==='reject') {
      assert.equal((await decide(decision)).state,decision==='approve'?'linked':'rejected');
    } else if (decision==='reissue') await issue();
    else if (decision==='revoke') await one("SELECT vault_invite_v1($1,'revoke') v",[client]);
    else if (decision==='changed phone') await db.query("UPDATE client_phones SET phone_number='01122223333' WHERE client_id=$1",[client]);
    else {
      await operator();
      if(decision==='expire') await db.exec("UPDATE rarebits_internal.vault_invites SET expires_at=now()-interval '1 second'");
      else await db.query("UPDATE auth.users SET email='changed@example.invalid' WHERE id=$1",[buyer]);
      await login(owner);
    }
    await denied(() => decide('approve'),/no rows|unavailable/);
    assert.equal(await one("SELECT email v FROM clients WHERE id=$1",[client]),null);
    await db.exec('SET ROLE service_role');
    if (decision==='approve') assert.deepEqual((await history()).orders,[]);
    else await denied(history,/no rows|unavailable/);
  });
}

scenario('forwarded phone invite stays private across two active shops, rejection and reissue', async () => {
  const issuer = 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const recipient = '10000000-0000-4000-8000-000000000004';
  await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[recipient,mail(recipient)]);
  const sellerInvite = await invite(mail(other));
  await login(other);
  assert.equal(await accept(sellerInvite),true);
  async function createShop(id) {
    await login(id);
    await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
      VALUES(auth.uid(),'Demo','tersedia',2,5,31); ${publish}`);
    return one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
  }
  const second = await createShop(other);
  const shop = await createShop(owner);
  const client = await one("INSERT INTO clients(user_id,name) VALUES(auth.uid(),'Demo') RETURNING id v");
  await db.query("INSERT INTO client_phones(client_id,phone_number) VALUES ($1,'+12025550120')",[client]);
  const issue = async () => (await one("SELECT vault_invite_v1($1,'issue','phone','+12025550120') v",[client])).token;
  const list = () => one("SELECT vault_link_requests_v1('list') v");
  const decide = (action,id) => one('SELECT vault_link_requests_v1($1,$2) v',[action,id]);
  const claim = (id,code,store=shop) => one("SELECT vault_buyer_v2($1,$2,$3,NULL,$4,NULL,$5) v",
    [store,issuer,id,mail(id),code]);
  const orders = (id,store=shop) => one("SELECT vault_buyer_orders_v2($1,$2,$3) v",[store,issuer,id]);
  const first = await issue();
  await operator();
  const variant = await one(`SELECT l.id v FROM rarebits_internal.vault_listings l
    JOIN rarebits_internal.vault_stores s ON s.id=l.store_id WHERE s.public_id=$1`,[shop]);
  const request = await one('SELECT gen_random_uuid() v');
  const confirm = id => one("SELECT vault_checkout_order_v2($1,$2,'confirm',$3,'pickup',3100,$4) v",
    [shop,request,id,{method:'pickup',name:'Demo',phone:'0123456789',email:''}]);
  await db.exec('SET ROLE service_role');
  await denied(()=>claim(buyer,first,second),/no rows/);
  assert.deepEqual(await claim(buyer,first),{state:'pending_approval'});
  await denied(()=>orders(buyer),/no rows|unavailable/);
  await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",
    [shop,request,[{variant_id:variant,qty:1,price_sen:3100}]]);
  await denied(()=>confirm(buyer),/buyer unavailable/);
  await login(owner);
  const [forwarded] = await list();
  assert.equal(forwarded.email,mail(buyer));
  await login(other);
  assert.deepEqual(await list(),[]);
  for (const action of ['approve','reject']) await denied(()=>decide(action,forwarded.id),/no rows/);
  await login(owner);
  assert.deepEqual(await decide('reject',forwarded.id),{state:'rejected'});
  const replacement = await issue();
  await db.exec('SET ROLE service_role');
  await denied(()=>claim(recipient,first),/no rows/);
  assert.deepEqual(await claim(recipient,replacement),{state:'pending_approval'});
  await login(owner);
  const [current] = await list();
  assert.equal(current.email,mail(recipient));
  await denied(()=>decide('approve',forwarded.id),/no rows/);
  assert.deepEqual(await decide('approve',current.id),{state:'linked'});
  assert.deepEqual(await list(),[]);
  await db.exec('SET ROLE service_role');
  await denied(()=>claim(buyer,replacement),/no rows/);
  await denied(()=>orders(buyer),/no rows|unavailable/);
  await denied(()=>orders(recipient,second),/no rows|unavailable/);
  assert.deepEqual((await orders(recipient)).orders,[]);
  await operator();
  assert.equal(await one('SELECT client_id v FROM rarebits_internal.vault_buyers WHERE shop=$1',[shop]),client);
  assert.equal(await one('SELECT count(*)::int v FROM rarebits_internal.vault_orders'),0);
});

scenario('verified email still accepts its own invitation once after a wrong account tries it', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
    VALUES(auth.uid(),'Demo','tersedia',1,5,31); ${publish}`);
  const shop = await one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
  const client = await one("INSERT INTO clients(user_id,name,email) VALUES(auth.uid(),'Customer',$1) RETURNING id v",
    [mail(buyer)]);
  const {token} = await one("SELECT vault_invite_v1($1,'issue','email',$2) v",[client,mail(buyer)]);
  const claim = id => one("SELECT vault_buyer_v2($1,$2,$3,NULL,$4,NULL,$5) v",
    [shop,'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1',id,mail(id),token]);
  await db.exec('SET ROLE service_role');
  await denied(()=>claim(other),/unavailable/);
  assert.deepEqual(await claim(buyer),{state:'linked'});
  await denied(()=>claim(buyer),/no rows/);
  await login(owner);
  assert.deepEqual(await one("SELECT vault_link_requests_v1('list') v"),[]);
  assert.equal(await one("SELECT email v FROM clients WHERE id=$1",[client]),mail(buyer));
});

scenario('Google buyer needs a verified matching identity and never receives seller rights', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
    VALUES (auth.uid(),'Demo','tersedia',1,5,10); ${publish}`);
  await operator();
  const store = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  const identity = () => one('SELECT vault_buyer_identity_v1($1) v',[store]);
  const oauth = { amr:[{method:'oauth'}] };
  await login(owner,oauth);
  assert.equal(await identity(),null);
  for (const [email, verified, valid] of [[mail(owner),false,false],[mail(other),true,false],[mail(owner),true,true]]) {
    await operator();
    await db.exec('DELETE FROM auth.identities');
    await db.query("INSERT INTO auth.identities VALUES ($1,'google',$2)",[owner,{email,email_verified:verified}]);
    await login(owner,oauth);
    assert.equal(await access(),false);
    assert.deepEqual(await identity(),valid ? {subject:owner,email:mail(owner)} : null);
  }
  await login(owner,{amr:[{method:'oauth'},{method:'password'}]});
  assert.equal(await identity(),null);
  await operator();
  await db.query("INSERT INTO auth.identities VALUES ($1,'other','{}')",[owner]);
  await login(owner,oauth);
  assert.equal(await identity(),null);
});

scenario('active buyer email identity is shop-scoped, separate from seller access and ends at logout', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price)
    VALUES (auth.uid(),'Demo','tersedia',1,5,10); ${publish}`);
  await operator();
  const store = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  const identity = (shop=store) => one('SELECT vault_buyer_identity_v1($1) v',[shop]);
  const otp = { amr:[{ method:'otp' }] };
  // The PKCE exchange carries the original email method, not the numeric OTP method.
  for (const method of ['magiclink','email/signup']) {
    const pkce = { amr:[{ method, timestamp:1700000000 }] };
    for (const id of [owner,buyer]) {
      await login(id,pkce);
      assert.equal(await access(),false);
      assert.deepEqual(await identity(),{subject:id,email:mail(id)});
    }
  }
  await login(owner);
  assert.equal(await identity(),null);
  await login(owner,otp);
  assert.equal(await access(),false);
  assert.deepEqual(await identity(),{subject:owner,email:mail(owner)});
  await login(buyer,otp);
  assert.deepEqual(await identity(),{subject:buyer,email:mail(buyer)});
  assert.equal(await identity(other),null);
  await denied(() => db.query("SELECT vault_buyer_orders_v1($1,'issuer',$2)",[store,buyer]));
  for (const claims of [{...otp,session_id:session(owner)},{...otp,email:mail(other)},
    {amr:[{method:'password'},{method:'otp'}]},{amr:[]},{amr:null},
    {amr:[{method:'recovery'}]},{amr:[{method:'email_change'}]},{amr:[{}]},
    {amr:[{method:'magiclink'},{method:'password'}]},
    {amr:[{method:'email/signup'},{method:'recovery'}]},
    {amr:[{method:'magiclink'},{method:'otp'}]},{amr:{method:'magiclink'}}]) {
    await login(buyer,claims);
    assert.equal(await identity(),null);
  }
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='paused'");
  await login(buyer,otp);
  assert.equal(await identity(),null);
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  await db.query("UPDATE auth.sessions SET created_at=now()-interval '31 minutes' WHERE user_id=$1",[buyer]);
  await login(buyer,otp);
  assert.equal(await identity(),null);
  await operator();
  await db.query('DELETE FROM auth.sessions WHERE user_id=$1',[buyer]);
  await login(buyer,otp);
  assert.equal(await identity(),null);
  await db.exec('SET ROLE anon');
  await denied(() => identity());
});

const addresses = (action='list',revision=null,value=null,domain=null) =>
  one('SELECT vault_addresses_v1($1,$2,$3,$4) v',[action,revision,value,domain]);
async function addressShop(configured=true) {
  if (configured) await db.exec("INSERT INTO rarebits_internal.vault_address_settings(suffix) VALUES('shop.test')");
  await login(owner);
  await db.exec("SELECT vault_manage_v1(auth.uid(),'create')");
}
async function secondAddressShop() {
  await operator();
  const token=await invite(mail(other));
  await login(other);
  assert.equal(await accept(token),true);
  await db.exec("SELECT vault_manage_v1(auth.uid(),'create')");
}

scenario('address registry starts empty and never publishes a draft',async()=>{
  await addressShop(false);
  assert.deepEqual(await addresses(),{configured:false,suffix:null,revision:0,domains:[],slug:null,primary_domain_id:null});
  await denied(()=>addresses('reserve',0,'vault'),/not configured/);
  await operator();
  await db.exec("INSERT INTO rarebits_internal.vault_address_settings(suffix) VALUES('shop.test')");
  await login(owner);
  await denied(()=>addresses('add',0,'custom.test'),/Reserve slug/);
  const first=await addresses('reserve',0,' VaUlt ');
  assert.equal(first.suffix,'shop.test');
  assert.equal(first.slug,'vault');
  assert.equal(first.revision,1);
  assert.equal(first.domains.length,1);
  assert.equal(first.domains[0].hostname,'vault.shop.test');
  assert.equal(first.domains[0].state,'pending');
  assert.equal(await one("SELECT vault_inventory_v1(auth.uid())->>'state' v"),'draft');
  await denied(()=>addresses('reserve',1,'other'),/already reserved/);
  await denied(()=>addresses('detach',1,null,first.domains[0].id),/protected/);
  await denied(()=>addresses('primary',1,null,first.domains[0].id),/not active/);
  assert.deepEqual(await addresses(),first);
});

scenario('address RPC requires a seller session and private tables stay closed',async()=>{
  await addressShop();
  await denied(()=>addresses('activate',0,'shop'),/Invalid address/);
  await denied(()=>addresses('reserve',null,'vault'),/Stale/);
  await denied(()=>addresses('reserve',0,'vault',owner),/Invalid address/);
  await login(owner,{amr:[{method:'oauth'}]});
  await denied(()=>addresses(),/seller required/);
  await login(buyer);
  await denied(()=>addresses(),/seller required/);
  for(const role of ['authenticated','anon','service_role']){
    await db.exec('SET ROLE '+role);
    if(role!=='authenticated') await denied(()=>addresses());
    for(const table of ['vault_domains','vault_store_addresses','vault_address_settings','vault_address_events','vault_domain_challenges']){
      await denied(()=>db.exec('SELECT * FROM rarebits_internal.'+table));
    }
    await denied(()=>db.exec('SELECT rarebits_internal.expire_vault_domain_claims()'));
  }
});

scenario('slug and domain validation rejects reserved names and ambiguous hosts',async()=>{
  await addressShop();
  for(const name of ['','ab','a'.repeat(41),'WWW','app','api','AUTH','admin','help','staging','dev-demo',
    'staging-vault','-my','my-','a b','a.b','a_b','kédai','xn--vault','demo\n']){
    await denied(()=>addresses('reserve',0,name),/Invalid slug/);
  }
  await addresses('reserve',0,'a-1');
  for(const value of ['shop.test','www.shop.test','a.b.shop.test','127.0.0.1','localhost','a:80','abc.test:443',
    'foo.test/','https://custom.test','*.test','abc.test.','abc..test','a@b.test','-foo.test',
    'a-.test','a'.repeat(64)+'.test','xn--abc.test','ké.test','abc.test\n']){
    await denied(()=>addresses('add',1,value),/Invalid custom/);
  }
  assert.equal((await addresses()).revision,1);
});

scenario('domain ownership, primary selection, revocation and quarantine stay isolated',async()=>{
  await addressShop();
  const platform=(await addresses('reserve',0,'vault')).domains[0].id;
  const a=await addresses('add',1,' Koleksi.TEST ');
  assert.equal(a.domains.find(d=>d.id===a.domain_id).hostname,'koleksi.test');
  await denied(()=>addresses('primary',2,null,a.domain_id),/not active/);
  await denied(()=>addresses('add',1,'other.test'),/Stale/);
  await secondAddressShop();
  await denied(()=>addresses('reserve',0,'VAULT'),/Address unavailable/);
  assert.equal((await addresses()).revision,0);
  await addresses('reserve',0,'kedai-ali');
  await denied(()=>addresses('add',1,'koleksi.test'),/Address unavailable/);
  for(const action of ['primary','renew','detach']) await denied(()=>addresses(action,1,null,a.domain_id),/Domain unavailable/);
  assert.equal((await addresses()).domains.length,1);
  await operator();
  // Only the trusted checker can validate the address.
  await denied(()=>db.query("UPDATE rarebits_internal.vault_domains SET state='active' WHERE id=$1",[a.domain_id]),/check constraint/);
  await observe(db,platform,'vault.shop.test',2);
  await observe(db,a.domain_id,'koleksi.test',3,{txt:a.challenge});
  await denied(()=>db.query("UPDATE rarebits_internal.vault_store_addresses SET primary_domain_id=$1 WHERE slug='kedai-ali'",[a.domain_id]),/foreign key/);
  await login(owner);
  assert.equal((await addresses('primary',4,null,a.domain_id)).primary_domain_id,a.domain_id);
  assert.equal((await addresses('primary',5,null,platform)).primary_domain_id,null);
  await addresses('primary',6,null,a.domain_id);
  const after=await addresses('detach',7,null,a.domain_id);
  assert.equal(after.revision,8);
  assert.equal(after.primary_domain_id,null);
  assert.deepEqual(after.domains.map(d=>d.id),[platform]);
  await login(other);
  await denied(()=>addresses('add',1,'koleksi.test'),/Address unavailable/);
});

scenario('server directory resolves active hosts only, with no seller or cross-shop fallback',async()=>{
  await addressShop();
  await addresses('reserve',0,'vault');
  const custom=await addresses('add',1,'koleksi.test');
  await secondAddressShop();
  await addresses('reserve',0,'kedai-ali');
  const a='vault.shop.test', b='kedai-ali.shop.test', alias='koleksi.test';
  const resolve=host=>one('SELECT public.vault_resolve_host_v1($1) v',[host]);
  await denied(()=>resolve(a));
  await operator();
  await db.exec('SET ROLE anon');
  await denied(()=>resolve(a));
  await operator();
  const id=uid=>one('SELECT public_id v FROM rarebits_internal.vault_stores WHERE user_id=$1',[uid]);
  const first=await id(owner), second=await id(other);
  assert.notEqual(first,second);
  const platformId=host=>one('SELECT id v FROM rarebits_internal.vault_domains WHERE hostname=$1',[host]);
  await observe(db,await platformId(a),a,2);
  await observe(db,await platformId(b),b,1);
  assert.equal(await resolve(a),null); // Draft
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'; SET ROLE service_role");
  for(const host of [null,alias,'unknown.test','app.shop.test','VAULT.shop.test',a+'.',a+':80','https://'+a]){
    assert.equal(await resolve(host),null);
  }
  const route={public_id:first,hostname:a,primary_host:a,revision:3};
  assert.deepEqual(await resolve(a),route);
  const independent={public_id:second,hostname:b,primary_host:b,revision:2};
  assert.deepEqual(await resolve(b),independent);
  await operator();
  await observe(db,custom.domain_id,alias,3,{txt:custom.challenge,certificate:null});
  assert.equal(await resolve(alias),null);
  await observe(db,custom.domain_id,alias,4,{txt:custom.challenge});
  assert.deepEqual(await resolve(alias),{...route,hostname:alias,revision:5});
  await login(owner);
  await addresses('primary',5,null,custom.domain_id);
  await operator();
  assert.deepEqual(await resolve(a),{...route,primary_host:alias,revision:6});
  assert.deepEqual(await resolve(alias),{...route,hostname:alias,primary_host:alias,revision:6});
  await db.query("UPDATE rarebits_internal.vault_stores SET state='paused' WHERE user_id=$1",[owner]);
  assert.equal(await resolve(alias),null);
  assert.equal(await resolve(a),null);
  assert.deepEqual(await resolve(b),independent);
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  await denied(()=>observe(db,custom.domain_id,alias,6,{txt:null}),/Stale address revision/);
  await observe(db,custom.domain_id,alias,7,{txt:null});
  assert.equal(await resolve(alias),null);
  assert.deepEqual(await resolve(a),{...route,revision:8});
  await db.exec("UPDATE rarebits_internal.vault_address_settings SET suffix='new.test'");
  assert.equal(await resolve(a),null);
  await db.exec("DELETE FROM rarebits_internal.vault_address_settings");
  assert.equal(await resolve(b),null);
});

scenario('active alias without a usable primary cannot serve another store',async()=>{
  await addressShop();
  await addresses('reserve',0,'vault');
  const custom=await addresses('add',1,'koleksi.test');
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  await observe(db,custom.domain_id,'koleksi.test',2,{txt:custom.challenge});
  assert.equal(await one("SELECT vault_resolve_host_v1('koleksi.test') v"),null);
});

scenario('domain invites and order reads require current primary, revision and verified buyer',async()=>{
  await addressShop();
  const platform=(await addresses('reserve',0,'vault')).domains[0].id;
  const alias=await addresses('add',1,'koleksi.test');
  const client=await one("INSERT INTO clients(user_id,name,email) VALUES(auth.uid(),'Customer',$1) RETURNING id v",[mail(buyer)]);
  const issue=revision=>one("SELECT vault_invite_v1($1,'issue','email',$2,$3) v",[client,mail(buyer),revision]);
  const primary='vault.shop.test', custom='koleksi.test';
  const issuer='https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  await secondAddressShop();
  const otherPlatform=(await addresses('reserve',0,'kedai-ali')).domains[0].id;
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  const shop=uid=>one('SELECT public_id v FROM rarebits_internal.vault_stores WHERE user_id=$1',[uid]);
  const a=await shop(owner), b=await shop(other);
  await login(owner);
  await denied(()=>issue(2),/scope unavailable/);
  await operator();
  await observe(db,platform,primary,2);
  await observe(db,alias.domain_id,custom,3,{txt:alias.challenge});
  await observe(db,otherPlatform,'kedai-ali.shop.test',1);
  await login(owner);
  assert.equal((await one("SELECT vault_invite_v1($1,'status') v",[client])).scoped,true);
  await denied(()=>issue(null),/scope unavailable/);
  const initial=await issue(4);
  assert.equal(initial.hostname,primary);
  assert.equal(initial.revision,4);
  const redeem=(token,host,revision,store=a)=>one(
    "SELECT vault_buyer_v2($1,$2,$3,NULL,$4,NULL,$5,$6,$7) v",
    [store,issuer,buyer,mail(buyer),token,host,revision]);
  const read=(host,rev)=>one('SELECT vault_buyer_orders_v2($1,$2,$3,$4,$5) v',[a,issuer,buyer,host,rev]);
  await denied(()=>read(primary,4));
  await db.exec('SET ROLE service_role');
  await denied(()=>redeem(initial.token,null,null),/scope unavailable/);
  await denied(()=>redeem(initial.token,custom,4),/scope unavailable/);
  await denied(()=>redeem(initial.token,primary,4,b),/scope unavailable/);
  await denied(()=>redeem(initial.token,'kedai-ali.shop.test',2,b),/no rows/);
  await denied(()=>one("SELECT vault_buyer_v1($1,$2,$3,'Demo',$4) v",[a,issuer,buyer,mail(buyer)]));
  await login(owner);
  await addresses('primary',4,null,alias.domain_id);
  await db.exec('SET ROLE service_role');
  await denied(()=>redeem(initial.token,primary,4),/scope unavailable/);
  await denied(()=>redeem(initial.token,custom,5),/unavailable/);
  await login(owner);
  const fresh=await issue(5);
  await denied(()=>issue(4),/scope unavailable/);
  assert.equal(fresh.hostname,custom);
  assert.equal(fresh.revision,5);
  await db.exec('SET ROLE service_role');
  assert.deepEqual(await redeem(fresh.token,custom,5),{state:'linked'});
  await denied(()=>redeem(fresh.token,custom,5),/no rows/);
  assert.deepEqual((await read(custom,5)).orders,[]);
  await denied(()=>read(primary,5),/scope unavailable/);
  await denied(()=>read(null,null),/scope unavailable/);
  await operator();
  await db.query("UPDATE rarebits_internal.vault_stores SET state='paused' WHERE public_id=$1",[a]);
  await db.query("UPDATE rarebits_internal.vault_stores SET state='active' WHERE public_id=$1",[a]);
  await db.exec('SET ROLE service_role');
  await denied(()=>read(custom,5),/scope unavailable/);
  assert.deepEqual((await read(custom,6)).orders,[]);
  await operator();
  assert.equal(await one("SELECT client_id v FROM rarebits_internal.vault_buyers WHERE shop=$1",[a]),client);
});

scenario('domain checker requires trusted evidence, current host, revision and unused TXT',async()=>{
  await addressShop();
  await addresses('reserve',0,'vault');
  const old=await addresses('add',1,'koleksi.test');
  const id=old.domain_id;
  const fresh=await addresses('renew',2,null,id);
  const check=(txt,revision=3,host='koleksi.test')=>observe(db,id,host,revision,{txt});
  for (const role of ['authenticated','anon','service_role']) {
    await operator();
    await db.exec('SET ROLE '+role);
    await denied(()=>check(fresh.challenge));
  }
  await operator();
  await denied(()=>check(old.challenge,2),/Stale address revision/);
  await denied(()=>check(fresh.challenge,3,'wrong.test'),/Unavailable domain/);
  await denied(()=>check(undefined),/Incomplete observation/);
  assert.equal(await check(old.challenge),'pending');
  assert.equal(await one('SELECT used_at IS NULL v FROM rarebits_internal.vault_domain_challenges'),true);
  await db.exec("UPDATE rarebits_internal.vault_domain_challenges SET expires_at=now()-interval '1 second'");
  assert.equal(await check(fresh.challenge),'expired');
  assert.equal(await one('SELECT rarebits_internal.expire_vault_domain_claims() v'),1);
  await denied(()=>check(fresh.challenge),/Unavailable domain/);
});

scenario('DNS target and certificate gate publication, loss of TXT quarantines only the affected shop',async()=>{
  await addressShop();
  const platform=(await addresses('reserve',0,'vault')).domains[0].id;
  const custom=await addresses('add',1,'koleksi.test');
  const id=custom.domain_id;
  const host='koleksi.test', base='vault.shop.test';
  const resolve=hostname=>one('SELECT public.vault_resolve_host_v1($1) v',[hostname]);
  const check=(revision,options)=>observe(db,id,host,revision,{txt:custom.challenge,...options});
  await secondAddressShop();
  const otherPlatform=(await addresses('reserve',0,'kedai-ali')).domains[0].id;
  await operator();
  assert.equal(await observe(db,otherPlatform,'kedai-ali.shop.test',1),'active');
  assert.equal(await observe(db,platform,base,2),'active');
  assert.equal(await check(3,{target:'wrong.test'}),'verified');
  const used=await one('SELECT used_at::text v FROM rarebits_internal.vault_domain_challenges');
  assert.ok(used);
  await login(owner);
  const pending=(await addresses()).domains.find(row=>row.id===id);
  assert.equal(pending.target_ok,false);
  assert.equal(pending.expires_at,null);
  await denied(()=>addresses('primary',4,null,id),/not active/);
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  for(const certificate of [null,{host:base,trusted:true,days:1},{host,trusted:false,days:1},{host,trusted:true,days:-1}]){
    assert.equal(await check(4,{certificate}),'verified');
    assert.equal(await resolve(host),null);
  }
  assert.equal(await check(4,{}),'active');
  assert.equal(await one('SELECT used_at::text v FROM rarebits_internal.vault_domain_challenges'),used);
  assert.equal(await one("SELECT valid_until<=checked_at+interval '24 hours' v FROM rarebits_internal.vault_domains WHERE kind='custom'"),true);
  await login(owner);
  await addresses('primary',5,null,id);
  await operator();
  assert.equal((await resolve(base)).primary_host,host);
  assert.equal(await check(6,{certificate:null}),'verified');
  assert.equal(await resolve(host),null);
  assert.equal((await resolve(base)).primary_host,base);
  assert.equal(await check(7,{}),'active');
  assert.equal((await resolve(host)).primary_host,base);
  await login(owner);
  await addresses('primary',8,null,id);
  await operator();
  assert.equal(await check(9,{txt:null}),'quarantined');
  assert.equal(await resolve(host),null);
  assert.equal((await resolve(base)).primary_host,base);
  assert.equal((await resolve('kedai-ali.shop.test')).primary_host,'kedai-ali.shop.test');
  await denied(()=>check(10,{}),/Unavailable domain/);
  await login(owner);
  assert.equal((await addresses()).domains.find(d=>d.id===id).state,'quarantined');
  await denied(()=>addresses('renew',10,null,id),/Domain unavailable/);
  await login(other);
  await denied(()=>addresses('add',2,host),/Address unavailable/);
});

scenario('short certificate caps routing, inconclusive reads preserve the prior deadline',async()=>{
  await addressShop();
  await addresses('reserve',0,'vault');
  const host='koleksi.test';
  const {domain_id:id,challenge:txt}=await addresses('add',1,host);
  await operator();
  const certificate={host,trusted:true,days:1/24};
  assert.equal(await observe(db,id,host,2,{txt,certificate}),'active');
  const deadline=()=>one('SELECT valid_until::text v FROM rarebits_internal.vault_domains WHERE id=$1',[id]);
  const initial=await deadline();
  assert.equal(await one(`SELECT valid_until-checked_at BETWEEN interval '59 minutes' AND interval '61 minutes' v
    FROM rarebits_internal.vault_domains WHERE id=$1`,[id]),true);
  await denied(()=>observe(db,id,host,3),/Incomplete observation/);
  assert.equal(await deadline(),initial);
  assert.equal(await observe(db,id,host,3,{txt,target:'wrong.test'}),'verified');
  assert.equal(await deadline(),null);
  assert.equal(await one('SELECT target_ok v FROM rarebits_internal.vault_domains WHERE id=$1',[id]),false);
});

scenario('expired checks stop both routes and stale evidence cannot restore a domain',async()=>{
  await addressShop();
  const platform=(await addresses('reserve',0,'vault')).domains[0].id;
  const custom=await addresses('add',1,'koleksi.test');
  const host='koleksi.test',base='vault.shop.test';
  await operator();
  await observe(db,platform,base,2);
  await observe(db,custom.domain_id,host,3,{txt:custom.challenge});
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  await denied(()=>db.query(`SELECT rarebits_internal.apply_vault_domain_check(id,hostname,4,checked_at,NULL,true,clock_timestamp()+interval '1 day')
    FROM rarebits_internal.vault_domains WHERE kind='platform'`),/Stale observation/);
  await db.exec("UPDATE rarebits_internal.vault_domains SET checked_at=now()-interval '2 days',valid_until=now()-interval '1 hour' WHERE kind='platform'");
  for (const name of [base,host]) assert.equal(await one('SELECT vault_resolve_host_v1($1) v',[name]),null);
  await login(owner);
  await denied(()=>addresses('primary',4,null,platform),/not active/);
  await operator();
  assert.equal(await observe(db,platform,base,4),'active');
  assert.equal((await one('SELECT vault_resolve_host_v1($1) v',[host])).revision,5);
});

scenario('domain challenge rotates, stays private and expires only unverified claims',async()=>{
  await addressShop();
  await addresses('reserve',0,'vault');
  const first=await addresses('add',1,'myshop.test');
  const renewed=await addresses('renew',2,null,first.domain_id);
  assert.match(renewed.challenge,/^[a-f0-9]{64}$/);
  assert.notEqual(renewed.challenge,first.challenge);
  assert.equal((await addresses()).challenge,undefined);
  await operator();
  assert.equal(await one("SELECT proof_hash=sha256(convert_to($1,'UTF8')) v FROM rarebits_internal.vault_domain_challenges",[renewed.challenge]),true);
  assert.equal(await one('SELECT rarebits_internal.expire_vault_domain_claims() v'),0);
  await db.exec("UPDATE rarebits_internal.vault_domain_challenges SET expires_at=now()-interval '1 second'");
  assert.equal(await one('SELECT rarebits_internal.expire_vault_domain_claims() v'),1);
  assert.equal(await one('SELECT rarebits_internal.expire_vault_domain_claims() v'),0);
  assert.equal(await one('SELECT count(*)::int v FROM rarebits_internal.vault_address_events'),4);
  await login(owner);
  assert.equal((await addresses()).revision,4);
  assert.equal((await addresses()).domains.length,1);
  await secondAddressShop();
  await addresses('reserve',0,'kedai-ali');
  const fresh=await addresses('add',1,'myshop.test');
  assert.notEqual(fresh.domain_id,first.domain_id);
  assert.equal((await addresses('detach',2,null,fresh.domain_id)).domains.length,1);
});

async function checkoutShops() {
  const invitation = await invite(mail(other));
  await login(other);
  assert.equal(await accept(invitation),true);
  const shops = [];
  for (const seller of [owner,other]) {
    await login(seller);
    await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
      VALUES(auth.uid(),'Robot','tersedia',3,5,31,'RB-101'); ${publish}`);
    const shop = await one("SELECT vault_inventory_v1(auth.uid())->>'public_id' v");
    await operator();
    const variant = await one('SELECT id v FROM rarebits_internal.vault_listings WHERE user_id=$1',[seller]);
    const policy = {version:1,pickup:true,freeEnabled:false,aboveSen:15000,zones:Object.fromEntries(
      ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:false,rateSen:800}]))};
    await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[seller,policy]);
    shops.push({seller,shop,variant});
  }

  return shops;
}

scenario('domain checkout pins a hold to its original address revision until expiry',async()=>{
  const [a,b]=await domainCheckoutShops();
  const id=await one('SELECT gen_random_uuid() v');
  const line={variant_id:a.variant,qty:1,price_sen:3100};
  const quote=(action,cart=null,host=a.host,revision=2)=>one(
    'SELECT vault_checkout_quote_v1($1,$2,$3,$4,$5,$6) v',[action,a.shop,id,cart,host,revision]);
  await login(owner);
  await denied(()=>quote('reserve',[line]));
  await db.exec('SET ROLE service_role');
  await denied(()=>one("SELECT vault_checkout_v1('reserve',$1,$2,$3) v",[a.shop,id,[line]]));
  await denied(()=>one("SELECT vault_checkout_order_v1($1,$2,'status',NULL) v",[a.shop,id]));
  await denied(()=>quote('reserve',[line],b.host),/scope unavailable/);
  await denied(()=>quote('reserve',[line],null,null),/scope unavailable/);
  await denied(()=>quote('reserve',[line,{...line,variant_id:b.variant}]),/missing listing|offer changed/);
  assert.equal((await quote('reserve',[line])).state,'held');
  assert.equal((await quote('reserve',[line])).state,'held');
  await login(owner);
  assert.equal(await one("SELECT quantity_reserved v FROM items WHERE sku='RB-101'"),1);
  await addresses('add',2,'other.test');
  await db.exec('SET ROLE service_role');
  await denied(()=>quote('cancel'),/scope unavailable/);
  for(const action of ['reserve','status','cancel']) {
    await denied(()=>quote(action,action==='reserve'?[line]:null,a.host,3),/Checkout address changed/);
  }
  await denied(()=>one("SELECT vault_checkout_order_v2($1,$2,'cancel',NULL,NULL,NULL,NULL,$3,3) v",
    [a.shop,id,a.host]),/Checkout address changed/);
  await operator();
  await db.query("UPDATE rarebits_internal.vault_checkouts SET expires_at=now()-interval '1 second' WHERE shop=$1",[a.shop]);
  assert.equal(await one('SELECT rarebits_internal.expire_checkouts() v'),1);
  assert.equal(await one('SELECT sum(quantity_reserved)::int v FROM items'),0);
});

async function domainCheckoutShops(){
  const shops=await checkoutShops();
  await db.exec("INSERT INTO rarebits_internal.vault_address_settings(suffix) VALUES('shop.test')");
  for(const [i,row] of shops.entries()){
    await login(row.seller);
    const slug=i?'kedai-ali':'vault';
    const platform=await addresses('reserve',0,slug);
    row.host=slug+'.shop.test';
    await operator();
    await observe(db,platform.domains[0].id,row.host,1);
  }
  return shops;
}

scenario('domain sales, duplicate events, refunds and buyer receipts reconcile per seller',async()=>{
  const shops=await domainCheckoutShops();
  const issuer='https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const request=await one('SELECT gen_random_uuid() v');
  // Synthetic provider records in this rolled-back fixture only. No demo
  // authorisation, external provider, public event grant or payment endpoint.
  await db.exec(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
    RESET request.jwt.claim.sub; SET request.jwt.claims='{"role":"service_role"}'; SET ROLE service_role`);
  const history=async row=>(await one("SELECT vault_buyer_orders_v2($1,$2,$3,$4,2) v",
    [row.shop,issuer,buyer,row.host])).orders;
  for(const [i,row] of shops.entries()){
    const {shop,host,variant}=row;
    assert.deepEqual(await one("SELECT vault_test_payment_v1($1,NULL,NULL,'ready') v",[shop]),{enabled:false});
    await one("SELECT vault_buyer_v2($1,$2,$3,'Demo',$4,NULL,NULL,$5,2) v",[shop,issuer,buyer,mail(buyer),host]);
    const qty=i+1;
    const amount=qty*3100;
    await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3,$4,2) v",
      [shop,request,[{variant_id:variant,qty,price_sen:3100}],host]);
    const recipient={method:'pickup',name:'Demo',phone:'0123456789',email:mail(buyer)};
    const confirm=origin=>one("SELECT vault_checkout_order_v2($1,$2,'confirm',$3,'pickup',$4,$5,$6,2) v",
      [shop,request,buyer,amount,recipient,origin]);
    await denied(()=>confirm(shops[1-i].host),/scope unavailable/);
    assert.equal((await confirm(host)).order.total_sen,amount);
    assert.equal((await confirm(host)).order.linked,true);
    await denied(()=>one("SELECT vault_checkout_quote_v1('cancel',$1,$2,NULL,$3,2) v",
      [shop,request,host]),/Use order status/);
    await denied(()=>one("SELECT vault_checkout_order_v2($1,$2,'cancel',NULL,NULL,NULL,NULL,$3,2) v",
      [shop,request,host]),/different buyer/);
    const orders=await history(row);
    assert.equal(orders.length,1);
    row.id=orders[0].order_id;
    row.paid={kind:'paid',order_id:row.id,session_id:'cs_test_Lab'+i,payment_id:'pi_Lab'+i,currency:'MYR',amount_sen:amount};
    await denied(()=>one("SELECT vault_stripe_event_v1($1,'evt_Lab',$2) v",[shop,row.paid]),/Demo event unavailable/);
  }
  await operator();
  const [a,b]=shops;
  assert.notEqual(a.id,b.id);
  for(const {shop,id,paid} of shops){
    const deadline=await one(`UPDATE rarebits_internal.vault_orders SET test_session_deadline=
      floor(extract(epoch FROM created_at))::bigint+1850 WHERE id=$1 RETURNING test_session_deadline::int v`,[id]);
    const {session_id,order_id,amount_sen,currency}=paid;
    await one("SELECT vault_order_v1($1,$2,'bind',$3) v",
      [shop,request,{session_id,order_id,amount_sen,currency,expires_at:deadline}]);
  }
  const emit=(row,id,payload)=>one("SELECT rarebits_internal.vault_stripe_event_v1($1,$2,$3) v",[row.shop,id,payload]);
  await denied(()=>emit(b,'evt_A',a.paid),/no rows/);
  await emit(a,'evt_A',a.paid);
  await emit(a,'evt_A',a.paid);
  await denied(()=>emit(b,'evt_A',b.paid),/event conflict/);
  assert.equal((await history(b))[0].state,'held');
  await emit(b,'evt_B',b.paid);
  const refund={kind:'refund',payment_id:a.paid.payment_id,refund_id:'re_Lab',amount_sen:500,currency:'MYR'};
  await denied(()=>emit(b,'evt_R',refund),/no rows/);
  await emit(a,'evt_R',refund);
  await emit(a,'evt_R2',refund);
  for(const [i,row] of shops.entries()){
    await operator();
    await db.exec('SET ROLE service_role');
    const orders=await history(row);
    const state=i?'paid':'partially_refunded';
    assert.deepEqual(orders.map(o=>[o.order_id,o.state,o.refunded_sen]),[[row.id,state,i?0:500]]);
    await login(row.seller);
    const list=await one('SELECT vault_seller_orders_v2() v');
    assert.deepEqual(list.orders.map(o=>[o.order_id,o.state]),[[row.id,state]]);
    assert.equal(await one("SELECT count(*)::int v FROM invoices"),1);
    assert.equal(await one("SELECT (final_total*100)::int v FROM invoices"),i?6200:2600);
    assert.equal(await one("SELECT count(*)::int v FROM transactions"),i?1:2);
    assert.equal(await one("SELECT (balance*100)::int v FROM wallets WHERE account_type='Business'"),i?6200:6300);
    assert.equal(await one("SELECT quantity v FROM items WHERE sku='RB-101'"),i?1:2);
    assert.equal(await one("SELECT quantity_reserved v FROM items WHERE sku='RB-101'"),0);
  }
});

scenario('two shops keep the same buyer, SKU and checkout request separate', async () => {
  const issuer = 'https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const shops=await checkoutShops();
  // Reuse the request ID deliberately. A retry must only resolve inside its own shop.
  const request = await one('SELECT gen_random_uuid() v');
  const history = shop => one('SELECT vault_buyer_orders_v2($1,$2,$3) v',[shop,issuer,buyer]);
  await db.exec('SET ROLE service_role');
  for (const [i,{shop,variant}] of shops.entries()) {
    const linked = await one("SELECT vault_buyer_v2($1,$2,$3,'Demo',$4,NULL,NULL) v",
      [shop,issuer,buyer,mail(buyer)]);
    assert.equal(linked.state,'linked');
    assert.deepEqual((await history(shop)).orders,[]);
    const qty = i+1;
    await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",
      [shop,request,[{variant_id:variant,qty,price_sen:3100}]]);
    const recipient = {method:'pickup',name:'Demo',phone:'0123456789',email:mail(buyer)};
    const result = await one("SELECT vault_checkout_order_v2($1,$2,'confirm',$3,'pickup',$4,$5) v",
      [shop,request,buyer,qty*3100,recipient]);
    assert.equal(result.order.linked,true);
  }
  await one("SELECT vault_checkout_order_v2($1,$2,'cancel',$3) v",[shops[0].shop,request,buyer]);
  const orders = [];
  for (const {shop} of shops) {
    const data = await history(shop);
    assert.equal(data.orders.length,1);
    orders.push(data.orders[0]);
  }
  assert.notEqual(orders[0].order_id,orders[1].order_id);
  assert.deepEqual(orders.map(row=>[row.total_sen,row.state]),[[3100,'cancelled'],[6200,'held']]);
  for (const [i,{seller}] of shops.entries()) {
    await login(seller);
    const list = await one('SELECT vault_seller_orders_v1() v');
    assert.deepEqual(list.orders.map(row=>row.order_id),[orders[i].order_id]);
    assert.equal(await one("SELECT quantity_reserved v FROM items WHERE sku='RB-101'"),i===0?0:2);
    assert.equal(await one('SELECT count(*)::int v FROM clients WHERE email=$1',[mail(buyer)]),1);
  }
});

scenario('confirmed orders retain private recipient and line snapshots for the owning seller only', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
    VALUES(auth.uid(),'Robot','tersedia',5,5,31,'RB-101'); ${publish}`);
  await operator();
  const shop = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  const variant = await one('SELECT id v FROM rarebits_internal.vault_listings');
  const request = await one('SELECT gen_random_uuid() v');
  const cart = [{variant_id:variant,qty:2,price_sen:3100}];
  const policy = {version:1,pickup:true,freeEnabled:true,aboveSen:15000,zones:Object.fromEntries(
    ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:zone==='peninsula',rateSen:zone==='peninsula'?800:1500}]))};
  await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[owner,policy]);
  const pickup = {method:'pickup',name:'Recipient',phone:'0123456789',email:''};
  const delivery = {...pickup,method:'delivery',address:'Test road',city:'Kuching',postcode:'93000',state:'Sarawak'};
  const confirm = (recipient,zone='sarawak',amount=7700,id=request) =>
    one("SELECT vault_checkout_order_v2($1,$2,'confirm',NULL,$3,$4,$5) v",[shop,id,zone,amount,recipient]);
  const list = () => one('SELECT vault_seller_orders_v1() v');
  const detail = id => one('SELECT vault_seller_orders_v1($1) v',[id]);
  const reserve = id => one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",[shop,id,cart]);
  await db.exec('SET ROLE anon');
  await denied(list);
  await denied(()=>confirm(delivery));
  await db.exec('SET ROLE service_role');
  await reserve(request);
  await denied(list);
  for (const invalid of [null,{}, {...delivery,name:null},{...delivery,email:'bad'},{...delivery,phone:'1'},
    {...delivery,postcode:'1234'},{...delivery,address:''},{...delivery,state:'Unknown'},{...delivery,extra:true}]) {
    await denied(()=>confirm(invalid),/invalid/);
  }
  await denied(()=>confirm(delivery,'peninsula',7000),/destination/);
  await denied(()=>confirm({...pickup,address:'unexpected'},'pickup',6200),/unexpected address/);
  assert.equal((await confirm(delivery,'sarawak',7000)).requote,true);
  await login(owner);
  assert.deepEqual((await list()).orders,[]);
  await denied(()=>confirm(delivery));
  await db.exec('SET ROLE service_role');
  const result = await confirm(delivery);
  assert.equal(result.order.total_sen,7700);
  assert.equal(result.order.linked,false);
  assert.doesNotMatch(JSON.stringify(result),/Recipient|Kuching|0123456789/);
  await denied(()=>confirm({...delivery,name:'Someone else'}),/order conflict/);
  assert.deepEqual((await confirm(delivery)).order,result.order);
  const second = await one('SELECT gen_random_uuid() v');
  await reserve(second);
  await confirm(pickup,'pickup',6200,second);
  await one("SELECT vault_checkout_order_v2($1,$2,'cancel',NULL) v",[shop,request]);
  await one("SELECT vault_checkout_order_v2($1,$2,'cancel',NULL) v",[shop,second]);
  await operator();
  await db.exec("UPDATE items SET name='Renamed' WHERE sku='RB-101'");
  await login(owner);
  await denied(()=>db.exec('SELECT * FROM rarebits_internal.vault_order_details'));
  const summary = await list();
  assert.equal(summary.orders.length,2);
  assert.doesNotMatch(JSON.stringify(summary),/recipient|Recipient|Kuching|0123456789|lines|buyer_id/);
  const [collect,send] = summary.orders;
  assert.deepEqual((await detail(collect.order_id)).recipient,pickup);
  const order = await detail(send.order_id);
  assert.equal(order.state,'cancelled');
  assert.deepEqual(order.recipient,delivery);
  assert.equal(order.lines[0].name,'Robot');
  assert.equal(order.lines[0].qty,2);
  assert.equal(order.lines[0].price_sen,3100);
  await login(owner,{amr:[{method:'otp'}]});
  await denied(()=>detail(send.order_id),/seller required/);
  await login();
  await denied(list,/seller required/);
  await operator();
  const token = await invite();
  await login();
  assert.equal(await accept(token),true);
  assert.deepEqual((await list()).orders,[]);
  assert.equal(await detail(send.order_id),null);
});

const enableDemo = shop => db.query(`INSERT INTO rarebits_internal.vault_demo_scope(store_id,seller_id,enabled)
  SELECT id,user_id,true FROM rarebits_internal.vault_stores WHERE public_id=$1`,[shop]);

scenario('demo checkout is opt-in for one fixed shop, without a shared seller fallback',async()=>{
  await addressShop();
  await secondAddressShop();
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_stores SET state='active'");
  const shop=uid=>one('SELECT public_id v FROM rarebits_internal.vault_stores WHERE user_id=$1',[uid]);
  const a=await shop(owner), b=await shop(other);
  const ready=store=>one("SELECT vault_test_payment_v1($1,NULL,NULL,'ready') v",[store]);
  const start=store=>one("SELECT vault_test_payment_v1($1,gen_random_uuid(),NULL,'start') v",[store]);
  assert.deepEqual(await ready(a),{enabled:false});
  await denied(()=>start(a),/Demo checkout unavailable/);
  await enableDemo(a);
  await denied(()=>enableDemo(b),/unique constraint/);
  await denied(()=>db.exec("DELETE FROM rarebits_internal.vault_demo_scope"),/identity is fixed/);
  await denied(()=>db.query("UPDATE rarebits_internal.vault_demo_scope SET seller_id=$1",[other]),/identity is fixed/);
  for(const role of ['anon','authenticated','service_role']){
    await operator();
    await db.exec('SET ROLE '+role);
    await denied(()=>db.exec('SELECT * FROM rarebits_internal.vault_demo_scope'));
    await denied(()=>db.exec('UPDATE rarebits_internal.vault_demo_scope SET enabled=true'));
    await denied(()=>one("SELECT vault_event_v1('evt_demo','{}') v"));
    await denied(()=>one("SELECT vault_order_v1($1,gen_random_uuid(),'status') v",[a]));
    await denied(()=>one("SELECT rarebits_internal.vault_test_payment_v1($1,NULL,NULL,'start') v",[a]));
    if(role!=='service_role') await denied(()=>ready(a));
  }
  assert.deepEqual(await ready(a),{enabled:true});
  assert.deepEqual(await ready(b),{enabled:false});
  await denied(()=>start(b),/Demo checkout unavailable/);
  await denied(()=>one("SELECT vault_stripe_event_v1($1,'evt_Foreign','{}') v",[b]),/Demo event unavailable/);
  await operator();
  await db.query("UPDATE rarebits_internal.vault_stores SET state='paused' WHERE public_id=$1",[a]);
  assert.deepEqual(await ready(a),{enabled:false});
  await denied(()=>start(a),/Demo checkout unavailable/);
  for(const table of ['transactions','invoices','rarebits_internal.vault_events']){
    assert.equal(await one('SELECT count(*)::int v FROM '+table),0);
  }
});

scenario('Stripe test start is owner-scoped and only a matching bind extends a confirmed hold', async () => {
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
    VALUES(auth.uid(),'Robot','tersedia',5,5,31,'RB-102'); ${publish}`);
  await operator();
  const shop = await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  await enableDemo(shop);
  const variant = await one('SELECT id v FROM rarebits_internal.vault_listings');
  const request = await one('SELECT gen_random_uuid() v');
  const cart = [{variant_id:variant,qty:1,price_sen:3100}];
  const policy = {version:1,pickup:true,freeEnabled:true,aboveSen:15000,zones:Object.fromEntries(
    ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:zone==='peninsula',rateSen:800}]))};
  await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[owner,policy]);
  const pay = (action,session=null,who=null) =>
    one('SELECT vault_test_payment_v1($1,$2,$3,$4,$5) v',[shop,request,who,action,session]);
  await login(owner);
  await denied(()=>pay('start'));
  await db.exec('SET ROLE anon');
  await denied(()=>pay('start'));
  await db.exec('SET ROLE service_role');
  await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",[shop,request,cart]);
  await denied(()=>pay('start'),/missing order/);
  const confirmed = await one("SELECT vault_checkout_order_v2($1,$2,'confirm',NULL,'pickup',3100,$3) v",
    [shop,request,{name:'Guest',phone:'0123456789',email:'',method:'pickup'}]);
  await denied(()=>pay('start',null,buyer),/buyer unavailable/);
  await denied(()=>pay('start',{amount_sen:1}),/invalid payment/);
  await denied(()=>pay('bind',{}),/payment window closed/);
  const quote = await pay('start');
  assert.equal(quote.amount_sen,3100);
  assert.equal(quote.session_id,null);
  assert.deepEqual(await pay('start'),quote);
  assert.equal((await pay('status')).expires_at,confirmed.expires_at);
  const session = {session_id:'cs_test_Test123',amount_sen:3100,currency:'MYR',
    expires_at:quote.session_deadline,order_id:quote.order_id};
  for (const patch of [{amount_sen:1},{currency:'USD'},{expires_at:quote.session_deadline-1},{order_id:buyer}]) {
    await denied(()=>pay('bind',{...session,...patch}),/payment mismatch/);
  }
  await denied(()=>pay('bind',{...session,session_id:'cs_live_wrong'}),/invalid test session/);
  assert.equal((await pay('status')).bound,false);
  await pay('bind',session);
  await pay('bind',session);
  assert.equal((await pay('start')).session_id,session.session_id);
  const status = await pay('status');
  assert.equal(status.bound,true);
  assert.equal(Date.parse(status.expires_at),(quote.session_deadline+120)*1000);
  assert.doesNotMatch(JSON.stringify(status),/cs_test|Guest|0123456789/);
  await denied(()=>pay('bind',{...session,session_id:'cs_test_Other'}),/session conflict/);
  await denied(()=>one("SELECT vault_checkout_order_v2($1,$2,'cancel',NULL) v",[shop,request]),/expire provider/);
  await operator();
  for (const table of ['invoices','transactions','rarebits_internal.vault_events']) {
    assert.equal(await one('SELECT count(*)::int v FROM '+table),0);
  }
});

// Simulate PostgREST's service JWT after migrations 110–116, without a seller session.
for (const late of [false,true]) scenario(late ? 'expired test checkout and late payment require review' :
  'verified test events post one delivery, preserve buyer history and refund once',async()=>{
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
    VALUES(auth.uid(),'Robot','tersedia',5,5,31,'RB-103'); ${publish}`);
  await operator();
  const shop=await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  await enableDemo(shop);
  const variant=await one('SELECT id v FROM rarebits_internal.vault_listings');
  const request=await one('SELECT gen_random_uuid() v');
  const policy={version:1,pickup:true,freeEnabled:true,aboveSen:15000,zones:Object.fromEntries(
    ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:zone==='peninsula',rateSen:800}]))};
  await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[owner,policy]);
  const issuer='https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const read=(who=buyer)=>one('SELECT vault_payment_status_v1($1,$2,$3) v',[shop,request,who]);
  const event=(id,payload,store=shop)=>one('SELECT vault_stripe_event_v1($1,$2,$3) v',[store,id,payload]);
  const history=async()=> (await one('SELECT vault_buyer_orders_v2($1,$2,$3) v',[shop,issuer,buyer])).orders;
  await login(owner);
  await denied(()=>read());
  await denied(()=>event('evt_Test',{}));
  await db.exec('SET ROLE anon');
  await denied(()=>read());
  await denied(()=>event('evt_Test',{}));
  await operator();
  await db.exec(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$;
    RESET request.jwt.claim.sub; SET request.jwt.claims='{"role":"service_role"}'; SET ROLE service_role`);
  await one("SELECT vault_buyer_v2($1,$2,$3,'Demo',$4,NULL,NULL) v",[shop,issuer,buyer,mail(buyer)]);
  await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",[shop,request,[{variant_id:variant,qty:1,price_sen:3100}]]);
  const person={name:'Demo',phone:'0123456789',email:mail(buyer),method:'delivery',
    address:'Test road',city:'Ipoh',postcode:'30000',state:'Perak'};
  await one("SELECT vault_checkout_order_v2($1,$2,'confirm',$3,'peninsula',3900,$4) v",[shop,request,buyer,person]);
  const quote=await one("SELECT vault_test_payment_v1($1,$2,$3,'start') v",[shop,request,buyer]);
  const session={order_id:quote.order_id,session_id:'cs_test_Demo',currency:'MYR',amount_sen:3900,expires_at:quote.session_deadline};
  const paid={kind:'paid',order_id:quote.order_id,session_id:session.session_id,payment_id:'pi_Demo',currency:'MYR',amount_sen:3900};
  const expired={kind:'expired',order_id:quote.order_id,session_id:session.session_id};
  const refund={kind:'refund',refund_id:'re_Demo',payment_id:'pi_Demo',currency:'MYR',amount_sen:500};
  await denied(()=>event('evt_Test',paid),/no rows/);
  await one("SELECT vault_test_payment_v1($1,$2,$3,'bind',$4) v",[shop,request,buyer,session]);
  await denied(()=>event('evt_Test',paid,other),/Demo event unavailable/);
  await denied(()=>read(null),/different buyer/);
  await denied(()=>event('evt_Test',{...paid,amount_sen:3800}),/amount mismatch/);
  await denied(()=>event('evt_Refund',refund),/no rows/);
  assert.equal((await read()).state,'held');
  if(late){
    await event('evt_Expired',expired);
    await event('evt_Expired',expired);
    await event('evt_ExpiredRetry',expired);
    assert.equal((await read()).state,'expired');
    assert.equal((await history())[0].state,'expired');
    await db.exec('SAVEPOINT check_expiry');
    await operator();
    for (const table of ['invoices','transactions','inventory_reservations','rarebits_internal.vault_checkout_holds']) {
      assert.equal(await one('SELECT count(*)::int v FROM '+table),0);
    }
    assert.equal(await one("SELECT quantity::int v FROM items WHERE sku='RB-103'"),5);
    await db.exec('ROLLBACK TO check_expiry');
  }
  // The seller has disabled new checkouts. Historical events still belong to this store.
  await operator();
  await db.exec("UPDATE rarebits_internal.vault_demo_scope SET enabled=false; SET ROLE service_role");
  await denied(()=>one("SELECT vault_test_payment_v1($1,$2,$3,'start') v",[shop,request,buyer]),/Demo checkout unavailable/);
  await event('evt_Test',paid);
  await event('evt_Test',paid);
  await event('evt_Retry',paid);
  const status=await read();
  assert.equal(status.state,late?'review':'paid');
  assert.doesNotMatch(JSON.stringify(status),/cs_test_|pi_Demo|invoice_id|request_id|recipient/);
  assert.equal((await history())[0].state,status.state);
  if(!late){
    await event('evt_Expired',expired);
    assert.equal((await read()).state,'paid');
    await event('evt_Refund',refund);
    await event('evt_Refund2',refund);
    assert.equal((await read()).state,'partially_refunded');
    assert.equal((await history())[0].refunded_sen,500);

    // A refund changes money, never physical stock. Do not dispatch until reconciled.
    const checkRefund=async(state,stage,amount,balance)=>{
      const receipt=(await one('SELECT vault_buyer_orders_v2($1,$2,$3) v',[shop,issuer,buyer])).orders[0];
      assert.equal(receipt.state,state);
      assert.equal(receipt.refunded_sen,amount);
      assert.equal(receipt.fulfillment,stage==='review'?undefined:stage);
      await db.exec('SAVEPOINT check_refund');
      await operator();
      assert.equal(await one("SELECT quantity::int v FROM items WHERE sku='RB-103'"),4);
      assert.equal(await one("SELECT balance::int v FROM wallets WHERE name='Legacy'"),balance);
      assert.equal(await one('SELECT (final_total*100)::int v FROM invoices'),3900-amount);
      const refundCount = state === 'refunded' ? 2 : 1;
      assert.equal(await one('SELECT count(*)::int v FROM invoice_refunds'),refundCount);
      assert.equal(await one('SELECT count(*)::int v FROM transactions'),1+refundCount);
      assert.equal(await one(`SELECT (sum(t.amount)*100)::int v
        FROM invoice_refunds r JOIN transactions t ON t.id=r.wallet_transaction_id
        WHERE t.reference_id=r.invoice_id AND t.type='refund'
          AND NOT r.affects_inventory AND NOT r.inventory_restocked`),amount);
      await login(owner);
      const sale=await one('SELECT vault_seller_orders_v2($1) v',[quote.order_id]);
      assert.equal(sale.state,state);
      assert.equal(sale.fulfillment,stage);
      assert.equal(sale.refunded_sen,amount);
      assert.equal((await one("SELECT vault_seller_orders_v2(NULL,0,'pending') v")).orders.length,0);
      await denied(()=>one("SELECT vault_fulfill_order_v1($1,'ship','Demo','MY-001') v",[quote.order_id]),/order changed/);
      await db.exec('ROLLBACK TO check_refund');
    };
    await checkRefund('partially_refunded','review',500,71);
    await db.exec('SAVEPOINT remaining_refund');
    const remaining={...refund,refund_id:'re_Remaining',amount_sen:3400};
    await event('evt_Remaining',remaining);
    await event('evt_RemainingRetry',remaining);
    assert.equal((await read()).state,'refunded');
    await checkRefund('refunded','stopped',3900,37);
    await db.exec('ROLLBACK TO remaining_refund');
  }
  await operator();
  assert.equal(await one("SELECT quantity::int v FROM items WHERE sku='RB-103'"),late?5:4);
  assert.equal(await one("SELECT count(*)::int v FROM invoices WHERE client_id IS NOT NULL AND status='paid'"),late?0:1);
  assert.equal(await one("SELECT count(*)::int v FROM transactions WHERE type='sale' AND amount=39"),late?0:1);
  assert.equal(await one("SELECT balance::int v FROM wallets WHERE name='Legacy'"),late?37:71);
  assert.equal(await one('SELECT count(*)::int v FROM inventory_reservations'),0);
  await login(owner);
  assert.equal((await one('SELECT vault_seller_orders_v1() v')).orders[0].state,late?'review':'partially_refunded');
});

for(const pickup of [false,true]) scenario(pickup?'pickup never enters the postage queue':
  'dispatch uses the original invoice shipment and buyer history',async()=>{
  await login(owner);
  await db.exec(`INSERT INTO items(user_id,name,status,quantity,cost_price,selling_price,sku)
    VALUES(auth.uid(),'Mini','tersedia',2,5,31,'RB-104'); ${publish}`);
  await operator();
  const shop=await one('SELECT public_id v FROM rarebits_internal.vault_stores');
  await enableDemo(shop);
  const variant=await one('SELECT id v FROM rarebits_internal.vault_listings');
  const request=await one('SELECT gen_random_uuid() v');
  const policy={version:1,pickup:true,freeEnabled:true,aboveSen:15000,zones:Object.fromEntries(
    ['peninsula','sabah','sarawak','labuan'].map(zone=>[zone,{enabled:true,free:zone==='peninsula',rateSen:800}]))};
  await db.query('INSERT INTO invoice_settings(user_id,shipping_policy) VALUES ($1,$2)',[owner,policy]);
  const issuer='https://wjmuqyzwccaaydpkipnb.supabase.co/auth/v1';
  const total=pickup?3100:3900;
  const service=()=>db.exec(`RESET ROLE; RESET request.jwt.claim.sub;
    SET request.jwt.claims='{"role":"service_role"}'; SET ROLE service_role`);
  await db.exec(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
    $$ SELECT current_setting('request.jwt.claims',true)::jsonb->>'role' $$`);
  await service();
  await one("SELECT vault_buyer_v2($1,$2,$3,'Demo',$4,NULL,NULL) v",[shop,issuer,buyer,mail(buyer)]);
  await one("SELECT vault_checkout_quote_v1('reserve',$1,$2,$3) v",[shop,request,[{variant_id:variant,qty:1,price_sen:3100}]]);
  const person={name:'Demo',phone:'0123456789',email:mail(buyer),method:'pickup'};
  if(!pickup) Object.assign(person,{method:'delivery',address:'Test road',city:'Ipoh',postcode:'30000',state:'Perak'});
  await one("SELECT vault_checkout_order_v2($1,$2,'confirm',$3,$4,$5,$6) v",[shop,request,buyer,pickup?'pickup':'peninsula',total,person]);
  const quote=await one("SELECT vault_test_payment_v1($1,$2,$3,'start') v",[shop,request,buyer]);
  const id=quote.order_id;
  const list=(q='all')=>one('SELECT vault_seller_orders_v2(NULL,0,$1) v',[q]);
  const detail=()=>one('SELECT vault_seller_orders_v2($1) v',[id]);
  const act=(a,c=null,t=null)=>one('SELECT vault_fulfill_order_v1($1,$2,$3,$4) v',[id,a,c,t]);
  const send=()=>act('ship','Pos Test','MY-2026');
  const history=async()=> (await one('SELECT vault_buyer_orders_v2($1,$2,$3) v',[shop,issuer,buyer])).orders[0];
  await login(owner);
  await denied(send,/order unavailable/);
  await denied(history);
  await service();
  const binding={order_id:id,session_id:'cs_test_Fixture',currency:'MYR',amount_sen:total,expires_at:quote.session_deadline};
  await one("SELECT vault_test_payment_v1($1,$2,$3,'bind',$4) v",[shop,request,buyer,binding]);
  await one("SELECT vault_stripe_event_v1($1,'evt_Fixture',$2) v",[shop,{...binding,kind:'paid',payment_id:'pi_Fixture'}]);
  await denied(send);
  await db.exec('SET ROLE anon');
  await denied(detail);
  await denied(send);
  await login(owner,{amr:[{method:'otp'}]});
  await denied(send,/seller required/);
  await operator();
  const token=await invite();
  await login();
  assert.equal(await accept(token),true);
  assert.equal(await detail(),null);
  await denied(send,/order unavailable/);
  await login(owner);
  const original=await detail();
  assert(original.invoice_id && original.invoice_number);
  assert.equal(original.fulfillment,pickup?'prepare':'pending');
  assert.equal((await list('pending')).orders.length,pickup?0:1);
  assert.equal((await list('pickup')).orders.length,pickup?1:0);
  await denied(()=>act('deliver'),/order changed/);
  await denied(()=>act('collect'),/order changed/);
  await db.exec('SAVEPOINT ineligible; RESET ROLE; UPDATE rarebits_internal.vault_orders SET review_required=true');
  await login(owner);
  assert.equal((await detail()).fulfillment,'review');
  await denied(pickup?()=>act('ready'):send,/order changed/);
  await db.exec('ROLLBACK TO ineligible');
  if(pickup){
    await denied(send,/order changed/);
    assert.equal((await act('ready')).fulfillment,'ready');
    await denied(()=>act('ready'),/order changed/);
    await service();
    assert.equal((await history()).fulfillment,'ready');
    await login(owner);
    assert.equal((await act('collect')).fulfillment,'collected');
    await denied(()=>act('collect'),/order changed/);
  }else{
    await denied(()=>act('ready'),/order changed/);
    for(const tracking of ['','---','bad!','x'.repeat(65)]) await denied(()=>act('ship','Test',tracking),/invalid tracking/);
    const sent=await send();
    assert.equal(sent.fulfillment,'shipped');
    assert.equal(sent.invoice_id,original.invoice_id);
    await denied(send,/order changed/);
    assert.equal((await list('pending')).orders.length,0);
    assert.doesNotMatch(JSON.stringify(await list('shipped')),/MY-2026|Test road|0123456789/);
    await service();
    assert.equal((await history()).tracking_no,'MY-2026');
    await login(owner);
    const delivered=await act('deliver');
    assert.equal(delivered.shipped_at,sent.shipped_at);
    assert.equal(delivered.fulfillment,'delivered');
    await denied(()=>act('deliver'),/order changed/);
  }
  assert.equal((await list('complete')).orders.length,1);
  await service();
  const publicOrder=await history();
  assert.equal(publicOrder.fulfillment,pickup?'collected':'delivered');
  assert.equal(publicOrder.courier,pickup?undefined:'Pos Test');
  assert.doesNotMatch(JSON.stringify(publicOrder),/invoice_id|Test road|0123456789/);
  await operator();
  assert.equal(await one('SELECT count(*)::int v FROM shipments'),pickup?0:1);
  assert.equal(await one('SELECT count(*)::int v FROM transactions'),1);
  assert.equal(await one("SELECT balance::int v FROM wallets WHERE name='Legacy'"),37+total/100);
  assert.equal(await one("SELECT quantity::int v FROM items WHERE sku='RB-104'"),1);
});
