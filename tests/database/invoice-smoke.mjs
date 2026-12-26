// Run separately in a disposable directory. See tests/database/README.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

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

function withPaidInvoice(name, check) {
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
      await rpc(pay);
      assert.deepEqual(await state(), paid);
      await check();
    } finally {
      await db.exec('ROLLBACK');
    }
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
