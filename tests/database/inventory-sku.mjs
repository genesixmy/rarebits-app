import assert from 'node:assert/strict';
import { test, before, after, beforeEach, afterEach } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';

before(initializeDatabase);
after(() => db.close());
beforeEach(() => db.exec('BEGIN'));
afterEach(() => db.exec('ROLLBACK'));

const call = async (sql, args) => (await db.query(sql, args)).rows[0].result;
const save = (item, expected = null) => call(
  "SELECT public.save_item_with_reservations($1,$2,'[]') AS result",
  [JSON.stringify({ name: 'Stock', quantity: 2, status: 'tersedia', ...item }), JSON.stringify(expected)]);
const batch = (ids, plan = null) => call('SELECT public.inventory_sku_batch($1,$2) AS result',
  [ids, plan && JSON.stringify(plan)]);
const state = item => ({ quantity: 2, status: 'tersedia', reserved: 0, holds: [], sku: item.sku });
async function legacy() {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub='${other}';
    INSERT INTO items(user_id,name,quantity,status) VALUES
      ('${owner}','A',2,'tersedia'), ('${owner}','B',2,'tersedia'), ('${owner}','C',2,'tersedia');
    SET ROLE authenticated; SET request.jwt.claim.sub='${owner}';`);
  return (await db.query('SELECT id FROM items ORDER BY name')).rows.map(r => r.id);
}
async function reject(action, match) {
  await db.exec('SAVEPOINT attempt');
  await assert.rejects(action, match);
  await db.exec('ROLLBACK TO attempt');
}

test('SKU allocation skips manual codes and survives edits and deletion', async () => {
  assert.equal((await save({ sku: ' rb-000001 ' })).sku, 'RB-000001');
  const item = await save({ sku: '  ' });
  assert.equal(item.sku, 'RB-000002');
  assert.equal((await save({ id: item.id }, state(item))).sku, item.sku);
  await reject(() => save({ id: item.id, sku: '' }, state(item)), /dikosongkan/);
  await db.query('DELETE FROM items WHERE id=$1', [item.id]);
  assert.equal((await save({})).sku, 'RB-000003');
});

test('custom SKU unique per owner, case and whitespace insensitive, including sold rows', async () => {
  const item = await save({ sku: '  gear-1\t' });
  assert.equal(item.sku, 'GEAR-1');
  await db.exec("UPDATE items SET status='terjual'");
  await reject(() => save({ sku: 'Gear-1' }), /items_owner_sku_unique/);
  assert.equal(await call('SELECT count(*)::int AS result FROM items'), 1);
  await db.exec(`SET request.jwt.claim.sub='${other}'`);
  assert.equal((await save({ sku: 'gear-1' })).sku, 'GEAR-1');
  assert.equal((await save({})).sku, 'RB-000001');
  await reject(() => batch([item.id]), /pratonton semula/);
});

test('batch only updates confirmed blank SKUs and never rewrites stock, holds or payments', async () => {
  const [a,b,c] = await legacy();
  await db.query('INSERT INTO inventory_reservations(item_id,quantity_reserved) VALUES ($1,1)', [b]);
  const current = () => call("SELECT jsonb_agg(to_jsonb(i)-'sku' ORDER BY id) AS result FROM items i");
  const beforeRows = await current();
  const plan = await batch([a,b]);
  assert.deepEqual(plan.map(x => x.sku), ['RB-000001','RB-000002']);
  assert.deepEqual(await batch([b,a]), plan);
  assert.equal(await call('SELECT count(sku)::int AS result FROM items'), 0);
  await reject(() => batch([a,b], [{ ...plan[0], sku:'SPOOF' },plan[1]]), /pratonton/);
  assert.deepEqual(await batch([a,b],plan), plan);
  await reject(() => batch([a,b],plan), /pratonton/);
  await reject(() => save({ id:a, sku:null },state({sku:null})), /SKU telah berubah/);
  assert.equal(await call('SELECT sku AS result FROM items WHERE id=$1',[c]), null);
  assert.deepEqual(await current(), beforeRows);
  assert.equal(await call('SELECT count(*)::int AS result FROM transactions'), 0);
  assert.equal(await call('SELECT sum(quantity_reserved)::int AS result FROM inventory_reservations'), 1);
});

test('stale preview, duplicate selection, excessive batch and anonymous calls fail safely', async () => {
  const ids = await legacy();
  const plan = await batch(ids);
  assert.equal((await save({})).sku,'RB-000001');
  await reject(() => batch(ids,plan), /pratonton/);
  await reject(() => batch([ids[0],ids[0]]), /100/);
  await reject(() => batch(Array(101).fill(ids[0])), /100/);
  assert.equal((await batch(ids))[0].sku,'RB-000002');
  assert.equal(await call("SELECT has_function_privilege('anon','public.inventory_sku_batch(uuid[],jsonb)','execute') AS result"),false);
});
