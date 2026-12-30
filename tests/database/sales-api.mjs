// Local PostgREST adapter for the browser test. Only business operations in this
// scenario run against the in-memory database. Unused read-only lookups are empty.
import assert from 'node:assert/strict';
import { db, owner } from './fixture.mjs';

export const user = {
  id: owner, email: 'owner@example.invalid', role: 'authenticated', aud: 'authenticated',
  app_metadata: {}, user_metadata: {},
};
const procedures = new Set([
  'get_wallet_monthly_summary', 'get_wallet_monthly_transactions_export',
  'generate_invoice_number', 'add_item_to_invoice', 'recalculate_invoice_totals',
  'update_invoice_status', 'mark_invoice_as_paid', 'reverse_invoice_payment',
  'process_refund', 'process_invoice_return', 'update_invoice_shipping_charged',
]);
// PostgREST sends numeric columns as JSON numbers and dates as calendar strings.
async function query(sql, values) {
  const { rows, fields } = await db.query(sql, values);
  for (const { name, dataTypeID } of fields) {
    if (dataTypeID !== 1700 && dataTypeID !== 1082) continue;
    for (const row of rows) {
      if (row[name] == null) continue;
      row[name] = dataTypeID === 1700 ? Number(row[name]) : row[name].toISOString().slice(0, 10);
    }
  }
  return rows;
}

export async function seed() {
  await db.exec(`
    INSERT INTO wallets(user_id, name, balance) VALUES (auth.uid(), 'Test wallet', 100);
    INSERT INTO clients(user_id, name) VALUES (auth.uid(), 'Test client');
  `);
}

async function procedure(name, body) {
  if (name === 'seller_session_v1') return true; // Auth is simulated by the local browser fixture.
  if (name === 'get_user_tags') return [];
  if (name === 'group_existing_items') {
    const [row] = await query('SELECT public.group_existing_items($1::jsonb,$2::jsonb) AS result',
      [JSON.stringify(body.p_group), JSON.stringify(body.p_variants)]);
    return row.result;
  }
  if (name === 'create_product_group') {
    const [row] = await query('SELECT public.create_product_group($1::jsonb,$2::jsonb) AS result',
      [JSON.stringify(body.p_group), JSON.stringify(body.p_variants)]);
    return row.result;
  }
  if (name === 'inventory_sku_batch') {
    const [row] = await query('SELECT public.inventory_sku_batch($1::uuid[],$2::jsonb) AS plan',
      [body.p_ids, body.p_confirm && JSON.stringify(body.p_confirm)]);
    return row.plan;
  }
  if (name === 'save_item_with_reservations') {
    const [result] = await query('SELECT public.save_item_with_reservations($1::jsonb,$2::jsonb,$3::jsonb) AS item',
      [JSON.stringify(body.p_item), body.p_expected && JSON.stringify(body.p_expected), JSON.stringify(body.p_holds)]);
    return result.item;
  }
  if (['get_catalog_public', 'get_catalog_items_public', 'get_catalog_company_public'].includes(name)) {
    assert.equal(body.p_public_code, 'test-public');
    assert.equal(body.p_access_code, null);
    if (name === 'get_catalog_public') return [{ title: 'Katalog Ujian', is_active: true, access_granted: true }];
    return [];
  }
  assert(procedures.has(name), 'Unexpected RPC: ' + name);
  const args = Object.keys(body).map((key, i) => {
    assert.match(key, /^p_[a-z_]+$/);
    return key + ' => $' + (i + 1);
  });
  const rows = await query('SELECT * FROM public.' + name + '(' + args.join(',') + ')', Object.values(body));
  if (name.startsWith('get_wallet_monthly_')) return rows;
  if (name === 'generate_invoice_number') return rows[0].generate_invoice_number;
  assert.equal(rows[0].success, true, name + ': ' + rows[0].message);
  return rows;
}

async function write(table, method, params, body) {
  if (method === 'DELETE' && ['item_media', 'invoice_fees'].includes(table)) {
    // No images or fee rules are seeded in this scenario.
    assert.deepEqual(await query('SELECT id FROM ' + table), []);
    return [];
  }
  if (method === 'POST' && ['client_phones', 'client_addresses'].includes(table)) {
    assert.equal(body.length, 1);
    const key = table === 'client_phones' ? 'phone_number' : 'address';
    return query('INSERT INTO ' + table + '(client_id,' + key + ') VALUES ($1,$2) RETURNING *',
      [body[0].client_id, body[0][key]]);
  }
  assert(['clients', 'items', 'invoices', 'reminders'].includes(table), 'Unexpected write: ' + method + ' ' + table);
  const columns = Object.keys(body);
  for (const column of columns) assert.match(column, /^[a-z_]+$/);
  const record = 'jsonb_populate_record(NULL::' + table + ', $1::jsonb)';
  if (method === 'POST') {
    assert.equal(body.user_id, owner);
    return query('INSERT INTO ' + table + '(' + columns.join(',') + ') SELECT ' +
      columns.join(',') + ' FROM ' + record + ' RETURNING *', [JSON.stringify(body)]);
  }
  assert.equal(method, 'PATCH');
  const id = params.get('id');
  assert(id?.startsWith('eq.'));
  return query('UPDATE ' + table + ' SET (' + columns.join(',') + ') = (SELECT ' +
    columns.join(',') + ' FROM ' + record + ') WHERE id=$2 AND user_id=auth.uid() RETURNING *',
    [JSON.stringify(body), id.slice(3)]);
}

export async function snapshot() {
  const [wallet] = await query('SELECT * FROM wallets');
  const items = await query('SELECT * FROM items');
  const transactions = await query('SELECT * FROM transactions ORDER BY created_at');
  const invoices = await query('SELECT * FROM invoices');
  const lines = await query('SELECT * FROM invoice_items');
  const returns = await query('SELECT * FROM invoice_item_returns');
  const refunds = await query('SELECT * FROM invoice_refunds');
  return { wallet, items, transactions, invoices, lines, returns, refunds };
}

async function read(table, params) {
  if (table === 'invoice_settings') return [{
    user_id: owner, company_name: 'Test & Co', qr_mode: 'url', qr_enabled_paperang: true,
    qr_url: 'https://example.invalid/cat/test-public', qr_label: 'Katalog Ujian',
    show_logo_paperang: true, logo_url: 'https://example.invalid/unavailable.png',
  }];
  if (table === 'categories') return [{ id: 'cat', name: 'Test category', color: '#123456' }];
  if (table === 'product_variants') return query(
    'SELECT v.*,to_jsonb(g) AS product_groups FROM product_variants v JOIN product_groups g ON g.id=v.group_id');
  if (table === 'profiles') return [{ id: owner, username: 'Test owner' }];
  if (table === 'clients') {
    const id = params.get('id');
    return id ? query('SELECT * FROM clients WHERE id=$1',[id.slice(3)]) : query('SELECT * FROM clients');
  }
  if (!['wallets', 'items', 'transactions', 'invoices', 'invoice_items', 'invoice_item_returns', 'invoice_refunds'].includes(table)) return [];
  const { wallet, items, transactions, invoices, lines, returns, refunds } = await snapshot();
  const holds = table === 'items' ? await query('SELECT * FROM inventory_reservations') : [];
  const saleLines = lines.map(line => {
    const item = items.find(row => row.id === line.item_id);
    return { ...line, item, items: item, invoice_item_returns: returns.filter(row => row.invoice_item_id === line.id) };
  });
  const details = invoices.map(inv => ({
    ...inv, invoice_items: saleLines.filter(line => line.invoice_id === inv.id),
    invoice_refunds: refunds.filter(row => row.invoice_id === inv.id),
    invoice_item_returns: returns.filter(row => row.invoice_id === inv.id),
    refunds: [], invoice_fees: [], client: null, transactions: transactions.filter(tx => tx.invoice_id === inv.id),
  }));
  const result = {
    wallets: [wallet],
    items: items.map(item => ({ ...item, inventory_reservations: holds.filter(row => row.item_id === item.id), item_media: [],
      invoices: invoices.find(inv => inv.id === item.invoice_id) ?? null })),
    transactions: transactions.map(tx => ({ ...tx, wallets: wallet })),
    invoices: details,
    invoice_items: saleLines.map(line => {
      const inv = invoices.find(row => row.id === line.invoice_id);
      const invoice = { ...inv, invoice_refunds: refunds.filter(row => row.invoice_id === inv.id), invoice_fees: [] };
      return { ...line, invoice, invoices: invoice };
    }),
    invoice_item_returns: returns, invoice_refunds: refunds,
  }[table];
  return result.filter(row => [...params].every(([key, value]) => {
    if ((key === 'transaction_date' || key === 'created_at') && /^(gte|lte|lt)\./.test(value)) {
      const [operator, ...rest] = value.split('.');
      const bound = rest.join('.');
      const left = key === 'created_at' ? new Date(row[key]).getTime() : row[key];
      const right = key === 'created_at' ? Date.parse(bound) : bound;
      return operator === 'gte' ? left >= right : operator === 'lt' ? left < right : left <= right;
    }
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3);
    if (value.startsWith('neq.')) return String(row[key]) !== value.slice(4);
    if (value.startsWith('in.(')) return value.slice(4, -1).split(',').includes(String(row[key]));
    return true;
  }));
}

export async function handle(request) {
  const { pathname, searchParams } = new URL(request.url());
  const table = pathname.split('/').at(-1);
  if (pathname.endsWith('/token')) return { access_token: 'fake.test.token', refresh_token: 'test',
    expires_in: 3600, token_type: 'bearer', user };
  if (pathname.endsWith('/user')) return user;
  if (pathname.includes('/rpc/')) return procedure(table, request.postDataJSON());
  const rows = request.method() === 'GET' || request.method() === 'HEAD'
    ? await read(table, searchParams)
    : await write(table, request.method(), searchParams, request.postDataJSON());
  return request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows;
}
