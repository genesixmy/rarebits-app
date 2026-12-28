const canonical = text => text.trim().toLowerCase().replace(/\s+/g,' ');
const combination = values => JSON.stringify(values.map(canonical));

// Freeze the reviewed item fields. A background refresh must not replace them on confirmation.
export function planExistingGroup(group, rows, links) {
  const names = group.attribute_names.map(n => n.trim());
  const errors = [];
  if (!group.name.trim()) errors.push('Isi nama kumpulan.');
  if (!names.length || names.some(n => !n) || new Set(names.map(canonical)).size !== names.length) {
    errors.push('Nama atribut mesti lengkap dan berbeza.');
  }
  const seen = new Set();
  if (group.id) {
    for (const link of links.values()) {
      if (link.product_groups.id === group.id) {
        seen.add(combination(names.map(n => link.attributes[n] ?? '')));
      }
    }
  }
  if (!rows.length) errors.push('Pilih item dahulu.');
  const variants = rows.map(({ item, values }, index) => {
    const labels = names.map((_, i) => values[i]?.trim() || '');
    const key = combination(labels);
    const prefix = 'Baris ' + (index + 1) + ' — ';
    if (links.has(item.id)) errors.push(prefix + 'Item sudah berkumpulan.');
    else if (labels.includes('')) errors.push(prefix + 'Lengkapkan semua atribut.');
    else if (seen.has(key)) errors.push(prefix + 'Kombinasi sudah digunakan.');
    seen.add(key);
    return {
      item_id: item.id,
      attributes: Object.fromEntries(names.map((name,i) => [name, labels[i]])),
      expected: {
        name: item.name, sku: item.sku ?? null, quantity: item.quantity,
        reserved: item.quantity_reserved ?? null, status: item.status,
      },
    };
  });
  return {
    errors,
    params: {
      p_group: { id: group.id || null, name: group.id ? group.name : group.name.trim(), attribute_names: names },
      p_variants: variants,
    },
  };
}
