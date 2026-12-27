import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function InvoicePrintOptions({ generate, fileName, onThermal, onPaperang }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState('');
  const alive = useRef(false);
  const frame = useRef(null);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);

  async function prepare(download) {
    setBusy(true);
    setError('');
    try {
      const blob = await generate();
      if (!alive.current) return;
      const url = URL.createObjectURL(blob);
      setPdf(url);
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch {
      if (alive.current) setError('PDF gagal dijana. Semak tetapan invois dan cuba lagi.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const print = () => {
    try {
      frame.current.contentWindow.print();
    } catch {
      setError('Buka PDF dalam tab baharu untuk mencetak.');
    }
  };

  return (
    <AlertDialogContent className={'max-h-[92dvh] overflow-y-auto w-[calc(100%-2rem)] rounded-xl p-5 ' + (pdf ? 'max-w-3xl' : '')}>
      <AlertDialogHeader>
        <AlertDialogTitle>{pdf ? 'Invois A4' : 'Pilih Cara Cetak'}</AlertDialogTitle>
        <AlertDialogDescription>
          {pdf ? 'Jika pratonton tidak dipaparkan, buka PDF dalam tab baharu atau muat turun fail.' :
            'Gunakan PDF A4 untuk pelanggan atau pilih format resit.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {busy && <p role="status" className="text-sm">Menyediakan PDF A4…</p>}
      {pdf ? (
        <>
          <iframe ref={frame} src={pdf} title="Pratonton invois A4" className="h-[52dvh] w-full rounded-lg border" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Button type="button" onClick={print}>Cetak</Button>
            <Button asChild variant="outline"><a href={pdf} download={fileName}>Muat turun PDF</a></Button>
            <Button asChild variant="outline"><a href={pdf} target="_blank" rel="noopener noreferrer">Buka PDF</a></Button>
            <AlertDialogCancel className="mt-0">Tutup</AlertDialogCancel>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" disabled={busy} onClick={() => prepare(false)}>Cetak A4</Button>
          <Button type="button" disabled={busy} onClick={() => prepare(true)}>Muat turun PDF</Button>
          <AlertDialogAction disabled={busy} onClick={onThermal}>Cetak Thermal</AlertDialogAction>
          <Button type="button" disabled={busy} onClick={onPaperang}>Export Paperang</Button>
          <AlertDialogCancel className="col-span-2 mt-0">Batal</AlertDialogCancel>
        </div>
      )}
    </AlertDialogContent>
  );
}
