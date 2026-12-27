import { format } from 'date-fns';
import { ms } from 'date-fns/locale';
import { formatCurrency } from '@/lib/utils';
import { getInvoiceFinancialSummary, getSellerCollectedShippingCharged } from './invoiceDetailUtils';

// Use native canvas drawing on every device. SVG foreignObject can taint a
// canvas or fail to decode HTML images before a print file is generated.
function loadImage(src) {
  return new Promise(resolve => {
    const image = new Image();
    const finish = result => {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      resolve(result);
    };
    const timeout = setTimeout(() => finish(null), 4500);
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

export async function renderPaperang(invoice, printSettings, qrDataUrl, warn) {
  const exportWidth = 384;
  const [logo, qrImage] = await Promise.all([
    printSettings.showLogoPaperang ? loadImage(printSettings.logoUrl) : null,
    qrDataUrl ? loadImage(qrDataUrl) : null,
  ]);
  if (printSettings.showLogoPaperang && !logo) warn('Logo gagal dimuatkan. Resit dijana tanpa logo.');
  if (printSettings.showQrPaperang && !qrImage) warn('Kod QR gagal dijana. Resit dijana tanpa kod QR.');

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) {
    throw new Error('Gagal ukur layout export');
  }

  const paddingX = 16;
  const contentWidth = exportWidth - (paddingX * 2);
  const ops = [];
  let y = 18;
  const defaultSize = 25;
  const defaultLineHeight = 36;

  const wrapText = (text, font) => {
    if (!text) return [];
    const paragraphs = String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (paragraphs.length === 0) return [];
    measureCtx.font = font;
    const lines = [];
    paragraphs.forEach((paragraph) => {
      const words = paragraph.split(/\s+/);
      let current = '';
      words.forEach((word) => {
        const candidate = current ? `${current} ${word}` : word;
        if (measureCtx.measureText(candidate).width <= contentWidth || !current) {
          current = candidate;
        } else {
          lines.push(current);
          current = word;
        }
      });
      if (current) lines.push(current);
    });
    return lines;
  };

  const addTextBlock = (text, options = {}) => {
    if (!text) return;
    const size = options.size ?? defaultSize;
    const weight = options.weight ?? 700;
    const lineHeight = options.lineHeight ?? defaultLineHeight;
    const align = options.align ?? 'left';
    const color = options.color ?? '#000000';
    const font = `${weight} ${size}px Arial`;
    const lines = wrapText(text, font);
    lines.forEach((line) => {
      ops.push({ type: 'text', text: line, x: align === 'center' ? exportWidth / 2 : paddingX, y, align, size, weight, color });
      y += lineHeight;
    });
  };

  const addDivider = () => {
    y += 10;
    ops.push({ type: 'divider', y });
    y += 20;
  };

  const addRow = (left, right, options = {}) => {
    const size = options.size ?? defaultSize;
    const weight = options.weight ?? 700;
    const color = options.color ?? '#000000';
    ops.push({ type: 'row', left: String(left || ''), right: String(right || ''), y, size, weight, color });
    y += options.lineHeight ?? defaultLineHeight;
  };

  const invoiceDate = invoice.invoice_date
    ? format(new Date(invoice.invoice_date), 'dd MMM yyyy', { locale: ms })
    : '';
  const createdAt = invoice.created_at
    ? format(new Date(invoice.created_at), 'dd MMM yyyy, HH:mm', { locale: ms })
    : '';
  const clientName = invoice.client?.name || 'Pelanggan';
  const addressLines = printSettings.addressLinesThermal;
  const contactLines = [
    (printSettings.thermalShowPhone && printSettings.phone) ? `Tel: ${printSettings.phone}` : '',
    (printSettings.thermalShowWebsite && printSettings.website) ? printSettings.website : '',
    (printSettings.thermalShowEmail && printSettings.email) ? printSettings.email : '',
  ].filter(Boolean);

  if (logo) {
    const factor = Math.min(180 / logo.naturalWidth, 104 / logo.naturalHeight);
    const width = Math.round(logo.naturalWidth * factor);
    const height = Math.round(logo.naturalHeight * factor);
    ops.push({ type: 'logo', x: (exportWidth - width) / 2, y, width, height });
    y += height + 10;
  }

  addTextBlock(printSettings.companyName, { align: 'center', size: 32, weight: 700, lineHeight: 39 });
  addressLines.forEach((line) => addTextBlock(line, { align: 'center', size: 25, weight: 700, lineHeight: 31 }));
  contactLines.forEach((line) => addTextBlock(line, { align: 'center', size: 25, weight: 700, lineHeight: 31 }));

  addDivider();
  addTextBlock('INVOIS', { align: 'center', size: 28, weight: 700, lineHeight: 36 });
  addTextBlock(invoice.invoice_number || '', { align: 'center', size: 25, weight: 700, lineHeight: 33 });
  addDivider();

  addRow('Pelanggan', clientName);
  addRow('Tarikh', invoiceDate);
  if (createdAt) {
    addRow('Masa', createdAt.split(', ')[1] || '');
  }

  addDivider();
  (invoice.invoice_items || []).forEach((item) => {
    const name = item.is_manual ? item.item_name : item.item?.name;
    const qty = item.quantity || 1;
    const unitPrice = item.unit_price || 0;
    const lineTotal = item.line_total || 0;

    addTextBlock(name || 'Item', { align: 'left', size: 25, weight: 700, lineHeight: 32 });
    addRow(`${qty} x ${formatCurrency(unitPrice)}`, formatCurrency(lineTotal), { lineHeight: 32 });
    y += 6;
  });

  addDivider();
  const shippingCharged = getSellerCollectedShippingCharged(invoice);
  const financialSummary = getInvoiceFinancialSummary(invoice);
  if (shippingCharged > 0) {
    addRow('Caj Pos', formatCurrency(shippingCharged));
  }
  if (financialSummary.adjustmentTotal > 0) {
    addRow('Refund (Goodwill)', `- ${formatCurrency(financialSummary.adjustmentTotal)}`);
  }
  if (financialSummary.returnedTotal > 0) {
    addRow('Return/Cancel', `- ${formatCurrency(financialSummary.returnedTotal)}`);
  }
  addRow('Jumlah', formatCurrency(financialSummary.finalTotal || 0), { size: 27, weight: 700, lineHeight: 36 });

  if (qrImage) {
    addDivider();
    const qrSize = 190;
    ops.push({ type: 'qr', x: (exportWidth - qrSize) / 2, y, size: qrSize });
    y += qrSize + 10;
    addTextBlock(printSettings.qrLabel, { align: 'center', size: 25, weight: 700, lineHeight: 33 });
  }

  if (invoice.notes) {
    addDivider();
    addTextBlock(`Nota: ${invoice.notes}`, { align: 'center', size: 25, weight: 700, lineHeight: 33 });
  }

  if (printSettings.footerNotes) {
    addDivider();
    addTextBlock(printSettings.footerNotes, { align: 'center', size: 19, weight: 700, lineHeight: 27 });
  }

  if (printSettings.showGeneratedByPaperang) {
    addDivider();
    addTextBlock('Generated by RareBits', { align: 'center', size: 19, weight: 700, lineHeight: 27 });
  }

  const finalHeight = Math.max(Math.ceil(y + 72), 260);
  const canvas = document.createElement('canvas');
  canvas.width = exportWidth;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context tidak tersedia');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, exportWidth, finalHeight);

  for (const op of ops) {
    if (op.type === 'divider') {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.setLineDash([7, 4]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(paddingX, op.y);
      ctx.lineTo(exportWidth - paddingX, op.y);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (op.type === 'text') {
      ctx.save();
      ctx.fillStyle = op.color || '#000000';
      ctx.textAlign = op.align || 'left';
      ctx.textBaseline = 'top';
      ctx.font = `${op.weight || 700} ${op.size || defaultSize}px Arial`;
      ctx.fillText(op.text, op.x, op.y, contentWidth);
      ctx.restore();
      continue;
    }

    if (op.type === 'row') {
      ctx.save();
      ctx.fillStyle = op.color || '#000000';
      ctx.font = `${op.weight || 700} ${op.size || defaultSize}px Arial`;
      ctx.textBaseline = 'top';
      const leftWidth = Math.min(ctx.measureText(op.left).width, contentWidth * 0.63);
      ctx.textAlign = 'left';
      ctx.fillText(op.left, paddingX, op.y, leftWidth);
      ctx.textAlign = 'right';
      ctx.fillText(op.right, exportWidth - paddingX, op.y, contentWidth - leftWidth - 8);
      ctx.restore();
      continue;
    }

    if (op.type === 'logo') {
      ctx.drawImage(logo, op.x, op.y, op.width, op.height);
    }

    if (op.type === 'qr' && qrImage) {
      ctx.drawImage(qrImage, op.x, op.y, op.size, op.size);
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.size) resolve(blob);
      else reject(new Error('PNG tidak dapat dijana.'));
    }, 'image/png');
  });
}
