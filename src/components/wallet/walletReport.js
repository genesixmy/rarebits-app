import { businessDate, businessRange, shiftDay } from '../../lib/businessDates.js';
import { getTransactionDirection, resolveTransactionClassification } from './transactionClassification.js';

export const fetchWallets = async (supabase, userId) => {
  const { data, error } = await supabase.from('wallets').select('*').eq('user_id', userId).order('created_at', { ascending: true });
  if (error) throw error;
  return data;
};

export function walletBalance(wallets) {
  return wallets.reduce((sen, wallet) => sen + Math.round(Number(wallet.balance) * 100), 0) / 100;
}

export async function fetchWalletLedger(client, userId, walletId) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const query = client.from('transactions').select('*, wallets(name, account_type)').eq('user_id', userId);
    if (walletId) query.eq('wallet_id', walletId);
    const { data, error } = await query
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

// All views use the same filtered ledger, including an empty selection.
// Sum in sen so statement totals match the individual lines.
export function walletReport(transactions, wallets, { chartWalletId, summaryWalletId, monthValue, days, today = businessDate() }) {
  const allowed = new Set(wallets.map(wallet => wallet.id));
  const { startDate } = businessRange(days, today);
  const daily = new Map();
  for (let i = 0; i < days; i++) {
    daily.set(shiftDay(startDate, i), { inflow: 0, outflow: 0 });
  }
  const monthly = { inflow: 0, outflow: 0 };
  const monthlyRows = [];
  const groups = { inflow: new Map(), outflow: new Map() };
  for (const tx of transactions) {
    if (!allowed.has(tx.wallet_id)) continue;
    const day = tx.transaction_date;
    const amount = Math.round(Math.abs(Number(tx.amount)) * 100);
    const flow = getTransactionDirection(tx) < 0 ? 'outflow' : 'inflow';
    if (tx.wallet_id === summaryWalletId && day.startsWith(monthValue + '-')) {
      monthly[flow] += amount;
      monthlyRows.push(tx);
    }
    if (!daily.has(day) || (chartWalletId !== 'all' && tx.wallet_id !== chartWalletId)) continue;
    daily.get(day)[flow] += amount;
    const type = resolveTransactionClassification(tx);
    const group = groups[flow];
    group.set(type, (group.get(type) || 0) + amount);
  }
  monthlyRows.sort((a, b) => a.transaction_date.localeCompare(b.transaction_date)
    || a.created_at.localeCompare(b.created_at));
  return {
    monthlyRows,
    summary: {
      inflow: monthly.inflow / 100,
      outflow: monthly.outflow / 100,
      net: (monthly.inflow - monthly.outflow) / 100,
    },
    trend: Array.from(daily, ([date, { inflow, outflow }]) => ({
      date, Masuk: inflow / 100, Keluar: outflow / 100,
    })),
    breakdownRows: Object.entries(groups).flatMap(([flow_group, group]) =>
      Array.from(group, ([flow_type, total]) => ({ flow_group, flow_type, total: total / 100 }))),
  };
}
