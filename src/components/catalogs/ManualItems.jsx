import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CatalogGroup, CatalogView } from '@/components/ui/catalog-view';
import { supabase } from '@/lib/customSupabaseClient';
import { fetchVariantIndex, inventoryRows, variantMatches } from '@/lib/inventoryGroups';
import { formatCurrency } from '@/lib/utils';

const getReservedQuantity = (item) => {
  const reservations = Array.isArray(item?.inventory_reservations) ? item.inventory_reservations : [];
  if (reservations.length > 0) {
    return reservations.reduce((sum, reservation) => {
      const qty = parseInt(reservation.quantity_reserved, 10);
      return sum + (Number.isNaN(qty) ? 0 : qty);
    }, 0);
  }

  const legacyReserved = parseInt(item?.quantity_reserved, 10);
  return Number.isNaN(legacyReserved) ? 0 : legacyReserved;
};

const getAvailableQuantity = (item) => {
  const total = parseInt(item?.quantity, 10);
  const totalQty = Number.isNaN(total) ? 0 : total;
  return Math.max(totalQty - getReservedQuantity(item), 0);
};

export default function ManualItems({ userId, items, selected, setSelected }) {
  const [view, setView] = useState(null);
  const [search, setSearch] = useState('');
  const { data: links = new Map(), isLoading, isError, refetch } = useQuery({
    queryKey: ['inventory-groups', userId],
    queryFn: () => fetchVariantIndex(supabase, userId),
    enabled: !!userId,
    retry: false,
  });
  if (isLoading) return <p role="status">Memuatkan kumpulan inventori…</p>;

  const grouped = view ?? (links.size > 0);
  const term = search.trim().toLowerCase();
  const matches = !term ? items : items.filter(item =>
    [item.name, item.category, item.sku].some(value => value?.toLowerCase().includes(term))
    || variantMatches(links.get(item.id), term));
  const rows = inventoryRows(matches, links, grouped, false);
  const visible = grouped ? rows.flatMap(row => row.children) : matches;
  const checked = new Set(selected);
  const outside = checked.size - visible.filter(item => checked.has(item.id)).length;

  function select(targets, add) {
    setSelected(previous => {
      const next = new Set(previous);
      for (const item of targets) {
        if (add) next.add(item.id);
        else next.delete(item.id);
      }
      return [...next];
    });
  }

  function renderItem(item) {
    const attributes = Object.values(links.get(item.id)?.attributes ?? {}).join(' · ');
    return (
      <label key={item.id} className="flex cursor-pointer items-start gap-3 p-3 text-sm hover:bg-muted/50">
        <input type="checkbox" className="mt-1 size-4 shrink-0" checked={checked.has(item.id)}
          onChange={e => select([item], e.target.checked)} />
        <div className="min-w-0 flex-1 break-words">
          <p className="font-medium">{item.name}</p>
          {attributes && <p className="text-xs">{attributes}</p>}
          <p className="text-xs text-muted-foreground">{[item.category || 'Tiada kategori', item.sku].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right text-xs">
          <p className="font-semibold">RM {formatCurrency(item.selling_price || 0)}</p>
          <p className="text-muted-foreground">Tersedia {getAvailableQuantity(item)}</p>
        </div>
      </label>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <CatalogView grouped={grouped} onChange={setView} />
      {isError && <p role="alert" className="text-sm">Gagal memuatkan kumpulan. <Button type="button"
        variant="outline" size="sm" onClick={() => refetch()}>Cuba lagi</Button></p>}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Cari item katalog" value={search} onChange={event => setSearch(event.target.value)}
          placeholder="Nama, SKU, kategori atau variasi" className="pl-9" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!visible.length} onClick={() => select(visible, true)}>
          Pilih semua dipaparkan
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={!visible.length} onClick={() => select(visible, false)}>
          Nyahpilih dipaparkan
        </Button>
        <span className="text-xs text-muted-foreground">{grouped && rows.length + ' kumpulan · '}{visible.length} item</span>
      </div>
      {outside > 0 && <p className="text-xs text-muted-foreground">{outside} item di luar paparan ini masih dipilih.</p>}
      <div className="max-h-80 divide-y overflow-auto rounded-lg border">
        {rows.map(({ item, group, children }) => {
          if (item) return renderItem(item);
          const photo = group.image_urls?.[0] || children.find(child => child.image_url)?.image_url;
          return (
            <CatalogGroup key={group.id} name={group.name} total={children.length} filtered={!!term}
              count={children.filter(child => checked.has(child.id)).length}
              cover={photo && <img alt="" src={photo} loading="lazy" className="size-12 rounded-lg object-cover" />}
              onSelect={add => select(children, add)}>
              {children.map(renderItem)}
            </CatalogGroup>
          );
        })}
        {!rows.length && <p className="p-4 text-center text-sm text-muted-foreground">
          {grouped ? 'Tiada kumpulan sepadan. Semak tab Setiap item.' : 'Tiada item sepadan carian.'}
        </p>}
      </div>
    </div>
  );
}
