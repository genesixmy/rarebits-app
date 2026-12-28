import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import { db, initializeDatabase } from './fixture.mjs';

const sql = path => readFileSync(new URL(path, import.meta.url), 'utf8');
before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE');
  await db.exec(sql('../../supabase/migrations/20261229000099_vault_catalog.sql'));
  await db.exec(sql('../../supabase/migrations/20261229000100_vault_read_api.sql'));
  await db.exec(sql('../../supabase/migrations/20261229000101_vault_management.sql'));
  await db.exec(sql('./vault-storage-fixture.sql'));
  await db.exec(sql('../../supabase/migrations/20261229000102_vault_gallery.sql'));
});
after(() => db.close());

test('Vault catalogue boundaries, grouping, availability and approval', async () => {
  await db.exec('BEGIN');
  try {
    await db.exec(sql('./vault-catalog.sql'));
    await db.exec('ROLLBACK; BEGIN');
    await db.exec(sql('./vault-api.sql'));
    await db.exec('ROLLBACK; BEGIN');
    await db.exec(sql('./vault-management.sql'));
  } finally {
    await db.exec('ROLLBACK');
  }
  for (const table of ['rarebits_internal.vault_stores', 'rarebits_internal.vault_listings',
    'items', 'inventory_reservations', 'invoices', 'wallets']) {
    assert.equal((await db.query('SELECT count(*)::int AS n FROM ' + table)).rows[0].n, 0, table);
  }
});

test('Explicit photo approval, order, isolation and replacement', async () => {
  await db.exec('BEGIN');
  try {
    await db.exec(sql('./vault-gallery.sql'));
  } finally {
    await db.exec('ROLLBACK');
  }
});

for (const role of ['anon', 'authenticated', 'service_role']) {
  test(role + ' cannot read private listings or execute the internal reader', async () => {
    await db.exec('SET ROLE ' + role);
    try {
      await assert.rejects(db.query('SELECT * FROM rarebits_internal.vault_listings'), /permission denied/);
      await assert.rejects(db.query('SELECT * FROM rarebits_internal.vault_catalog(NULL)'), /permission denied/);
    } finally {
      await db.exec('RESET ROLE');
    }
  });
}
