import assert from 'node:assert/strict';
import { test, before, after, beforeEach, afterEach } from 'node:test';
import { db, initializeDatabase, owner, other } from './fixture.mjs';

before(initializeDatabase);
after(() => db.close());
beforeEach(() => db.exec('BEGIN'));
afterEach(() => db.exec('ROLLBACK'));

const query = async (sql, params = []) => (await db.query(sql, params)).rows;
const scalar = async (sql, params) => Object.values((await query(sql, params))[0])[0];
const group = { name: 'Core ID', category: 'Rider', attribute_names: ['Character','Condition'] };
const make = (n, condition = 'Loose') => ({
  item: { name: 'Rider ' + n, cost_price: 10, selling_price: 25, quantity: 2 },
  attributes: { Character: 'Rider ' + n, Condition: condition },
});
const create = (entries, parent = group) => scalar('SELECT create_product_group($1,$2)',
  [JSON.stringify(parent),JSON.stringify(entries)]);
const switchUser = id => db.exec("SET LOCAL request.jwt.claim.sub='" + id + "'");
async function rejects(fn, pattern) {
  await db.exec('SAVEPOINT attempt');
  await assert.rejects(fn, pattern);
  await db.exec('ROLLBACK TO attempt');
}

test('only explicit combinations create stock, with individual SKUs, photos and holds', async () => {
  const entries = Array.from({ length:20 }, (_, n) => make(n));
  entries[1] = make(0, 'Boxed');
  entries[0].image_urls = ['a.png','b.png'];
  entries[0].reservations = [{ quantity_reserved:1, customer_name:'Test buyer' }];
  entries[1].item.sku = ' box-01 ';
  entries[1].item.category = 'Box';
  const result = await create(entries, { ...group, image_urls:['shared.png'] });
  assert.equal(result.variants.length,20);
  assert.equal(new Set(result.variants.map(row => row.sku)).size,20);
  assert.equal(result.variants[1].sku,'BOX-01');
  assert.equal(await scalar('SELECT count(*)::int FROM items'),20);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),1);
  assert.equal(await scalar('SELECT count(*)::int FROM product_variants'),20);
  const details = await query(`SELECT category, quantity_reserved, image_url FROM items i
    JOIN product_variants v ON i.id=v.item_id ORDER BY position LIMIT 2`);
  assert.deepEqual(details, [
    {category:'Rider',quantity_reserved:1,image_url:'a.png'},
    {category:'Box',quantity_reserved:0,image_url:null},
  ]);
  assert.deepEqual(await query('SELECT url,is_cover FROM item_media ORDER BY position'),
    [{url:'a.png',is_cover:true},{url:'b.png',is_cover:false}]);
  assert.equal(await scalar('SELECT image_urls[1] FROM product_groups'),'shared.png');
});

test('duplicate combinations, invalid attributes, legacy IDs and duplicate SKUs roll back the entire group', async () => {
  for (const invalid of [{ name:42 }, { attribute_names:[1] }, { image_urls:[{}] }]) {
    await rejects(() => create([make(1)],{...group,...invalid}),/tidak sah/);
  }
  const bad = make(1);
  bad.attributes = { Condition:'  LOOSE ', Character:'RIDER  0' };
  await rejects(() => create([make(0),bad]),/product_variant_combination/);
  for (const attributes of [{}, { Character:'X' }, { Character:'X',Condition:' ' },
    { Character:'X',Condition:2 }, { Character:'X',Condition:'Y',Other:'Z' }]) {
    await rejects(() => create([make(0),{...make(1),attributes}]),/atribut/);
  }
  await rejects(() => create([make(1)],{...group,attribute_names:['Type','type']}),/atribut/);
  await rejects(() => create([{ ...make(0),item:{ ...make(0).item,id:other } }]),/baharu/);
  const custom = n => ({ ...make(n),item:{...make(n).item,sku:'same'} });
  await rejects(() => create([custom(0),custom(1)]),/items_owner_sku_unique/);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),0);
  assert.equal(await scalar('SELECT count(*)::int FROM items'),0);
  assert.equal((await create([make(0)])).variants[0].sku,'RB-000001');
});

test('RLS and owner-scoped foreign keys isolate groups, variants and stock', async () => {
  const first = await create([make(0)]);
  await switchUser(other);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),0);
  assert.equal(await scalar('SELECT count(*)::int FROM product_variants'),0);
  assert.deepEqual(await query("UPDATE product_groups SET name='Other' RETURNING id"),[]);
  assert.deepEqual(await query('DELETE FROM product_variants RETURNING id'),[]);
  const second = await create([make(1)]);
  const link = (groupId,itemId) => query('INSERT INTO product_variants(group_id,item_id,attributes) VALUES ($1,$2,$3)',
    [groupId,itemId,JSON.stringify(make(9).attributes)]);
  await rejects(() => link(second.group_id,first.variants[0].item_id),/foreign key/);
  await rejects(() => link(first.group_id,second.variants[0].item_id),/tidak ditemui/);
  await rejects(() => query('UPDATE product_groups SET user_id=$1',[owner]),/row-level security|foreign key/);
  await switchUser(owner);
  assert.equal(await scalar('SELECT name FROM product_groups'),group.name);
  assert.equal(await scalar("SELECT has_function_privilege('anon','public.create_product_group(jsonb,jsonb)','execute')"),false);
  assert.equal(await scalar("SELECT has_table_privilege('anon','public.product_variants','select')"),false);
});

test('ungrouping and group removal preserve inventory, holds, invoices and wallet', async () => {
  const result = await create([make(1), { ...make(2),reservations:[{quantity_reserved:1}] }]);
  const item = result.variants[0].item_id;
  await db.exec("INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Group test',100)");
  const inv = await scalar("INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required) VALUES(auth.uid(),'GROUP-1','draft','walk_in',false) RETURNING id");
  assert.equal(await scalar('SELECT success FROM add_item_to_invoice($1,$2,1,25,auth.uid())',[inv,item]),true);
  assert.equal(await scalar('SELECT success FROM mark_invoice_as_paid($1,auth.uid())',[inv]),true);
  const snapshot = () => scalar(`SELECT jsonb_build_array((SELECT jsonb_agg(i ORDER BY id) FROM items i),
    (SELECT jsonb_agg(r) FROM inventory_reservations r),(SELECT jsonb_agg(w) FROM wallets w),
    (SELECT jsonb_agg(t) FROM transactions t),(SELECT jsonb_agg(l) FROM invoice_items l))`);
  const beforeRows = await snapshot();
  await rejects(() => query("UPDATE product_groups SET attribute_names=ARRAY['X']"),/atribut/);
  await rejects(() => query('INSERT INTO product_variants(group_id,item_id,attributes) VALUES ($1,$2,$3)',
    [result.group_id,item,JSON.stringify(make(3).attributes)]), /unique/);
  await query('DELETE FROM product_variants WHERE item_id=$1',[item]);
  await query('DELETE FROM product_groups WHERE id=$1',[result.group_id]);
  assert.equal(await scalar('SELECT count(*)::int FROM product_variants'),0);
  assert.deepEqual(await snapshot(),beforeRows);
  assert.equal(await scalar('SELECT success FROM reverse_invoice_payment($1,auth.uid())',[inv]),true);
  assert.equal(await scalar('SELECT balance::int FROM wallets'),100);
});

const attach = (entries, parent=group) => scalar('SELECT group_existing_items($1,$2)',
  [JSON.stringify(parent),JSON.stringify(entries)]);
async function plan(id, n) {
  const expected = await scalar(`SELECT jsonb_build_object('name',name,'sku',sku,'quantity',quantity,
    'reserved',quantity_reserved,'status',status) FROM items WHERE id=$1`,[id]);
  return { item_id:id, expected, attributes:make(n).attributes };
}
const standalone = name => scalar(`INSERT INTO items(user_id,name,quantity,status,cost_price,selling_price)
  VALUES(auth.uid(),$1,2,'tersedia',10,25) RETURNING id`,[name]);

test('linking a paid and a reserved item preserves every business row and allows reversal', async () => {
  const a = await standalone('Paid');
  const b = await standalone('Held');
  await query('INSERT INTO inventory_reservations(item_id,quantity_reserved) VALUES($1,1)',[b]);
  await query("INSERT INTO item_media(item_id,url,position,is_cover) VALUES($1,'original.png',0,true)",[b]);
  await db.exec("INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Group test',100)");
  const inv = await scalar("INSERT INTO invoices(user_id,invoice_number,status,shipping_method,shipping_required) VALUES(auth.uid(),'OLD-1','draft','walk_in',false) RETURNING id");
  assert.equal(await scalar('SELECT success FROM add_item_to_invoice($1,$2,2,25,auth.uid())',[inv,a]),true);
  assert.equal(await scalar('SELECT success FROM mark_invoice_as_paid($1,auth.uid())',[inv]),true);
  const snapshot = () => scalar(`SELECT jsonb_build_array((SELECT jsonb_agg(i ORDER BY id) FROM items i),
    (SELECT jsonb_agg(r) FROM inventory_reservations r),(SELECT jsonb_agg(w) FROM wallets w),
    (SELECT jsonb_agg(t) FROM transactions t),(SELECT jsonb_agg(l) FROM invoice_items l),
    (SELECT jsonb_agg(v) FROM invoices v),(SELECT jsonb_agg(m) FROM item_media m))`);
  const before = await snapshot();
  const result = await attach([await plan(b,1),await plan(a,2)]);
  assert.equal(result.linked,2);
  assert.deepEqual(await snapshot(),before);
  const c = await standalone('Later');
  await attach([await plan(c,3)],{...group,id:result.group_id});
  assert.deepEqual(await scalar('SELECT jsonb_agg(item_id ORDER BY position) FROM product_variants'),[b,a,c]);
  assert.equal(await scalar('SELECT success FROM reverse_invoice_payment($1,auth.uid())',[inv]),true);
  assert.equal(await scalar('SELECT quantity FROM items WHERE id=$1',[a]),2);
  assert.equal(await scalar('SELECT balance::int FROM wallets'),100);
});

test('reject stale, missing, duplicate, cross-account and conflicting links without partial groups', async () => {
  const a = await plan(await standalone('A'),1);
  const b = await plan(await standalone('B'),2);
  await rejects(() => attach([]),/Pilih item/);
  await rejects(() => attach([a,a]),/sekali/);
  await rejects(() => attach([a,{...b,attributes:{}}]),/atribut/);
  await rejects(() => attach([a,{...b,attributes:a.attributes}]),/product_variant_combination/);
  for (const field of ['name','sku','quantity','reserved','status']) {
    await rejects(() => attach([a,{...b,expected:{...b.expected,[field]:'stale'}}]),/berubah/);
  }
  await rejects(() => attach([a,{...b,item_id:other}]),/berubah/);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),0);
  const result = await attach([a]);
  const parent = {...group,id:result.group_id};
  await rejects(() => attach([b,a]),/berkumpulan/);
  await rejects(() => attach([b],{...parent,name:'Renamed'}),/berubah/);
  await rejects(() => attach([{...b,attributes:a.attributes}],parent),/product_variant_combination/);
  await switchUser(other);
  const own = await plan(await standalone('C'),3);
  await rejects(() => attach([own,b]),/berubah/);
  await rejects(() => attach([own],parent),/berubah/);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),0);
  assert.equal(await scalar("SELECT has_function_privilege('anon','public.group_existing_items(jsonb,jsonb)','execute')"),false);
  await switchUser(owner);
  assert.equal(await scalar('SELECT count(*)::int FROM product_variants'),1);
  assert.equal(await scalar('SELECT count(*)::int FROM product_groups'),1);
});
