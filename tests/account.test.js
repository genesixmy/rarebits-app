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
