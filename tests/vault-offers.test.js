import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepare, priceInput, sen } from '../src/plugins/vault/offers.js';

test('Vault prices reject zero, fractions of a sen and unsafe amounts', () => {
  for (const value of ['0', '-2', '1.002', '', '1e2', '1,000.00', '90071992547409.92']) {
    assert.equal(sen(value), null);
  }
  assert.equal(sen(' 12,5 '), 1250);
  for (const amount of [1, 100, 12545, Number.MAX_SAFE_INTEGER]) {
    assert.equal(sen(priceInput(amount)), amount);
  }
});

test('Vault preview sends explicit override or follows inventory, with no private display fields', () => {
  const row = { item_id: 'id', sku: 'ABC', approval: 'hash', base_price: 50, content: { name: 'Robot' } };
  assert.deepEqual(prepare(row, ''), { item_id: 'id', approval: 'hash', price_sen: null, base_price: 50 });
  assert.equal(prepare(row, '42.25').price_sen, 4225);
  assert.equal(prepare(row, '0'), null);
  assert.equal(prepare({ ...row, sku: '' }, '20'), null);
  assert.equal(prepare({ ...row, base_price: 0 }, ''), null);
});
