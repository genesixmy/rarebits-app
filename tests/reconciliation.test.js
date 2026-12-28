import assert from 'node:assert/strict';
import test from 'node:test';
import { getTransactionDirection, resolveTransactionClassification } from '../src/components/wallet/transactionClassification.js';
import { businessDate, businessRange, inDateRange, malaysiaBounds } from '../src/lib/businessDates.js';
import { fetchWalletLedger, walletBalance, walletReport } from '../src/components/wallet/walletReport.js';

const options = { chartWalletId: 'all', summaryWalletId: 'A', days: 7, monthValue: '2027-01', today: '2027-01-01' };
const wallets = [{ id: 'A' }, { id: 'B' }];
const entry = (transaction_date, type, amount, wallet_id = 'A') => ({
  transaction_date, type, amount, wallet_id, created_at: '2026-12-31T16:30:00Z',
});

test('Malaysia midnight advances the day, month and year at 16:00 UTC', () => {
  assert.equal(businessDate(new Date('2026-12-31T15:59:59.999Z')), '2026-12-31');
  assert.equal(businessDate(new Date('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(businessDate(new Date('2027-01-01T01:30:00+08:00')), '2027-01-01');
  assert.deepEqual(malaysiaBounds({ startDate: '2026-12-01', endDate: '2026-12-31' }), {
    from: '2026-12-01T00:00:00+08:00', until: '2027-01-01T00:00:00+08:00',
  });
});

test('rolling 30 days includes both endpoints, leap day and no future sales', () => {
  const range = businessRange(30, '2024-03-01');
  assert.equal(range.startDate, '2024-02-01');
  assert.deepEqual(['2024-01-31', '2024-02-01', '2024-02-29', '2024-03-01', '2024-03-02']
    .map(day => inDateRange(day, range)), [false, true, true, true, false]);
});

test('wallet monthly rows and daily chart respect posting date even when recorded later', () => {
  const rows = [entry('2026-12-31', 'expense', 30), entry('2027-01-01', 'sale', 50),
    entry('2027-01-01', 'refund_adjustment', 10), entry('2026-12-25', 'expense', 60)];
  const report = walletReport(rows, wallets, options);
  assert.deepEqual(report.summary, { inflow: 50, outflow: 10, net: 40 });
  assert.deepEqual(report.monthlyRows, rows.slice(1, 3));
  assert.equal(report.trend.length, 7);
  assert.deepEqual(report.trend.at(-1), { date: '2027-01-01', Masuk: 50, Keluar: 10 });
  assert.equal(report.trend.at(-2).Keluar, 30);
  assert.equal(report.breakdownRows.reduce((sum, row) => sum + row.total, 0), 90);
  assert.equal(walletReport(rows, wallets, { ...options, monthValue: '2026-12' }).summary.net, -90);
});

test('a transfer includes only the in-scope legs and empty filters stay empty', () => {
  const rows = [entry(options.today, 'transfer_out', 25), entry(options.today, 'transfer_in', 25, 'B')];
  assert.equal(walletReport(rows, wallets, options).summary.net, -25);
  assert.equal(walletReport(rows, wallets, options).trend.at(-1).Masuk, 25);
  const scoped = walletReport(rows, [wallets[0]], options);
  assert.equal(scoped.trend.at(-1).Masuk, 0);
  assert.equal(scoped.trend.at(-1).Keluar, 25);
  assert.equal(walletReport([], wallets, options).summary.net, 0);
  assert.equal(walletReport(rows, [], options).monthlyRows.length, 0);
});

test('small adjustments and multiple balances reconcile to the sen', () => {
  const report = walletReport([entry(options.today, 'sale', 0.1), entry(options.today, 'sale', 0.2),
    entry(options.today, 'sales_return', 0.25)], wallets, options);
  assert.equal(report.summary.net, 0.05);
  assert.equal(walletBalance([{ balance: '0.10' }, { balance: '0.20' }]), 0.3);
});

test('a ledger with more than 1000 postings loads every page, retaining owner and wallet filters', async () => {
  const data = Array.from({ length: 1001 }, (_, id) => ({ id }));
  const client = {
    from() { this.filters = []; this.orders = []; return this; },
    select() { return this; },
    eq(key, value) { this.filters.push([key, value]); return this; },
    order(key) { this.orders.push(key); return this; },
    range(start, end) {
      assert.deepEqual(this.filters, [['user_id', 'owner'], ['wallet_id', 'A']]);
      assert.deepEqual(this.orders, ['transaction_date', 'created_at', 'id']);
      return { data: data.slice(start, end + 1) };
    },
  };
  assert.deepEqual(await fetchWalletLedger(client, 'owner', 'A'), data);
});

test('legacy adjustment defaults recover sales, expenses, topups and transfers', () => {
  for (const [type, expected, direction] of [
    ['jualan', 'sale', 1], ['pembayaran_invois', 'sale', 1], ['item_manual', 'sale', 1],
    ['perbelanjaan', 'expense', -1], ['pendapatan', 'topup', 1],
    ['pemindahan_masuk', 'transfer_in', 1], ['pemindahan_keluar', 'transfer_out', -1],
  ]) {
    const tx = { type, transaction_type: 'adjustment', amount: 10 };
    assert.equal(resolveTransactionClassification(tx), expected, type);
    assert.equal(getTransactionDirection(tx), direction, type);
  }
});

test('specific classifications, genuine adjustments and refund directions are preserved', () => {
  for (const [type, category, expected, direction] of [
    ['perbelanjaan', 'Pelarasan Baki', 'adjustment', -1],
    ['pendapatan', 'pelarasan', 'adjustment', 1],
    ['pelarasan_manual_kurang', '', 'adjustment', -1],
    ['pelarasan_manual_tambah', '', 'adjustment', 1],
    [' goodwill_adjustment ', '', 'adjustment', -1],
    ['sales_return', '', 'adjustment', -1], ['refund', '', 'adjustment', -1],
    ['unknown', '', 'adjustment', 1],
  ]) {
    const tx = { type, category, transaction_type: 'adjustment', amount: 12, invoice_id: 'invoice' };
    assert.equal(resolveTransactionClassification(tx), expected, type);
    assert.equal(getTransactionDirection(tx), direction, type);
  }
  assert.equal(resolveTransactionClassification({ type: 'jualan', transaction_type: 'expense' }), 'expense');
});

test('legacy ledger counts outgoing transfers once and keeps them separate from expenses', () => {
  const legacy = (type, amount, wallet) => ({ ...entry(options.today, type, amount, wallet), transaction_type: 'adjustment' });
  const rows = [legacy('jualan', 70), legacy('perbelanjaan', 51.01), legacy('pemindahan_keluar', 10),
    legacy('pemindahan_masuk', 10, 'B')];
  const report = walletReport(rows, wallets, options);
  assert.deepEqual(report.summary, { inflow: 70, outflow: 61.01, net: 8.99 });
  assert.equal(report.trend.at(-1).Keluar, 61.01);
  assert.equal(report.breakdownRows.find(row => row.flow_type === 'expense').total, 51.01);
  assert.equal(report.breakdownRows.find(row => row.flow_type === 'transfer_out').total, 10);
  assert.equal(walletBalance([report.summary, walletReport(rows, wallets, { ...options, summaryWalletId: 'B' }).summary]
    .map(({ net }) => ({ balance: net }))), 18.99);
});
