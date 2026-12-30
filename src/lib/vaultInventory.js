// Read-only bridge. Never infer membership from a product name or SKU.
export async function vaultRows(client, owner, filter, search = '') {
  async function fetchPage(page) {
    const { data, error } = await client.rpc('vault_inventory_v1', {
      p_owner: owner, p_search: search, p_filter: filter, p_page: page,
    });
    if (error || !data) throw Error('Vault unavailable');
    return data;
  }
  const first = await fetchPage(0);
  if (first.state === 'new') return first;
  const items = [...first.items];
  for (let page = 1; page * 40 < first.matches; page++) {
    const next = await fetchPage(page);
    if (next.version !== first.version || next.matches !== first.matches) throw Error('Vault changed');
    items.push(...next.items);
  }
  if (items.length !== first.matches || new Set(items.map(r => r.item_id)).size !== items.length) {
    throw Error('Refresh catalogue');
  }
  return { ...first, items };
}

export async function publicationIndex(client, owner) {
  const ready = await vaultRows(client, owner, 'ready');
  const index = new Map();
  if (ready.state === 'new') return index;
  const label = { active: 'Diterbitkan', paused: 'Diluluskan', draft: 'Diluluskan' }[ready.state];
  for (const row of ready.items) index.set(row.item_id, label);
  if (ready.review) {
    const review = await vaultRows(client, owner, 'review');
    if (ready.version !== review.version) throw Error('Vault changed');
    for (const row of review.items) index.set(row.item_id, 'Perlu Semakan');
  }
  return index;
}

export function groupOffers(rows, links) {
  const buckets = new Map();
  for (const row of rows) {
    const link = links.get(row.item_id);
    const group = link?.product_groups;
    const key = group ? 'group-' + group.id : 'single-' + row.item_id;
    if (!buckets.has(key)) buckets.set(key, { key, group, rows: [] });
    buckets.get(key).rows.push(row);
  }
  for (const bucket of buckets.values()) {
    if (bucket.group) bucket.rows.sort((a,b) => links.get(a.item_id).position - links.get(b.item_id).position);
  }
  return [...buckets.values()];
}

// Page whole groups or individual offers, preserving RPC order in the flat view.
export function offerPage({ items, groups }, grouped, page) {
  const source = grouped ? groups : items;
  const pages = Math.ceil(source.length / 40);
  const current = Math.min(page, Math.max(0, pages - 1));
  const slice = source.slice(current * 40, current * 40 + 40);
  const visible = grouped ? slice : slice.map(row => ({ key: 'single-' + row.item_id, rows: [row] }));
  const matches = grouped ? groups.reduce((sum, group) => sum + group.rows.length, 0) : items.length;
  return { current, pages, matches, visible, items: visible.flatMap(bucket => bucket.rows) };
}

export function selectRows(selected, rows, checked) {
  const ids = new Set(selected);
  for (const row of rows) {
    if (checked) ids.add(row.item_id);
    else ids.delete(row.item_id);
  }
  return [...ids];
}
