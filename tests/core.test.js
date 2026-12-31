import { parseShippingDraft, readSen, shippingDraft, shippingQuote } from '../src/lib/shippingPolicy.js';
import { itemReference } from '../src/lib/invoices/itemReference.js';
import { planExistingGroup } from '../src/lib/existingGroup.js';
import { inventoryRows, fetchVariantIndex, variantMatches } from '../src/lib/inventoryGroups.js';
import { newVariant, pasteVariants, planGroup, registerGroup } from '../src/lib/productGroups.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { getAvailableStock, getEditableItemStatus, getInventoryDisplayStatus, getItemStock, inventoryBadge } from '../src/lib/inventoryStatus.js';
import { QueryClient } from '@tanstack/react-query';
import { buildFinancialMetricsFromSalesLines, buildSalesReport, getSaleLineItemSubtotal, getSaleLineFinancialBreakdown } from '../src/lib/financialDefinitions.js';
import { canReversePayment, refreshInvoiceFinancials, suggestedReturnAmount } from '../src/lib/invoices/payment.js';
import { getInvoicePlatformFeeTotal } from '../src/lib/invoiceFees.js';
import {
  isDeliveryRequiredForInvoice,
  isPendingShippingInvoice,
  resolveCourierPaymentModeForInvoice,
  resolveShippingMethodForInvoice,
} from '../src/lib/shipping.js';

test('invoice fee rows replace the legacy total and respect a zero override', () => {
  assert.equal(getInvoicePlatformFeeTotal({
    channel_fee_amount: 20,
    invoice_fees: [
      { amount: 8, amount_override: '0' },
      { amount: '3.25' },
      { amount: 10, amount_override: '2.50' },
    ],
  }), 5.75);
});

test('legacy invoices use the channel fee when fee rows are absent or empty', () => {
  assert.equal(getInvoicePlatformFeeTotal({ channel_fee_amount: '4.50' }), 4.5);
  assert.equal(getInvoicePlatformFeeTotal({ invoice_fees: [], channel_fee_amount: 2 }), 2);
});

test('negative overrides fall back to the original fee and invalid fees contribute zero', () => {
  assert.equal(getInvoicePlatformFeeTotal({
    invoice_fees: [{ amount: 3, amount_override: -1 }, { amount: -2 }, { amount: 'invalid' }],
  }), 3);
});

test('shipping inputs use integer sen and reject ambiguous or excessive amounts', () => {
  assert.equal(readSen('14,50'), 1450);
  assert.equal(readSen(' 0.01 '), 1);
  assert.equal(readSen('9999.00', 999900), 999900);
  for (const bad of ['', '-1', '2.501', '1,000.00', '0.001', '1e2', '9999.01', 'RM5']) {
    assert.equal(readSen(bad, 999900), null);
  }
});

test('unconfigured, unknown, disabled and zero-price zones are distinct', () => {
  const draft = shippingDraft();
  assert.equal(shippingQuote(null, 'sabah', 1000), null);
  draft.zones.sabah.enabled = true;
  assert.equal(parseShippingDraft(draft).policy, null);
  draft.zones.sabah.rate = '0.00';
  draft.zones.labuan.rate = '16.50';
  const { policy } = parseShippingDraft(draft);
  assert.deepEqual(shippingQuote(policy, 'sabah', 1000), { feeSen: 0, reason: 'flat' });
  for (const zone of ['labuan', 'other', 'pickup', 'constructor']) {
    assert.equal(shippingQuote(policy, zone, 1000), null);
  }
  assert.equal(shippingDraft(policy).zones.labuan.rate, '16.50');
  assert.equal(shippingQuote({ ...policy, version: 2 }, 'sabah', 1000), null);
});

test('only eligible active destinations qualify strictly above the subtotal threshold', () => {
  const draft = shippingDraft();
  draft.zones.peninsula = { enabled: true, rate: '8', free: true };
  draft.zones.sarawak = { enabled: true, rate: '14,50', free: false };
  draft.pickup = true;
  draft.freeEnabled = true;
  draft.above = '150';
  const { policy } = parseShippingDraft(draft);
  assert.deepEqual(parseShippingDraft(shippingDraft(policy)).policy, policy);
  for (const subtotal of [0, 14999, 15000]) assert.equal(shippingQuote(policy, 'peninsula', subtotal).feeSen, 800);
  assert.deepEqual(shippingQuote(policy, 'peninsula', 15001), { feeSen: 0, reason: 'promotion' });
  assert.equal(shippingQuote(policy, 'sarawak', 15001).feeSen, 1450);
  assert.equal(shippingQuote({ ...policy, freeEnabled: false }, 'peninsula', 18000).feeSen, 800);
  assert.deepEqual(shippingQuote(policy, 'pickup', 15001), { feeSen: 0, reason: 'pickup' });
  for (const bad of [-1, NaN, 0.5, '100']) assert.equal(shippingQuote(policy, 'peninsula', bad), null);
});

test('a promotion needs a threshold and at least one eligible active zone', () => {
  const draft = shippingDraft();
  draft.freeEnabled = true;
  draft.zones.labuan.free = true;
  assert.ok(parseShippingDraft(draft).errors.above);
  draft.above = '100';
  assert.ok(parseShippingDraft(draft).errors.free);
  draft.zones.labuan.enabled = true;
  draft.zones.labuan.rate = '9999.01';
  assert.ok(parseShippingDraft(draft).errors.labuan);
  draft.zones.labuan.rate = '15';
  assert.ok(parseShippingDraft(draft).policy);
});

test('pending shipping excludes walk-ins and only counts paid deliveries still awaiting dispatch', () => {
  const paid = { status: 'paid', shipping_required: true, shipping_method: 'courier', shipping_charged: 0 };
  assert.equal(isPendingShippingInvoice(paid), true);
  for (const method of ['walk_in', 'Walk-in', 'pickup', 'meetup']) {
    assert.equal(isPendingShippingInvoice({ ...paid, shipping_method: method }), false);
  }
  assert.equal(isPendingShippingInvoice({ ...paid, shipping_required: false }), false);
  assert.equal(isPendingShippingInvoice({ ...paid, status: 'draft' }), false);
  assert.equal(isPendingShippingInvoice({ ...paid, shipment: { tracking_no: 'MY123' } }), false);
  assert.equal(isPendingShippingInvoice(paid, { ship_status: 'delivered' }), false);
  assert.equal(isPendingShippingInvoice({ ...paid, delivery_status: 'completed' }), false);
});

test('Vault refunds pause dispatch in both the Dashboard and invoice queue', () => {
  const paid = {
    platform: 'Vault', status: 'paid', shipping_required: true, shipping_method: 'delivery',
    total_amount: '100.50', final_total: '100.50', invoice_refunds: [],
  };
  const shipment = { ship_status: 'pending', tracking_no: null };
  const partial = { ...paid, final_total: '90.50', invoice_refunds: [{ amount: '10.00' }] };
  const full = { ...partial, final_total: '0.00', invoice_refunds: [{ amount: 10 }, { amount: 90.5 }] };

  for (const [invoice, expected] of [[paid, true], [partial, false], [full, false],
    [{ ...partial, platform: 'Direct' }, true]]) {
    assert.equal(isPendingShippingInvoice({ ...invoice, shipment }), expected);
    assert.equal(isPendingShippingInvoice(invoice, shipment), expected);
  }
});

test('free courier delivery still requires shipping, free pickup does not', () => {
  assert.equal(isDeliveryRequiredForInvoice({ shipping_method: 'courier', shipping_charged: 0 }), true);
  assert.equal(isDeliveryRequiredForInvoice({ shipping_method: 'pickup', shipping_charged: 0 }), false);
});

test('legacy invoices infer delivery from a positive shipping charge', () => {
  assert.equal(resolveShippingMethodForInvoice({ shipping_charged: '7.50' }), 'courier');
  assert.equal(resolveShippingMethodForInvoice({ shipping_charged: 0 }), 'walk_in');
});

test('platform-managed courier payments are distinct from default seller collection', () => {
  assert.equal(resolveCourierPaymentModeForInvoice({ courier_payment_mode: 'platform' }), 'platform');
  assert.equal(resolveCourierPaymentModeForInvoice({}), 'seller');
});

test('missing line total applies a return refund only once', () => {
  const line = {
    quantity: 2, unit_price: 25,
    invoice_item_returns: [{ returned_quantity: 1, refund_amount: 25 }],
  };
  assert.equal(getSaleLineItemSubtotal(line), 25);
});

test('reversal is available only for an identifiable, unadjusted payment', () => {
  const sale = { id: 'sale1', transaction_type: 'sale', metadata: { stock_debits: {} } };
  const invoice = { status: 'paid', adjustment_total: 0, returned_total: 0, transactions: [sale] };
  assert.equal(canReversePayment(invoice), true);
  for (const change of [
    { status: 'finalized' }, { adjustment_total: 10 }, { returned_total: 25 },
    { transactions: [{ ...sale, metadata: {} }] }, { transactions: [sale, sale] },
    { transactions: [sale, { type: 'refund_adjustment', metadata: { reverses_payment_id: sale.id } }] },
    { invoice_refunds: [{ amount: 10 }] }, { shipment_id: 'pending' },
  ]) assert.equal(canReversePayment({ ...invoice, ...change }), false);
  const courier = { ...invoice, shipment_id: 's1' };
  const pending = { id: 's1', shipping_cost: 0, ship_status: 'pending' };
  assert.equal(canReversePayment(courier, pending), true);
  assert.equal(canReversePayment(courier, { ...pending, ship_status: 'shipped' }), false);
  assert.equal(canReversePayment(courier, { ...pending, courier_paid: true }), false);
});

test('return suggestions respect prior adjustments and the remaining paid balance', () => {
  assert.equal(suggestedReturnAmount(25, 1, 45), '25.00');
  assert.equal(suggestedReturnAmount(25, 2, 45), '45.00');
  assert.equal(suggestedReturnAmount(25, 1, '20.00'), '20.00');
  assert.equal(suggestedReturnAmount('0.29', 3, 1), '0.87');
  assert.equal(suggestedReturnAmount(25, 1, 0), '0.00');
});

test('sales retains shipping and fees once on full return and excludes unrelated dates and drafts', () => {
  const invoice = {
    id: 'i', invoice_date: '2026-12-27', status: 'returned', shipping_charged: 8,
    shipment: { courier_paid: true, shipping_cost: 6 }, channel_fee_amount: 3,
  };
  const line = { invoice, quantity: 1, line_total: 25, cost_price: 10,
    invoice_item_returns: [{ returned_quantity: 1, refund_amount: 25 }] };
  const report = buildSalesReport([line, line,
    { ...line, invoice: { ...invoice, id: 'd', status: 'draft' } },
    { ...line, invoice: { ...invoice, id: 'old', invoice_date: '2026-12-26' } },
  ], { startDate: '2026-12-27', endDate: '2026-12-27' });
  assert.equal(report.rows.length, 0);
  assert.equal(report.financialMetrics.soldInvoiceCount, 0);
  assert.equal(report.financialMetrics.netProfit, -1);
  assert.equal(report.financialMetrics.shippingCharged, 8);
  assert.equal(report.financialMetrics.platformFeeTotal, 3);
});

test('a final return after goodwill leaves no sold units or double deduction', () => {
  const line = { quantity: 2, line_total: 50, cost_price: 10,
    invoice: { id: 'i', status: 'partially_returned', adjustment_total: 5 },
    invoice_item_returns: [{ returned_quantity: 1, refund_amount: 25 }] };
  const partial = buildSalesReport([line]);
  assert.equal(getSaleLineFinancialBreakdown(partial.rows[0], partial.financialMetrics).netRevenueAfterGoodwill, 20);
  assert.equal(partial.financialMetrics.netProfit, 10);
  line.invoice.status = 'returned';
  line.invoice_item_returns.push({ returned_quantity: 1, refund_amount: 20 });
  const full = buildSalesReport([line]);
  assert.equal(full.financialMetrics.netProfit, 0);
  assert.equal(full.financialMetrics.soldInvoiceCount, 0);
  assert.equal(full.rows.length, 0);
});

test('financial changes refresh inactive dashboard and account queries for the current user', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const related = [
    ['dashboard-business-wallet-balance', 'a'], ['dashboard-sales', 'a'], ['items', 'a'],
    ['transactions', 'wallet1', 'a'], ['transactions', 'a', 'all'], ['wallet', 'wallet1', 'a'],
    ['invoice-quick-add-items', 'a', ['item']], ['fast-sell-suggestions', 'a'],
    ['invoice', 'inv1'], ['invoice-items', 'a'], ['wallet-monthly-summary', 'a', 'wallet1'],
  ];
  const unrelated = [['invoice', 'inv2'], ['wallets', 'b'],
    ['invoice-quick-add-items', 'b', ['item']], ['fast-sell-suggestions', 'b'], ['transactions', 'wallet1', 'b'], ['theme']];
  for (const queryKey of [...related, ...unrelated]) {
    let calls = 0;
    await client.fetchQuery({ queryKey, queryFn: async () => ++calls });
  }
  await refreshInvoiceFinancials(client, 'a', 'inv1');
  for (const key of related) assert.equal(client.getQueryData(key), 2);
  for (const key of unrelated) assert.equal(client.getQueryData(key), 1);
  client.clear();
});

test('legacy goodwill labels on physical returns do not reduce profit twice', () => {
  for (const evidence of [{ affects_inventory: true }, { legacy_return_id: 'stock-return' }]) {
    const sale = {
      quantity: 2, line_total: 50, cost_price: 10,
      invoice_item_returns: [{ returned_quantity: 1, refund_amount: 25 }],
      invoices: {
        id: 'inv', status: 'partially_returned', adjustment_total: 0, returned_total: 25,
        total_amount: 50, final_total: 25,
        invoice_refunds: [{ type: 'goodwill', refund_type: 'goodwill', amount: 25, ...evidence }],
      },
    };
    const result = buildFinancialMetricsFromSalesLines([sale]);
    assert.equal(result.netProfit, 15);
    assert.equal(result.goodwillAdjustments, 0);
    sale.invoices.invoice_refunds.push({ type: 'goodwill', amount: 10 });
    assert.equal(buildFinancialMetricsFromSalesLines([sale]).netProfit, 5);
  }
});

test('inventory shows a depleted invoice item as sold without triggering a manual sale', () => {
  const item = Object.freeze({ status: 'tersedia', quantity: 0, invoice_quantity: 1 });
  assert.equal(getItemStock(item), 0);
  assert.equal(getInventoryDisplayStatus(item), 'terjual');
  assert.equal(item.status, 'tersedia');
  assert.equal(getInventoryDisplayStatus({ status: 'reserved', quantity: '0', actual_sold_amount: 85 }), 'terjual');
  assert.equal(getInventoryDisplayStatus({ quantity: 0, invoices: { status: 'paid' } }), 'terjual');
});

test('partial sales, restored stock and reservations do not imply sold out', () => {
  const partial = { status: 'tersedia', quantity: 1, invoice_quantity: 2, actual_sold_amount: 170 };
  assert.equal(getInventoryDisplayStatus(partial), 'tersedia');
  assert.equal(getInventoryDisplayStatus({ ...partial, status: 'reserved', quantity_reserved: 1 }), 'reserved');
  assert.equal(getInventoryDisplayStatus({ ...partial, status: 'terjual' }), 'terjual');
  assert.equal(getInventoryDisplayStatus({ quantity: 0, status: 'tersedia' }), 'habis');
  assert.equal(getItemStock({ quantity: '0' }), 0);
  assert.equal(getItemStock({ quantity: null }), 1);
  assert.equal(getItemStock(), 1);
});

test('a consumed reservation does not block editing or reappear when stock is restored', () => {
  const item = { status: 'reserved', quantity: 0, invoice_quantity: 1, quantity_reserved: 0, inventory_reservations: [] };
  const form = { status: getEditableItemStatus(item), quantity: getItemStock(item) };
  assert.equal(form.status, 'tersedia');
  assert.equal(getInventoryDisplayStatus(item, form), 'terjual');
  assert.equal(getInventoryDisplayStatus(item, { ...form, quantity: 2 }), 'tersedia');
  assert.equal(getInventoryDisplayStatus({ ...item, quantity: 2, quantity_reserved: 1 }), 'reserved');
  assert.equal(getEditableItemStatus({ ...item, inventory_reservations: [{ quantity_reserved: 1 }] }), 'reserved');
  assert.equal(getInventoryDisplayStatus(null, { status: 'tersedia', quantity: 1 }), 'tersedia');
});

test('sale availability ignores legacy sold quantities without rewriting stock', () => {
  const item = Object.freeze({ status: 'terjual', quantity: 1 });
  assert.equal(getAvailableStock(item), 0);
  assert.equal(getItemStock(item), 1);
  assert.equal(getAvailableStock({ status: 'reserved', quantity: '5' }, 4), 1);
  assert.equal(getAvailableStock({ status: 'tersedia', quantity: null }), 0);
  assert.equal(getAvailableStock({ status: 'tersedia', quantity: 2 }, 3), 0);
});

test('product rows copy values without copying identities, validate combinations and existing SKUs', () => {
  const group = { name:'Core', category:'Rider', attrs:['Character','Condition'], rack:'', date:'2026-12-28', description:'' };
  const a = { ...newVariant(), values:['A','Loose'], cost:'5', price:'10', sku:'abc', files:['file'] };
  const b = newVariant(a);
  assert.notEqual(b.id,a.id);
  assert.equal(b.sku,'');
  assert.deepEqual(b.files,[]);
  b.values[1] = ' LOOSE ';
  const issues = planGroup(group,[a,b],[{sku:'ABC'}]).problems.join(' ');
  assert.match(issues,/SKU/);
  assert.match(issues,/Kombinasi/);
  const pasted = pasteVariants('Rider A\tBoxed\r\nRider B\tLoose',2,a);
  assert.throws(() => pasteVariants('Missing',2,a),/lajur/);
  const plan = planGroup(group,pasted,[]);
  assert.deepEqual(plan.problems,[]);
  assert.equal(plan.variants[1].item.cost_price,5);
  assert.equal(plan.variants[1].attributes.Condition,'Loose');
  assert.equal(plan.variants[1].item.sku,null);
  assert.ok(planGroup(group,[{...a,quantity:'0',price:'1.234'}],[]).problems.length);
});

test('group photo cleanup only removes new uploads on confirmed failure', async () => {
  const paths = [], removed = [];
  const storage = {
    upload: async path => { paths.push(path); return {}; },
    getPublicUrl: path => ({ data:{ publicUrl:path } }),
    remove: async keys => { removed.push(...keys); return { data:keys }; },
  };
  const client = { storage:{ from:()=>storage }, rpc:async () => ({ error:{code:'23505'} }) };
  const run = () => registerGroup(client,'owner',{parent:{},variants:[{}]},[[1],[2]],async()=>({type:'image/png'}));
  await assert.rejects(run,/SKU/);
  assert.equal(paths.length,2);
  assert.deepEqual(removed,paths);
  client.rpc = async () => { throw Error('offline'); };
  await assert.rejects(run,err => err.uncertain);
  assert.equal(removed.length,2);
  client.rpc = async (_,args) => {
    assert.deepEqual(args.p_group.image_urls,[paths[4]]);
    assert.deepEqual(args.p_variants[0].image_urls,[paths[5]]);
    return {data:{ group_id:'group', variants:[{}] }};
  };
  await run();
  assert.equal(removed.length,2);
});

test('grouped view excludes standalone items and sums only matching, unsold stock', () => {
  const group = { id:'g', name:'Riders' };
  const link = position => ({ position, attributes:{ Condition:'Boxed' }, product_groups:group });
  const links = new Map([['a',link(2)],['b',link(0)],['c',link(1)]]);
  const items = [
    { id:'a',quantity:4,quantity_reserved:3,inventory_reservations:[{quantity_reserved:1}] },
    { id:'single',quantity:1 },
    { id:'b',quantity:9,status:'terjual' },
    { id:'c',quantity:2,quantity_reserved:2 },
  ];
  const rows = inventoryRows(items,links,true,false);
  assert.equal(rows.length,1);
  const [entry] = rows;
  assert.deepEqual(inventoryRows([items[1]],links,true,false),[]);
  assert.deepEqual(inventoryRows(items,new Map(),true,false),[]);
  assert.deepEqual(inventoryRows(items,new Map(),false,false).map(row => row.item),items);
  assert.deepEqual(entry.children.map(item => item.id),['b','c','a']);
  assert.deepEqual([entry.available,entry.held],[3,3]);
  assert.deepEqual(inventoryRows(items,links,false,false).map(row => row.item),items);
  assert.equal(inventoryRows(items,links,true,true)[0].children[0],items[0]);
  assert.equal(inventoryRows(items.slice(0,1),links,true,false)[0].held,1);
  assert.equal(variantMatches(links.get('a'),'rider'),true);
  assert.equal(variantMatches(links.get('b'),'boxed'),true);
  assert.equal(variantMatches(undefined,'boxed'),false);
});

test('variant lookup pages by owner and fails explicitly on unavailable group data', async () => {
  const client = {
    from(table) { assert.equal(table,'product_variants'); return this; },
    select() { return this; },
    eq(key,value) { assert.deepEqual([key,value],['user_id','owner']); return this; },
    order(key) { assert.equal(key,'item_id'); return this; },
    range(start,end) {
      assert.equal(end,start+499);
      return {data:Array.from({length:start === 0 ? 500 : 1}, (_,i) => ({
        item_id:start+i, product_groups:{id:'group'},
      }))};
    },
  };
  assert.equal((await fetchVariantIndex(client,'owner')).size,501);
  client.range = () => ({error:Error('offline')});
  await assert.rejects(fetchVariantIndex(client,'owner'),/offline/);
});

test('link preview preserves blank SKUs and original item fields, rejects incomplete and existing combinations', () => {
  const group = { id:'g', name:'Collectibles', attribute_names:['Type','Condition'] };
  const item = { id:'a', name:'Existing', sku:null, quantity:2, quantity_reserved:1, status:'reserved' };
  const links = new Map([['b',{ product_groups:group, attributes:{ Type:'DX',Condition:'Loose' } }]]);
  const plan = values => planExistingGroup(group,[{ item, values }],links);
  assert.ok(plan(['dx',' LOOSE ']).errors.length);
  assert.ok(plan(['DX']).errors.length);
  const preview = plan([' DX ','Boxed']);
  assert.deepEqual(preview.errors,[]);
  item.quantity = 3;
  assert.deepEqual(preview.params.p_variants,[{ item_id:'a', attributes:{Type:'DX',Condition:'Boxed'},
    expected:{name:'Existing',sku:null,quantity:2,reserved:1,status:'reserved'} }]);
  const rows = [item,{...item,id:'c'}].map(i => ({item:i,values:['DX','Boxed']}));
  assert.ok(planExistingGroup(group,rows,links).errors.length);
  assert.ok(planExistingGroup({...group,attribute_names:['Type',' type']},rows.slice(0,1),links).errors.length);
});

test('invoice item references distinguish inventory without renaming it', () => {
  assert.equal(itemReference({sku:' RB-1 '}),'SKU: RB-1');
  assert.equal(itemReference({sku:null,id:'old-12345678'}),'ID: 12345678');
  assert.equal(itemReference(null,'line-87654321'),'ID: 87654321');
  assert.equal(itemReference(null),'');
});

test('inventory badge uses remaining stock and active holds without changing editor status', () => {
  const item = { status:'reserved', quantity:2, quantity_reserved:1, invoice_quantity:1 };
  assert.equal(inventoryBadge(item),'partial');
  assert.equal(getInventoryDisplayStatus(item),'reserved');
  assert.equal(inventoryBadge({...item,quantity:1}),'reserved');
  assert.equal(inventoryBadge({...item,quantity:0}),'terjual');
  assert.equal(inventoryBadge({...item,quantity_reserved:0}),'tersedia');
  assert.equal(inventoryBadge({...item,invoice_quantity:0,quantity:0}),'habis');
  assert.equal(inventoryBadge({...item,status:'tersedia',quantity_reserved:0,inventory_reservations:[{quantity_reserved:1}]}),'partial');
  assert.equal(inventoryBadge(null,2,{status:'reserved',quantity:2}),'reserved');
});
