import React, { useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { getInventoryDisplayStatus } from '@/lib/inventoryStatus';
import { planExistingGroup } from '@/lib/existingGroup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

function ItemIdentity({ item }) {
  const status = getInventoryDisplayStatus(item);
  return <span className="flex min-w-0 items-center gap-3">
    {item.image_url && <img src={item.image_url} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg object-cover" />}
    <span className="min-w-0 break-words text-sm">
      <span className="block font-medium">{item.name}</span>
      <span className="text-xs text-muted-foreground">
        {[item.sku || 'Tanpa SKU', item.rack_location, status, status !== 'terjual' && item.quantity + ' unit',
          item.quantity_reserved > 0 && item.quantity_reserved + ' ditempah', '#' + item.id.slice(-8)].filter(Boolean).join(' · ')}
      </span>
    </span>
  </span>;
}

const blankGroup = { name: '', attribute_names: ['Variasi'] };

export default function ExistingGroupDialog({ items, links, owner }) {
  const [open, setOpen] = useState(false);
  const busy = useRef(false);
  const dirty = useRef(false);
  function toggle(next) {
    if (busy.current || (!next && dirty.current && !window.confirm('Buang pilihan dan atribut yang belum disimpan?'))) return;
    dirty.current = false;
    setOpen(next);
  }
  return <AlertDialog open={open} onOpenChange={toggle}>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="outline" className="gap-2"><Layers size={16} />Gabung Item</Button>
    </AlertDialogTrigger>
    {open && <Editor items={items} links={links} owner={owner} busy={busy} dirty={dirty} close={() => toggle(false)} />}
  </AlertDialog>;
}

function Editor({ items, links, owner, busy, dirty, close }) {
  const cache = useQueryClient();
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [rows, setRows] = useState([]);
  const [group, setGroup] = useState(blankGroup);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const scroll = useRef(null);
  const groups = new Map();
  for (const link of links.values()) groups.set(link.product_groups.id, link.product_groups);
  const selected = new Set(rows.map(r => r.item.id));
  const available = items.filter(item => !links.has(item.id));
  const results = available.filter(item => [item.name, item.sku, item.category, item.rack_location]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const attrs = group.attribute_names;
  const { errors, params } = planExistingGroup(group, rows, links);
  const invalidTarget = group.id && !groups.has(group.id);

  function go(next) {
    setError('');
    setStep(next);
    scroll.current.scrollTop = 0;
  }
  function selectGroup(id) {
    if (rows.some(r => r.values.some(Boolean)) && !window.confirm('Tukar kumpulan dan kosongkan nilai atribut yang diisi?')) return;
    setRows(rows.map(r => ({ ...r, values: [] })));
    setGroup(groups.get(id) || blankGroup);
  }
  function removeAttribute(index) {
    if (rows.some(r => r.values[index]) && !window.confirm('Buang atribut ini daripada semua baris?')) return;
    setRows(rows.map(r => ({ ...r, values: attrs.map((_,i) => r.values[i] || '').filter((_,i) => i !== index) })));
    setGroup({ ...group, attribute_names: attrs.filter((_,i) => i !== index) });
  }
  async function submit() {
    if (busy.current || blocked || invalidTarget || errors.length || step !== 2) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      const { data, error: failure } = await supabase.rpc('group_existing_items', params);
      if (failure) throw failure;
      if (!data?.group_id || data.linked !== rows.length) throw Error();
      dirty.current = false;
    } catch (err) {
      if (err.code === '23505') setError('Item atau kombinasi sudah dipautkan. Semak semula pilihan.');
      else if (err.code === 'P0001') setError(err.message);
      else if (err.code === 'PGRST202') setError('Fungsi gabung belum dipasang pada pelayan ini.');
      else {
        setBlocked(true);
        dirty.current = false;
        setError('Status simpan belum pasti. Tutup dan muat semula inventori sebelum mencuba lagi.');
      }
      return;
    } finally {
      busy.current = false;
      setSaving(false);
      for (const key of ['inventory-groups','items']) cache.invalidateQueries({ queryKey: [key, owner] });
    }
    close();
    toast({ title: 'Item digabungkan', description: rows.length + ' item dipautkan kepada ' + group.name.trim() + '.' });
  }

  return <AlertDialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl flex-col gap-3 overflow-hidden rounded-2xl p-4 sm:p-6">
    <AlertDialogHeader>
      <AlertDialogTitle>{step + 1} / 3 · {['Pilih item sedia ada','Tetapkan variasi','Semak pengelompokan'][step]}</AlertDialogTitle>
      <AlertDialogDescription>
        {step === 0 ? 'Hanya item tanpa kumpulan disenaraikan. Pilihan kekal semasa mencari.' :
          'Nama item, SKU, gambar, stok, tempahan dan sejarah jualan kekal sama.'}
      </AlertDialogDescription>
    </AlertDialogHeader>
    {!step && <Input aria-label="Cari item tanpa kumpulan" placeholder="Cari nama, SKU, kategori atau rak"
      value={search} onChange={e => setSearch(e.target.value)} />}
    <div ref={scroll} className="min-h-0 overflow-y-auto overscroll-contain p-1">
      {!step ? <div className="divide-y rounded-xl border">
        {results.map(item => <label key={item.id} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/50">
          <input type="checkbox" className="size-4 shrink-0 accent-cyan-600" checked={selected.has(item.id)}
            onChange={e => {
              const next = e.target.checked ? [...rows,{ item, values: [] }] : rows.filter(r => r.item.id !== item.id);
              dirty.current = next.length > 0;
              setRows(next);
            }} />
          <ItemIdentity item={item} />
        </label>)}
        {!results.length && <p className="p-5 text-center text-sm text-muted-foreground">
          {available.length ? 'Tiada item sepadan.' : 'Tiada item tanpa kumpulan.'}
        </p>}
      </div> : <div className="grid gap-3">
        {step === 1 ? <>
          <label className="grid min-w-0 gap-1 text-xs font-medium">Kumpulan produk
            <select className="h-10 min-w-0 rounded-lg border bg-background px-3 text-sm" value={group.id || ''}
              onChange={e => selectGroup(e.target.value)}>
              <option value="">Buat kumpulan baharu</option>
              {[...groups.values()].sort((a,b) => a.name.localeCompare(b.name)).map(g =>
                <option key={g.id} value={g.id}>{g.name} · {g.attribute_names.join(' / ')} · #{g.id.slice(-8)}</option>)}
            </select>
          </label>
          {!group.id && <>
            <label className="grid gap-1 text-xs font-medium">Nama kumpulan
              <Input value={group.name} placeholder="Contoh: Core ID" onChange={e => setGroup({ ...group, name:e.target.value })} />
            </label>
            <div className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/60 p-3">
              {attrs.map((name,i) => <div className="flex w-44 items-end" key={i}>
                <label className="grid min-w-0 gap-1 text-xs font-medium">Atribut {i + 1}
                  <Input value={name} onChange={e => setGroup({ ...group, attribute_names:attrs.map((v,j) => i === j ? e.target.value : v) })} />
                </label>
                {attrs.length > 1 && <Button variant="ghost" size="icon" aria-label={'Buang atribut ' + (i+1)}
                  onClick={() => removeAttribute(i)}><X size={15} /></Button>}
              </div>)}
              <Button variant="outline" onClick={() => setGroup({ ...group, attribute_names:[...attrs,''] })}>+ Atribut</Button>
            </div>
          </>}
        </> : <div className="break-words rounded-xl bg-muted p-3 text-sm">
          {group.id ? 'Tambah kepada' : 'Kumpulan baharu'} <strong>{group.name}</strong>{group.id && ' · #' + group.id.slice(-8)}
        </div>}
        {rows.map(({item,values},i) => <section key={item.id} className="grid min-w-0 gap-2 rounded-xl border p-3">
          <div className="flex items-start gap-2">
            <span className="text-sm text-muted-foreground">{i+1}.</span>
            <ItemIdentity item={item} />
            {step === 1 && <Button className="ml-auto shrink-0" size="icon" variant="ghost" aria-label={'Keluarkan ' + item.name}
              onClick={() => { setRows(rows.filter(r => r.item.id !== item.id)); if (rows.length === 1) go(0); }}><X size={16} /></Button>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {attrs.map((attr,j) => step === 2 ?
              <div key={j} className="break-words text-sm"><span className="text-muted-foreground">{attr} · </span>{values[j].trim()}</div> :
              <label key={j} className="grid min-w-0 gap-1 text-xs font-medium">{attr || 'Nilai'}
                <Input value={values[j] || ''} onChange={e => {
                  const next = [...values];
                  next[j] = e.target.value;
                  setRows(rows.map((r,n) => n === i ? { ...r, values:next } : r));
                }} />
              </label>)}
          </div>
        </section>)}
      </div>}
    </div>
    {!!step && <div className="max-h-16 overflow-auto text-xs text-destructive">
      {invalidTarget && <p>Kumpulan tidak lagi tersedia. Pilih kumpulan lain.</p>}
      {errors.map(msg => <p key={msg}>{msg}</p>)}
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
      <span className="mr-auto text-xs text-muted-foreground">{rows.length} dipilih</span>
      <Button variant="ghost" disabled={saving} onClick={close}>Tutup</Button>
      {!!step && !blocked && <Button variant="outline" disabled={saving} onClick={() => go(step-1)}>Kembali</Button>}
      {!blocked && <Button disabled={saving || !rows.length || (step > 0 && (invalidTarget || errors.length > 0))}
        onClick={() => step === 2 ? submit() : go(step+1)}>
        {saving ? 'Menyimpan…' : ['Teruskan','Pratonton','Sahkan gabungan'][step]}
      </Button>}
    </div>
  </AlertDialogContent>;
}
