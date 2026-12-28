const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase();
const money = text => /^\d+(\.\d{1,2})?$/.test(text) && Number.isSafeInteger(Math.round(Number(text) * 100));

export function newVariant(base = {}) {
  return {
    id: crypto.randomUUID(), values: [...(base.values || [])], quantity: base.quantity || '1',
    cost: base.cost ?? '', price: base.price ?? '', sku: '', files: [],
  };
}

export function pasteVariants(text, width, base) {
  return text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const cells = line.split('\t').map(cell => cell.trim());
    if (cells.length !== width) throw Error('Setiap baris perlu ' + width + ' lajur atribut, dipisahkan dengan tab.');
    return { ...newVariant(base), values: cells };
  });
}

export function planGroup(group, rows, items) {
  const attrs = group.attrs.map(a => a.trim());
  const labels = attrs.map(normalize);
  const problems = [];
  if (!group.name.trim() || !group.category) problems.push('Lengkapkan nama produk dan kategori.');
  if (labels.includes('') || new Set(labels).size !== labels.length) problems.push('Nama atribut mesti lengkap dan berbeza.');
  const codes = new Set(items.map(item => item.sku?.trim().toUpperCase()).filter(Boolean));
  const seen = new Set();
  const variants = rows.map((row, i) => {
    const values = attrs.map((_, j) => (row.values[j] || '').trim());
    const key = JSON.stringify(values.map(normalize));
    const sku = row.sku.trim().toUpperCase();
    const errors = [];
    if (values.includes('')) errors.push('Lengkapkan semua atribut');
    else if (seen.has(key)) errors.push('Kombinasi berulang');
    seen.add(key);
    if (sku && codes.has(sku)) errors.push('SKU telah digunakan');
    codes.add(sku);
    if (!/^[1-9]\d*$/.test(row.quantity) || Number(row.quantity) > 2147483647) errors.push('Stok mesti nombor bulat positif');
    if (!money(row.cost) || !money(row.price)) errors.push('Semak kos dan harga (maksimum dua perpuluhan)');
    if (errors.length) problems.push('Baris ' + (i + 1) + ' — ' + errors.join('. '));
    return {
      attributes: Object.fromEntries(attrs.map((name, j) => [name, values[j]])),
      item: {
        name: group.name.trim() + ' — ' + values.join(' / '), sku: sku || null,
        quantity: Number(row.quantity), cost_price: Number(row.cost), selling_price: Number(row.price),
        rack_location: group.rack.trim(), date_bought: group.date,
      },
    };
  });
  if (!group.date) problems.push('Pilih tarikh belian.');
  return {
    problems, variants,
    parent: { name: group.name.trim(), category: group.category, description: group.description.trim(), attribute_names: attrs },
  };
}

// A lost response may mean the transaction committed. Never delete those photos or retry automatically.
export async function registerGroup(client, owner, plan, galleries, compress) {
  const storage = client.storage.from('item_images');
  const uploaded = [];
  let uncertain = false;
  try {
    const urls = [];
    for (const gallery of galleries) {
      const images = [];
      for (const file of gallery) {
        const blob = await compress(file, { maxSizeMB: 0.5, maxWidthOrHeight: 1024, useWebWorker: true });
        const path = owner + '/' + crypto.randomUUID() + '.' + blob.type.split('/')[1];
        const { error } = await storage.upload(path, blob, { contentType: blob.type, upsert: false });
        if (error) throw error;
        uploaded.push(path);
        images.push(storage.getPublicUrl(path).data.publicUrl);
      }
      urls.push(images);
    }
    uncertain = true;
    const { data, error } = await client.rpc('create_product_group', {
      p_group: { ...plan.parent, image_urls: urls[0] },
      p_variants: plan.variants.map((v, i) => ({ ...v, image_urls: urls[i + 1] })),
    });
    if (error) {
      if (/^[0-9A-Z]{5}$/.test(error.code) || error.code?.startsWith('PGRST')) uncertain = false;
      throw error;
    }
    if (!data?.group_id || data.variants?.length !== plan.variants.length) throw Error('Respons tidak lengkap.');
    return data;
  } catch (error) {
    if (uncertain) {
      throw Object.assign(Error('Status simpan belum pasti. Tutup dan muat semula inventori sebelum mencuba lagi.'), { uncertain });
    }
    let message = error.code === '23505' ? 'SKU atau kombinasi telah digunakan. Semak semula baris.' :
      error.code === 'PGRST202' ? 'Fungsi variasi belum dipasang pada pelayan ini.' :
      error.message || 'Gagal menyimpan variasi.';
    if (uploaded.length) {
      try {
        const result = await storage.remove(uploaded);
        if (result.error || result.data?.length !== uploaded.length) throw Error();
      } catch {
        message += ' Sebahagian gambar baharu mungkin masih berada dalam Storage.';
      }
    }
    throw Error(message);
  }
}
