import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/customSupabaseClient';
import { groupOffers, vaultRows } from '@/lib/vaultInventory';
import { fetchVariantIndex } from '@/lib/inventoryGroups';
import { validShippingPolicy } from '@/lib/shippingPolicy';
import { source } from './Gallery';
import { sen } from './offers';

const target = 'http://127.0.0.1:3102';
const enabled = import.meta.env.DEV && window.location.origin === 'http://127.0.0.1:3002' &&
  import.meta.env.VITE_SUPABASE_URL === 'https://wjmuqyzwccaaydpkipnb.supabase.co';

// Only transfer image bytes. Never pass signed URLs, Storage paths or seller IDs.
async function photo(url) {
  if (!url) return null;
  try {
    const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const data = await response.blob();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(data.type) || data.size > 5242880) return null;
    return data;
  } catch { return null; }
}

async function snapshot({ owner, business, draft, view, products }) {
  const [ready, links] = await Promise.all([
    vaultRows(supabase, owner, 'ready'), fetchVariantIndex(supabase, owner),
  ]);
  const groups = new Map(groupOffers(ready.items, links).map(group => [group.key, group.rows]));
  const ids = new Map(products.map(p => [p.key, crypto.randomUUID()]));
  const selected = products.filter(p => !draft.featured.includes(p.key));
  const ordered = [...view.featured.filter(Boolean), ...selected].slice(0, 8);
  const items = await Promise.all(ordered.map(async product => {
    const rows = groups.get(product.key);
    if (!rows || rows.length !== product.variants || rows.some(row => row.content.name !== product.name)) {
      throw Error('Catalogue changed');
    }
    const approved = rows.find(row => row.content.include_media);
    const gallery = approved?.content.gallery;
    const image = gallery?.group[0] || gallery?.variant[0];
    return {
      id: ids.get(product.key), image: await photo(image && source(image)),
      rows: rows.map(row => ({
        name: row.content.name, description: row.content.description, attributes: row.content.attributes,
        price_sen: row.override_sen ?? sen(row.base_price), available: row.available, availability: row.availability,
      })),
    };
  }));

  const policy = business.shipping_policy;
  const rates = {};
  if (validShippingPolicy(policy)) {
    for (const [key, zone] of Object.entries(policy.zones)) {
      if (zone.enabled) rates[key] = { sen: zone.rateSen, above: policy.freeEnabled && zone.free ? policy.aboveSen : null };
    }
  }
  return {
    items, logo: await photo(view.logo), page: {
      name: view.name || 'Nama kedai', tagline: draft.tagline, headline: draft.headline,
      description: draft.description, button: draft.button, faq: draft.faq,
      email: draft.email ? business.email : null, phone: draft.phone ? business.phone : null,
      address: draft.address ? business.address : null, featured: draft.featured.map(id => ids.get(id)),
      policies: { delivery: draft.delivery, returns: draft.returns, privacy: draft.privacy, terms: draft.terms },
      rates, pickup: validShippingPolicy(policy) && policy.pickup,
    },
  };
}

export default function DraftPreview(props) {
  const [note, setNote] = useState('');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.(), []);
  if (!enabled) return null;

  function openPreview() {
    pending.current?.();
    const popup = window.open(target, '_blank');
    if (!popup) return setNote('Benarkan tetingkap baharu untuk membuka pratonton.');
    setNote('Membuka pratonton tempatan…');
    const stop = () => {
      window.removeEventListener('message', receive);
      clearTimeout(timer);
      pending.current = null;
    };
    const timer = setTimeout(() => {
      stop();
      setNote('Pratonton tidak tersedia. Semak pelayan pratonton di port 3102.');
    }, 45000);
    async function receive(event) {
      if (event.origin !== target || event.source !== popup || event.data !== 'vault-draft-ready') return;
      window.removeEventListener('message', receive);
      try {
        const data = await snapshot(props);
        if (pending.current !== stop) return;
        if (popup.closed) throw Error('Closed');
        popup.postMessage({ type: 'vault-draft', ...data }, target);
        setNote('Pratonton dibuka. Buka semula selepas menyunting.');
      } catch {
        if (pending.current === stop) setNote('Gagal menyediakan pratonton. Semak sambungan dan muat semula senarai produk.');
      } finally {
        if (pending.current === stop) stop();
      }
    }
    pending.current = stop;
    window.addEventListener('message', receive);
  }

  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <Button type="button" variant="outline" onClick={openPreview} disabled={props.disabled}>
      <ExternalLink size={16} className="mr-2" />Pratonton Kedai
    </Button>
    <span role="status" className="text-muted-foreground">{note || 'Draf tempatan · Sehingga 8 produk · Tiada penerbitan'}</span>
  </div>;
}
