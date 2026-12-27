// refetchOnMount is disabled globally. Refresh inactive views too, so returning
// to a cached dashboard or wallet after a mutation shows the new totals.
const userViews = new Set([
  'invoices', 'items', 'available-items', 'invoice-items', 'clients',
  'invoice-quick-add-items', 'fast-sell-suggestions',
  'wallets', 'allWallets', 'wallet-receipts', 'business-wallets',
  'wallet-cashflow-trend', 'wallet-cashflow-breakdown', 'wallet-monthly-summary',
  'wallet-monthly-transactions-export', 'dashboard-sales', 'dashboard-business-wallet-balance',
  'dashboard-refunds', 'dashboard-expenses', 'dashboard-expenses-30d', 'invoice-list-shipment-statuses',
]);

export function refreshInvoiceFinancials(queryClient, userId, invoiceId) {
  return queryClient.invalidateQueries({
    refetchType: 'all',
    predicate: ({ queryKey: [view, id, owner] }) => {
      if (userViews.has(view)) return id === userId;
      if (view === 'invoice' || view === 'invoice-shipment') return id === invoiceId;
      if (view === 'wallet') return owner === userId;
      if (view === 'transactions' || view === 'uninvoiced-items') {
        return id === userId || owner === userId;
      }
      return ['client', 'dashboard', 'pelanggan', 'sales'].includes(view);
    },
  });
}

// A previous adjustment or return can leave less than the original unit price.
export function suggestedReturnAmount(unitPrice, quantity, finalTotal) {
  const priceCents = Math.round(Number(unitPrice) * 100);
  const balanceCents = Math.round(Number(finalTotal) * 100);
  if (!Number.isFinite(priceCents) || !Number.isFinite(balanceCents) || !Number.isInteger(quantity)) return '0.00';
  return (Math.max(0, Math.min(priceCents * quantity, balanceCents)) / 100).toFixed(2);
}

export function canReversePayment(invoice, shipment) {
  if (invoice.status !== 'paid' || Number(invoice.adjustment_total) !== 0 ||
      Number(invoice.returned_total) !== 0 || invoice.refunds?.length ||
      invoice.invoice_refunds?.length || invoice.invoice_item_returns?.length) return false;
  if (invoice.shipment_id && (!shipment || shipment.id !== invoice.shipment_id ||
      !['pending', 'not_required'].includes(shipment.ship_status) || shipment.tracking_no ||
      shipment.shipped_at || Number(shipment.shipping_cost) !== 0 ||
      (shipment.courier_paid && invoice.courier_payment_mode !== 'platform'))) return false;

  // Only payments made by the new RPC have an inventory snapshot.
  const history = invoice.transactions ?? [];
  const reversed = new Set(history.filter(tx => tx.type === 'refund_adjustment')
    .map(tx => tx.metadata?.reverses_payment_id));
  const active = history.filter(tx => tx.transaction_type === 'sale' && !reversed.has(tx.id));
  return active.length === 1 && Boolean(active[0].metadata?.stock_debits);
}
