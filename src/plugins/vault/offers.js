// Parse decimal input as sen without rounding floating-point money.
export function sen(value) {
  const match = /^(\d{1,14})(?:[.,](\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const amount = Number(match[1] + (match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function priceInput(amount) {
  if (amount == null) return '';
  const digits = String(amount).padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

export function prepare(row, price) {
  const override = price.trim() ? sen(price) : null;
  const effective = price.trim() ? override : sen(row.base_price);
  if (!row.sku?.trim() || !row.content.name?.trim() || !effective) return null;
  return {
    item_id: row.item_id, approval: row.approval, base_price: row.base_price, price_sen: override,
  };
}

export const stockLabels = {
  Available: 'Tersedia', Reserved: 'Ditempah', Sold: 'Habis', Unavailable: 'Semak stok',
};
