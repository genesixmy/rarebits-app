// Run from the isolated schema fixture directory. Uses only a fresh local cluster.
// PostgreSQL tools must be on PATH. No existing database URL is accepted.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, unlinkSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { addressRaces } from './vault-address-race.mjs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { orderRaces, buyerRaces } from './vault-order-race.mjs';
import { checkoutRaces } from './vault-checkout.mjs';
import { vaultSchema, publish, stockSnapshot, checkSnapshot } from './vault-fixture.mjs';
import { owner, installFixture, db } from './fixture.mjs';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'rarebit-3g1-')));
const data = join(tmp, 'pg');
const pwFile = join(tmp, 'init-password');
const listener = createServer().listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = String(listener.address().port);
await new Promise(resolve => listener.close(resolve));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^PG/i.test(k)));
env.PGCLIENTENCODING = 'UTF8';
env.PGPASSWORD = randomBytes(32).toString('hex');
const options = { env, windowsHide: true, encoding: 'utf8', timeout: 60000 };
function run(command, args, input) {
  const r = spawnSync(command, args, { ...options, input, stdio: command === 'pg_ctl' ? 'ignore' : 'pipe' });
  if (r.status !== 0) throw Error(r.error?.message || r.stderr?.slice(-800) || command + ' failed');
  return r.stdout?.trim() || '';
}
const connection = ['-w', '-h', '127.0.0.1', '-p', port, '-U', 'rb_local'];
const args = ['-X', '-qAt', ...connection, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
const sql = s => run('psql', args, s);
const auth = "SET ROLE authenticated; SET request.jwt.claim.sub='" + owner + "';";
const item = '30000000-0000-4000-8000-000000000001';
const a = '40000000-0000-4000-8000-000000000001';
const b = '40000000-0000-4000-8000-000000000002';

function race(first, second, reason) {
  return overlap(auth + first, [[auth + second, reason]]);
}

// Each contender must actually be waiting on a database lock before commit.
// Pass full sessions so the simulated server never inherits the seller JWT.
async function overlap(first, contenders) {
  // With multiple stores, all winning transactions must acquire their locks
  // before any commits. A lock shared across shops fails the barrier.
  const holders = [first].flat().map(statement => {
    const proc = spawn('psql', args, { env, windowsHide: true });
    let log = '';
    proc.stderr.on('data', buf => { log += buf; });
    const closed = once(proc, 'close');
    const ready = Promise.race([
      once(proc.stdout,'data').then(([buf]) => String(buf)), closed.then(() => ''),
    ]);
    proc.stdin.write("BEGIN; SET LOCAL statement_timeout='15s'; " + statement + "\n\\echo locked\n");
    return { proc, closed, ready, error: () => log };
  });
  try {
    for (const h of holders) assert.ok((await h.ready).includes('locked'), h.error());
    const waiters = contenders.map(([statement, reason]) => {
      const waiter = spawn('psql', args, { env: { ...env, PGAPPNAME: 'rb_waiter' }, windowsHide: true });
      const done = once(waiter, 'close');
      let error = '';
      waiter.stderr.on('data', buf => { error += buf; });
      waiter.stdin.end("SET statement_timeout = '15s'; " + statement);
      return { waiter, done, reason, error: () => error };
    });
    const until = Date.now() + 10000;
    while (Number(sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='rb_waiter' AND wait_event_type='Lock'")) !== waiters.length) {
      if (Date.now() > until || waiters.some(w => w.waiter.exitCode !== null)) {
        throw Error('Expected overlapping transactions. ' + waiters.map(w => w.error()).join(' '));
      }
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    for (const h of holders) h.proc.stdin.end('COMMIT;\n');
    for (const h of holders) assert.equal((await h.closed)[0], 0, h.error());
    for (const w of waiters) {
      const [exitCode] = await w.done;
      if (w.reason) {
        assert.notEqual(exitCode, 0);
        assert.match(w.error(), w.reason);
      } else {
        assert.equal(exitCode, 0, w.error());
      }
    }
  } finally {
    for (const h of holders) {
      if (h.proc.stdin.writable) h.proc.stdin.end('ROLLBACK;\n');
    }
    await Promise.all(holders.map(h=>h.closed));
  }
}

// Entirely inside the disposable cluster. Roles are shared, database objects are restored.
function recoverShops() {
  const archive = join(tmp, 'shops.dump');
  const target = 'rb_recovery';
  run('pg_dump', [...connection, '-d', 'postgres', '-Fc', '-f', archive]);
  sql('CREATE DATABASE rb_recovery TEMPLATE template0;');
  run('pg_restore', [...connection, '-d', target, '--exit-on-error', '--single-transaction', archive]);
  const restored = statement => run('psql', ['-X','-qAt',...connection,'-d',target,'-v','ON_ERROR_STOP=1'], statement);
  assert.equal(restored('SELECT current_database()'), target);
  // Compare all fixture table contents including private order links and event history.
  // Only synthetic lab data is used, and differences are never printed.
  const snapshot = String.raw`
    SET timezone='UTC';
    SELECT format('SELECT %L, count(*), jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM %I.%I AS t;',
      schemaname||'.'||tablename,schemaname,tablename)
    FROM pg_tables WHERE schemaname IN ('public','rarebits_internal','auth','storage')
    ORDER BY schemaname,tablename
    \gexec
  `;
  const original = sql(snapshot);
  assert.ok(original.includes('rarebits_internal.vault_orders|4|'));
  assert.ok(original === restored(snapshot), 'The recovered fixture differs from the source');
  console.log('PASS recovered', original.split(/\r?\n/).length, 'tables into a separate empty database');
  return restored;
}

let running = false;
try {
  writeFileSync(pwFile, env.PGPASSWORD, { mode: 0o600 });
  try {
    run('initdb', ['-D', data, '-U', 'rb_local', '--no-locale', '--encoding=UTF8', '--auth=scram-sha-256', '--pwfile=' + pwFile]);
  } finally {
    unlinkSync(pwFile);
  }
  run('pg_ctl', ['-D', data, '-l', join(tmp, 'postgres.log'), '-o', '-h 127.0.0.1 -p ' + port, '-w', 'start']);
  running = true;
  const setup = [];
  await installFixture({ exec: statement => setup.push(statement) });
  sql(setup.join('\n'));
  const recovery = process.argv.includes('--recovery');
  if (recovery || process.argv.includes('--shops')) {
    const { shopRaces } = await import('./vault-shop-race.mjs');
    await shopRaces({ sql, overlap, recover: recovery ? recoverShops : undefined });
  } else {
    await baselineRaces();
  }
} finally {
  if (running) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await db.close();
  assert.equal(dirname(realpathSync(tmp)),realpathSync(tmpdir()));
  assert.match(basename(tmp),/^rarebit-3g1-[A-Za-z0-9]{6}$/);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
}

async function baselineRaces() {
  sql(auth + " INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Test',100);" +
    " INSERT INTO items(id,user_id,name,status,quantity,cost_price,selling_price) VALUES('" + item + "',auth.uid(),'Demo','tersedia',1,10,25);");
  sql('RESET ROLE; ' + vaultSchema + auth + publish);
  function verify(...expected) {
    const snapshot = sql(auth + ' RESET ROLE; SELECT row_to_json(s) FROM (' + stockSnapshot + ') s;');
    checkSnapshot(assert, JSON.parse(snapshot), ...expected);
  }
  verify('Available',1,1,0,100,0);
  const reserve = "INSERT INTO inventory_reservations(item_id,quantity_reserved) VALUES ('" + item + "',1);";
  await race(reserve, reserve, /melebihi stok/);
  assert.equal(sql('SELECT sum(quantity_reserved) FROM inventory_reservations'), '1');
  verify('Reserved',0,1,1,100,0);
  console.log('PASS competing reservations and Vault read');
  sql(auth + ' DELETE FROM inventory_reservations;');
  for (const id of [a, b]) {
    sql(auth + " INSERT INTO invoices(id,user_id,invoice_number,status,shipping_method,shipping_required) VALUES ('" +
      id + "',auth.uid(),'" + id.slice(-3) + "','draft','walk_in',false);" +
      " DO $$ BEGIN IF NOT (SELECT success FROM add_item_to_invoice('" + id + "','" + item + "',1,25,auth.uid())) THEN RAISE EXCEPTION 'Line rejected'; END IF; END $$;");
  }
  const pay = id => "DO $$ BEGIN IF NOT (SELECT success FROM mark_invoice_as_paid('" + id + "',auth.uid())) THEN RAISE EXCEPTION 'Payment rejected'; END IF; END $$;";
  await race(reserve, pay(a), /Insufficient stock/);
  assert.equal(sql('SELECT count(*) FROM transactions'), '0');
  verify('Reserved',0,1,1,100,0);
  console.log('PASS reservation blocks competing payment');
  sql(auth + ' DELETE FROM inventory_reservations;');
  verify('Available',1,1,0,100,0);
  await checkoutRaces({ sql, overlap, verify, auth, walkIn: pay(a), secondSale: pay(b) });
  verify('Sold',0,0,0,125,1);
  assert.equal(sql("SELECT quantity, (SELECT count(*) FROM transactions WHERE type='sale'), (SELECT balance::int FROM wallets) FROM items"), '0|1|125');
  console.log('PASS two sales, only one stock debit and one wallet credit');
  const add = code => "INSERT INTO items(user_id,name,quantity,status,sku) VALUES (auth.uid(),'SKU race',1,'tersedia'," + code + ");";
  await race(add('NULL'), add('NULL'));
  assert.equal(sql("SELECT string_agg(sku,',' ORDER BY sku) FROM items WHERE name='SKU race'"), 'RB-000002,RB-000003');
  await race(add("'gear-1'"), add("' GEAR-1 '"), /items_owner_sku_unique/);
  assert.equal(sql("SELECT count(*) FROM items WHERE sku='GEAR-1'"), '1');
  console.log('PASS concurrent automatic and manual SKUs');
  const groupId = '50000000-0000-4000-8000-000000000001';
  sql(auth + ` INSERT INTO product_groups(id,name,attribute_names) VALUES ('${groupId}','Demo',ARRAY['Type']);`);
  const link = sku => `INSERT INTO product_variants(group_id,item_id,attributes)
    SELECT '${groupId}',id,'{"Type":"DX"}' FROM items WHERE sku='${sku}';`;
  await race(link('RB-000002'), link('RB-000003'), /product_variant_combination/);
  sql(auth + ' DELETE FROM product_variants;');
  await race(link('RB-000002'), "UPDATE product_groups SET attribute_names=ARRAY['Size'];", /masih mempunyai variasi/);
  assert.equal(sql('SELECT attribute_names[1] FROM product_groups'), 'Type');
  assert.equal(sql('SELECT count(*) FROM product_variants'), '1');
  console.log('PASS overlapping combination inserts and group attribute edit');
  const attach = `DO $$ BEGIN PERFORM group_existing_items('{"name":"Race","attribute_names":["Type"]}',jsonb_build_array(
    jsonb_build_object('item_id',id,'attributes','{"Type":"New"}'::jsonb,
    'expected',jsonb_build_object('name',name,'sku',sku,'quantity',quantity,'reserved',quantity_reserved,'status',status))))
    FROM items WHERE sku='GEAR-1'; END $$;`;
  await race(attach, attach, /berkumpulan/);
  assert.equal(sql("SELECT count(*) FROM product_groups WHERE name='Race'"), '1');
  assert.equal(sql("SELECT count(*) FROM product_variants v JOIN items i ON v.item_id=i.id WHERE i.sku='GEAR-1'"), '1');
  console.log('PASS concurrent grouping of the same standalone item');
  await orderRaces({ sql, overlap, auth, item });
  await buyerRaces({ sql, overlap, auth });
  await addressRaces({ sql, overlap, auth });
}
