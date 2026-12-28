export function getItemStock(item) {
  const quantity = Number.parseInt(item?.quantity, 10);
  return Number.isNaN(quantity) ? 1 : quantity;
}

function hasInvoiceSale(item) {
  return item?.invoice_quantity > 0 || item?.actual_sold_amount > 0 || item?.invoices?.status === 'paid';
}

// Payment may consume the last reservation while leaving the old status in place.
export function getEditableItemStatus(item) {
  if (item.status === 'reserved' && hasInvoiceSale(item)
      && !item.inventory_reservations?.length && Number(item.quantity_reserved) === 0) {
    return 'tersedia';
  }
  return item.status || 'tersedia';
}

// Keep invoice labels out of the manual sale and wallet handlers.
export function getInventoryDisplayStatus(item, formData) {
  const status = formData?.status ?? getEditableItemStatus(item);
  if (status === 'terjual') return 'terjual';
  if (getItemStock(formData ?? item) === 0) return hasInvoiceSale(item) ? 'terjual' : 'habis';
  return status;
}

// Older manual sales may retain the original quantity for sale history.
export function getAvailableStock(item, reserved = 0) {
  if (item?.status === 'terjual') return 0;
  const quantity = Number(item?.quantity);
  if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(reserved) || reserved < 0) return 0;
  return Math.max(quantity - reserved, 0);
}
