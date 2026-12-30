import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';

const stages = {
  pending: 'Perlu dipos', shipped: 'Telah dipos', delivered: 'Telah diterima',
  prepare: 'Perlu disediakan', ready: 'Sedia diambil', collected: 'Telah diambil',
  returned: 'Dikembalikan', cancelled: 'Penghantaran dibatalkan', stopped: 'Pesanan dihentikan',
  review: 'Perlu semakan',
};
const steps = {
  pending: ['ship', 'Tanda telah dipos', 'Barang sudah diserahkan kepada kurier?'],
  shipped: ['deliver', 'Tanda telah diterima', 'Pembeli sudah menerima bungkusan ini?'],
  prepare: ['ready', 'Tanda sedia diambil', 'Pesanan ini sudah siap untuk diambil?'],
  ready: ['collect', 'Tanda telah diambil', 'Barang sudah diserahkan kepada pembeli?'],
};
const dates = [
  ['shipped_at', 'Dipos'], ['delivered_at', 'Diterima'],
  ['ready_at', 'Sedia diambil'], ['collected_at', 'Diambil'],
];
const field = 'mt-1 h-10 w-full rounded-lg border bg-background px-3 text-sm';
const when = new Intl.DateTimeFormat('ms-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' });

export function Stage({ value }) {
  if (!stages[value]) return null;
  const tone = value === 'review' ? 'bg-amber-100 text-amber-950' : 'bg-primary/10 text-foreground';
  return <span className={'rounded-full px-3 py-1 text-xs font-medium ' + tone}>{stages[value]}</span>;
}

export default function Fulfillment({ order, saving, setSaving, saved, refresh }) {
  const queries = useQueryClient();
  const [courier, setCourier] = useState(order.courier || '');
  const [tracking, setTracking] = useState(order.tracking_no || '');
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [action, label, prompt] = order.state === 'paid' ? steps[order.fulfillment] ?? [] : [];
  const shipping = action === 'ship';
  const valid = !shipping || (courier.trim() && /^[a-z0-9 -]{1,64}$/i.test(tracking) && /[a-z0-9]/i.test(tracking));
  if (!order.fulfillment && !order.invoice_id) return null;

  async function commit() {
    if (saving || failed || !action || !confirm || !valid) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('vault_fulfill_order_v1', {
        p_order: order.order_id, p_action: action,
        ...(shipping ? { p_courier: courier.trim(), p_tracking: tracking.trim() } : {}),
      });
      if (error || data?.order_id !== order.order_id || !data.recipient) throw Error();
      saved(data);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
      // The write may have committed even if its response was lost.
      if (order.method === 'delivery') {
        for (const name of ['invoice','invoice-shipment','invoices','dashboard-pending-shipping','dashboard-sales','sales']) {
          void queries.invalidateQueries({ queryKey: [name] });
        }
      }
    }
  }

  return <section className="space-y-3 rounded-xl bg-muted/50 p-4 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap justify-between gap-2">
      <h4 className="font-semibold">{order.method === 'pickup' ? 'Ambil sendiri' : 'Penghantaran'}</h4>
      {order.invoice_id && <a className="font-medium underline underline-offset-4" href={'/invoices/' + order.invoice_id}>
        Invois {order.invoice_number}
      </a>}
    </div>
    {order.fulfillment === 'review' && <p role="status">Semak bayaran dan invois sebelum menyerahkan barang.</p>}
    {!shipping && order.tracking_no && <p>{order.courier} · No. penjejakan <strong>{order.tracking_no}</strong></p>}
    {dates.map(([key,title]) => order[key] && <p key={key}>{title} · {when.format(new Date(order[key]))}</p>)}
    {failed ? <div className="space-y-2">
      <p role="alert">Perubahan belum dapat disahkan. Semak status terkini sebelum mencuba lagi.</p>
      <Button variant="outline" onClick={refresh}>Muat semula pesanan</Button>
    </div> : action && <>
      {shipping && <div className="grid gap-3 sm:grid-cols-2">
        <label>Kurier
          <input className={field} value={courier} maxLength={50} disabled={confirm}
            readOnly={!!order.courier?.trim()} onChange={e => setCourier(e.target.value)} placeholder="Contoh Pos Laju" />
        </label>
        <label>No. penjejakan
          <input className={field} value={tracking} maxLength={64} disabled={confirm}
            readOnly={!!order.tracking_no?.trim()} onChange={e => setTracking(e.target.value)} placeholder="Contoh MY123456789" />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">Gunakan huruf, angka, ruang atau tanda sempang untuk nombor penjejakan. Butiran sedia ada boleh disunting dalam invois.</p>
      </div>}
      {confirm && <p role="status" className="font-medium">{prompt}</p>}
      <div className="flex flex-wrap gap-2">
        {confirm ? <>
          <Button disabled={saving} onClick={commit}>{saving ? 'Menyimpan…' : 'Ya, sahkan'}</Button>
          <Button disabled={saving} variant="outline" onClick={() => setConfirm(false)}>Batal</Button>
        </> : <Button disabled={!valid} onClick={() => setConfirm(true)}>{label}</Button>}
      </div>
    </>}
  </section>;
}
