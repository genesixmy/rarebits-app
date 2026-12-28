import React, { useState } from 'react';
import { Barcode, Check, Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { inventoryBadge, inventoryLabels } from '@/lib/inventoryStatus';

const LIMIT = 100;

export default function InventorySkuDialog({ items }) {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing = open ? items.filter(item => !item.sku?.trim()) : [];
  const visible = missing.filter(item =>
    [item.name, item.category, item.rack_location].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const missingIds = new Set(missing.map(item => item.id));
  const ids = selected.filter(id => missingIds.has(id));
  const allVisible = visible.length > 0 && visible.every(item => ids.includes(item.id));

  function reset() {
    setSearch('');
    setPreview(null);
    setSelected([]);
    setError('');
  }

  async function submit() {
    if (busy || (!preview && !ids.length)) return;
    setBusy(true);
    setError('');
    try {
      const requested = preview ? preview.map(row => row.id) : ids;
      const { data, error: rpcError } = await supabase.rpc('inventory_sku_batch', {
        p_ids: requested, p_confirm: preview,
      });
      if (rpcError) throw rpcError;
      if (!Array.isArray(data) || data.length !== requested.length) throw new Error('Semak semula senarai inventori.');
      if (!preview) {
        setPreview(data);
        return;
      }
      setOpen(false);
      reset();
      toast({ title: 'SKU disimpan', description: data.length + ' item telah dikemas kini.' });
      await cache.invalidateQueries({ queryKey: ['items'] });
    } catch (err) {
      setPreview(null);
      setError(err.code === '23505' ? 'SKU telah digunakan. Sila pratonton semula.'
        : err.message || 'Gagal menjana SKU. Cuba lagi.');
      await cache.invalidateQueries({ queryKey: ['items'] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={next => {
      if (busy) return;
      reset();
      setOpen(next);
    }}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" className="gap-2">
          <Barcode className="size-4" />Jana SKU
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl flex-col rounded-2xl p-5">
        <AlertDialogHeader>
          <AlertDialogTitle>{preview ? 'Pratonton SKU' : 'Jana SKU secara pukal'}</AlertDialogTitle>
          <AlertDialogDescription>
            {preview ? 'Semak padanan di bawah. Kod hanya disimpan selepas anda mengesahkan.'
              : 'Pilih sehingga 100 item tanpa SKU daripada inventori. Stok dan harga kekal sama.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!preview && missing.length > 0 && (
          <>
            <Input aria-label="Cari item tanpa SKU" placeholder="Cari nama, kategori atau lokasi"
              disabled={busy} value={search} onChange={e => setSearch(e.target.value)} />
            <div className="flex items-center justify-between gap-2 text-sm">
              <span aria-live="polite">{ids.length} dipilih · {missing.length} tanpa SKU</span>
              <button type="button" className="font-medium text-primary hover:underline disabled:opacity-50"
                disabled={busy || !visible.length || (!allVisible && ids.length >= LIMIT)}
                onClick={() => setSelected(allVisible
                  ? ids.filter(id => !visible.some(row => row.id === id))
                  : [...new Set([...ids, ...visible.map(row => row.id)])].slice(0, LIMIT))}>
                {allVisible ? 'Batal pilihan' : visible.length > LIMIT ? 'Pilih 100' : 'Pilih semua'}
              </button>
            </div>
          </>
        )}
        <div key={preview ? 'review' : 'pick'} className="min-h-0 divide-y overflow-y-auto rounded-xl border">
          {preview ? preview.map(row => (
            <div key={row.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div className="min-w-0 break-words">
                <div className="font-medium">{row.name}</div>
                <span className="text-xs text-muted-foreground">{[row.rack_location, row.category, row.quantity + ' unit', row.status].filter(Boolean).join(' · ')}</span>
              </div>
              <code className="shrink-0 rounded-md bg-primary/10 px-2 py-1 font-semibold text-primary">{row.sku}</code>
            </div>
          )) : visible.map(row => (
            <label key={row.id} className="flex cursor-pointer items-center gap-3 p-3 text-sm hover:bg-muted/50">
              <input type="checkbox" className="size-4 shrink-0 accent-cyan-600" checked={ids.includes(row.id)}
                disabled={busy || (ids.length >= LIMIT && !ids.includes(row.id))}
                onChange={e => setSelected(e.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id))} />
              <span className="min-w-0 break-words">
                <span className="block font-medium">{row.name}</span>
                <span className="text-xs text-muted-foreground">
                  {[row.rack_location, row.category, row.quantity + ' unit', inventoryLabels[inventoryBadge(row)]].filter(Boolean).join(' · ')}
                </span>
              </span>
            </label>
          ))}
          {!preview && !visible.length && <p className="p-6 text-center text-sm text-muted-foreground">
            {missing.length ? 'Tiada item sepadan.' : 'Semua item sudah mempunyai SKU.'}
          </p>}
        </div>
        <AlertDialogFooter className="gap-2">
          {preview ? <Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>Ubah pilihan</Button>
            : <AlertDialogCancel disabled={busy}>Tutup</AlertDialogCancel>}
          {(preview || missing.length > 0) && <Button type="button" className="gap-2" disabled={busy || (!preview && !ids.length)} onClick={submit}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : preview && <Check className="size-4" />}
            {preview ? 'Sahkan ' + preview.length + ' SKU' : 'Pratonton SKU'}
          </Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
