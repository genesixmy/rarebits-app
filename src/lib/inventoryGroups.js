import { getAvailableStock, getItemStock } from './inventoryStatus.js';

export async function fetchVariantIndex(client, owner) {
  const index = new Map();
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client.from('product_variants')
      .select('item_id,position,attributes,product_groups(id,name,image_urls,attribute_names)')
      .eq('user_id', owner).order('item_id').range(offset, offset + size - 1);
    if (error) throw error;
    for (const row of data) {
      if (row.product_groups?.id) index.set(row.item_id, row);
    }
    if (data.length < size) return index;
  }
}

export function variantMatches(link, term) {
  return !!link && [link.product_groups.name, ...Object.values(link.attributes)]
    .some(value => value.toLowerCase().includes(term));
}

// Work only with filtered items. Each row keeps its original identity for sales and editing.
export function inventoryRows(items, links, grouped, byAge) {
  if (!grouped) return items.map(item => ({ item }));
  const rows = [];
  const groups = new Map();
  for (const item of items) {
    const group = links.get(item.id)?.product_groups;
    if (!group?.id) continue;
    if (!groups.has(group.id)) {
      const entry = { group, children: [], available: 0, held: 0 };
      groups.set(group.id, entry);
      rows.push(entry);
    }
    const entry = groups.get(group.id);
    entry.children.push(item);
    if (item.status === 'terjual') continue;
    const held = item.inventory_reservations?.length
      ? item.inventory_reservations.reduce((sum, r) => sum + Number(r.quantity_reserved), 0)
      : Number(item.quantity_reserved || 0);
    entry.held += Math.min(Math.max(held, 0), Math.max(0, getItemStock(item)));
    entry.available += getAvailableStock(item, held);
  }
  if (!byAge) {
    for (const entry of groups.values()) {
      entry.children.sort((a,b) => links.get(a.id).position - links.get(b.id).position);
    }
  }
  return rows;
}
