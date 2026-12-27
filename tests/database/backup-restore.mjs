// Run separately with a trusted schema-only dump as described in README.md.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, after } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { from, rpc } from './backup-postgres.mjs';
import { parseBackupZip } from '../../src/lib/backup/parseBackupZip.js';

const url = 'https://backup.invalid';
const image = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
let uploads = 0;
let handler, activeUser = owner;
globalThis.Deno = {
  env: { get: name => ({ SUPABASE_URL: url, SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'stub' })[name] },
  serve: fn => { handler = fn; },
};
globalThis.testBackupClient = {
  auth: { getUser: async () => ({ data: { user: { id: activeUser } } }) },
  from, rpc,
  storage: { from: bucket => ({
    download: async key => {
      assert.equal(bucket, 'avatars');
      assert.equal(key, owner + '-photo.png');
      return { data: new Blob([image]) };
    },
    list: async () => ({ data: [] }),
    upload: async (key, bytes) => {
      assert.equal(key, other + '-photo.png');
      assert.deepEqual([...bytes], [...image]);
      uploads++;
      return { data: { path: key } };
    },
  }) },
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'npm:@supabase/supabase-js@2.121.0') {
      return { shortCircuit: true, url: 'data:text/javascript,export const createClient=()=>globalThis.testBackupClient' };
    }
    if (specifier === 'npm:jszip@3.10.1') return next('jszip', context);
    return next(specifier, context);
  },
});
after(async () => {
  hooks.deregister();
  delete globalThis.Deno;
  delete globalThis.testBackupClient;
  await db.close();
});
await import('../../supabase/functions/export-full-backup/index.ts');
const exportBackup = handler;
await import('../../supabase/functions/restore-full-backup-to-account/index.ts');
const restore = handler;

async function runRestore(file, dryRun) {
  const body = new FormData();
  body.set('file', file);
  body.set('restore_mode', 'disaster');
  body.set('dry_run', String(dryRun));
  const response = await restore(new Request(url, { method: 'POST', headers: { Authorization: 'Bearer local-test' }, body }));
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result).slice(0, 800));
  assert.equal(result.ok, true);
  return result;
}

async function totals(user) {
  const { rows } = await db.query(`
    SELECT (SELECT count(*)::int FROM items WHERE user_id=$1) AS items,
      (SELECT sum(quantity)::int FROM items WHERE user_id=$1) AS stock,
      (SELECT sum(balance)::int FROM wallets WHERE user_id=$1) AS balance,
      (SELECT count(*)::int FROM invoices WHERE user_id=$1) AS invoices,
      (SELECT sum(final_total)::int FROM invoices WHERE user_id=$1) AS total,
      (SELECT count(*)::int FROM transactions WHERE user_id=$1) AS postings,
      (SELECT count(*)::int FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id
        JOIN items s ON s.id=ii.item_id AND s.user_id=i.user_id WHERE i.user_id=$1) AS linked
  `, [user]);
  return rows[0];
}

test('export paid inventory, restore to an empty account and replay without duplicating ledger entries', async () => {
  await initializeDatabase();
  const item = '30000000-0000-4000-8000-000000000001';
  const invoice = '40000000-0000-4000-8000-000000000001';
  await db.exec(`
    UPDATE profiles SET avatar_url='${url}/storage/v1/object/public/avatars/${owner}-photo.png' WHERE id=auth.uid();
    INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Test wallet', 100);
    INSERT INTO clients(id,user_id,name,email)
      VALUES ('20000000-0000-4000-8000-000000000001',auth.uid(),'Test client','test@example.invalid');
    INSERT INTO items(id,user_id,name,quantity,status,cost_price,selling_price)
      VALUES ('${item}',auth.uid(),'Test item',5,'tersedia',10,25);
    INSERT INTO invoices(id,user_id,client_id,invoice_number,status,shipping_method,shipping_required)
      VALUES ('${invoice}',auth.uid(),'20000000-0000-4000-8000-000000000001','QA-1','draft','walk_in',false);
    SELECT * FROM add_item_to_invoice('${invoice}', '${item}', 2, 25, auth.uid());
    UPDATE invoices SET status='finalized' WHERE id='${invoice}';
    SELECT * FROM mark_invoice_as_paid('${invoice}', auth.uid());
  `);
  const expected = { items: 1, stock: 3, balance: 150, invoices: 1, total: 50, postings: 1, linked: 1 };
  assert.deepEqual(await totals(owner), expected);
  const response = await exportBackup(new Request(url, {
    method: 'POST', headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeMedia: true }),
  }));
  if (!response.ok) assert.fail((await response.text()).slice(0, 500));
  const file = new File([await response.arrayBuffer()], 'backup.zip');
  const preview = await parseBackupZip(file);
  assert.equal(preview.metadata.exported_tables.inventory.row_count, 1);

  // Only the restore handler runs with elevated database permissions in this
  // disposable instance, simulating its server-side service client.
  activeUser = other;
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${other}';`);
  const empty = await totals(other);
  assert.equal(empty.items, 0);
  assert.equal((await runRestore(file, true)).dry_run, true);
  assert.deepEqual(await totals(other), empty);
  const result = await runRestore(file, false);
  assert.equal(result.new_user_id, other);
  assert.deepEqual(await totals(other), expected);
  assert.equal((await runRestore(file, false)).replayed, true);
  assert.deepEqual(await totals(other), expected);
  assert.equal(uploads, 1);
  const links = await db.query(`
    SELECT i.id FROM invoices i
    JOIN clients c ON i.client_id=c.id AND c.user_id=i.user_id
    JOIN transactions t ON t.invoice_id=i.id AND t.user_id=i.user_id
    JOIN wallets w ON t.wallet_id=w.id AND w.user_id=t.user_id
    WHERE i.user_id=$1 AND i.status='paid'
  `, [other]);
  assert.equal(links.rows.length, 1);
  await db.exec('SET ROLE authenticated');
  const reversal = await db.query('SELECT * FROM reverse_invoice_payment($1,auth.uid())', [links.rows[0].id]);
  assert.equal(reversal.rows[0].success, true, reversal.rows[0].message);
  const reversed = await totals(other);
  assert.equal(reversed.stock, 5);
  assert.equal(reversed.balance, 100);
  await db.exec('RESET ROLE');
  assert.deepEqual(await totals(owner), expected);
});
