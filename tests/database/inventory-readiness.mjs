// Run from the private database lab described in tests/database/README.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';

test('inventory readiness excludes unsafe rows and checks normalized SKU collisions per owner', async () => {
  try {
    // The readiness audit deliberately seeds duplicates that migration 95 disallows.
    await initializeDatabase({ beforeSku: true });
    await db.exec(`
      RESET ROLE;
      INSERT INTO items(user_id, name, quantity, status, sku) VALUES
        ('${owner}', 'First', 2, 'tersedia', ' sample-1 '),
        ('${owner}', 'Second', 1, 'tersedia', 'SAMPLE-1'),
        ('${other}', 'Independent', 1, 'tersedia', 'SAMPLE-1'),
        ('${owner}', 'No SKU', 1, 'tersedia', E' \\t'),
        ('${owner}', 'Sold', 1, 'terjual', NULL),
        ('${owner}', 'Partial', 5, 'tersedia', 'PART'),
        ('${owner}', 'Exhausted', 0, 'tersedia', NULL);
      INSERT INTO inventory_reservations(item_id,quantity_reserved)
        SELECT id,2 FROM items WHERE name='Partial';
      SET default_transaction_read_only = on;
    `);
    const sql = readFileSync(new URL('../../tools/inventory-readiness.sql', import.meta.url), 'utf8');
    const [row] = (await db.query(sql)).rows;
    for (const [key, expected] of Object.entries({
      items: 7, missing_sku: 3, duplicate_groups: 1, duplicate_rows: 2,
      free_rows: 5, free_units: 8, free_unique_sku: 2, free_missing_sku: 1,
      sold_positive: 1, counter_mismatch: 0, overbooked: 0,
    })) assert.equal(Number(row[key]), expected, key);
  } finally {
    await db.close();
  }
});
