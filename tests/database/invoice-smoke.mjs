// Run separately in a disposable directory. See tests/database/README.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { calculateRealityCheck } from '../../src/lib/dashboardRealityCheck.js';
import { buildFinancialMetricsFromSalesLines } from '../../src/lib/financialDefinitions.js';

// Keep the optional test engine in the disposable working directory.
const { PGlite } = createRequire(resolve('package.json'))('@electric-sql/pglite');

const db = new PGlite();
const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const invoice = '40000000-0000-4000-8000-000000000001';
const item = '30000000-0000-4000-8000-000000000001';

before(async () => {
  const schema = readFileSync('schema.sql', 'utf8')
    .replace(/^\\(un)?restrict .*$/gm, '')
    .replace('CREATE SCHEMA public;', '');
  assert.doesNotMatch(schema, /^(COPY |INSERT INTO |-- Data for Name:)/im, 'Use a schema-only dump');
  // Stand-ins for Supabase Auth and API grants. The actual policies and RPCs
  // come from the public schema. No network client or real users are involved.
  await db.exec(`
    CREATE ROLE authenticated;
    CREATE ROLE anon;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT current_setting('request.jwt.claim.sub', true)::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT 'authenticated'::text $$;
    INSERT INTO auth.users(id) VALUES ('${owner}'), ('${other}');
  `);
  await db.exec(schema);
  const migration = new URL('../../supabase/migrations/20261226000087_invoice_payment_integrity.sql', import.meta.url);
  await db.exec(readFileSync(migration, 'utf8'));
  const refundMigration = new URL('../../supabase/migrations/20261226000088_preserve_invoice_refund_type.sql', import.meta.url);
  await db.exec(readFileSync(refundMigration, 'utf8'));
  await db.exec(`
    RESET search_path;
    SET row_security = on;
    INSERT INTO public.profiles(id, username) VALUES ('${owner}', 'SmokeOwner'), ('${other}', 'SmokeOther');
    GRANT USAGE ON SCHEMA public, auth TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    SET ROLE authenticated;
    SET request.jwt.claim.sub = '${owner}';
  `);
});

after(() => db.close());

async function one(sql) {
  const { rows } = await db.query(sql);
  assert.equal(rows.length, 1);
  return rows[0];
}

async function rpc(call, expected = true) {
  const result = await one('SELECT * FROM public.' + call);
  assert.equal(result.success, expected, result.message);
}

async function state() {
  return one(`
    SELECT w.balance::float8 AS balance, it.quantity AS stock, i.status,
           i.final_total::float8 AS total,
           (SELECT count(*)::int FROM transactions WHERE invoice_id = i.id AND type = 'sale') AS sales
    FROM wallets w CROSS JOIN items it CROSS JOIN invoices i
    WHERE i.id = '${invoice}' AND it.id = '${item}' AND w.account_type = 'Business'
  `);
}

const paid = { balance: 150, stock: 3, status: 'paid', total: 50, sales: 1 };
const unpaid = { balance: 100, stock: 5, status: 'finalized', total: 50, sales: 0 };
const pay = `mark_invoice_as_paid('${invoice}', auth.uid())`;
const reverse = `reverse_invoice_payment('${invoice}', auth.uid())`;

function withInvoice(name, check) {
  test(name, async () => {
    await db.exec('BEGIN');
    try {
      await db.exec(`
        INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Test wallet', 100);
        INSERT INTO clients(id, user_id, name)
          VALUES ('20000000-0000-4000-8000-000000000001', auth.uid(), 'Test client');
        INSERT INTO items(id, user_id, name, quantity, status, cost_price, selling_price)
          VALUES ('${item}', auth.uid(), 'Test item', 5, 'tersedia', 10, 25);
        INSERT INTO invoices(id, user_id, client_id, invoice_number, status, shipping_method, shipping_required)
          VALUES ('${invoice}', auth.uid(), '20000000-0000-4000-8000-000000000001', 'SMOKE-1', 'draft', 'walk_in', false);
      `);
      await rpc(`add_item_to_invoice('${invoice}', '${item}', 2, 25, auth.uid())`);
      await db.exec(`UPDATE invoices SET status = 'finalized' WHERE id = '${invoice}'`);
      assert.deepEqual(await state(), unpaid);
      await check();
    } finally {
      await db.exec('ROLLBACK');
    }
  });
}

function withPaidInvoice(name, check) {
  withInvoice(name, async () => {
    await rpc(pay);
    assert.deepEqual(await state(), paid);
    await check();
  });
}

withPaidInvoice('a second payment is rejected without changing stock or balance', async () => {
  await rpc(pay, false);
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('a goodwill refund lowers the wallet balance without restocking', async () => {
  await rpc(`process_refund('${invoice}', auth.uid(), 10, 'Test', 'Test', 'goodwill')`);
  assert.deepEqual(await state(), { ...paid, balance: 140, total: 40 });
});

withPaidInvoice('returning one unit restores one unit and refunds its price', async () => {
  await rpc(`process_invoice_return('${invoice}', auth.uid(),
    (SELECT id FROM invoice_items WHERE invoice_id = '${invoice}'), 1, 25, 'Test', 'Test')`);
  assert.deepEqual(await state(), { ...paid, balance: 125, stock: 4, total: 25, status: 'partially_returned' });
});

withPaidInvoice('a second user cannot read the six sets of records', async () => {
  for (const table of ['clients', 'invoices', 'invoice_items', 'items', 'wallets', 'transactions']) {
    const count = async () => (await one(`SELECT count(*)::int AS n FROM ${table}`)).n;
    assert.ok(await count() > 0, table);
    await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
    assert.equal(await count(), 0, table);
    await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  }
});

withPaidInvoice('reversing payment restores both wallet and inventory', async () => {
  await rpc(reverse);
  const { balance, stock, status } = await state();
  assert.deepEqual({ balance, stock, status }, { balance: 100, stock: 5, status: 'finalized' });
});

withPaidInvoice('paying again after reversal has the same net effect as one payment', async () => {
  await rpc(reverse);
  await rpc(pay);
  const { balance, stock, status } = await state();
  assert.deepEqual({ balance, stock, status }, { balance: 150, stock: 3, status: 'paid' });
});

const remove = `delete_invoice('${invoice}', auth.uid())`;
const refund = `process_refund('${invoice}', auth.uid(), 10, 'Test', 'Test', 'goodwill')`;
const returnOne = `process_invoice_return('${invoice}', auth.uid(),
  (SELECT id FROM invoice_items WHERE invoice_id = '${invoice}'), 1, 25, 'Test', 'Test')`;

withInvoice('deleting an unpaid invoice does not invent stock or change wallet balance', async () => {
  await rpc(remove);
  assert.deepEqual(await one('SELECT balance::int, quantity FROM wallets, items'), { balance: 100, quantity: 5 });
  assert.equal((await one('SELECT count(*)::int AS n FROM invoices')).n, 0);
});

withPaidInvoice('multiple payment cycles keep an audit trail and a single net payment', async () => {
  await rpc(remove, false);
  for (let i = 0; i < 2; i++) {
    await rpc(reverse);
    await rpc(reverse, false);
    await rpc(remove, false);
    await rpc(pay);
  }
  const { balance, stock } = await state();
  assert.deepEqual([balance, stock], [150, 3]);
  const cash = await one(`SELECT inflow::int, outflow::int, net::int
    FROM get_wallet_monthly_summary(auth.uid(), (SELECT id FROM wallets), current_date)`);
  assert.deepEqual(cash, { inflow: 150, outflow: 100, net: 50 });
});

withPaidInvoice('reversal debits the original wallet even when wallet order changes', async () => {
  await db.exec(`INSERT INTO wallets(user_id, name, balance, created_at)
    VALUES (auth.uid(), 'Other', 777, now() - interval '2 days')`);
  await rpc(reverse);
  assert.equal((await one("SELECT balance::int FROM wallets WHERE name='Other'")).balance, 777);
  assert.equal((await one("SELECT balance::int FROM wallets WHERE name='Test wallet'")).balance, 100);
});

withPaidInvoice('insufficient balance leaves the paid invoice intact', async () => {
  await db.exec('UPDATE wallets SET balance = 20');
  await rpc(reverse, false);
  assert.deepEqual(await state(), { ...paid, balance: 20 });
});

withPaidInvoice('old payments without stock evidence require review', async () => {
  await db.exec("UPDATE transactions SET metadata = metadata - 'stock_debits'");
  await rpc(reverse, false);
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('line changes cannot credit extra stock', async () => {
  await db.exec('UPDATE invoice_items SET quantity = 3');
  await rpc(reverse, false);
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('missing payment is not reported as a successful reversal', async () => {
  await db.exec('DELETE FROM transactions');
  await rpc(reverse, false);
  assert.deepEqual(await state(), { ...paid, sales: 0 });
});

withInvoice('manual lines do not affect inventory', async () => {
  await db.exec("UPDATE invoice_items SET item_id = NULL, is_manual = true, item_name = 'Manual'");
  await rpc(pay);
  assert.deepEqual(await state(), { ...paid, stock: 5 });
  await rpc(reverse);
  assert.deepEqual(await state(), { ...unpaid, sales: 1 });
});

withInvoice('seller shipping is credited and reversed exactly once', async () => {
  await db.exec("UPDATE invoices SET shipping_charged = 8, shipping_method = 'courier', shipping_required = true");
  await rpc(pay);
  assert.deepEqual(await state(), { ...paid, balance: 158, total: 58 });
  await rpc(reverse);
  assert.equal((await state()).balance, 100);
  await rpc(pay);
  assert.equal((await state()).balance, 158);
  assert.equal((await one('SELECT count(*)::int AS n FROM shipments')).n, 1);
  await db.exec("UPDATE shipments SET ship_status='shipped', shipped_at=now()");
  await rpc(reverse, false);
  assert.equal((await state()).balance, 158);
});

withInvoice('failed payment rolls back deductions from preceding lines', async () => {
  await db.exec(`INSERT INTO items(id, user_id, name, quantity, status, selling_price)
    VALUES ('30000000-0000-4000-8000-000000000002', auth.uid(), 'Unavailable', 0, 'tersedia', 5);
    INSERT INTO invoice_items(invoice_id, item_id, quantity, unit_price, line_total)
    VALUES ('${invoice}', '30000000-0000-4000-8000-000000000002', 1, 5, 5);
    SAVEPOINT attempt`);
  await assert.rejects(rpc(pay), /Insufficient stock/);
  await db.exec('ROLLBACK TO attempt');
  assert.deepEqual(await state(), unpaid);
});

async function checkDashboard(revenue, profit, units) {
  const { rows } = await db.query(`
    SELECT ii.*, to_jsonb(i) || jsonb_build_object('invoice_refunds', coalesce((
      SELECT jsonb_agg(f) FROM invoice_refunds f WHERE f.invoice_id = i.id
    ), '[]')) AS invoices, coalesce((
      SELECT jsonb_agg(r) FROM invoice_item_returns r WHERE r.invoice_item_id = ii.id
    ), '[]') AS invoice_item_returns
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
    WHERE i.status IN ('paid', 'partially_returned', 'returned')`);
  const metrics = buildFinancialMetricsFromSalesLines(rows);
  const { thisWeek } = calculateRealityCheck({ invoiceItems: rows });
  assert.deepEqual([metrics.totalCollected, metrics.netProfit, metrics.totalQuantitySold], [revenue, profit, units]);
  assert.deepEqual([thisWeek.revenueTotal, thisWeek.profitTotal], [revenue, profit]);
  assert.equal((await state()).balance - 100, revenue);
  // Returns and adjustments use reference_id instead of invoice_id.
  const ledger = await one(`SELECT sum(CASE WHEN type = 'sale' THEN amount ELSE -amount END)::float8 AS net
    FROM transactions WHERE invoice_id = '${invoice}' OR (reference_type = 'invoice' AND reference_id = '${invoice}')`);
  assert.equal(ledger.net, revenue);
}

withPaidInvoice('Dashboard, wallet and sales agree after reversal and repayment', async () => {
  await checkDashboard(50, 30, 2);
  await rpc(reverse);
  await checkDashboard(0, 0, 0);
  await rpc(pay);
  await checkDashboard(50, 30, 2);
});

withPaidInvoice('adjustment and return cannot be reversed as an untouched sale', async () => {
  await rpc(refund);
  await rpc(reverse, false);
  await checkDashboard(40, 20, 2);
  await rpc(returnOne);
  await rpc(reverse, false);
  await rpc(pay, false);
  await checkDashboard(15, 5, 1);
});

withPaidInvoice('full return restores all units and blocks another payment', async () => {
  await rpc(returnOne);
  await rpc(returnOne);
  await rpc(returnOne, false);
  await rpc(pay, false);
  await rpc(reverse, false);
  assert.equal((await state()).stock, 5);
  await checkDashboard(0, 0, 0);
});

withPaidInvoice('an unrelated invoice with the same amount is never reversed', async () => {
  await db.exec(`INSERT INTO invoices(user_id, invoice_number, total_amount, status)
    VALUES (auth.uid(), 'SMOKE-2', 50, 'paid');
    INSERT INTO transactions(user_id, wallet_id, type, amount, transaction_date, invoice_id, description)
    SELECT auth.uid(), w.id, 'sale', 50, current_date, i.id, 'Same price'
      FROM wallets w, invoices i WHERE i.invoice_number = 'SMOKE-2';
    UPDATE wallets SET balance = balance + 50`);
  await rpc(reverse);
  const match = await one(`SELECT s.invoice_id, r.amount::int, w.balance::int
    FROM transactions r JOIN transactions s ON s.id::text = r.metadata->>'reverses_payment_id'
    JOIN wallets w ON w.id = r.wallet_id`);
  assert.deepEqual(match, { invoice_id: invoice, amount: 50, balance: 150 });
});

withPaidInvoice('the signed-in account must match the invoice owner', async () => {
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
  for (const fn of ['reverse_invoice_payment', 'mark_invoice_as_paid', 'delete_invoice']) {
    await db.exec('SAVEPOINT forbidden');
    await assert.rejects(rpc(`${fn}('${invoice}', '${owner}')`), { code: '42501' });
    await db.exec('ROLLBACK TO forbidden');
  }
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('a duplicate sale requires review instead of guessing which payment to undo', async () => {
  await db.exec(`INSERT INTO transactions(user_id, wallet_id, type, amount, transaction_date, invoice_id)
    SELECT user_id, wallet_id, type, amount, transaction_date, invoice_id FROM transactions`);
  await rpc(reverse, false);
  assert.deepEqual(await state(), { ...paid, sales: 2 });
});

withPaidInvoice('physical return followed by goodwill retains separate labels and amounts', async () => {
  await rpc(returnOne);
  const returned = await one('SELECT type, refund_type, inventory_restocked FROM invoice_refunds');
  assert.deepEqual(returned, { type: 'return', refund_type: 'return', inventory_restocked: true });
  await checkDashboard(25, 15, 1);
  await rpc(refund);
  const goodwill = await one("SELECT type, refund_type FROM invoice_refunds WHERE amount = 10");
  assert.deepEqual(goodwill, { type: 'goodwill', refund_type: 'goodwill' });
  await checkDashboard(15, 5, 1);
});

withPaidInvoice('both explicit refund fields and the legacy default are supported', async () => {
  for (const [field, value] of [['type','cancel'], ['refund_type','correction'], ['', 'goodwill']]) {
    const row = await one(`INSERT INTO invoice_refunds (invoice_id,user_id,amount,reason${field ? ', ' + field : ''})
      VALUES ('${invoice}',auth.uid(),1,'Test'${field ? ", '" + value + "'" : ''}) RETURNING type, refund_type`);
    assert.deepEqual(row, { type: value, refund_type: value });
  }
});

withPaidInvoice('two owners can use their own inventory without seeing or changing the other account', async () => {
  const otherItem = '30000000-0000-4000-8000-000000000002';
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
  await db.exec(`INSERT INTO items(id, user_id, name, quantity, status, cost_price, selling_price)
    VALUES ('${otherItem}', auth.uid(), 'Other item', 2, 'tersedia', 5, 15)`);
  assert.deepEqual(await one('UPDATE items SET quantity = 4 RETURNING id, quantity'), { id: otherItem, quantity: 4 });
  assert.deepEqual(await one('SELECT id FROM items'), { id: otherItem });
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  assert.deepEqual(await one('SELECT id FROM items'), { id: item });
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('non-owners cannot update or remove business records or backup history', async () => {
  await db.exec("INSERT INTO business_snapshots(user_id,file_name) VALUES (auth.uid(),'owner.zip')");
  for (const table of ['clients', 'invoices', 'invoice_items', 'items', 'wallets', 'transactions', 'business_snapshots']) {
    const original = (await db.query(`SELECT id FROM ${table} ORDER BY id`)).rows;
    assert.ok(original.length > 0, table);
    await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
    for (const command of [`SELECT id FROM ${table}`, `UPDATE ${table} SET id = id RETURNING id`, `DELETE FROM ${table} RETURNING id`]) {
      assert.deepEqual((await db.query(command)).rows, [], table);
    }
    await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
    assert.deepEqual((await db.query(`SELECT id FROM ${table} ORDER BY id`)).rows, original, table);
  }
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('inventory and backup records must be created under the signed-in owner', async () => {
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
  for (const statement of [
    `INSERT INTO business_snapshots(user_id,file_name) VALUES ('${owner}', 'test.zip')`,
    `INSERT INTO items(user_id, name, quantity, status, cost_price, selling_price)
     VALUES ('${owner}', 'Test', 1, 'tersedia', 5, 8)`,
  ]) {
    await db.exec('SAVEPOINT ownership');
    await assert.rejects(db.exec(statement), { code: '42501' });
    await db.exec('ROLLBACK TO ownership');
  }
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  assert.deepEqual(await state(), paid);
});
