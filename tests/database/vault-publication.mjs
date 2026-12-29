import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, after, before } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { vaultSchema, publish } from './vault-fixture.mjs';
import { emptyDraft } from '../../src/plugins/vault/website.js';

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultSchema);
  for (const name of ['06_shipping_policy','07_vault_website_drafts','08_vault_website_publication']) {
    await db.exec(readFileSync(new URL('../../supabase/migrations/202612290001' + name + '.sql', import.meta.url), 'utf8'));
  }
});
after(() => db.close());

const value = async (sql, args = []) => (await db.query('SELECT ' + sql + ' AS result', args)).rows[0].result;
const release = (id, action, version, revision, identity) =>
  value('vault_publish_website_v1($1,$2,$3,$4,$5)', [id, action, version, revision, identity]);

test('publication is explicit, owner-scoped, versioned and separate from the draft', async () => {
  for (const role of ['anon', 'service_role', 'authenticated']) {
    await db.exec('SET ROLE ' + role);
    await assert.rejects(db.query('SELECT * FROM rarebits_internal.vault_websites'), /permission denied/);
    if (role !== 'authenticated') await assert.rejects(value('vault_publish_website_v1($1)', [owner]), /permission denied/);
    if (role !== 'service_role') await assert.rejects(value('vault_storefront_v1($1)', [owner]), /permission denied/);
  }
  await db.exec(`
    INSERT INTO items(user_id,name,quantity,status,sku,selling_price)
    VALUES (auth.uid(),'Roket',1,'tersedia','TEST-001',50);
    INSERT INTO invoice_settings(user_id,company_name,email,phone,address)
    VALUES (auth.uid(),'Rak','info@example.com','1234567','Private');
    ${publish}
  `);
  const inventory = () => value('vault_inventory_v1(auth.uid())');
  const shop = await inventory();
  async function read() {
    await db.exec('SET ROLE service_role');
    try { return await value('vault_storefront_v1($1)', [shop.public_id]); }
    finally { await db.exec('SET ROLE authenticated'); }
  }
  const { products } = await value('vault_website_v1(auth.uid())');
  const draft = { ...emptyDraft, email: true, featured: [products[0].key], headline: 'Baru' };
  const identity = { name: 'Rak', email: 'info@example.com', phone: null, address: null, logo: null };
  await value('vault_website_v1(auth.uid(),0,$1)', [draft]);
  assert.equal(await read(), null);
  await assert.rejects(release(other, 'publish', null, 1, identity), /Access denied/);
  await assert.rejects(release(owner, 'publish', null, 2, identity), /VAULT_STALE/);
  await assert.rejects(release(owner, 'publish', null, 1, { ...identity, address: 'Private' }), /VAULT_PROFILE_CHANGED/);
  const saved = await release(owner, 'publish', null, 1, identity);
  const page = await read();
  assert.equal(page.address, null);
  assert.equal(page.phone, null);
  assert.equal(page.email, identity.email);
  assert.equal(page.featured.length, 1);
  assert(!JSON.stringify(page).includes(products[0].key));
  assert.deepEqual(await inventory(), shop);
  await value('vault_website_v1(auth.uid(),1,$1)', [{ ...draft, headline: 'Draf' }]);
  assert.deepEqual(await read(), page);
  await db.exec("UPDATE invoice_settings SET email='changed@example.com' WHERE user_id=auth.uid()");
  assert.equal((await read()).email, null);
  await value("vault_manage_v1(auth.uid(),'pause',$1)", [shop.version]);
  assert.equal(await read(), null);
  await value("vault_manage_v1(auth.uid(),'activate',$1)", [(await inventory()).version]);
  await db.exec("UPDATE items SET name='Changed' WHERE user_id=auth.uid()");
  assert.deepEqual((await read()).featured, []);
  await assert.rejects(release(owner, 'withdraw', null, null, null), /VAULT_STALE/);
  await release(owner, 'withdraw', saved.version, null, null);
  assert.equal(await read(), null);
  assert.equal((await value('vault_website_v1(auth.uid())')).revision, 2);
});
