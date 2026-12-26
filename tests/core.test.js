import assert from 'node:assert/strict';
import test from 'node:test';
import { getInvoicePlatformFeeTotal } from '../src/lib/invoiceFees.js';
import {
  isDeliveryRequiredForInvoice,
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
