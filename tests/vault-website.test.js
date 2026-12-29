import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDraft, preview, readBusiness, shippingLines, website } from '../src/plugins/vault/website.js';

test('website inherits the current seller identity without automatically sharing contacts', () => {
  const profile = { company_name: 'RareBits', email: 'shop@example.com', phone: '123', address: 'Private' };
  const initial = preview(emptyDraft, profile, []);
  assert.equal(initial.name, 'RareBits');
  assert.deepEqual(initial.contacts, []);
  const edited = preview({ ...emptyDraft, name: ' Vault ', email: true, featured: ['b', 'a'] }, profile, [{ key: 'a' }]);
  assert.equal(edited.name, 'Vault');
  assert.deepEqual(edited.contacts, ['shop@example.com']);
  assert.deepEqual(edited.featured, [undefined, { key: 'a' }]);
  assert.deepEqual(preview({ ...emptyDraft, email: true }, {}, []).contacts, []);
});

test('shipping summary only describes active methods and applicable thresholds', () => {
  assert.deepEqual(shippingLines(null), []);
  const disabled = { enabled: false, free: true, rateSen: 1500 };
  const policy = {
    version: 1, aboveSen: 10000, pickup: true, freeEnabled: true,
    zones: {
      peninsula: { enabled: true, free: true, rateSen: 850 },
      sabah: { enabled: true, free: false, rateSen: 1900 },
      sarawak: disabled, labuan: disabled,
    },
  };
  assert.deepEqual(shippingLines(policy), [
    'Semenanjung Malaysia · RM8.50 · Percuma melebihi RM100.00', 'Sabah · RM19.00', 'Ambil sendiri · Percuma',
  ]);
});

test('website reads business settings for just the owner and rejects unrelated logos', async () => {
  const bucket = 'https://example.invalid/images/';
  const client = {
    storage: { from: () => ({ getPublicUrl: path => ({ data: { publicUrl: bucket + path } }) }) },
    from: table => {
      assert.equal(table, 'invoice_settings');
      return { select: () => ({ eq: (col, id) => {
        assert.deepEqual([col, id], ['user_id', 'seller']);
        return { maybeSingle: () => ({ data: { logo_url: bucket + 'other/business_logos/logo.png' } }) };
      } }) };
    },
    rpc: (name, args) => {
      assert.equal(name, 'vault_website_v1');
      assert.deepEqual(args, { p_owner: 'seller', p_revision: 0, p_draft: emptyDraft });
      return { data: { revision: 1, draft: emptyDraft, products: [] } };
    },
  };
  assert.equal((await readBusiness(client, 'seller')).logo_url, null);
  assert.equal((await website(client, 'seller', { revision: 0, draft: emptyDraft })).revision, 1);
});
