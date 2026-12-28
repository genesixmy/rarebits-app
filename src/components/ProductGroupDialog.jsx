import React, { useEffect, useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import imageCompression from 'browser-image-compression';
import { supabase } from '@/lib/customSupabaseClient';
import { businessDate } from '@/lib/businessDates';
import { newVariant, pasteVariants, planGroup, registerGroup } from '@/lib/productGroups';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

function Field({ label, value, onChange, ...props }) {
  return <label className="grid min-w-0 gap-1 text-xs font-medium">{label}
    <Input {...props} value={value} onChange={e => onChange(e.target.value)} />
  </label>;
}

function Photo({ file, remove }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="relative">
    <img src={src || undefined} alt={file.name} className="size-14 rounded-lg object-cover" />
    {remove && <button type="button" aria-label={'Buang ' + file.name} onClick={remove}
      className="absolute right-0 top-0 rounded-full bg-black/80 p-1 text-white"><X size={14} /></button>}
  </div>;
}

function Gallery({ label, files, update }) {
  const [error, setError] = useState('');
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    {update && <label className="cursor-pointer rounded-xl border px-3 py-2 hover:bg-muted focus-within:ring">
      {label} · {files.length}/10
      <input type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" onChange={e => {
        const next = files.concat(Array.from(e.target.files));
        e.target.value = '';
        if (next.length > 10 || next.some(f => !/^image\/(png|jpeg|webp)$/.test(f.type))) {
          setError('Pilih sehingga 10 gambar JPG, PNG atau WebP.');
          return;
        }
        setError('');
        update(next);
      }} />
    </label>}
    {files.map((file,i) => <Photo key={i} file={file} remove={update && (() => update(files.filter((_,j) => i !== j)))} />)}
    {error && <span role="alert" className="text-destructive">{error}</span>}
  </div>;
}

export default function ProductGroupDialog(props) {
  const [open, setOpen] = useState(false);
  const busy = useRef(false);
  const dirty = useRef(false);
  function toggle(next) {
    if (busy.current || (!next && dirty.current && !window.confirm('Buang draf variasi ini?'))) return;
    dirty.current = false;
    setOpen(next);
  }
  return <AlertDialog open={open} onOpenChange={toggle}>
    <AlertDialogTrigger asChild><Button className="gap-2"><Layers size={16} />Tambah Variasi</Button></AlertDialogTrigger>
    {open && <Editor {...props} busy={busy} dirty={dirty} close={() => toggle(false)} />}
  </AlertDialog>;
}

function Editor({ owner, categories, items, busy, dirty, close }) {
  const cache = useQueryClient();
  const { toast } = useToast();
  const [group, setGroup] = useState(() => ({ name: '', category: categories[0]?.name || '', description: '',
    rack: '', date: businessDate(), attrs: ['Character', 'Condition'], files: [] }));
  const [rows, setRows] = useState(() => [newVariant()]);
  const [paste, setPaste] = useState('');
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const scroll = useRef(null);
  const plan = planGroup(group, rows, items);
  const update = key => value => { dirty.current = true; setGroup({ ...group, [key]: value }); };
  function changeRows(next) {
    dirty.current = true;
    setRows(next);
  }
  function edit(i, patch) {
    changeRows(rows.map((row,j) => i === j ? { ...row, ...patch } : row));
  }
  function preview(next) {
    setError('');
    setReview(next);
    scroll.current.scrollTop = 0;
  }
  function appendPaste() {
    try {
      const list = pasteVariants(paste, group.attrs.length, rows[0]);
      if (!list.length) return;
      const blank = rows.length === 1 && !rows[0].values.some(Boolean) && !rows[0].sku && !rows[0].files.length;
      changeRows(blank ? list : [...rows, ...list]);
      setPaste('');
      setError('');
    } catch (e) { setError(e.message); }
  }
  async function submit() {
    if (busy.current || blocked || plan.problems.length) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await registerGroup(supabase, owner, plan, [group.files, ...rows.map(r => r.files)], imageCompression);
      dirty.current = false;
    } catch (e) {
      setError(e.message);
      setBlocked(Boolean(e.uncertain));
      if (e.uncertain) dirty.current = false;
      return;
    } finally {
      busy.current = false;
      setSaving(false);
      for (const key of ['items','available-items','fast-sell-suggestions','inventory-groups']) cache.invalidateQueries({ queryKey: [key, owner] });
    }
    close();
    toast({ title: 'Variasi disimpan', description: rows.length + ' item ditambahkan ke inventori.' });
  }
  const total = plan.variants.reduce((n,v) => n + v.item.quantity, 0);
  return <AlertDialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl flex-col gap-3 overflow-hidden rounded-2xl p-4 sm:p-6">
    <AlertDialogHeader>
      <AlertDialogTitle>{review ? 'Semak variasi' : 'Tambah produk bervariasi'}</AlertDialogTitle>
      <AlertDialogDescription>{review ? 'Setiap baris akan disimpan sebagai item berasingan.' :
        'Isi butiran bersama sekali. Tambah hanya kombinasi yang anda miliki.'}</AlertDialogDescription>
    </AlertDialogHeader>
    <div ref={scroll} className="min-h-0 overflow-y-auto overscroll-contain p-1">
      {review ? <div className="grid gap-3 text-sm">
        <strong className="break-words">{group.name} · {group.category} · {total} unit</strong>
        <p>{group.date} · {group.rack || 'Tiada lokasi'}</p>
        <Gallery files={group.files} />
        {plan.variants.map(({ item },i) => <div key={rows[i].id} className="grid min-w-0 gap-1 rounded-xl border p-3">
          <strong className="break-words">{i+1}. {item.name}</strong>
          <p className="break-words">{item.sku || 'SKU automatik'} · {item.quantity} unit · Kos RM {item.cost_price.toFixed(2)} · Jual RM {item.selling_price.toFixed(2)}</p>
          {rows[i].files.length ? <Gallery files={rows[i].files} /> : group.files.length > 0 &&
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Photo file={group.files[0]} />Gambar kumpulan
            </div>}
        </div>)}
      </div> : <div className="grid min-w-0 gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama produk" value={group.name} onChange={update('name')} placeholder="Contoh: Core ID" />
          <label className="grid gap-1 text-xs font-medium">Kategori
            <select className="h-10 rounded-xl border bg-background px-3 text-sm" value={group.category} onChange={e => update('category')(e.target.value)}>
              <option value="">{categories.length ? 'Pilih kategori' : 'Tambah kategori di Tetapan dahulu'}</option>
              {categories.map(c => <option key={c.id}>{c.name}</option>)}
            </select>
          </label>
          <Field label="Lokasi rak" value={group.rack} onChange={update('rack')} />
          <Field type="date" label="Tarikh belian" value={group.date} onChange={update('date')} />
        </div>
        <Field label="Penerangan bersama" value={group.description} onChange={update('description')} />
        <Gallery label="Gambar kumpulan" files={group.files} update={update('files')} />
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/60 p-3">
          {group.attrs.map((attr,i) => <div key={i} className="flex w-44 items-end">
            <Field label={'Atribut ' + (i+1)} value={attr} onChange={v => update('attrs')(group.attrs.map((a,j) => i === j ? v : a))} />
            {group.attrs.length > 1 && <Button variant="ghost" size="icon" aria-label={'Buang atribut ' + (i+1)} onClick={() => {
              if (rows.some(r => r.values[i]) && !window.confirm('Buang atribut dan nilainya daripada semua baris?')) return;
              update('attrs')(group.attrs.filter((_,j) => i !== j));
              changeRows(rows.map(r => ({ ...r, values: group.attrs.map((_,j) => r.values[j] || '').filter((_,j) => i !== j) })));
            }}><X size={16} /></Button>}
          </div>)}
          <Button variant="outline" onClick={() => update('attrs')([...group.attrs,''])}>+ Atribut</Button>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-cyan-700 dark:text-cyan-300">Tampal daripada spreadsheet</summary>
          <p className="my-2 text-xs">Salin lajur {group.attrs.join(' / ')} tanpa tajuk. Kuantiti, kos dan harga mengikut baris pertama. Baris pertama yang kosong akan diganti.</p>
          <textarea aria-label="Senarai atribut" className="w-full rounded-lg border bg-background p-2" value={paste} onChange={e => { dirty.current = true; setPaste(e.target.value); }} />
          <Button variant="outline" onClick={appendPaste}>Masukkan baris</Button>
        </details>
        {rows.map((row,i) => <section key={row.id} className="grid gap-3 rounded-xl border p-3">
          <div className="flex items-center justify-between gap-1">
            <strong className="text-sm">Variasi {i+1}</strong>
            <div>
              <Button size="sm" variant="ghost" onClick={() => changeRows([...rows.slice(0,i+1),newVariant(row),...rows.slice(i+1)])}>Salin baris</Button>
              <Button size="sm" variant="ghost" disabled={rows.length === 1} onClick={() => changeRows(rows.filter(r => r !== row))}>Buang</Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {group.attrs.map((attr,j) => <Field key={j} label={attr || 'Pilihan'} value={row.values[j] || ''} onChange={value => {
              const values = [...row.values]; values[j] = value; edit(i, { values });
            }} />)}
            <Field label="SKU" placeholder="Automatik" value={row.sku} onChange={sku => edit(i,{ sku })} />
            <Field label="Kuantiti" inputMode="numeric" value={row.quantity} onChange={quantity => edit(i,{ quantity })} />
            <Field label="Kos (RM)" inputMode="decimal" value={row.cost} onChange={cost => edit(i,{ cost })} />
            <Field label="Harga jual (RM)" inputMode="decimal" value={row.price} onChange={price => edit(i,{ price })} />
          </div>
          <Gallery label="Gambar variasi" files={row.files} update={files => edit(i,{ files })} />
        </section>)}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => changeRows([...rows,newVariant()])}>+ Baris baharu</Button>
          <Button variant="outline" disabled={rows.length < 2} onClick={() => changeRows(rows.map(r => ({
            ...r, cost: r.cost || rows[0].cost, price: r.price || rows[0].price,
          })))}>Isi harga kosong ikut baris 1</Button>
        </div>
      </div>}
    </div>
    {paste.trim() && <p className="text-xs">Klik “Masukkan baris” atau kosongkan senarai yang ditampal sebelum menyemak.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {plan.problems.length > 0 && <div className="max-h-16 overflow-auto text-xs text-destructive">
      {plan.problems.map(p => <p key={p}>{p}</p>)}
    </div>}
    <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
      <Button variant="ghost" disabled={saving} onClick={close}>Tutup</Button>
      {review && !blocked && <Button variant="outline" disabled={saving} onClick={() => preview(false)}>Sunting</Button>}
      {!blocked && <Button disabled={saving || !!plan.problems.length || !!paste.trim()} onClick={() => review ? submit() : preview(true)}>
        {saving ? 'Menyimpan…' : (review ? 'Simpan ' : 'Semak ') + rows.length + ' variasi'}
      </Button>}
    </div>
  </AlertDialogContent>;
}
