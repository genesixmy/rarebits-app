// Run separately in a disposable directory. See tests/database/README.md.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { walletBalance, walletReport } from '../../src/components/wallet/walletReport.js';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { calculateRealityCheck } from '../../src/lib/dashboardRealityCheck.js';
import { buildFinancialMetricsFromSalesLines } from '../../src/lib/financialDefinitions.js';

const invoice = '40000000-0000-4000-8000-000000000001';
const item = '30000000-0000-4000-8000-000000000001';

before(initializeDatabase);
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
  const { rows: postings } = await db.query('SELECT to_jsonb(t) AS tx FROM transactions t');
  const transactions = postings.map(row => row.tx);
  const { wallet_id: id, transaction_date: today } = transactions[0];
  const report = walletReport(transactions, [{ id }], {
    summaryWalletId: id, chartWalletId: 'all', days: 1, today, monthValue: today.slice(0, 7),
  });
  assert.equal(report.summary.net, revenue);
  assert.equal(report.trend[0].Masuk - report.trend[0].Keluar, revenue);
  assert.equal(report.monthlyRows.length, transactions.length);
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

withInvoice('two accounts may use the same daily number while each account rejects duplicates', async () => {
  const { number } = await one('SELECT generate_invoice_number(auth.uid()) AS number');
  await db.query('UPDATE invoices SET invoice_number = $1 WHERE id = $2', [number, invoice]);
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
  assert.equal((await one('SELECT generate_invoice_number(auth.uid()) AS number')).number, number);
  const insert = "INSERT INTO invoices(user_id,invoice_number,status) VALUES(auth.uid(),$1,'draft')";
  await db.query(insert, [number]);
  assert.deepEqual((await db.query('SELECT user_id FROM invoices WHERE invoice_number=$1', [number])).rows, [{ user_id: other }]);
  await db.exec('SAVEPOINT duplicate_number');
  await assert.rejects(db.query(insert, [number]), { code: '23505' });
  await db.exec('ROLLBACK TO duplicate_number');
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  assert.deepEqual((await db.query('SELECT id FROM invoices WHERE invoice_number=$1', [number])).rows, [{ id: invoice }]);
});

withPaidInvoice('account-scoped wallet and invoice calls require the signed-in owner', async () => {
  const wallet = (await one('SELECT id FROM wallets')).id;
  const { rows } = await db.query(`SELECT count(*)::int AS guarded,
    bool_and(NOT has_function_privilege('anon', oid, 'execute')) AS anonymous_blocked
    FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc LIKE '%RareBits core owner check%'`);
  assert.deepEqual(rows, [{ guarded: 27, anonymous_blocked: true }]);
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${other}'`);
  for (const [sql, args] of [
    ['SELECT * FROM adjust_wallet_balance_manually($1,$2,0)', [owner, wallet]],
    ['SELECT generate_invoice_number($1)', [owner]],
    ['SELECT * FROM create_or_update_invoice_for_sold_item($1,$2)', [item, owner]],
  ]) {
    await db.exec('SAVEPOINT rpc_owner');
    await assert.rejects(db.query(sql, args), { code: '42501' });
    await db.exec('ROLLBACK TO rpc_owner');
  }
  await db.exec(`SET LOCAL request.jwt.claim.sub = '${owner}'`);
  assert.deepEqual(await state(), paid);
});

withPaidInvoice('profile reads stay private while published catalog contact details remain available', async () => {
  assert.deepEqual((await db.query('SELECT id FROM profiles')).rows, [{ id: owner }]);
  assert.equal((await one("SELECT has_table_privilege('anon', 'public.profiles', 'select') AS allowed")).allowed, false);
  const { public_code: code } = await one(`INSERT INTO catalogs(user_id, title, selection_type)
    VALUES (auth.uid(), 'Public sample', 'all') RETURNING public_code`);
  await db.exec(`RESET search_path; SET LOCAL request.jwt.claim.sub = '${other}'`);
  assert.deepEqual((await db.query('SELECT id FROM profiles')).rows, [{ id: other }]);
  assert.deepEqual((await db.query('SELECT display_name FROM get_catalog_contact_public($1)', [code])).rows,
    [{ display_name: 'SmokeOwner' }]);
  assert.equal((await db.query('SELECT * FROM get_catalog_contact_public($1)', ['missing'])).rows.length, 0);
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

// Set a session date that disagrees with Malaysia regardless of the real test time.
withInvoice('invoice numbering, payment, reversal and refunds use Malaysia dates without changing the session', async () => {
  const { zone, day } = await one(`SELECT
    CASE WHEN (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date =
      (now() AT TIME ZONE 'Etc/GMT+12')::date THEN 'Pacific/Kiritimati' ELSE 'Etc/GMT+12' END AS zone,
    (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date::text AS day`);
  await db.query("SELECT set_config('TimeZone', $1, true)", [zone]);
  assert.notEqual((await one('SELECT current_date::text AS day')).day, day);
  const generated = await one("SELECT generate_invoice_number(auth.uid()) AS number");
  assert.equal(generated.number, 'RB-INV-' + day.replaceAll('-', '') + '-001');
  await db.exec("UPDATE invoices SET invoice_date = DEFAULT");
  assert.equal((await one('SELECT invoice_date::text AS day FROM invoices')).day, day);
  await rpc(pay);
  await rpc(reverse);
  await rpc(pay);
  await rpc(refund);
  await rpc(returnOne);
  const { rows } = await db.query("SELECT transaction_date::text AS day FROM transactions");
  assert.deepEqual(rows.map(row => row.day), Array(5).fill(day));
  assert.equal((await one("SELECT current_setting('TimeZone') AS zone")).zone, zone);
  assert.deepEqual(await state(), { stock: 4, balance: 115, status: 'partially_returned', total: 15, sales: 2 });
  await rpc("adjust_wallet_balance_manually(auth.uid(), (SELECT id FROM wallets), 110)");
  assert.equal((await one("SELECT transaction_date::text AS day FROM transactions WHERE type = 'pelarasan_manual_kurang'")).day, day);
});

withInvoice('separate business wallets and personal cash reconcile across payment and reversal', async () => {
  await db.exec(`INSERT INTO wallets (user_id, name, balance, account_type, created_at)
    VALUES (auth.uid(), 'Second', 10.25, 'Business', now() + interval '1 day'),
           (auth.uid(), 'Personal', 800, 'Personal', now() - interval '1 day')`);
  const balances = async () => {
    const { rows } = await db.query('SELECT balance::float8, account_type FROM wallets');
    return ['Business', 'Personal'].map(type => walletBalance(rows.filter(row => row.account_type === type)));
  };
  assert.deepEqual(await balances(), [110.25, 800]);
  await rpc(pay);
  assert.deepEqual(await balances(), [160.25, 800]);
  await rpc(reverse);
  assert.deepEqual(await balances(), [110.25, 800]);
});

// Phase 3G.1: reservation rows are claims on stock, not sales.
const customer = '20000000-0000-4000-8000-000000000001';
async function hold(qty, client = customer, note = 'test') {
  const { rows } = await db.query(
    'INSERT INTO inventory_reservations(item_id,quantity_reserved,customer_id,note) VALUES ($1,$2,$3,$4) RETURNING id',
    [item, qty, client, note]);
  return rows[0].id;
}
async function snapshot() {
  return one(`SELECT quantity, quantity_reserved AS reserved, status,
    coalesce((SELECT jsonb_agg(to_jsonb(r) - 'item_id' - 'created_at' ORDER BY id)
      FROM inventory_reservations r WHERE item_id = items.id),'[]') AS holds
    FROM items WHERE id = '${item}'`);
}

async function saveHolds(expected, holds, quantity = 5) {
  const values = { id: item, name: 'Edited', quantity, status: holds.length ? 'reserved' : 'tersedia' };
  return db.query('SELECT save_item_with_reservations($1,$2,$3)',
    [values, expected, holds].map(value => JSON.stringify(value)));
}

withInvoice('walk-in cannot consume a named hold or sell the held units again', async () => {
  await hold(3);
  const before = await snapshot();
  await db.exec('UPDATE invoices SET client_id=NULL');
  const second = '40000000-0000-4000-8000-000000000002';
  await db.exec(`INSERT INTO invoices(id,user_id,invoice_number,status,shipping_method,shipping_required)
    VALUES ('${second}',auth.uid(),'WALK-2','draft','walk_in',false)`);
  // Both invoices were prepared while two units were still available.
  await rpc(`add_item_to_invoice('${second}', '${item}', 2, 25, auth.uid())`);
  await rpc(pay);
  assert.deepEqual(await snapshot(), { ...before, quantity: 3 });
  await rpc(`add_item_to_invoice('${second}', '${item}', 2, 25, auth.uid())`, false);
  await db.exec('SAVEPOINT second_sale');
  await assert.rejects(rpc(`mark_invoice_as_paid('${second}',auth.uid())`), /Insufficient stock/);
  await db.exec('ROLLBACK TO second_sale');
  assert.equal((await state()).balance, 150);
  assert.deepEqual(await snapshot(), { ...before, quantity: 3 });
});

withInvoice('anonymous sale and reversal leave all other reservations intact', async () => {
  await hold(2);
  await hold(1, null);
  const before = await snapshot();
  await db.exec('UPDATE invoices SET client_id=NULL');
  await rpc(pay);
  await rpc(reverse);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await state()).balance, 100);
});

withInvoice('payment uses matching holds only and reversal restores original IDs and quantities once', async () => {
  await hold(1, customer, 'first');
  await hold(2, customer, 'second');
  const untouched = await hold(2, null);
  const before = await snapshot();
  for (let i = 0; i < 2; i++) {
    await rpc(pay);
    const paidStock = await snapshot();
    assert.equal(paidStock.reserved, 3);
    assert.equal(paidStock.holds.find(row => row.id === untouched).quantity_reserved, 2);
    await rpc(reverse);
    await rpc(reverse, false);
    assert.deepEqual(await snapshot(), before);
    assert.equal((await state()).balance, 100);
  }
});

withInvoice('a fully consumed reservation is restored on reversal', async () => {
  await hold(1);
  const before = await snapshot();
  await rpc(pay);
  assert.deepEqual(await snapshot(), { quantity: 3, reserved: 0, status: 'tersedia', holds: [] });
  await rpc(reverse);
  assert.deepEqual(await snapshot(), before);
});

withInvoice('overbooking fails even outside the form', async () => {
  await hold(4);
  await assert.rejects(hold(2), /melebihi stok/);
});

withInvoice('item quantity cannot drop below active holds', async () => {
  await hold(4);
  await assert.rejects(db.exec('UPDATE items SET quantity = 3'), /Stok tidak mencukupi/);
});

withInvoice('reservation diff preserves unchanged IDs, reduces before growing and rejects stale editors', async () => {
  const first = await hold(4);
  const second = await hold(1);
  const before = await snapshot();
  await saveHolds(before, before.holds);
  assert.deepEqual(await snapshot(), before);
  const edits = before.holds.map(r => ({ ...r, quantity_reserved: r.id === first ? 1 : 4 }));
  await saveHolds(before, edits);
  const after = await snapshot();
  assert.equal(after.holds.find(r => r.id === second).quantity_reserved, 4);
  await assert.rejects(saveHolds(before, []), /Muat semula/);
});

withInvoice('a failed edit rolls back removed holds and item stock', async () => {
  await hold(3);
  const before = await snapshot();
  await db.exec('SAVEPOINT edit');
  await assert.rejects(saveHolds(before, [{ quantity_reserved: 1, customer_id: other }], 9), /Pelanggan/);
  await db.exec('ROLLBACK TO edit');
  assert.deepEqual(await snapshot(), before);
});

withInvoice('a manual sold status cannot clear an outstanding hold', async () => {
  await hold(1);
  await assert.rejects(db.query("SELECT save_item_with_reservations($1,$2,'[]')", [
    JSON.stringify({ id: item, name: 'Sale', quantity: 5, status: 'terjual' }), JSON.stringify(await snapshot()),
  ]), /Gunakan invois/);
});

withInvoice('legacy counter remains protected on unassigned sales', async () => {
  await db.exec("UPDATE invoices SET client_id=NULL; UPDATE items SET quantity_reserved=3, status='reserved'");
  await rpc(pay);
  assert.equal((await snapshot()).reserved, 3);
  await rpc(reverse);
  assert.equal((await snapshot()).reserved, 3);
});

withInvoice('a reassigned hold prevents partial reversal and leaves the ledger intact', async () => {
  await hold(3);
  await rpc(pay);
  await db.exec('UPDATE inventory_reservations SET customer_id=NULL');
  await db.exec('SAVEPOINT undo');
  await assert.rejects(rpc(reverse), /Pemilik tempahan/);
  await db.exec('ROLLBACK TO undo');
  assert.deepEqual(await state(), paid);
  assert.equal((await snapshot()).reserved, 1);
});

withInvoice('creating an item with holds and releasing only one preserves the surviving ID', async () => {
  const result = await one(`SELECT save_item_with_reservations(
    '{"name":"Other","quantity":3,"status":"reserved"}',NULL,
    '[{"quantity_reserved":2},{"quantity_reserved":1}]') AS saved`);
  assert.equal(result.saved.quantity_reserved, 3);
  await hold(2);
  const keep = await hold(1);
  const before = await snapshot();
  await saveHolds(before, before.holds.filter(r => r.id === keep), 1);
  assert.deepEqual(await snapshot(), { quantity: 1, reserved: 1, status: 'reserved',
    holds: before.holds.filter(r => r.id === keep) });
});

withInvoice('a legacy sold item cannot be paid again through an existing invoice', async () => {
  await db.exec("UPDATE items SET status='terjual' WHERE id='" + item + "'");
  await db.exec('SAVEPOINT stale_payment');
  await assert.rejects(rpc(pay), /Insufficient stock/);
  await db.exec('ROLLBACK TO stale_payment');
  assert.deepEqual(await state(), unpaid);
  assert.equal((await snapshot()).status, 'terjual');
  assert.equal((await one('SELECT count(*)::int AS count FROM transactions')).count, 0);
});

withInvoice('catalog and both draft APIs exclude sold stock even when the original quantity is positive', async () => {
  const { id, public_code: publicCode } = await one(`INSERT INTO catalogs(user_id,title,selection_type,include_all_items,only_available,is_active)
    VALUES (auth.uid(),'Stock check','all',true,true,true) RETURNING id,public_code`);
  await db.exec("RESET search_path");
  const catalog = async () => (await db.query(
    'SELECT available_quantity FROM public.get_catalog_items_public($1::text,NULL::text) WHERE item_id=$2',
    [publicCode, item],
  )).rows;
  assert.deepEqual(await catalog(), [{ available_quantity: 5 }]);
  const draft = await one(`INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required)
    VALUES (auth.uid(),'RESALE-TEST','draft','walk_in',false) RETURNING id`);
  await db.exec("UPDATE items SET status='terjual' WHERE id='" + item + "'");
  await rpc(`add_item_to_invoice('${draft.id}','${item}',auth.uid())`, false);
  await rpc(`add_item_to_invoice('${draft.id}','${item}',1,25,auth.uid())`, false);
  assert.equal((await db.query("SELECT id FROM invoice_items WHERE invoice_id=$1",[draft.id])).rows.length, 0);
  assert.deepEqual(await catalog(), []);
  await db.exec("UPDATE catalogs SET only_available=false WHERE id='" + id + "'");
  assert.deepEqual(await catalog(), [{ available_quantity: 0 }]);
});
