import React, { useState } from 'react';
import { ImageOff, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { source } from './Gallery';
import { priceInput, sen } from './offers';

export function Thumbnail({ row, cover = false }) {
  const [failed, setFailed] = useState(null);
  const { group = [], variant = [] } = row.content.gallery ?? {};
  const photo = cover ? group[0] ?? variant[0] : variant[0] ?? group[0];
  return (
    <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
      {photo && failed !== photo.id
        ? <img loading="lazy" alt="" className="size-full object-cover" referrerPolicy="no-referrer"
            src={source(photo)} onError={() => setFailed(photo.id)} />
        : <ImageOff size={17} aria-label="Tiada gambar" />}
    </span>
  );
}

export function OfferGroup({ bucket, selected, toggle, filtered, children }) {
  const [open, setOpen] = useState(true);
  if (!bucket.group) return children;
  const rows = bucket.rows;
  const count = rows.filter(r => selected.includes(r.item_id)).length;
  return (
    <section>
      <div className="flex flex-wrap items-center gap-3 bg-muted/60 px-4 py-3">
        <input type="checkbox" className="size-4 shrink-0" aria-label={'Pilih kumpulan ' + bucket.group.name}
          checked={count === rows.length} ref={el => { if (el) el.indeterminate = count > 0 && count < rows.length; }}
          onChange={event => toggle(rows, event.target.checked)} />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Thumbnail row={rows[0]} cover />
          <span className="min-w-0 flex-1 break-words text-sm">
            <strong>{bucket.group.name}</strong>
            <span className="block text-xs text-muted-foreground">
              {rows.length} variasi{filtered ? ' sepadan' : ''} · {count} dipilih
            </span>
          </span>
          <ChevronDown size={18} className={open ? 'rotate-180' : ''} />
        </button>
      </div>
      {open && <div className="divide-y border-l-4 border-primary/20">{children}</div>}
    </section>
  );
}

export function BulkPrice({ count, setPrices, busy }) {
  const [value, setValue] = useState('');
  const amount = sen(value);
  return (
    <section className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
      <label className="block font-medium">Harga pukal untuk {count} variasi (RM)
        <input type="text" inputMode="decimal" value={value} disabled={busy}
          className="mt-2 h-10 w-full rounded-lg border bg-background px-3" placeholder="Contoh 95.00"
          onChange={event => setValue(event.target.value)} />
      </label>
      {value && !amount && <p role="alert">Masukkan harga positif dengan maksimum dua tempat perpuluhan.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !amount}
          onClick={() => setPrices(Array(count).fill(priceInput(amount)))}>Guna untuk semua</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={() => { setPrices(Array(count).fill('')); setValue(''); }}>Ikut inventori untuk semua</Button>
      </div>
      <p className="text-xs text-muted-foreground">Semak dan laraskan harga setiap variasi di bawah sebelum mengesahkan penerbitan.</p>
    </section>
  );
}
