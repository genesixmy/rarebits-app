import React, { useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';

// Only the authenticated seller receives paths, never a caller-supplied origin.
export function source(photo) {
  const url = new URL(supabase.storage.from('item_images').getPublicUrl(photo.path).data.publicUrl);
  url.searchParams.set('v', photo.id);
  return url.toString();
}

export default function Gallery({ row, checked, busy, change, report }) {
  const gallery = row.content.gallery;
  const [focus, setFocus] = useState(null);
  const [loaded, setLoaded] = useState({});
  if (!gallery) return null;
  const group = gallery.group;
  const own = gallery.variant;
  const photos = [...group, ...own];
  const failed = photos.some(p => loaded[p.id] === false);
  const ready = photos.length > 0 && photos.every(p => loaded[p.id]);
  const active = focus ?? own[0] ?? group[0];
  const mark = (id, ok) => {
    setLoaded(previous => ({ ...previous, [id]: ok }));
    report(id, ok);
  };

  return (
    <div className="space-y-2 text-xs">
      {active && <>
        <div className="flex h-44 items-center justify-center overflow-hidden rounded-xl bg-muted/50">
          <img className="h-full w-full object-contain" alt={'Pratonton ' + row.content.name}
            referrerPolicy="no-referrer" src={source(active)} />
        </div>
        {[[group, 'Kumpulan'], [own, 'Variasi']].map(([list, label]) => list.length > 0 && (
          <div key={label}>
            <p className="font-medium">{label} · {list.length} gambar</p>
            <div className="flex flex-wrap gap-1.5 py-1">
              {list.map((photo, index) => (
                <button key={photo.id} type="button" onClick={() => setFocus(photo)}
                  aria-pressed={active.id === photo.id} aria-label={label + ' ' + (index + 1)}
                  className={'relative h-14 w-14 overflow-hidden rounded-lg border-2 ' +
                    (active.id === photo.id ? 'border-primary' : 'border-transparent')}>
                  <img src={source(photo)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover"
                    onLoad={() => mark(photo.id, true)} onError={() => mark(photo.id, false)} />
                  {photo.id === (group[0] ?? own[0]).id && <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] text-white">Utama</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!own.length && <p>Variasi ini menggunakan gambar kumpulan.</p>}
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={checked} disabled={busy || (!ready && !checked)}
            onChange={e => change(e.target.checked)} />
          Paparkan gambar ini di kedai
        </label>
        {failed ? <p role="alert" className="text-destructive">Gambar gagal dimuatkan. Semak inventori atau terbitkan tanpa gambar.</p>
          : !ready && <p role="status">Memuatkan gambar…</p>}
      </>}
      {gallery.excluded > 0 && <p className="text-amber-700 dark:text-amber-300">{gallery.excluded} gambar tidak layak. Semak pemilikan, format, saiz dan had 10 gambar setiap galeri.</p>}
      {!active && <p className="text-muted-foreground">Tiada gambar untuk diterbitkan.</p>}
    </div>
  );
}
