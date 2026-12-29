import { businessPatch, businessProfile, marketplaceErrors, ownedLogoPath } from '../src/lib/businessProfile.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanLegacyState, editorKey, profileDraft, profileKey, readEditor, backupKey } from '../src/lib/accountState.js';
import { ownsBackupMedia } from '../supabase/functions/_shared/backup.js';

function storage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index],
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('legacy password fields are removed without erasing unrelated storage', () => {
  const local = storage();
  const session = storage();
  const draft = { username: 'Owner', avatarUrl: null, password: 'fake', confirmPassword: 'fake' };
  local.setItem('other-app', 'untouched');
  local.setItem(profileKey('A'), JSON.stringify(draft));
  local.setItem(profileKey('B'), 'unreadable');
  session.setItem('rarebit_profile_form_backup', JSON.stringify(draft));
  session.setItem('rarebit_editing_item', 'old data');
  cleanLegacyState(local, session);
  assert.deepEqual(profileDraft(draft), { username: 'Owner', avatarUrl: null });
  assert.deepEqual(JSON.parse(local.getItem(profileKey('A'))), profileDraft(draft));
  assert.equal(local.getItem(profileKey('B')), null);
  assert.equal(local.getItem('other-app'), 'untouched');
  assert.equal(session.length, 0);
});

test('an editor only reopens for its account and ignores stored business fields', () => {
  const session = storage();
  session.setItem(editorKey('A'), JSON.stringify({ itemId: 'one', quantity: 10 }));
  assert.deepEqual(readEditor(session, 'A'), { itemId: 'one' });
  assert.equal(readEditor(session, 'B'), null);
  assert.equal(readEditor(session, null), null);
  assert.notEqual(backupKey('A'), backupKey('B'));
  assert.notEqual(profileKey('A'), profileKey('B'));
});

test('media paths must use the owning account’s folder or avatar filename', () => {
  assert(ownsBackupMedia('item_images', 'owner/item.jpg', 'owner'));
  assert(ownsBackupMedia('avatars', 'owner-100.jpg', 'owner'));
  assert(!ownsBackupMedia('avatars', 'another/owner.jpg', 'owner'));
  assert(!ownsBackupMedia('item_images', 'other/item.jpg', 'owner'));
  assert(!ownsBackupMedia('avatars', 'owner-photo/other.jpg', 'owner'));
  assert(!ownsBackupMedia('other', 'owner/image.png', 'owner'));
});

test('business profile reads legacy identity without borrowing print controls or account fields', () => {
  const profile = businessProfile({
    company_name: 'Robot', phone: null, email: 'kedai@example.com', logo_url: 'logo',
    show_logo: false, show_logo_a4: true, show_marketplace_links: false, user_id: 'seller', qr_url: 'print',
  });
  assert.equal(businessProfile({}).show_logo, false);
  assert.equal(profile.company_name, 'Robot');
  assert.equal(profile.email, 'kedai@example.com');
  assert.equal(profile.phone, '');
  assert.equal(profile.logo_url, 'logo');
  assert.equal(profile.show_logo, false);
  assert.equal(profile.show_marketplace_links, false);
  assert.equal(profile.qr_url, undefined);
  assert.equal(profile.user_id, undefined);
});

test('business updates only send edited fields and preserve false and explicit clears', () => {
  assert.deepEqual(businessPatch({
    company_name: '  Mini  ', phone: ' ', show_logo: false, show_marketplace_links: true,
    user_id: 'other', qr_label: 'QR', footer_notes: 'Note', show_logo_a4: true, logo_url: 'foreign',
  }), { company_name: 'Mini', phone: null, show_logo: false, show_marketplace_links: true });
  assert.deepEqual(businessPatch({}), {});
  assert.deepEqual(marketplaceErrors({ lazada_url: 'https://example.com/shop', tiktok_url: '' }), {});
  assert.deepEqual(Object.keys(marketplaceErrors({ shopee_url: 'example.com', carousell_url: 'file:///example' })), ['shopee_url', 'carousell_url']);
});

test('logo cleanup only accepts owned objects under the expected storage prefix', () => {
  const base = 'https://example.com/item_images/';
  const path = 'seller/business_logos/logo-1.jpg';
  assert.equal(ownedLogoPath(base + path, base, 'seller'), path);
  for (const url of [base + path.replace('seller', 'other'), base + 'seller/stock.jpg', base + 'invoice_logos/seller/legacy.png',
    base + 'seller/business_logos/other/item.png', 'https://other.example.com/' + path, null]) {
    assert.equal(ownedLogoPath(url, base, 'seller'), null);
  }
});
