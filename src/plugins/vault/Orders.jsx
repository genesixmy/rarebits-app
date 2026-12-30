import Fulfillment, { Stage } from './Fulfillment.jsx';
import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';

const states = {
  review: 'Perlu semakan bayaran', held: 'Belum dibayar', expired: 'Luput', cancelled: 'Dibatalkan', paid: 'Dibayar',
  refunded: 'Dipulangkan', partially_refunded: 'Dipulangkan sebahagian',
};
const money = sen => 'RM ' + (sen / 100).toFixed(2);
const when = new Intl.DateTimeFormat('ms-MY', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur',
});

function Details({ order }) {
  const person = order.recipient;
  return <div className="grid gap-5 border-t pt-4 md:grid-cols-2">
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <h4 className="mb-2 font-semibold">Penerima</h4>
      <p>{person.name}</p>
      <p>{person.phone}</p>
      {person.email && <p>{person.email}</p>}
      {order.method === 'delivery' && <address className="mt-2 not-italic">
        {person.address}<br />{person.postcode} {person.city}, {person.state}
      </address>}
    </div>
    <div className="min-w-0 space-y-2">
      <h4 className="font-semibold">Butiran pesanan</h4>
      {order.lines.map(line => <div key={line.variant_id} className="flex justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p>{line.name}</p>
          <p className="text-muted-foreground">{Object.entries(line.attributes ?? {}).map(([k,v]) => k + ' · ' + v).join(' / ')}</p>
          <p>{line.qty} × {money(line.price_sen)}</p>
        </div>
        <span className="whitespace-nowrap">{money(line.qty * line.price_sen)}</span>
      </div>)}
      <p className="flex justify-between gap-2"><span>Caj penghantaran</span>{money(order.shipping_sen)}</p>
      <p className="flex justify-between gap-2 border-t pt-2 font-semibold"><span>Jumlah</span>{money(order.total_sen)}</p>
    </div>
  </div>;
}

// Keep contact details only for the open order. Do not use the shared query cache.
export default function Orders() {
  const [queue, setQueue] = useState('all');
  const [saving, setSaving] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    let current = true;
    async function fetchOrders() {
      try {
        const { data, error } = await supabase.rpc('vault_seller_orders_v2', {
          p_queue: selected ? 'all' : queue,
          p_order: selected, p_offset: selected ? 0 : offset,
        });
        if (!current) return;
        if (error || !data || (selected && (data.order_id !== selected || !data.recipient))) throw Error();
        setResult(selected ? { orders: [data] } : data);
      } catch {
        if (current) setResult({ failed: true });
      }
    }
    fetchOrders();
    return () => { current = false; };
  }, [offset, selected, refresh, queue]);

  function show(id, page = offset) {
    setResult(null);
    setSelected(id);
    setOffset(page);
    reload(value => value + 1);
  }

  return <section className="space-y-3 text-sm" aria-label="Senarai Pesanan">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-semibold">Senarai Pesanan</h3>
      <div className="flex flex-wrap gap-2">
        {!selected && <select aria-label="Tapis pesanan" className="h-10 rounded-lg border bg-background px-3"
          value={queue} onChange={e => { setQueue(e.target.value); show(null, 0); }}>
          <option value="all">Semua pesanan</option>
          <option value="pending">Perlu dipos</option>
          <option value="shipped">Telah dipos</option>
          <option value="pickup">Ambil sendiri</option>
          <option value="complete">Selesai</option>
          <option value="review">Perlu semakan</option>
        </select>}
        <Button disabled={saving} variant="outline" onClick={() => show(null)}>{selected ? 'Kembali ke senarai' : 'Muat semula'}</Button>
      </div>
    </div>
    {!result && <p role="status">Memuatkan pesanan…</p>}
    {result?.failed && <p role="alert">Pesanan tidak dapat dibuka. Muat semula senarai.</p>}
    {result?.orders?.length === 0 && <p>Tiada pesanan untuk dipaparkan.</p>}
    {result?.orders?.map(order => <article key={order.order_id} className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-semibold">#{order.order_id.slice(0,8).toUpperCase()} · {states[order.state] ?? 'Semak status'}</h4>
          <p className="text-muted-foreground">{when.format(new Date(order.created_at))} · {order.method === 'pickup' ? 'Ambil sendiri' : 'Penghantaran'}</p>
        </div>
        <Stage value={order.fulfillment} />
        <div><strong>{money(order.total_sen)}</strong>
          {order.refunded_sen > 0 && <p className="text-xs">Bayaran balik · {money(order.refunded_sen)}</p>}
        </div>
        {!order.has_details ? <span>Pesanan lama tanpa butiran penerima</span> :
          !selected && <Button variant="outline" onClick={() => show(order.order_id)}>Lihat butiran</Button>}
      </div>
      {selected && <>
        <Details order={order} />
        <Fulfillment key={order.order_id + order.fulfillment} order={order} saving={saving} setSaving={setSaving}
          saved={data => setResult({ orders: [data] })} refresh={() => show(selected)} />
      </>}
    </article>)}
    {!selected && (offset > 0 || result?.more) && <div className="flex justify-between">
      <Button variant="outline" disabled={!offset} onClick={() => show(null, offset - 20)}>Sebelumnya</Button>
      <Button variant="outline" disabled={!result?.more} onClick={() => show(null, offset + 20)}>Seterusnya</Button>
    </div>}
  </section>;
}
