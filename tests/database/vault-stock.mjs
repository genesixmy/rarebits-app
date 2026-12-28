import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { db, initializeDatabase } from './fixture.mjs';
import { vaultSchema, publish, stockSnapshot, checkSnapshot } from './vault-fixture.mjs';

before(async () => {
  await initializeDatabase();
  await db.exec('RESET ROLE; ' + vaultSchema + ' SET ROLE authenticated;');
});
after(() => db.close());

const item = '30000000-0000-4000-8000-000000000001';
const invoice = '40000000-0000-4000-8000-000000000001';

async function expectStock(...expected) {
  await db.exec('RESET ROLE');
  const {rows} = await db.query(stockSnapshot);
  await db.exec('SET ROLE authenticated');
  assert.equal(rows.length, 1);
  checkSnapshot(assert, rows[0], ...expected);
}

async function rpc(call, success = true) {
  const { rows } = await db.query('SELECT * FROM public.' + call);
  assert.equal(rows[0]?.success, success, rows[0]?.message);
}

const pay = `mark_invoice_as_paid('${invoice}',auth.uid())`;
const returnOne = `process_invoice_return('${invoice}',auth.uid(),
  (SELECT id FROM invoice_items WHERE invoice_id='${invoice}'),1,25,'Test','Test')`;

async function start(qty) {
  await db.exec(`
    INSERT INTO wallets(user_id,name,balance) VALUES(auth.uid(),'Test',100);
    INSERT INTO items(id,user_id,name,status,quantity,cost_price,selling_price)
      VALUES ('${item}',auth.uid(),'Mini','tersedia',${qty},10,25);
    ${publish}
    INSERT INTO invoices(id,user_id,invoice_number,status,shipping_method,shipping_required)
      VALUES ('${invoice}',auth.uid(),'WALK','draft','walk_in',false);
  `);
  await rpc(`add_item_to_invoice('${invoice}','${item}',1,25,auth.uid())`);
}

test('Held unit survives walk-in sale and return, release restores all free stock', async () => {
  await db.exec('BEGIN');
  try {
    await start(2);
    await expectStock('Available',2,2,0,100,0);
    const { rows: [hold] } = await db.query(`INSERT INTO inventory_reservations(item_id,quantity_reserved,customer_name)
      VALUES ('${item}',2,'Test buyer') RETURNING id`);
    await expectStock('Reserved',0,2,2,100,0);
    await db.exec('SAVEPOINT stale_draft');
    await assert.rejects(rpc(pay), /Insufficient stock/);
    await db.exec('ROLLBACK TO stale_draft');
    await expectStock('Reserved',0,2,2,100,0);
    await db.query('UPDATE inventory_reservations SET quantity_reserved=1 WHERE id=$1',[hold.id]);
    await expectStock('Available',1,2,1,100,0);
    await rpc(pay);
    await expectStock('Reserved',0,1,1,125,1);
    await rpc(returnOne);
    await expectStock('Available',1,2,1,100,1);
    assert.equal((await db.query('DELETE FROM inventory_reservations WHERE id=$1 RETURNING id',[hold.id])).rows.length,1);
    await expectStock('Available',2,2,0,100,1);
  } finally {
    await db.exec('ROLLBACK');
  }
});

test('Last unit becomes sold, duplicate payment and return do not duplicate stock or cash', async () => {
  await db.exec('BEGIN');
  try {
    await start(1);
    await rpc(pay);
    await rpc(pay,false);
    await expectStock('Sold',0,0,0,125,1);
    await rpc(returnOne);
    await rpc(returnOne,false);
    await expectStock('Available',1,1,0,100,1);
  } finally {
    await db.exec('ROLLBACK');
  }
});

test('Goodwill never releases another unit', async () => {
  await db.exec('BEGIN');
  try {
    await start(1);
    await rpc(pay);
    await rpc(`process_refund('${invoice}',auth.uid(),10,'Test','Test','goodwill')`);
    await expectStock('Sold',0,0,0,115,1);
  } finally {
    await db.exec('ROLLBACK');
  }
});

test('Paying a named reservation does not debit free stock twice, reversal restores the same hold', async () => {
  await db.exec('BEGIN');
  try {
    await start(2);
    const buyer = '20000000-0000-4000-8000-000000000001';
    await db.exec(`
      INSERT INTO clients(id,user_id,name) VALUES ('${buyer}',auth.uid(),'Buyer');
      UPDATE invoices SET client_id='${buyer}' WHERE id='${invoice}';
    `);
    const { rows: [hold] } = await db.query(`
      INSERT INTO inventory_reservations(item_id,quantity_reserved,customer_id)
      VALUES ('${item}',1,'${buyer}') RETURNING id`);
    await expectStock('Available',1,2,1,100,0);
    await rpc(pay);
    await expectStock('Available',1,1,0,125,1);
    await rpc(`reverse_invoice_payment('${invoice}',auth.uid())`);
    await expectStock('Available',1,2,1,100,1);
    const restored = await db.query('SELECT id,customer_id FROM inventory_reservations WHERE item_id=$1',[item]);
    assert.deepEqual(restored.rows,[{id:hold.id, customer_id:buyer}]);
  } finally {
    await db.exec('ROLLBACK');
  }
});

const request = '60000000-0000-4000-8000-000000000001';

async function checkout(action) {
  await db.exec('RESET ROLE');
  const { rows } = await db.query(`SELECT public.vault_checkout_v1($1,s.public_id,$2,
    CASE WHEN $1='reserve' THEN jsonb_build_array(jsonb_build_object(
      'variant_id',l.id,'price_sen',3100,'qty',1)) END) AS data
    FROM rarebits_internal.vault_stores s JOIN rarebits_internal.vault_listings l ON l.store_id=s.id`,
  [action,request]);
  await db.exec('SET ROLE authenticated');
  return rows[0].data;
}

test('Checkout preserves manual hold, walk-in, return and later release independently', async () => {
  await db.exec('BEGIN');
  try {
    await start(3);
    const { rows: [manual] } = await db.query(`INSERT INTO inventory_reservations(item_id,quantity_reserved,customer_name)
      VALUES ('${item}',1,'Checkout web') RETURNING id`);
    const receipt = await checkout('reserve');
    assert.equal(receipt.state,'held');
    assert.deepEqual(await checkout('reserve'),receipt);
    await expectStock('Available',1,3,2,100,0);
    await rpc(pay);
    await expectStock('Reserved',0,2,2,125,1);
    await rpc(returnOne);
    await expectStock('Available',1,3,2,100,1);
    assert.equal((await checkout('cancel')).state,'cancelled');
    await expectStock('Available',2,3,1,100,1);
    assert.deepEqual((await db.query('SELECT id FROM inventory_reservations')).rows,[manual]);
  } finally {
    await db.exec('ROLLBACK');
  }
});

test('Expired checkout cannot revive after a pause or take a later sale', async () => {
  await db.exec('BEGIN');
  try {
    await start(1);
    await checkout('reserve');
    await db.exec(`RESET ROLE;
      UPDATE rarebits_internal.vault_stores SET state='paused';
      UPDATE rarebits_internal.vault_checkouts SET expires_at=now()-interval '1 second';`);
    assert.equal((await checkout('status')).state,'expired');
    await rpc(pay);
    const flagged = await checkout('report_late_payment');
    assert.deepEqual([flagged.state,flagged.review_required],['expired',true]);
    assert.deepEqual(await checkout('reserve'),flagged);
    assert.deepEqual(await checkout('report_late_payment'),flagged);
    await db.exec("RESET ROLE; UPDATE rarebits_internal.vault_stores SET state='active';");
    await expectStock('Sold',0,0,0,125,1);
  } finally {
    await db.exec('ROLLBACK');
  }
});
