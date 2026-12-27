import React, { useEffect, useMemo, useState } from 'react';
import { BUSINESS_ZONE, businessDate } from '@/lib/businessDates';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Download } from 'lucide-react';
import { walletReport } from './walletReport';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import {
  classificationLabel,
  getTransactionDirection,
  resolveTransactionClassification,
} from './transactionClassification';

const RANGE_OPTIONS = [7, 30, 90];

const TYPE_LABEL = {
  sale: 'Jualan',
  topup: 'Top Up',
  transfer_in: 'Transfer Masuk',
  expense: 'Perbelanjaan',
  transfer_out: 'Transfer Keluar',
  adjustment: 'Pelarasan',
  other: 'Lain-lain',
};

const formatNumber = (value) => `RM ${Number(value || 0).toFixed(2)}`;
const WALLET_GRAPH_THEME = {
  inflow: '#22c1dd',
  inflowSoft: '#67e8f9',
  outflow: '#8b5cf6',
  outflowSoft: '#c4b5fd',
  axis: '#94a3b8',
  grid: '#e2e8f0',
  tooltipText: '#334155',
  tooltipBg: '#ffffff',
  tooltipBorder: '#e2e8f0',
  tooltipShadow: '0 10px 30px -16px rgba(15, 23, 42, 0.45)',
};

const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  const stringValue = String(value);
  return `"${stringValue.replace(/"/g, '""')}"`;
};

const WalletAnalytics = ({ wallets = [], transactions = [] }) => {
  const { toast } = useToast();

  const [days, setDays] = useState(30);
  const [chartWalletId, setChartWalletId] = useState('all');
  const [monthValue, setMonthValue] = useState(() => businessDate().slice(0, 7));
  const [summaryWalletId, setSummaryWalletId] = useState(wallets[0]?.id || '');

  const hasWalletSelector = wallets.length > 1;
  const selectedSummaryWallet = wallets.find((wallet) => wallet.id === summaryWalletId) || null;

  useEffect(() => {
    if (chartWalletId === 'all') return;
    if (!wallets.some((wallet) => wallet.id === chartWalletId)) {
      setChartWalletId('all');
    }
  }, [wallets, chartWalletId]);

  useEffect(() => {
    if (summaryWalletId && wallets.some((wallet) => wallet.id === summaryWalletId)) return;
    setSummaryWalletId(wallets[0]?.id || '');
  }, [wallets, summaryWalletId]);

  const today = businessDate();
  const { trend, summary, monthlyRows, breakdownRows } = useMemo(
    () => walletReport(transactions, wallets, { chartWalletId, summaryWalletId, monthValue, days, today }),
    [transactions, wallets, chartWalletId, summaryWalletId, monthValue, days, today]
  );
  const trendRows = useMemo(() => trend.map(row => ({
    ...row,
    label: new Date(row.date).toLocaleDateString('ms-MY', { timeZone: 'UTC', day: '2-digit', month: 'short' }),
  })), [trend]);

  const inflowBreakdown = useMemo(
    () =>
      breakdownRows
        .filter((row) => row.flow_group === 'inflow')
        .map((row) => ({
          label: TYPE_LABEL[row.flow_type] || row.flow_type,
          total: parseFloat(row.total || 0),
        }))
        .sort((a, b) => b.total - a.total),
    [breakdownRows]
  );

  const outflowBreakdown = useMemo(
    () =>
      breakdownRows
        .filter((row) => row.flow_group === 'outflow')
        .map((row) => ({
          label: TYPE_LABEL[row.flow_type] || row.flow_type,
          total: parseFloat(row.total || 0),
        }))
        .sort((a, b) => b.total - a.total),
    [breakdownRows]
  );

  const hasTrendData = trendRows.some((row) => row.Masuk > 0 || row.Keluar > 0);

  const handleExportMonthlyCsv = () => {
    if (!summaryWalletId) {
      toast({ title: 'Sila pilih wallet dahulu.', variant: 'destructive' });
      return;
    }
    if (!monthlyRows || monthlyRows.length === 0) {
      toast({ title: 'Tiada transaksi untuk bulan dipilih.', variant: 'destructive' });
      return;
    }

    const walletName = selectedSummaryWallet?.name || 'Wallet';
    const summaryLines = [
      ['Bulan', monthValue],
      ['Wallet', walletName],
      ['Masuk', summary.inflow.toFixed(2)],
      ['Keluar', summary.outflow.toFixed(2)],
      ['Net', summary.net.toFixed(2)],
      [],
    ];

    const headers = ['Transaction Date', 'Recorded At (MYT)', 'Type', 'Description', 'Amount', 'Wallet Name', 'Reference'];

    const rows = monthlyRows.map((tx) => {
      const classification = resolveTransactionClassification(tx);
      const amountValue = Math.abs(Number(tx.amount)) * getTransactionDirection(tx);
      const reference = tx.invoice_id || tx.transfer_id || '';

      return [
        tx.transaction_date,
        new Date(tx.created_at).toLocaleString('ms-MY', { timeZone: BUSINESS_ZONE }),
        classificationLabel(classification),
        tx.description || tx.category || '-',
        amountValue.toFixed(2),
        walletName,
        reference,
      ];
    });

    const csvLines = [
      ...summaryLines.map((line) => line.map(csvCell).join(',')),
      headers.map(csvCell).join(','),
      ...rows.map((line) => line.map(csvCell).join(',')),
    ];

    const csvContent = csvLines.join('\n');
    const encodedUri = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `ringkasan_wallet_${walletName.replace(/\s+/g, '_')}_${monthValue}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast({ title: 'CSV ringkasan bulanan berjaya dieksport.' });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <CardTitle>Ringkasan Bulanan</CardTitle>
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            onClick={handleExportMonthlyCsv}
            disabled={!summaryWalletId}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-medium text-muted-foreground">Bulan</label>
              <Input
                type="date"
                value={`${monthValue}-01`}
                onChange={(event) => {
                  if (!event.target.value) return;
                  setMonthValue(event.target.value.slice(0, 7));
                }}
              />
            </div>
            <div>
              <label className="mb-2 block text-xs font-medium text-muted-foreground">Wallet</label>
              <Select
                value={summaryWalletId}
                onChange={(event) => setSummaryWalletId(event.target.value)}
                disabled={!wallets.length}
              >
                {wallets.length > 0 ? (
                  wallets.map((wallet) => (
                    <option key={wallet.id} value={wallet.id}>
                      {wallet.name}
                    </option>
                  ))
                ) : (
                  <option value="">Tiada wallet</option>
                )}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-green-200 bg-green-50 p-4">
              <p className="text-xs font-medium text-green-700">Aliran Masuk</p>
              <p className="mt-1 text-xl font-bold text-green-700">{formatNumber(summary.inflow)}</p>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <p className="text-xs font-medium text-red-700">Aliran Keluar</p>
              <p className="mt-1 text-xl font-bold text-red-700">{formatNumber(summary.outflow)}</p>
            </div>
            <div className={cn(
              'rounded-lg border p-4',
              summary.net >= 0 ? 'border-blue-200 bg-blue-50' : 'border-orange-200 bg-orange-50'
            )}>
              <p className={cn('text-xs font-medium', summary.net >= 0 ? 'text-blue-700' : 'text-orange-700')}>Net</p>
              <p className={cn('mt-1 text-xl font-bold', summary.net >= 0 ? 'text-blue-700' : 'text-orange-700')}>
                {formatNumber(summary.net)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {RANGE_OPTIONS.map((value) => (
              <Button
                key={value}
                type="button"
                variant={days === value ? 'default' : 'outline'}
                size="sm"
                onClick={() => setDays(value)}
                className={cn(days === value && 'brand-gradient text-white')}
              >
                {value} Hari
              </Button>
            ))}
          </div>
          {hasWalletSelector && (
            <div className="w-full md:w-64">
              <Select value={chartWalletId} onChange={(event) => setChartWalletId(event.target.value)}>
                <option value="all">Semua Wallet</option>
                {wallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold">Aliran Masuk vs Aliran Keluar</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Trend tunai {days} hari terakhir</p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: WALLET_GRAPH_THEME.inflow }} />
                Aliran Masuk
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: WALLET_GRAPH_THEME.outflow }} />
                Aliran Keluar
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {!hasTrendData ? (
            <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
              Tiada transaksi untuk julat masa ini.
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-2.5">
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={trendRows} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="walletInflowFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={WALLET_GRAPH_THEME.inflow} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={WALLET_GRAPH_THEME.inflow} stopOpacity={0.03} />
                    </linearGradient>
                    <linearGradient id="walletOutflowFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={WALLET_GRAPH_THEME.outflow} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={WALLET_GRAPH_THEME.outflow} stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={WALLET_GRAPH_THEME.grid} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: WALLET_GRAPH_THEME.axis }}
                  />
                  <YAxis
                    tickFormatter={(value) => `RM${Number(value).toFixed(0)}`}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: WALLET_GRAPH_THEME.axis }}
                    width={44}
                  />
                  <Tooltip
                    labelStyle={{ color: WALLET_GRAPH_THEME.tooltipText, fontWeight: 600 }}
                    itemStyle={{ color: WALLET_GRAPH_THEME.tooltipText }}
                    contentStyle={{
                      backgroundColor: WALLET_GRAPH_THEME.tooltipBg,
                      border: `1px solid ${WALLET_GRAPH_THEME.tooltipBorder}`,
                      borderRadius: '0.75rem',
                      boxShadow: WALLET_GRAPH_THEME.tooltipShadow,
                    }}
                    formatter={(value, name) => [formatNumber(value), name]}
                  />
                  <Area
                    type="monotone"
                    dataKey="Masuk"
                    stroke={WALLET_GRAPH_THEME.inflow}
                    fill="url(#walletInflowFill)"
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 5, fill: WALLET_GRAPH_THEME.inflow, stroke: '#ffffff', strokeWidth: 2 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="Keluar"
                    stroke={WALLET_GRAPH_THEME.outflow}
                    fill="url(#walletOutflowFill)"
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 5, fill: WALLET_GRAPH_THEME.outflow, stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Pecahan Masuk</CardTitle>
          </CardHeader>
          <CardContent>
            {inflowBreakdown.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">Tiada aliran masuk.</div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={inflowBreakdown} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="walletBreakdownInflowFill" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={WALLET_GRAPH_THEME.inflowSoft} stopOpacity={0.95} />
                      <stop offset="100%" stopColor={WALLET_GRAPH_THEME.inflow} stopOpacity={0.95} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={WALLET_GRAPH_THEME.grid} />
                  <XAxis
                    type="number"
                    tickFormatter={(value) => `RM${Number(value).toFixed(0)}`}
                    fontSize={12}
                    tick={{ fill: WALLET_GRAPH_THEME.axis }}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={110}
                    fontSize={12}
                    tick={{ fill: WALLET_GRAPH_THEME.axis }}
                  />
                  <Tooltip
                    labelStyle={{ color: WALLET_GRAPH_THEME.tooltipText, fontWeight: 600 }}
                    itemStyle={{ color: WALLET_GRAPH_THEME.tooltipText }}
                    contentStyle={{
                      backgroundColor: WALLET_GRAPH_THEME.tooltipBg,
                      border: `1px solid ${WALLET_GRAPH_THEME.tooltipBorder}`,
                      borderRadius: '0.75rem',
                      boxShadow: WALLET_GRAPH_THEME.tooltipShadow,
                    }}
                    formatter={(value) => formatNumber(value)}
                  />
                  <Bar dataKey="total" fill="url(#walletBreakdownInflowFill)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Pecahan Keluar</CardTitle>
          </CardHeader>
          <CardContent>
            {outflowBreakdown.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">Tiada aliran keluar.</div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={outflowBreakdown} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="walletBreakdownOutflowFill" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={WALLET_GRAPH_THEME.outflowSoft} stopOpacity={0.95} />
                      <stop offset="100%" stopColor={WALLET_GRAPH_THEME.outflow} stopOpacity={0.95} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={WALLET_GRAPH_THEME.grid} />
                  <XAxis
                    type="number"
                    tickFormatter={(value) => `RM${Number(value).toFixed(0)}`}
                    fontSize={12}
                    tick={{ fill: WALLET_GRAPH_THEME.axis }}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={110}
                    fontSize={12}
                    tick={{ fill: WALLET_GRAPH_THEME.axis }}
                  />
                  <Tooltip
                    labelStyle={{ color: WALLET_GRAPH_THEME.tooltipText, fontWeight: 600 }}
                    itemStyle={{ color: WALLET_GRAPH_THEME.tooltipText }}
                    contentStyle={{
                      backgroundColor: WALLET_GRAPH_THEME.tooltipBg,
                      border: `1px solid ${WALLET_GRAPH_THEME.tooltipBorder}`,
                      borderRadius: '0.75rem',
                      boxShadow: WALLET_GRAPH_THEME.tooltipShadow,
                    }}
                    formatter={(value) => formatNumber(value)}
                  />
                  <Bar dataKey="total" fill="url(#walletBreakdownOutflowFill)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default WalletAnalytics;
