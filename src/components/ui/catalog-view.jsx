import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export function CatalogView({ grouped, onChange }) {
  return (
    <div role="group" aria-label="Paparan katalog" className="flex w-fit rounded-xl bg-muted p-1">
      {[[true, 'Berkumpulan'], [false, 'Setiap item']].map(([value, label]) => (
        <button key={label} type="button" aria-pressed={grouped === value}
          onClick={() => { if (value !== grouped) onChange(value); }}
          className={'rounded-lg px-3 py-2 text-xs font-medium ' + (grouped === value
            ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function CatalogGroup({ name, cover, total, count, filtered, onSelect, children }) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <div className="flex items-center gap-3 bg-muted/60 px-4 py-3">
        <input type="checkbox" className="size-4 shrink-0" aria-label={'Pilih kumpulan ' + name}
          checked={count === total} ref={el => { if (el) el.indeterminate = count > 0 && count < total; }}
          onChange={event => onSelect(event.target.checked)} />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {cover}
          <span className="min-w-0 flex-1 break-words text-sm">
            <strong>{name}</strong>
            <span className="block text-xs text-muted-foreground">
              {total} variasi{filtered ? ' sepadan' : ''} · {count} dipilih
            </span>
          </span>
          <ChevronDown aria-hidden size={18} className={open ? 'rotate-180' : ''} />
        </button>
      </div>
      {open && <div className="divide-y border-l-4 border-primary/20">{children}</div>}
    </section>
  );
}
