import { ownedLogoPath } from '../../lib/businessProfile.js';
import { SHIPPING_ZONES, validShippingPolicy } from '../../lib/shippingPolicy.js';

export const emptyDraft = {
  name: '', tagline: '', logo: true, phone: false, email: false, address: false,
  headline: '', description: '', button: '', featured: [], faq: [],
  delivery: '', returns: '', privacy: '', terms: '',
};

export const contactLabels = { phone: 'Telefon', email: 'E-mel', address: 'Alamat' };
export const policyLabels = {
  delivery: 'Pemprosesan dan penghantaran', returns: 'Pemulangan dan bayaran balik',
  privacy: 'Privasi', terms: 'Terma kedai',
};

export function preview(draft, business, products) {
  const productMap = new Map(products.map(p => [p.key, p]));
  return {
    name: draft.name.trim() || business.company_name?.trim() || '',
    logo: draft.logo && business.logo_url,
    contacts: Object.keys(contactLabels).filter(key => draft[key] && business[key]?.trim())
      .map(key => business[key].trim()),
    featured: draft.featured.map(key => productMap.get(key)),
  };
}

export function shippingLines(policy) {
  if (!validShippingPolicy(policy)) return [];
  const rm = sen => 'RM' + (sen / 100).toFixed(2);
  const lines = [];
  for (const [key, label] of Object.entries(SHIPPING_ZONES)) {
    const zone = policy.zones[key];
    if (!zone.enabled) continue;
    const promo = policy.freeEnabled && zone.free && zone.rateSen > 0;
    lines.push(label + ' · ' + rm(zone.rateSen) + (promo ? ' · Percuma melebihi ' + rm(policy.aboveSen) : ''));
  }
  if (policy.pickup) lines.push('Ambil sendiri · Percuma');
  return lines;
}

// Read-only bridge. Business details and rates never enter the draft payload.
export async function readBusiness(client, owner) {
  const { data, error } = await client.from('invoice_settings')
    .select('company_name,logo_url,email,phone,address,shipping_policy').eq('user_id', owner).maybeSingle();
  if (error) throw error;
  const bucket = client.storage.from('item_images');
  const path = ownedLogoPath(data?.logo_url, bucket.getPublicUrl('').data.publicUrl, owner);
  return { ...data, logo_url: path ? bucket.getPublicUrl(path).data.publicUrl : null };
}

export async function website(client, owner, changes) {
  const { data, error } = await client.rpc('vault_website_v1', {
    p_owner: owner, ...(changes && { p_revision: changes.revision, p_draft: changes.draft }),
  });
  if (error) throw error;
  return { ...data, draft: data.draft ?? emptyDraft };
}
