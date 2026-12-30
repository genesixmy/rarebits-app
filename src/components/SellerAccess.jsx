import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/SupabaseAuthContext.jsx';

export default function SellerAccess() {
  const { accessStatus, retryAccess, acceptInvitation, signOut } = useAuth();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const denied = accessStatus === 'denied';

  async function accept(event) {
    event.preventDefault();
    setBusy(true);
    setStatus('');
    try {
      const accepted = await acceptInvitation(code.trim());
      setStatus(accepted ? 'Menyemak akses…' : 'Jemputan tidak dapat diterima. Semak kod, e-mel dan sesi kata laluan anda.');
    } catch {
      setStatus('Sambungan terputus. Semak semula akses sebelum mencuba lagi.');
    } finally {
      setCode('');
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center bg-background p-4">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-7 shadow-sm">
        <p className="font-bold tracking-wide gradient-text">RAREBITS</p>
        <h1 className="text-xl font-bold">{denied ? 'Akses penjual diperlukan' : 'Akses belum dapat disahkan'}</h1>
        {denied ? <>
          <p className="text-sm text-muted-foreground">Untuk mengurus kedai, log masuk dengan kata laluan penjual. Jika anda baru dijemput, gunakan e-mel yang disahkan dan masukkan kod jemputan penjual.</p>
          <form onSubmit={accept} className="space-y-3">
            <label className="block text-sm font-medium" htmlFor="seller-code">Kod jemputan penjual</label>
            <Input id="seller-code" type="password" autoComplete="off" value={code} required maxLength={64}
              onChange={e => setCode(e.target.value)} />
            <Button className="w-full" disabled={busy || !code.trim()} type="submit">Terima jemputan</Button>
          </form>
        </> : <p className="text-sm text-muted-foreground">Sila cuba semula apabila sambungan ke pelayan pulih.</p>}
        {status && <p role="status" className="text-sm">{status}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={retryAccess}>Semak semula</Button>
          <Button variant="ghost" disabled={busy} onClick={signOut}>Log keluar</Button>
        </div>
      </section>
    </main>
  );
}
