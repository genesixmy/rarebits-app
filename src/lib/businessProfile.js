export const businessFields = [
  ['company_name', 'Nama syarikat / kedai', 'RareBits Enterprise'],
  ['business_reg_no', 'No. pendaftaran perniagaan / SSM', '202301012345'],
  ['phone', 'Telefon / WhatsApp', '012-3456789'],
  ['email', 'E-mel perniagaan', 'jualan@kedai.com'],
  ['website', 'Laman web', 'www.kedai.com'],
  ['fax', 'Faks', '03-12345678'],
];

export const marketplaceFields = [
  ['shopee_url', 'Shopee', 'https://shopee.com.my/nama-kedai'],
  ['tiktok_url', 'TikTok Shop', 'https://www.tiktok.com/@nama-kedai'],
  ['lazada_url', 'Lazada', 'https://www.lazada.com.my/shop/nama-kedai'],
  ['carousell_url', 'Carousell', 'https://www.carousell.com/u/nama-kedai'],
];

const textFields = [...businessFields, ...marketplaceFields].map(([key]) => key).concat('address');
const switches = ['show_logo', 'show_marketplace_links'];

export function businessProfile(settings) {
  return Object.fromEntries([
    ...textFields.map(key => [key, settings[key] ?? '']),
    ...switches.map(key => [key, settings[key] ?? (key === 'show_marketplace_links')]),
    ['logo_url', settings.logo_url || ''],
  ]);
}

export function marketplaceErrors(profile) {
  const errors = {};
  for (const [key, label] of marketplaceFields) {
    const url = profile[key]?.trim();
    if (!url) continue;
    if (!URL.canParse(url) || !['http:', 'https:'].includes(new URL(url).protocol)) {
      errors[key] = 'Masukkan pautan penuh ' + label + ' bermula dengan https:// atau http://';
    }
  }
  return errors;
}

// Only submit edited fields. Never spread a cached invoice_settings row into an upsert.
export function businessPatch(changes) {
  const patch = {};
  for (const key of textFields) {
    if (Object.hasOwn(changes, key)) patch[key] = changes[key].trim() || null;
  }
  for (const key of switches) {
    if (Object.hasOwn(changes, key)) patch[key] = Boolean(changes[key]);
  }
  return patch;
}

export function ownedLogoPath(url, bucketUrl, userId) {
  if (!url || !userId || !url.startsWith(bucketUrl)) return null;
  const path = url.slice(bucketUrl.length).split('?')[0];
  const [owner, folder, file, ...extra] = path.split('/');
  return folder === 'business_logos' && owner === userId && !extra.length &&
    /^[\w-]+\.(png|jpe?g)$/i.test(file) ? path : null;
}
