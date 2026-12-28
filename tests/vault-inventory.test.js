import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOffers, publicationIndex, selectRows, vaultRows } from '../src/lib/vaultInventory.js';

const rows = Array.from({ length: 44 }, (_, item_id) => ({ item_id, item_name: 'Mini' }));
const links = new Map(rows.slice(0, 42).map(({ item_id }) => [item_id,
  { product_groups: { id: item_id < 41 ? 'red' : 'blue', name: 'Robot' }, position: 42 - item_id }]));

test('Keep 41 variants together across RPC pages, separate identical names and standalone items', async () => {
  const client = { rpc: async (_, input) => {
    assert.equal(input.p_owner, 'seller');
    assert.equal(input.p_search, 'Mini');
    const from = 40 * input.p_page;
    return { data: { version: 'same', items: rows.slice(from, from + 40), matches: rows.length } };
  } };
  const result = await vaultRows(client, 'seller', 'all', 'Mini');
  const grouped = groupOffers(result.items, links);
  assert.deepEqual(grouped.map(g => g.rows.length), [41,1,1,1]);
  assert.equal(grouped[0].rows[0].item_id, 40);
  const chosen = selectRows([42,0], grouped[0].rows, true);
  assert.equal(chosen.length, 42);
  assert.deepEqual(selectRows(chosen, grouped[0].rows, false), [42]);
  assert.deepEqual(selectRows([], groupOffers([rows[2]], links)[0].rows, true), [2]);
});

test('Reject inconsistent versions and duplicate rows during pagination', async () => {
  for (const version of [1,2]) {
    await assert.rejects(vaultRows({ rpc: async (_, input) => ({ data: {
      matches:41, version:input.p_page ? version : 1,
      items:input.p_page ? [rows[0]] : rows.slice(0,40),
    } }) }, 'seller', 'all'));
  }
});

test('Inventory distinguishes published, draft, paused and stale approvals', async () => {
  for (const [state, label] of [['active','Diterbitkan'],['draft','Draf'],['paused','Dijeda']]) {
    const client = { rpc: async (_, args) => ({ data: {
      version: 1, state, matches: 1, review: 1, items:[rows[args.p_filter === 'ready' ? 0 : 1]],
    } }) };
    assert.deepEqual([...await publicationIndex(client,'seller')], [[0,label],[1,'Perlu semakan']]);
  }
  assert.equal((await publicationIndex({ rpc: async () => ({ data:{state:'new'} }) }, 'seller')).size, 0);
});
