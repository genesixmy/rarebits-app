// Run separately with a trusted schema-only dump as described in README.md.
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { registerHooks } from 'node:module';
import { test, after, before, beforeEach, afterEach } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { from, rpc } from './backup-postgres.mjs';
import { parseBackupZip } from '../../src/lib/backup/parseBackupZip.js';

const url = 'https://backup.invalid';
const image = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF');
const uploaded = new Map();
let uploads = 0;
let failReceipt = false;
let pauseStorage;
before(initializeDatabase);
beforeEach(async () => {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${owner}';`);
  activeUser = owner;
  uploads = 0;
  uploaded.clear();
  failReceipt = false;
});
// The handlers probe optional tables. Each call needs its own transaction, like PostgREST.
afterEach(async () => db.exec(`
  RESET ROLE;
  UPDATE profiles SET avatar_url=NULL;
  TRUNCATE product_groups, items, invoices, wallets, clients, reminders, restore_events, business_snapshots CASCADE;
`));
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
      if (bucket === 'wallet_receipts') {
        assert(key.startsWith(owner + '/') && key.endsWith('/receipt.pdf'));
        return { data: new Blob([pdf]) };
      }
      if (bucket === 'item_images') {
        assert.ok(key.startsWith(owner + '/'));
        return { data: new Blob([image]) };
      }
      assert.equal(bucket, 'avatars');
      assert.equal(key, owner + '-photo.png');
      return { data: new Blob([image]) };
    },
    list: async () => {
      if (pauseStorage) {
        const pause = pauseStorage;
        pauseStorage = null;
        pause.started.resolve();
        await pause.resume.promise;
      }
      return { data: [] };
    },
    upload: async (key, bytes, options) => {
      assert.equal(options.upsert, false);
      if (bucket === 'wallet_receipts' && failReceipt) return { error: { message: 'Storage unavailable' } };
      uploaded.set(bucket + '/' + key, bytes);
      if (bucket === 'wallet_receipts') {
        assert.equal(options.contentType, 'application/pdf');
        assert(key.startsWith(other + '/'));
        assert.deepEqual([...bytes], [...pdf]);
        uploads++;
        return { data: { path: key } };
      }
      if (bucket === 'item_images') assert.ok(key.startsWith(other + '/'));
      else assert.equal(key, other + '-photo.png');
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

async function requestRestore(file, dryRun, wipe = false) {
  const body = new FormData();
  body.set('file', file);
  body.set('restore_mode', 'disaster');
  body.set('dry_run', String(dryRun));
  body.set('force_wipe', String(wipe));
  return restore(new Request(url, { method: 'POST', headers: { Authorization: 'Bearer local-test' }, body }));
}

async function runRestore(file, dryRun, status = 200, wipe = false) {
  const response = await requestRestore(file, dryRun, wipe);
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result).slice(0, 800));
  assert.equal((await db.query('SELECT * FROM restore_locks')).rows.length, 0);
  if (status !== 200) return result;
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

async function seedPaid(reserved = 0) {
  const item = '30000000-0000-4000-8000-000000000001';
  const invoice = '40000000-0000-4000-8000-000000000001';
  await db.exec(`
    UPDATE profiles SET avatar_url='${url}/storage/v1/object/public/avatars/${owner}-photo.png' WHERE id=auth.uid();
    INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Test wallet', 100);
    INSERT INTO clients(id,user_id,name,email)
      VALUES ('20000000-0000-4000-8000-000000000001',auth.uid(),'Test client','test@example.invalid');
    INSERT INTO items(id,user_id,name,quantity,status,cost_price,selling_price)
      VALUES ('${item}',auth.uid(),'Test item',5,'tersedia',10,25);
    INSERT INTO inventory_reservations(item_id,customer_id,quantity_reserved)
      SELECT '${item}','20000000-0000-4000-8000-000000000001',${reserved} WHERE ${reserved} > 0;
    INSERT INTO invoices(id,user_id,client_id,invoice_number,status,shipping_method,shipping_required)
      VALUES ('${invoice}',auth.uid(),'20000000-0000-4000-8000-000000000001','QA-1','draft','walk_in',false);
    SELECT * FROM add_item_to_invoice('${invoice}', '${item}', 2, 25, auth.uid());
    UPDATE invoices SET status='finalized' WHERE id='${invoice}';
    SELECT * FROM mark_invoice_as_paid('${invoice}', auth.uid());
  `);
}

async function archive() {
  const response = await exportBackup(new Request(url, {
    method: 'POST', headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeMedia: true }),
  }));
  if (!response.ok) assert.fail((await response.text()).slice(0, 500));
  return new File([await response.arrayBuffer()], 'backup.zip');
}

async function switchToTarget() {
  activeUser = other;
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${other}';`);
}

test('export paid inventory, restore to an empty account and replay without duplicating ledger entries', async () => {
  await seedPaid();
  const expected = { items: 1, stock: 3, balance: 150, invoices: 1, total: 50, postings: 1, linked: 1 };
  assert.deepEqual(await totals(owner), expected);
  const file = await archive();
  const preview = await parseBackupZip(file);
  assert.equal(preview.metadata.exported_tables.inventory.row_count, 1);
  const sourceSku = (await db.query('SELECT sku FROM items')).rows[0].sku;
  assert.match(sourceSku, /^RB-[0-9]{6,}$/);

  await switchToTarget();
  const empty = await totals(other);
  assert.equal(empty.items, 0);
  const plan = await runRestore(file, true);
  assert.equal(plan.dry_run, true);
  assert.equal(plan.data.skipped_missing_parent_count, 0);
  assert.equal(plan.data.table_summaries.find(row => row.export_key === 'invoice_items').would_insert, 1);
  assert.equal(plan.reconciliation.media.unaccounted_files_total, 0);
  assert.equal(uploads, 0);
  assert.deepEqual(await totals(other), empty);
  const result = await runRestore(file, false);
  assert.equal(result.new_user_id, other);
  assert.equal(result.data.failed_count, 0, JSON.stringify(result.data.errors));
  assert.deepEqual(await totals(other), expected);
  assert.equal((await runRestore(file, false)).replayed, true);
  assert.deepEqual(await totals(other), expected);
  assert.equal(uploads, 1);
  assert.equal((await db.query('SELECT sku FROM items WHERE user_id=$1', [other])).rows[0].sku, sourceSku);
  const links = await db.query(`
    SELECT i.id FROM invoices i
    JOIN clients c ON i.client_id=c.id AND c.user_id=i.user_id
    JOIN items it ON it.invoice_id=i.id AND it.user_id=i.user_id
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

test('recover a return, goodwill, reminder occurrence and private receipt into the target only', async () => {
  await seedPaid();
  await db.exec(`
    SELECT * FROM process_invoice_return((SELECT id FROM invoices), auth.uid(),
      (SELECT id FROM invoice_items), 1, 25, 'Test', 'Test');
    SELECT * FROM process_refund((SELECT id FROM invoices), auth.uid(), 5, 'Test', 'Test', 'goodwill');
    UPDATE transactions SET receipt_path=auth.uid()::text || '/' || id::text || '/receipt.pdf',
      receipt_name='receipt.pdf', receipt_mime='application/pdf' WHERE type='sale';
    INSERT INTO reminders (user_id,title,start_date,due_date,recurrence)
      VALUES (auth.uid(),'Check wallet',current_date,current_date,'daily');
    INSERT INTO reminder_occurrences(user_id, reminder_id, occurrence_date)
      SELECT auth.uid(),id,current_date FROM reminders;
  `);
  const file = await archive();
  const preview = await parseBackupZip(file);
  assert.equal(preview.media.files_count, 2);
  assert.equal(preview.media.manifest_parse_error, null);
  const initial = await totals(owner);
  assert.equal(initial.balance, 120);
  assert.equal(initial.stock, 4);
  await switchToTarget();
  const plan = await runRestore(file, true);
  assert.equal(plan.data.failed_count + plan.data.skipped_missing_parent_count, 0, JSON.stringify(plan.data.errors));
  assert.equal(plan.media.would_upload_count, 2);
  assert.equal(uploads, 0);
  const actual = await runRestore(file, false);
  assert.equal(actual.data.failed_count + actual.data.skipped_missing_parent_count, 0, JSON.stringify(actual.data.errors));
  assert.equal(actual.media.failed_count, 0, JSON.stringify(actual.media.errors));
  assert.deepEqual(await totals(other), initial);
  const { rows } = await db.query(`SELECT f.type, t.user_id AS posting_owner,
    l.issued_by AS refund_owner, r.user_id AS return_owner FROM invoice_refunds f
    JOIN transactions t ON t.id=f.wallet_transaction_id
    LEFT JOIN refunds l ON l.id=f.legacy_refund_id
    LEFT JOIN invoice_item_returns r ON r.id=f.legacy_return_id
    WHERE f.user_id=$1 ORDER BY f.type`, [other]);
  assert.equal(rows.length, 2);
  assert(rows.every(row => row.posting_owner === other));
  assert.equal(rows[0].refund_owner, other);
  assert.equal(rows[1].return_owner, other);
  const receipt = (await db.query("SELECT id,receipt_path FROM transactions WHERE user_id=$1 AND type='sale'", [other])).rows[0];
  assert.equal(receipt.receipt_path, other + '/' + receipt.id + '/receipt.pdf');
  assert(uploaded.has('wallet_receipts/' + receipt.receipt_path));
  const reminders = await db.query(`SELECT r.title FROM reminders r JOIN reminder_occurrences o
    ON r.id=o.reminder_id AND o.user_id=r.user_id WHERE r.user_id=$1 AND o.status='completed'`, [other]);
  assert.deepEqual(reminders.rows, [{ title: 'Check wallet' }]);
  assert.deepEqual(await totals(owner), initial);
});

test('a full export with no media restores records without an upload', async () => {
  await seedPaid();
  await db.exec('UPDATE profiles SET avatar_url=NULL WHERE id=auth.uid()');
  const file = await archive();
  const preview = await parseBackupZip(file);
  assert.equal(preview.media.files_count, 0);
  assert.equal(preview.media.manifest_parse_error, null);
  await switchToTarget();
  const result = await runRestore(file, false);
  assert.equal(result.data.failed_count, 0);
  assert.deepEqual(await totals(other), await totals(owner));
  assert.equal(uploads, 0);
});

test('a matching empty signup wallet is reused and receives the restored postings once', async () => {
  await seedPaid();
  await db.exec("UPDATE wallets SET name='Dompet Utama'");
  const file = await archive();
  await switchToTarget();
  const { rows: [wallet] } = await db.query("INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Dompet Utama',0) RETURNING id");
  await runRestore(file, true);
  assert.equal((await totals(other)).balance, 0);
  await runRestore(file, false);
  await runRestore(file, false);
  const { rows } = await db.query("SELECT id, balance::int AS balance FROM wallets WHERE user_id=auth.uid()");
  assert.deepEqual(rows, [{ id: wallet.id, balance: 150 }]);
  assert.equal((await db.query("SELECT wallet_id FROM transactions WHERE user_id=auth.uid()")).rows[0].wallet_id, wallet.id);
});

test('a deposit during media preflight stops signup wallet reuse', async () => {
  await seedPaid();
  await db.exec("UPDATE wallets SET name='Dompet Utama'");
  const file = await archive();
  await switchToTarget();
  await db.exec("INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Dompet Utama',0)");
  const pause = { started: Promise.withResolvers(), resume: Promise.withResolvers() };
  pauseStorage = pause;
  const request = requestRestore(file, false);
  try {
    await Promise.race([pause.started.promise, request.then(() => assert.fail('Expected storage preflight'))]);
    await db.exec("UPDATE wallets SET balance=35 WHERE user_id=auth.uid()");
  } finally {
    pauseStorage = null;
    pause.resume.resolve();
  }
  assert.equal((await request).status, 409);
  assert.equal((await totals(other)).balance, 35);
  assert.equal((await totals(other)).postings, 0);
});

test('a funded wallet alone prevents a restore without explicit replacement', async () => {
  await seedPaid();
  const file = await archive();
  await switchToTarget();
  await db.exec("INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Existing', 35)");
  const original = await totals(other);
  await runRestore(file, true, 409);
  await runRestore(file, false, 409);
  assert.deepEqual(await totals(other), original);
  assert.equal(uploads, 0);
});

test('a failed receipt upload leaves existing business data in place even with replacement selected', async () => {
  await seedPaid();
  await db.exec("UPDATE transactions SET receipt_path=auth.uid()::text || '/' || id::text || '/receipt.pdf'");
  const file = await archive();
  await switchToTarget();
  await db.exec("INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Existing', 35)");
  const original = await totals(other);
  failReceipt = true;
  const result = await runRestore(file, false, 400, true);
  assert.match(result.error, /Muat naik media gagal/);
  assert.deepEqual(await totals(other), original);
});

test('an out-of-account receipt is excluded and the incomplete archive cannot be restored', async () => {
  await seedPaid();
  await db.query("UPDATE transactions SET receipt_path=$1", [other + '/foreign/receipt.pdf']);
  const file = await archive();
  const preview = await parseBackupZip(file);
  assert.match(preview.media.manifest_parse_error, /resit Wallet/);
  await switchToTarget();
  const error = await runRestore(file, false, 400);
  assert.match(error.error, /resit Wallet/);
  assert.equal(uploads, 0);
  assert.equal((await totals(other)).items, 0);
});

test('a concurrent restore is refused until the first request releases its account lock', async () => {
  await seedPaid();
  const file = await archive();
  await switchToTarget();
  const pause = { started: Promise.withResolvers(), resume: Promise.withResolvers() };
  pauseStorage = pause;
  const first = runRestore(file, false);
  try {
    await Promise.race([pause.started.promise, first.then(() => assert.fail('Expected a storage preflight'))]);
    const second = await requestRestore(file, false);
    assert.equal(second.status, 409);
    assert.equal((await db.query('SELECT * FROM restore_locks')).rows.length, 1);
    assert.equal(uploads, 0);
  } finally {
    pauseStorage = null;
    pause.resume.resolve();
    await first;
  }
  assert.equal(uploads, 1);
  assert.deepEqual(await totals(other), await totals(owner));
});

for (const qty of [2, 3]) {
  test('restore payment and reverse independently in both accounts, reserved: ' + qty, async () => {
    await seedPaid(qty);
    const file = await archive();
    await switchToTarget();
    const result = await runRestore(file, false);
    assert.equal(result.data.failed_count, 0, JSON.stringify(result.data.errors));
    const ids = new Set();
    for (const user of [other, owner]) {
      await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${user}';`);
      const { rows } = await db.query('SELECT * FROM reverse_invoice_payment((SELECT id FROM invoices WHERE user_id=auth.uid()),auth.uid())');
      assert.equal(rows[0].success, true, rows[0].message);
      const holds = await db.query(`
        SELECT r.id, r.quantity_reserved FROM inventory_reservations r
        JOIN items i ON i.id=r.item_id AND i.user_id=auth.uid()
        JOIN clients c ON c.id=r.customer_id AND c.user_id=auth.uid()
      `);
      assert.equal(holds.rows.length, 1);
      assert.equal(holds.rows[0].quantity_reserved, qty);
      ids.add(holds.rows[0].id);
    }
    assert.equal(ids.size, 2);
  });
}

test('group gallery and individual photos survive restore with owner-specific item and group IDs', async () => {
  const photo = path => url + '/storage/v1/object/public/item_images/' + owner + '/' + path;
  const parent = { name:'Riders', attribute_names:['Character','user_id'], image_urls:[photo('shared.png')] };
  const variants = ['A','B'].map((name,index) => ({
    item:{ name,quantity:1,cost_price:10,selling_price:25 },
    attributes:{ Character:name, user_id:'Loose' },
    image_urls:index ? [] : [photo('individual.png')],
  }));
  const { rows:[{ result }] } = await db.query('SELECT create_product_group($1,$2) AS result',
    [JSON.stringify(parent),JSON.stringify(variants)]);
  const file = await archive();
  const preview = await parseBackupZip(file);
  assert.equal(preview.metadata.exported_tables.product_groups.row_count,1);
  assert.equal(preview.metadata.exported_tables.product_variants.row_count,2);
  assert.equal(preview.media.files_count,2);
  await switchToTarget();
  await runRestore(file,true);
  assert.equal(uploads,0);
  const done = await runRestore(file,false);
  assert.equal(done.data.failed_count,0,JSON.stringify(done.data.errors));
  assert.equal(uploads,2);
  assert.equal((await runRestore(file,false)).replayed,true);
  const { rows } = await db.query(`
    SELECT g.id, g.image_urls, v.attributes, i.id AS item_id, i.sku, m.url
    FROM product_groups g JOIN product_variants v ON g.id=v.group_id AND g.user_id=v.user_id
    JOIN items i ON i.id=v.item_id AND i.user_id=v.user_id
    LEFT JOIN item_media m ON m.item_id=i.id WHERE g.user_id=$1 ORDER BY v.position
  `, [other]);
  assert.equal(rows.length,2);
  for (const [index,row] of rows.entries()) {
    assert.notEqual(row.id,result.group_id);
    assert.notEqual(row.item_id,result.variants[index].item_id);
    assert.equal(row.sku,result.variants[index].sku);
    assert.deepEqual(row.attributes,variants[index].attributes);
    assert.deepEqual(row.image_urls,[photo('shared.png').replace(owner,other)]);
  }
  assert.equal(rows[0].url,photo('individual.png').replace(owner,other));
  assert.equal(rows[1].url,null);
});

test('even an empty product group protects the target from unconfirmed replacement', async () => {
  await seedPaid();
  const file = await archive();
  await switchToTarget();
  await db.query("INSERT INTO product_groups(user_id,name,attribute_names) VALUES($1,'Keep',ARRAY['Condition'])",[other]);
  await runRestore(file,false,409);
  assert.equal((await db.query('SELECT name FROM product_groups WHERE user_id=$1',[other])).rows[0].name,'Keep');
});

test('a pre-group archive restores standalone items but cannot replace existing groups', async () => {
  await seedPaid();
  const zip = await JSZip.loadAsync(await (await archive()).arrayBuffer());
  const meta = JSON.parse(await zip.file('metadata.json').async('string'));
  for (const key of ['product_groups','product_variants']) {
    delete meta.exported_tables[key];
    zip.remove('json/' + key + '.json');
    zip.remove('csv/' + key + '.csv');
  }
  zip.file('metadata.json', JSON.stringify(meta));
  const legacy = new File([await zip.generateAsync({ type:'uint8array' })], 'old.zip');
  await switchToTarget();
  await db.query("INSERT INTO product_groups(user_id,name,attribute_names) VALUES($1,'Keep',ARRAY['Size'])",[other]);
  await runRestore(legacy,false,400,true);
  assert.equal((await db.query('SELECT name FROM product_groups WHERE user_id=$1',[other])).rows[0].name,'Keep');
  assert.equal(uploads,0);
  await db.query('DELETE FROM product_groups WHERE user_id=$1',[other]);
  const result = await runRestore(legacy,false);
  assert.equal(result.data.failed_count,0);
  assert.equal((await totals(other)).items,1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM product_variants')).rows[0].n,0);
});

test('a linked paid item survives partial return, restore and final return without touching its sibling', async () => {
  await seedPaid(3);
  const one = async (sql, args = []) => {
    const { rows } = await db.query(sql,args);
    assert.equal(rows.length,1);
    return rows[0];
  };
  const parent = { name:'Riders',attribute_names:['Condition'] };
  const { result } = await one('SELECT create_product_group($1,$2) AS result',[
    JSON.stringify(parent),JSON.stringify([{
      attributes:{ Condition:'Boxed' },item:{ name:'Test item',quantity:1,cost_price:12,selling_price:35 },
    }]),
  ]);
  const paid = await one('SELECT * FROM items WHERE invoice_id IS NOT NULL');
  await one('SELECT group_existing_items($1,$2)',[
    JSON.stringify({ ...parent,id:result.group_id }),
    JSON.stringify([{ item_id:paid.id, attributes:{ Condition:'Loose' }, expected:{
      name:paid.name,sku:paid.sku,status:paid.status,quantity:paid.quantity,reserved:paid.quantity_reserved,
    } }]),
  ]);
  async function checkAccount(uid, quantity, revenue) {
    const linked = await one(`SELECT i.id,i.sku,i.quantity,i.quantity_reserved,g.id AS group_id,
      ii.id AS line_id,inv.id AS invoice_id,inv.status,inv.final_total::int AS net,
      (SELECT sum(r.quantity_reserved)::int FROM inventory_reservations r WHERE r.item_id=i.id) AS holds,
      (SELECT balance::int FROM wallets w WHERE w.user_id=g.user_id) AS balance
      FROM product_groups g JOIN product_variants v ON g.id=v.group_id
      JOIN items i ON i.id=v.item_id AND i.user_id=g.user_id
      JOIN invoice_items ii ON ii.item_id=i.id
      JOIN invoices inv ON inv.id=ii.invoice_id AND inv.user_id=g.user_id
      WHERE g.user_id=$1 AND v.attributes->>'Condition'='Loose'`,[uid]);
    assert.deepEqual([linked.sku,linked.quantity,linked.quantity_reserved,linked.holds,linked.net,linked.balance],
      [paid.sku,quantity,1,1,revenue,100+revenue]);
    const boxed = await one(`SELECT i.sku,i.quantity FROM product_variants v JOIN items i ON i.id=v.item_id
      WHERE v.group_id=$1 AND v.attributes->>'Condition'='Boxed'`,[linked.group_id]);
    assert.deepEqual(boxed,{sku:result.variants[0].sku,quantity:1});
    return linked;
  }
  const returnOne = async row => {
    const response = await one("SELECT * FROM process_invoice_return($1,auth.uid(),$2,1,25,'QA','QA')",
      [row.invoice_id,row.line_id]);
    assert.equal(response.success,true,response.message);
  };
  await returnOne(await checkAccount(owner,3,50));
  const original = await checkAccount(owner,4,25);
  const file = await archive();
  await switchToTarget();
  await runRestore(file,true);
  assert.equal((await totals(other)).items,0);
  const done = await runRestore(file,false);
  assert.equal(done.data.failed_count + done.data.skipped_missing_parent_count,0);
  assert.equal((await runRestore(file,false)).replayed,true);
  const copy = await checkAccount(other,4,25);
  for (const key of ['group_id','id','invoice_id','line_id']) assert.notEqual(copy[key],original[key]);
  const refund = await one(`SELECT f.type FROM invoice_refunds f JOIN invoice_item_returns r ON r.id=f.legacy_return_id
    JOIN transactions t ON t.id=f.wallet_transaction_id AND t.user_id=f.user_id
    WHERE r.invoice_item_id=$1 AND f.user_id=$2`,[copy.line_id,other]);
  assert.equal(refund.type,'return');
  await db.exec('SET ROLE authenticated');
  await returnOne(copy);
  assert.equal((await checkAccount(other,5,0)).status,'returned');
  await db.exec('RESET ROLE');
  assert.deepEqual(await checkAccount(owner,4,25),original);
});
