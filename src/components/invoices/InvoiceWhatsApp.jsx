import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { getPrimaryClientPhone, normalizeWhatsAppPhone } from '@/lib/invoices/invoiceDetailUtils';

export default function InvoiceWhatsApp({ invoice, prepare, disabled }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [share, setShare] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const start = async () => {
    const current = ++request.current;
    if (!open) setPhone(getPrimaryClientPhone(invoice));
    setOpen(true);
    setShare(null);
    setNotice('');
    setError('');
    try {
      const result = await prepare(() => current === request.current);
      if (current === request.current) setShare(result);
    } catch {
      if (current === request.current) setError('PDF A4 gagal dijana. Semak sesi, tetapan invois dan sambungan internet anda.');
    }
  };

  const normalized = normalizeWhatsAppPhone(phone);
  const invalid = Boolean(phone.trim() && !normalized);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share.message);
      setNotice('Mesej disalin.');
    } catch {
      setNotice('Pilih dan salin teks mesej di atas.');
    }
  };

  return (
    <>
      <Button type="button" variant="outline" disabled={disabled} onClick={start} className="gap-2 flex-1 sm:flex-initial h-10">
        <Send className="h-5 w-5" /> Send WhatsApp
      </Button>
      <AlertDialog open={open} onOpenChange={next => {
        if (!next) {
          request.current++;
          setShare(null);
          setOpen(false);
        }
      }}>
        <AlertDialogContent className="w-[calc(100%-2rem)] max-h-[90dvh] overflow-y-auto rounded-xl p-5">
          <AlertDialogHeader>
            <AlertDialogTitle>Hantar invois melalui WhatsApp</AlertDialogTitle>
            <AlertDialogDescription>
              Semak penerima dan mesej. Anda sendiri akan menekan Hantar dalam WhatsApp.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="invoice-wa-phone">Nombor WhatsApp (pilihan)</label>
            <Input id="invoice-wa-phone" type="tel" inputMode="tel" placeholder="Contoh 012 345 6789"
              value={phone} onChange={e => setPhone(e.target.value)} aria-invalid={invalid} aria-describedby="invoice-wa-help" />
            <p id="invoice-wa-help" className={invalid ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
              {invalid ? 'Semak nombor atau kosongkan untuk memilih penerima.' : normalized
                ? 'Penerima +' + normalized : 'Kosongkan untuk memilih penerima dalam WhatsApp.'}
            </p>
          </div>
          {error ? (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-destructive">{error}</p>
              <Button type="button" variant="outline" onClick={start}>Cuba lagi</Button>
            </div>
          ) : !share ? (
            <p role="status" className="text-sm">Menyediakan PDF A4…</p>
          ) : (
            <>
              <textarea aria-label="Mesej WhatsApp" className="min-w-0 w-full rounded-lg border p-3 text-sm" readOnly rows={6} value={share.message} />
              {share.download ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-amber-800">Pautan gagal dijana. Muat turun PDF dan lampirkan sendiri dalam WhatsApp.</p>
                  <Button type="button" variant="outline" onClick={share.download}>Muat turun PDF</Button>
                </div>
              ) : <p className="text-sm text-muted-foreground">Sesiapa yang menerima pautan boleh membuka PDF A4 selama 7 hari.</p>}
              {notice && <p role="status" className="text-sm">{notice}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={copy}>Salin mesej</Button>
                {!invalid && (
                  <Button asChild className="flex-1 gap-2 bg-emerald-700 text-white hover:bg-emerald-800">
                    <a href={`https://wa.me/${normalized}?text=${encodeURIComponent(share.message)}`} target="_blank" rel="noopener noreferrer">
                      <Send className="h-4 w-4" /> Buka WhatsApp
                    </a>
                  </Button>
                )}
              </div>
            </>
          )}
          <AlertDialogCancel className="mt-0">Tutup</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
