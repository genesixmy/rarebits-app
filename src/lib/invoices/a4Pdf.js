import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import { format, parseISO } from 'date-fns';
import { ms } from 'date-fns/locale';

// All layout measurements use PDF points from the top left of an A4 sheet.
const [W, H] = PageSizes.A4;
const left = 40;
const right = W - left;
const width = right - left;
const bottom = H - 58;
const color = hex => rgb(...hex.match(/../g).map(pair => parseInt(pair, 16) / 255));
const ink = color('0F172A');
const muted = color('52647A');
const teal = color('0F8696');
const darkTeal = color('096674');
const rule = color('D8E3E9');
const pale = color('EDF8F9');
const white = color('FFFFFF');
const statusStyles = {
  draft: ['DRAF', muted, color('EDF2F7')],
  finalized: ['BELUM DIBAYAR', color('92400E'), color('FFF3D9')],
  paid: ['DIBAYAR', color('09684D'), color('DCF7EC')],
  partially_returned: ['PULANGAN SEBAHAGIAN', color('92400E'), color('FFF3D9')],
  returned: ['DIPULANGKAN', color('9F1239'), color('FFE4EB')],
  cancelled: ['DIBATALKAN', color('9F1239'), color('FFE4EB')],
};
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const dateLabel = value => value ? format(parseISO(value), 'dd MMM yyyy', { locale: ms }) : '—';
const number = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = value => (value < 0 ? '-' : '') + 'RM ' + number.format(Math.abs(value));

export function customerTotals(invoice, summary, shipping) {
  const tax = Number(invoice.tax_amount) || 0;
  const subtotal = Number(invoice.subtotal ?? (summary.originalTotal - shipping - tax));
  const rows = [['Subjumlah', subtotal]];
  const discount = Number(invoice.discount_amount) || 0;
  if (discount > 0) rows.push(['Diskaun', -discount]);
  if (shipping > 0) rows.push(['Penghantaran', shipping]);
  if (tax > 0) rows.push(['Cukai', tax]);
  if (summary.adjustmentTotal > 0) rows.push(['Pelarasan harga', -summary.adjustmentTotal]);
  if (summary.returnedTotal > 0) rows.push(['Pulangan', -summary.returnedTotal]);
  return rows;
}

async function embedLogo(doc, settings) {
  if (!settings.showLogoA4 || !settings.logoUrl) return null;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.src = settings.logoUrl;
    let timer;
    try {
      await Promise.race([image.decode(), new Promise((_, reject) => { timer = setTimeout(reject, 6000); })]);
    } finally {
      clearTimeout(timer);
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1000 / image.naturalWidth, 480 / image.naturalHeight);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return await doc.embedPng(canvas.toDataURL('image/png'));
  } catch {
    // A missing or cross-origin logo must never hide the seller's identity.
    return null;
  }
}

// Use selectable text for supported glyphs. Preserve other scripts using the device's fonts.
async function typography(doc) {
  const fonts = await Promise.all([StandardFonts.Helvetica, StandardFonts.HelveticaBold].map(name => doc.embedFont(name)));
  const supported = new Set(fonts[0].getCharacterSet());
  const isNative = value => Array.from(value).every(c => supported.has(c.codePointAt(0)));
  let canvas;
  function context(size, bold) {
    canvas ??= document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = (bold ? 'bold ' : '') + (size * 4) + 'px Arial, sans-serif';
    return ctx;
  }
  function measure(value, size, bold = false) {
    return isNative(value) ? fonts[+bold].widthOfTextAtSize(value, size)
      : context(size, bold).measureText(value).width / 4;
  }
  const images = [];
  function write(page, value, x, y, size, fill, bold, align, maxWidth) {
    const text = clean(value);
    if (!text) return;
    size = Math.min(size, size * maxWidth / measure(text, size, bold));
    const w = measure(text, size, bold);
    const start = x - (align === 'right' ? w : align === 'center' ? w / 2 : 0);
    if (isNative(text)) {
      page.drawText(text, { x: start, y: H - y, size, color: fill, font: fonts[+bold] });
    } else {
      canvas.width = Math.ceil(w * 4) + 12;
      canvas.height = Math.ceil(size * 7);
      const ctx = context(size, bold);
      ctx.fillStyle = 'rgb(' + [fill.red, fill.green, fill.blue].map(c => Math.round(c * 255)).join(',') + ')';
      ctx.fillText(text, 6, size * 5);
      const png = canvas.toDataURL('image/png');
      const position = { x: start - 1.5, y: H - y - canvas.height / 4 + size * 1.25,
        width: canvas.width / 4, height: canvas.height / 4 };
      images.push(async () => page.drawImage(await doc.embedPng(png), position));
    }
  }
  function wrap(value, maxWidth, size, bold = false) {
    const lines = [];
    let current = '';
    for (const word of clean(value).split(' ')) {
      const next = current ? current + ' ' + word : word;
      if (measure(next, size, bold) <= maxWidth) {
        current = next;
        continue;
      }
      if (current) lines.push(current);
      current = '';
      for (const char of word) {
        if (measure(current + char, size, bold) > maxWidth) {
          lines.push(current);
          current = '';
        }
        current += char;
      }
    }
    if (current) lines.push(current);
    return lines;
  }
  return { write, wrap, measure, images };
}

export async function renderInvoicePdf({ invoice, settings, summary, shipping, qrDataUrl }) {
  const doc = await PDFDocument.create();
  const id = clean(invoice.invoice_number) || 'Draf';
  const company = clean(settings.companyName) || 'RareBits';
  doc.setTitle('Invois ' + id);
  doc.setAuthor(company);
  doc.setLanguage('ms-MY');
  const { write, wrap, measure, images } = await typography(doc);
  const logo = await embedLogo(doc, settings);
  const qr = settings.showQrA4 && qrDataUrl ? await doc.embedPng(qrDataUrl) : null;
  const [status, badgeInk, badgeFill] = statusStyles[invoice.status] || statusStyles.draft;
  let page;
  let y;
  const text = (s, x, top, size = 10, fill = ink, bold = false, align = 'left', max = width) =>
    write(page, s, x, top, size, fill, bold, align, max);
  const rect = (x, top, w, h, fill) => page.drawRectangle({ x, y: H - top - h, width: w, height: h, color: fill });
  const line = top => rect(left, top, width, 0.7, rule);
  const end = (s, top, size, fill, bold, max) => text(s, right, top, size, fill, bold, 'right', max);
  function newSheet() {
    page = doc.addPage(PageSizes.A4);
    rect(left, 32, width, 3, teal);
    if (doc.getPageCount() > 1) {
      text(company, left, 59, 12, darkTeal, true, 'left', 240);
      end('INVOIS   /   ' + id, 59, 10, ink, true, 246);
      line(72);
      y = 88;
      return;
    }
    if (logo) {
      const size = logo.scaleToFit(142, 62);
      page.drawImage(logo, { x: left, y: H - 85 - size.height / 2, ...size });
    } else {
      text(company, left, 92, 22, darkTeal, true, 'left', 255);
    }
    const badgeWidth = measure(status, 8, true) + 19;
    rect(right - badgeWidth, 62, badgeWidth, 19, badgeFill);
    text(status, right - badgeWidth / 2, 75, 8, badgeInk, true, 'center');
    text('INVOIS', right - badgeWidth - 12, 82, 28, darkTeal, true, 'right');
    end(id, 105, 11, ink, true, 242);
    line(132);
    y = 154;
  }
  newSheet();
  const buyer = invoice.client || {};
  text('INVOIS KEPADA', left, y, 8, muted, true);
  end('TARIKH INVOIS', y, 8, muted, true);
  end(dateLabel(invoice.invoice_date), y + 19, 12, ink, true);
  let infoEnd = y + 42;
  if (invoice.due_date && ['draft', 'finalized'].includes(invoice.status)) {
    end('TARIKH AKHIR BAYARAN', infoEnd, 8, muted, true);
    end(dateLabel(invoice.due_date), infoEnd + 17, 11, ink, true);
    infoEnd += 38;
  }
  end('JUMLAH INVOIS', infoEnd, 8, muted, true);
  end(money(summary.finalTotal), infoEnd + 22, 17, darkTeal, true, 180);
  const buyerLines = [
    ...wrap(clean(buyer.name) || 'Pelanggan Walk-in', 310, 13, true).map(value => ({ value, heading: true })),
    ...[...(buyer.client_addresses || []).map(a => a.address),
      (buyer.client_phones || []).map(p => p.phone_number).filter(Boolean).join('   /   '),
      buyer.email].flatMap(value => wrap(value, 310, 10)).map(value => ({ value })),
  ];
  y += 20;
  for (const entry of buyerLines) {
    if (y > bottom - 10) newSheet();
    text(entry.value, left, y, entry.heading ? 13 : 10, entry.heading ? ink : muted, !!entry.heading);
    y += entry.heading ? 18 : 14;
  }
  y = Math.max(y, doc.getPageCount() === 1 ? infoEnd + 22 : 0) + 22;

  const qtyX = left + width * 0.58;
  const unitX = left + width * 0.82 - 10;
  const totalX = right - 10;
  function tableHeader() {
    if (y + 68 > bottom) newSheet();
    rect(left, y, width, 27, teal);
    text('ITEM', left + 10, y + 17, 8.5, white, true);
    text('KUANTITI', qtyX, y + 17, 8, white, true, 'center');
    text('SEUNIT (RM)', unitX, y + 17, 8, white, true, 'right');
    text('JUMLAH (RM)', totalX, y + 17, 8, white, true, 'right');
    y += 27;
  }
  const rows = customerTotals(invoice, summary, shipping);
  const settled = ['paid', 'partially_returned', 'returned'].includes(invoice.status);
  const terms = clean(settings.footerNotes) || 'Produk dijual adalah tertakluk kepada polisi peniaga.';
  const termsLines = wrap(terms, width, 9);
  const contacts = [
    settings.address,
    [settings.phone, settings.email, settings.website].filter(Boolean).join('   ·   '),
    settings.fax && 'Faks ' + settings.fax,
  ].flatMap(value => wrap(value, qr ? width - 135 : width, 9));
  const qrLines = qr ? wrap(settings.qrLabel, 124, 8) : [];
  const contactHeight = Math.max(61 + contacts.length * 13, qr ? 88 + qrLines.length * 11 : 0);
  const footerHeight = 39 + termsLines.length * 13 + contactHeight;
  const items = invoice.invoice_items || [];
  tableHeader();
  if (!items.length) {
    text('Tiada item dalam invois.', left + 10, y + 21, 10, muted);
    y += 34;
    line(y);
  }
  const prepared = items.map(item => {
    const name = clean(item.is_manual ? item.item_name : item.item?.name) || clean(item.item_name) || 'Item';
    const category = item.is_manual ? 'Item manual' : item.item?.category;
    const lines = [
      ...wrap(name, width * 0.52 - 20, 10.5, true).map(value => ({ value, heading: true })),
      ...wrap(category, width * 0.52 - 20, 9).map(value => ({ value })),
    ];
    return { item, lines, rowHeight: 20 + lines.length * 14 };
  });
  // Reserve room for the closing rows, totals and seller details where they fit together.
  const closingHeight = 70 + rows.length * 17 + (settled ? 42 : 0) + footerHeight;
  let tailStart = prepared.length;
  let tailHeight = closingHeight;
  while (tailStart > 0 && prepared.length - tailStart < 3 &&
      tailHeight + prepared[tailStart - 1].rowHeight <= bottom - 115) {
    tailHeight += prepared[--tailStart].rowHeight;
  }
  for (const [index, { item, lines, rowHeight }] of prepared.entries()) {
    const required = index === tailStart && index > 0 ? tailHeight : Math.min(rowHeight, bottom - 115);
    if (y + required > bottom) {
      newSheet();
      tableHeader();
    }
    const qty = item.quantity ?? 1;
    const unit = item.unit_price ?? 0;
    const amount = item.line_total ?? (qty * unit);
    text(qty, qtyX, y + 19, 10, ink, false, 'center', 47);
    text(number.format(unit), unitX, y + 19, 10, ink, false, 'right', 81);
    text(number.format(amount), totalX, y + 19, 10, ink, true, 'right', 81);
    y += 19;
    for (const entry of lines) {
      if (y > bottom - 12) {
        newSheet();
        tableHeader();
        y += 19;
      }
      text(entry.value, left + 10, y, entry.heading ? 10.5 : 9, entry.heading ? ink : muted, !!entry.heading);
      y += 14;
    }
    y += 1;
    line(y);
  }

  if (y + 66 + rows.length * 17 + (settled ? 38 : 0) > bottom) newSheet();
  const totalLeft = right - 238;
  function amountRow(label, amount, strong = false) {
    text(label, totalLeft + 12, y, strong ? 11 : 10, strong ? darkTeal : muted, strong);
    text(money(amount), totalX, y, strong ? 13 : 10, strong ? darkTeal : ink, strong, 'right', 125);
  }
  y += 24;
  for (const [label, amount] of rows) {
    amountRow(label, amount);
    y += 17;
  }
  rect(totalLeft, y - 9, 238, 32, pale);
  y += 11;
  amountRow('JUMLAH', summary.finalTotal, true);
  y += 26;
  if (settled) {
    amountRow('Bayaran bersih', summary.finalTotal);
    y += 17;
    amountRow('Baki', 0);
    y += 16;
  }

  if (y + footerHeight > bottom) newSheet();
  y = Math.max(y, bottom - footerHeight);
  text('TERMA & SYARAT', left, y + 10, 8, muted, true);
  y += 25;
  for (const value of termsLines) {
    if (y > bottom - 5) newSheet();
    text(value, left, y, 9, muted);
    y += 13;
  }
  if (y + 14 + Math.min(contactHeight, 125) > bottom) newSheet();
  y += 14;
  line(y);
  const footerTop = y;
  text('Terima kasih atas pembelian anda!', left, y + 24, 12, darkTeal, true);
  text(company, left, y + 44, 10, ink, true, 'left', qr ? width - 135 : width);
  if (qr) {
    page.drawImage(qr, { x: right - 94, y: H - footerTop - 78, width: 64, height: 64 });
    let qrY = footerTop + 88;
    for (const label of qrLines) {
      if (qrY > bottom) break;
      text(label, right - 62, qrY, 8, muted, false, 'center');
      qrY += 11;
    }
  }
  y += 60;
  for (const value of contacts) {
    if (y > bottom) newSheet();
    text(value, left, y, 9, muted);
    y += 13;
  }
  const pages = doc.getPages();
  pages.forEach((sheet, index) => {
    page = sheet;
    line(H - 43);
    if (settings.showGeneratedByA4) text('Dijana oleh RareBits', left, H - 28, 8, muted);
    end('Halaman ' + (index + 1) + ' / ' + pages.length, H - 28, 8, muted);
  });
  for (const draw of images) await draw();
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
