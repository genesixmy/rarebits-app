import React, { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function PaperangPreview({ generate, fileName }) {
  // Keep the invoice snapshot from this click even if a background query finishes.
  const [prepare] = useState(() => generate);
  const [attempt, setAttempt] = useState(0);
  const [receipt, setReceipt] = useState(null);
  const [notice, setNotice] = useState('');
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let active = true;
    let url;
    const warnings = [];
    async function render() {
      try {
        const blob = await prepare(message => warnings.push(message));
        if (!active) return;
        if (!blob?.size) throw new Error('Empty receipt');
        url = URL.createObjectURL(blob);
        let file = null;
        if (typeof navigator.share === 'function' && typeof File !== 'undefined') {
          try {
            const candidate = new File([blob], fileName, { type: 'image/png' });
            if (!navigator.canShare || navigator.canShare({ files: [candidate] })) file = candidate;
          } catch {
            // Some browsers expose the share API but do not support files.
          }
        }
        setReceipt({ url, file, warnings });
        if (!/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) {
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          document.body.appendChild(link);
          try {
            link.click();
          } catch {
            setNotice('Muat turun automatik disekat. Tekan Muat turun PNG.');
          } finally {
            link.remove();
          }
        }
      } catch (error) {
        if (!active) return;
        console.error('[Paperang] PNG generation failed', error);
        setReceipt({ failed: true });
      }
    }
    render();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [prepare, fileName, attempt]);

  async function share() {
    setSharing(true);
    setNotice('');
    try {
      // Share on a fresh user gesture, after the PNG is ready.
      await navigator.share({ files: [receipt.file], title: fileName });
    } catch (error) {
      setNotice(error?.name === 'AbortError'
        ? 'Perkongsian dibatalkan. Resit masih tersedia.'
        : 'Perkongsian gagal. Muat turun PNG dan buka dalam aplikasi Paperang.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <AlertDialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl p-4">
      <AlertDialogHeader>
        <AlertDialogTitle>Resit Paperang</AlertDialogTitle>
        <AlertDialogDescription>
          {receipt?.url ? 'Muat turun atau kongsi imej PNG untuk dicetak dengan aplikasi Paperang.'
            : receipt?.failed ? 'Gagal menjana imej resit.' : 'Menjana imej resit…'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {receipt?.url && (
        <>
          <div className="max-h-[48dvh] overflow-auto rounded-md border bg-white">
            <img className="mx-auto max-w-full" src={receipt.url} alt="Pratonton resit Paperang" />
          </div>
          {receipt.warnings.map(message => <p className="text-sm" key={message}>{message}</p>)}
          {notice && <p role="status" className="text-sm">{notice}</p>}
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <AlertDialogCancel className="mt-0">Tutup</AlertDialogCancel>
        {receipt?.failed && (
          <Button onClick={() => { setReceipt(null); setAttempt(n => n + 1); }}>Cuba lagi</Button>
        )}
        {receipt?.file && (
          <Button variant="outline" onClick={share} disabled={sharing}>
            <Share2 className="mr-2 h-4 w-4" /> Kongsi
          </Button>
        )}
        {receipt?.url && (
          <Button asChild>
            <a href={receipt.url} download={fileName}><Download className="mr-2 h-4 w-4" /> Muat turun PNG</a>
          </Button>
        )}
      </div>
    </AlertDialogContent>
  );
}
