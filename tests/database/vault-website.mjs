import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, after, before } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';
import { vaultSchema, publish } from './vault-fixture.mjs';

before(async () => {
  await initializeDatabase();
  const migration = new URL('../../supabase/migrations/20261229000107_vault_website_drafts.sql', import.meta.url);
  await db.exec('RESET ROLE; ' + vaultSchema + readFileSync(migration, 'utf8'));
});
after(() => db.close());

const website = async (id, revision = null, content = null) =>
  (await db.query('SELECT public.vault_website_v1($1,$2,$3) AS page', [id, revision, content])).rows[0].page;

test('website settings stay private and independent from publication', async () => {
  for (const role of ['anon', 'service_role', 'authenticated']) {
    await db.exec('SET ROLE ' + role);
    await assert.rejects(db.query('SELECT * FROM rarebits_internal.vault_website_drafts'), /permission denied/);
    if (role !== 'authenticated') await assert.rejects(website(owner), /permission denied/);
  }
  await assert.rejects(website(owner), /VAULT_NO_STORE/);
  await db.exec(`
    INSERT INTO items(user_id,name,quantity,status,sku,selling_price)
    VALUES (auth.uid(),'Roket',1,'tersedia','TEST-001',50);
    ${publish}
  `);
  const { products, revision, draft } = await website(owner);
  assert.equal(revision, 0);
  assert.equal(draft, null);
  assert.equal(products.length, 1);
  assert.equal(products[0].photo, null);
  const featured = [products[0].key];
  const content = {
    name: 'Demo', tagline: '', headline: 'Koleksi', description: '', button: '',
    email: false, phone: false, address: false, logo: true, delivery: '', returns: '',
    terms: '', privacy: '', faq: [{ question: 'Buka?', answer: 'Ya' }], featured,
  };
  const inventory = async () => (await db.query('SELECT vault_inventory_v1(auth.uid()) AS items')).rows[0].items;
  const before = await inventory();
  await assert.rejects(website(other, 0, content), /Access denied/);
  await assert.rejects(website(owner, 0, { ...content, shipping: {} }), /VAULT_INVALID_DRAFT/);
  await assert.rejects(website(owner, 0, { ...content, name: 'x'.repeat(81) }), /VAULT_INVALID_DRAFT/);
  await assert.rejects(website(owner, 0, { ...content, faq: [{ question: ' ', answer: '?' }] }), /VAULT_INVALID_FAQ/);
  await assert.rejects(website(owner, 0, { ...content, featured: featured.concat(featured) }), /VAULT_INVALID_FEATURED/);
  assert.equal((await website(owner, 0, content)).revision, 1);
  await assert.rejects(website(owner, 0, content), /VAULT_STALE/);
  assert.deepEqual((await website(owner)).draft, content);
  assert.deepEqual(await inventory(), before);

  await db.exec(`SET request.jwt.claim.sub = '${other}'; SELECT vault_manage_v1(auth.uid(),'create')`);
  await assert.rejects(website(owner), /Access denied/);
  await assert.rejects(website(other, 0, content), /VAULT_INVALID_FEATURED/);
  assert.deepEqual(await website(other), { products: [], revision: 0, draft: null });

  await db.exec(`SET request.jwt.claim.sub = '${owner}'; UPDATE items SET name='Berubah' WHERE user_id=auth.uid()`);
  assert.deepEqual((await website(owner)).products, []);
  await assert.rejects(website(owner, 1, content), /VAULT_INVALID_FEATURED/);
  assert.equal((await website(owner, 1, { ...content, featured: [] })).revision, 2);
});
