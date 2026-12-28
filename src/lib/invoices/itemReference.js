// Internal only. Keep the original item name for customer documents.
export function itemReference(item, id = item?.id) {
  const sku = item?.sku?.trim();
  if (sku) return 'SKU: ' + sku;
  return id ? 'ID: ' + id.slice(-8) : '';
}
