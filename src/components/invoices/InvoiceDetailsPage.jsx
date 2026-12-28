import { itemReference } from '@/lib/invoices/itemReference';
import { canReversePayment, suggestedReturnAmount } from '@/lib/invoices/payment';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  useInvoiceDetail,
  useRemoveItemFromInvoice,
  useUpdateInvoiceStatus,
  useDeleteInvoice,
  useMarkInvoiceAsPaid,
  useReverseInvoicePayment,
  useProcessRefund,
  useProcessInvoiceReturn,
  useInvoiceShipment,
  useSaveInvoiceShipment,
  useUpdateInvoiceShipmentStatus,
  useUpdateInvoiceShippingCharged,
  useMarkShipmentCourierPaid,
} from '@/hooks/useInvoices';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { formatCurrency } from '@/lib/utils';
import {
  COURIER_PAYMENT_MODES,
  getCourierPaymentModeLabel,
  getShippingMethodLabel,
  isDeliveryRequiredForInvoice,
  resolveCourierPaymentModeForInvoice,
  resolveShippingMethodForInvoice,
  SHIPPING_METHODS,
} from '@/lib/shipping';
import {
  buildInvoiceWhatsAppMessage,
  getInvoiceExportFileName,
  getInvoiceFinancialSummary,
  getSellerCollectedShippingCharged,
  INVOICE_ADJUSTMENT_TYPES,
  normalizeAdjustmentType,
  resolveInvoiceAdjustmentType,
} from '@/lib/invoices/invoiceDetailUtils';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, Edit, Download, Trash2, DollarSign, AlertCircle, X } from 'lucide-react';
import QRCode from 'qrcode';
import InvoiceWhatsApp from './InvoiceWhatsApp';
import InvoicePrintOptions from './InvoicePrintOptions';
import PaperangPreview from './PaperangPreview';
import { renderPaperang } from '@/lib/invoices/paperang';
import { format } from 'date-fns';
import { ms } from 'date-fns/locale';
import toast from 'react-hot-toast';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';

const getReservedQuantityFromItem = (item) => {
  const reservations = Array.isArray(item?.inventory_reservations) ? item.inventory_reservations : [];
  if (reservations.length > 0) {
    return reservations.reduce((sum, reservation) => {
      const qty = parseInt(reservation.quantity_reserved, 10);
      return sum + (Number.isNaN(qty) ? 0 : qty);
    }, 0);
  }

  const legacyReserved = parseInt(item?.quantity_reserved, 10);
  return Number.isNaN(legacyReserved) ? 0 : legacyReserved;
};

const getAvailableQuantityFromItem = (item) => {
  const rawTotal = parseInt(item?.quantity, 10);
  const totalQuantity = Number.isNaN(rawTotal) ? 1 : rawTotal;
  const reservedQuantity = getReservedQuantityFromItem(item);
  return Math.max(totalQuantity - reservedQuantity, 0);
};

const pickFirstNonEmptyText = (...values) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return '';
};

const normalizeOptionalText = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : '';
};

const SHIPPING_VALUE_CAP = 9999;
const COURIER_MAX_LENGTH = 50;
const TRACKING_NO_MAX_LENGTH = 64;
const TRACKING_NO_PATTERN = /^[A-Za-z0-9\- ]*$/;
const SHIPMENT_NOTES_MAX_LENGTH = 500;
// Share new invoice files from the existing owner-only bucket, never the public image bucket.
const INVOICE_SHARE_BUCKET = 'wallet_receipts';
const INVOICE_SHARE_LINK_EXPIRES_SEC = 60 * 60 * 24 * 7;
const INVOICE_SHARE_SHORT_CODE_LENGTH = 12;

const sanitizeFileSegment = (value, fallback = 'invoice') => {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
};

const buildInvoiceShareStoragePath = (invoiceData, ownerUserId) => {
  const ownerId = normalizeOptionalText(ownerUserId) || 'unknown-user';
  const invoiceKey = sanitizeFileSegment(invoiceData?.id || invoiceData?.invoice_number, 'invoice');
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${ownerId}/invoice-shares/${invoiceKey}-${nonce}.pdf`;
};

const generateShortCode = (length = INVOICE_SHARE_SHORT_CODE_LENGTH) => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const max = alphabet.length;
  const bytes = new Uint8Array(length);

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += alphabet[bytes[i] % max];
  }
  return code;
};

const buildShortInvoiceShareUrl = (shortCode) => {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (!origin) return `/i/${shortCode}`;
  return `${origin}/i/${shortCode}`;
};

const withTimeout = async (promise, timeoutMs, timeoutMessage) => {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(timeoutMessage || 'Operasi melebihi masa menunggu.'));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
};

const getErrorMessage = (error) => {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim();
  if (typeof error?.error_description === 'string' && error.error_description.trim()) return error.error_description.trim();
  if (typeof error?.details === 'string' && error.details.trim()) return error.details.trim();
  try {
    return JSON.stringify(error);
  } catch (_error) {
    return String(error);
  }
};

const uploadInvoiceAttachmentAndGetSignedShare = async ({ invoiceData, invoiceBlob, fileName, actorUserId }) => {
  if (!normalizeOptionalText(actorUserId)) {
    throw new Error('User semasa tidak ditemui untuk upload invois.');
  }

  const storagePath = buildInvoiceShareStoragePath(invoiceData, actorUserId);
  const storage = supabase.storage.from(INVOICE_SHARE_BUCKET);
  const expiresAtIso = new Date(Date.now() + (INVOICE_SHARE_LINK_EXPIRES_SEC * 1000)).toISOString();

  const { error: uploadError } = await storage.upload(storagePath, invoiceBlob, {
    contentType: 'application/pdf',
    cacheControl: '60',
    upsert: false,
  });
  if (uploadError) throw new Error(`Upload invois gagal: ${getErrorMessage(uploadError)}`);

  const { data: signedData, error: signedError } = await storage.createSignedUrl(
    storagePath,
    INVOICE_SHARE_LINK_EXPIRES_SEC,
    { download: fileName }
  );

  if (signedError || !signedData?.signedUrl) {
    if (signedError) throw new Error(`Signed URL gagal: ${getErrorMessage(signedError)}`);
    throw new Error('Gagal jana link invois.');
  }

  return {
    signedUrl: signedData.signedUrl,
    expiresAtIso,
  };
};

const isDuplicateShortCodeError = (error) => {
  if (!error) return false;
  const message = String(error?.message || '').toLowerCase();
  return error?.code === '23505' || message.includes('duplicate key');
};

const createInvoiceShortShareLink = async ({ invoiceData, targetUrl, expiresAtIso, actorUserId }) => {
  const normalizedTargetUrl = normalizeOptionalText(targetUrl);
  if (!normalizedTargetUrl) {
    throw new Error('Link sasaran invois tidak sah.');
  }
  const ownerUserId = normalizeOptionalText(actorUserId);
  if (!ownerUserId) {
    throw new Error('User semasa tidak ditemui untuk short link.');
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const shortCode = generateShortCode();
    const payload = {
      short_code: shortCode,
      user_id: ownerUserId,
      invoice_id: invoiceData.id,
      target_url: normalizedTargetUrl,
      expires_at: expiresAtIso,
    };

    const { error } = await supabase.from('invoice_share_links').insert(payload);
    if (!error) {
      return buildShortInvoiceShareUrl(shortCode);
    }
    if (isDuplicateShortCodeError(error)) {
      continue;
    }
    throw new Error(`Short link insert gagal: ${getErrorMessage(error)}`);
  }

  throw new Error('Gagal jana short link invois.');
};

const downloadBlobFile = (blob, fileName) => {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
};

const normalizeWhitespaceText = (value) => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
};

const normalizeCurrencyInput = (value, { label = 'Nilai', allowEmptyAsZero = true } = {}) => {
  const rawValue = value === null || value === undefined ? '' : String(value);
  const cleaned = rawValue.replace(/,/g, '').replace(/\s+/g, '');

  if (!cleaned) {
    if (allowEmptyAsZero) {
      return { ok: true, value: 0, display: '0.00' };
    }
    return { ok: false, message: `${label} diperlukan.` };
  }

  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) {
    return { ok: false, message: `${label} tidak sah.` };
  }

  const rounded = Math.round(parsed * 100) / 100;
  if (rounded < 0) {
    return { ok: false, message: `${label} mesti 0 atau lebih.` };
  }

  if (rounded > SHIPPING_VALUE_CAP) {
    return { ok: false, message: 'Nombor terlalu besar - semak semula.' };
  }

  return { ok: true, value: rounded, display: rounded.toFixed(2) };
};

const toLocalDateTimeInputValue = (value = new Date()) => {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  const timezoneOffsetMs = parsed.getTimezoneOffset() * 60000;
  const localDate = new Date(parsed.getTime() - timezoneOffsetMs);
  return localDate.toISOString().slice(0, 16);
};

const validateDeliveryTextFields = ({ courier, trackingNo }) => {
  const nextErrors = { courier: '', trackingNo: '' };
  const normalizedCourier = normalizeWhitespaceText(courier);
  const normalizedTrackingNo = normalizeWhitespaceText(trackingNo);

  if (normalizedCourier.length > COURIER_MAX_LENGTH) {
    nextErrors.courier = `Nama courier maksimum ${COURIER_MAX_LENGTH} aksara.`;
  }

  if (normalizedTrackingNo.length > TRACKING_NO_MAX_LENGTH) {
    nextErrors.trackingNo = `Tracking no maksimum ${TRACKING_NO_MAX_LENGTH} aksara.`;
  } else if (normalizedTrackingNo && !TRACKING_NO_PATTERN.test(normalizedTrackingNo)) {
    nextErrors.trackingNo = 'Tracking no hanya boleh guna huruf, nombor, dash dan ruang.';
  }

  return {
    errors: nextErrors,
    hasError: Boolean(nextErrors.courier || nextErrors.trackingNo),
    values: {
      courier: normalizedCourier,
      trackingNo: normalizedTrackingNo,
    },
  };
};

const isValidHttpUrl = (value) => {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (_error) {
    return false;
  }
};

const qrDataUrlCache = new Map();

const getQrDataUrl = async (url, width = 160) => {
  if (!isValidHttpUrl(url)) return '';

  const cacheKey = `${url}|${width}`;
  if (qrDataUrlCache.has(cacheKey)) {
    return qrDataUrlCache.get(cacheKey);
  }

  try {
    const qrDataUrl = await QRCode.toDataURL(url, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });

    qrDataUrlCache.set(cacheKey, qrDataUrl);
    return qrDataUrl;
  } catch (error) {
    console.error('[InvoiceDetailsPage] Failed to generate QR:', error);
    return '';
  }
};

const splitTextLines = (value, maxLines = Number.POSITIVE_INFINITY) => {
  if (!value) return [];
  return String(value)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, maxLines);
};

const buildInvoicePrintSettings = (settings) => {
  const legacyShowLogo = settings?.show_logo ?? true;
  const legacyShowGeneratedBy = settings?.show_generated_by ?? true;

  const companyName = pickFirstNonEmptyText(settings?.company_name, 'RareBits');
  const address = normalizeOptionalText(settings?.address);
  const phone = normalizeOptionalText(settings?.phone);
  const email = normalizeOptionalText(settings?.email);
  const website = normalizeOptionalText(settings?.website);
  const fax = normalizeOptionalText(settings?.fax);
  const logoUrl = normalizeOptionalText(settings?.logo_url);
  const footerNotes = normalizeOptionalText(settings?.footer_notes);
  const qrLabel = pickFirstNonEmptyText(settings?.qr_label, 'Scan untuk lihat katalog');
  const qrUrlRaw = normalizeOptionalText(settings?.qr_url);
  const qrModeRaw = normalizeOptionalText(settings?.qr_mode).toLowerCase();
  const qrMode = qrModeRaw === 'none' || qrModeRaw === 'url'
    ? qrModeRaw
    : (qrUrlRaw ? 'url' : 'none');
  const hasValidQrUrl = isValidHttpUrl(qrUrlRaw);
  const canShowQr = qrMode !== 'none' && hasValidQrUrl;

  return {
    companyName,
    address,
    addressLines: splitTextLines(address),
    addressLinesThermal: (settings?.thermal_show_address ?? false) ? splitTextLines(address, 2) : [],
    phone,
    email,
    website,
    fax,
    logoUrl,
    showLogoA4: Boolean((settings?.show_logo_a4 ?? legacyShowLogo) && logoUrl),
    showLogoThermal: Boolean((settings?.show_logo_thermal ?? false) && logoUrl),
    showLogoPaperang: Boolean((settings?.show_logo_paperang ?? false) && logoUrl),
    thermalShowPhone: settings?.thermal_show_phone ?? true,
    thermalShowEmail: settings?.thermal_show_email ?? false,
    thermalShowWebsite: settings?.thermal_show_website ?? true,
    footerNotes,
    qrMode,
    qrLabel,
    qrUrl: canShowQr ? qrUrlRaw : '',
    showQrA4: Boolean(settings?.qr_enabled_a4 && canShowQr),
    showQrThermal: Boolean(settings?.qr_enabled_thermal && canShowQr),
    showQrPaperang: Boolean(settings?.qr_enabled_paperang && canShowQr),
    showGeneratedByA4: settings?.show_generated_by_a4 ?? legacyShowGeneratedBy,
    showGeneratedByThermal: settings?.show_generated_by_thermal ?? false,
    showGeneratedByPaperang: settings?.show_generated_by_paperang ?? false,
  };
};

const InvoiceDetailsPage = () => {
  const navigate = useNavigate();
  const { invoiceId } = useParams();

  // Adjustment modal state
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundType, setRefundType] = useState('goodwill');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [selectedReturnItemId, setSelectedReturnItemId] = useState('');
  const [returnQuantity, setReturnQuantity] = useState('1');
  const [returnRefundAmount, setReturnRefundAmount] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returnNotes, setReturnNotes] = useState('');
  const [showPrintOptions, setShowPrintOptions] = useState(false);
  const [showPaperang, setShowPaperang] = useState(false);
  const [showCourierPaidModal, setShowCourierPaidModal] = useState(false);
  const [courierPaidCost, setCourierPaidCost] = useState('');
  const [courierPaidCostError, setCourierPaidCostError] = useState('');
  const [courierPaidDate, setCourierPaidDate] = useState(() => toLocalDateTimeInputValue(new Date()));
  const [courierPaidDateError, setCourierPaidDateError] = useState('');
  const [courierPaidNotes, setCourierPaidNotes] = useState('');
  const [courierPaidNotesError, setCourierPaidNotesError] = useState('');
  const [shippingChargedInput, setShippingChargedInput] = useState('0.00');
  const [shippingChargedError, setShippingChargedError] = useState('');
  const [deliveryFieldErrors, setDeliveryFieldErrors] = useState({
    courier: '',
    trackingNo: '',
  });
  const [showOptionalDeliveryCard, setShowOptionalDeliveryCard] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState({
    courier: '',
    trackingNo: '',
  });

  // Fetch invoice details
  const { data: invoice, isLoading, error } = useInvoiceDetail(invoiceId);
  const { data: shipment, isLoading: isShipmentLoading } = useInvoiceShipment(invoiceId);
  const { settings: invoiceSettings, isLoading: settingsLoading, error: settingsError } = useInvoiceSettings(invoice?.user_id);
  const printSettings = useMemo(
    () => buildInvoicePrintSettings(invoiceSettings),
    [invoiceSettings]
  );

  // Log for debugging
  useEffect(() => {
    console.log('[InvoiceDetailsPage] invoiceId:', invoiceId);
    console.log('[InvoiceDetailsPage] isLoading:', isLoading);
    console.log('[InvoiceDetailsPage] invoice:', invoice);
    console.log('[InvoiceDetailsPage] error:', error);
  }, [invoiceId, isLoading, invoice, error]);

  // Mutations
  const removeItem = useRemoveItemFromInvoice();
  const updateStatus = useUpdateInvoiceStatus();
  const deleteInvoice = useDeleteInvoice();
  const markInvoiceAsPaid = useMarkInvoiceAsPaid();
  const reversePayment = useReverseInvoicePayment();
  const processRefund = useProcessRefund();
  const processInvoiceReturn = useProcessInvoiceReturn();
  const saveInvoiceShipment = useSaveInvoiceShipment();
  const updateInvoiceShipmentStatus = useUpdateInvoiceShipmentStatus();
  const updateInvoiceShippingCharged = useUpdateInvoiceShippingCharged();
  const markShipmentCourierPaid = useMarkShipmentCourierPaid();

  useEffect(() => {
    setDeliveryForm({
      courier: shipment?.courier || '',
      trackingNo: shipment?.tracking_no || '',
    });
  }, [shipment?.courier, shipment?.tracking_no]);

  useEffect(() => {
    setShowOptionalDeliveryCard(false);
  }, [invoiceId]);

  useEffect(() => {
    if (shipment?.shipping_cost && Number(shipment.shipping_cost) > 0) {
      setCourierPaidCost(String(shipment.shipping_cost));
    }
  }, [shipment?.shipping_cost]);

  useEffect(() => {
    if (!showCourierPaidModal) return;

    setCourierPaidCost((current) => {
      if (current.trim() !== '') return current;
      if (shipment?.shipping_cost && Number(shipment.shipping_cost) > 0) {
        return String(shipment.shipping_cost);
      }
      return '';
    });

    setCourierPaidDate(toLocalDateTimeInputValue(new Date()));
    setCourierPaidNotes(shipment?.notes || '');
    setCourierPaidDateError('');
    setCourierPaidNotesError('');
  }, [showCourierPaidModal, shipment?.shipping_cost, shipment?.notes]);

  useEffect(() => {
    const normalizedShipping = normalizeCurrencyInput(invoice?.shipping_charged ?? 0, {
      label: 'Caj pos',
      allowEmptyAsZero: true,
    });

    if (normalizedShipping.ok) {
      setShippingChargedInput(normalizedShipping.display);
      setShippingChargedError('');
    }
  }, [invoice?.shipping_charged]);

  const validateShippingChargedInput = ({ commitDisplay = false } = {}) => {
    const normalized = normalizeCurrencyInput(shippingChargedInput, {
      label: 'Caj pos',
      allowEmptyAsZero: true,
    });

    if (!normalized.ok) {
      setShippingChargedError(normalized.message);
      return { ok: false, message: normalized.message };
    }

    if (commitDisplay) {
      setShippingChargedInput(normalized.display);
    }
    setShippingChargedError('');
    return { ok: true, value: normalized.value, display: normalized.display };
  };

  const validateCourierPaidCostInput = ({ commitDisplay = false } = {}) => {
    const normalized = normalizeCurrencyInput(courierPaidCost, {
      label: 'Kos courier',
      allowEmptyAsZero: false,
    });

    if (!normalized.ok) {
      setCourierPaidCostError(normalized.message);
      return { ok: false, message: normalized.message };
    }

    if (commitDisplay) {
      setCourierPaidCost(normalized.display);
    }
    setCourierPaidCostError('');
    return { ok: true, value: normalized.value, display: normalized.display };
  };

  const validateCourierPaidDateInput = () => {
    const rawDate = String(courierPaidDate || '').trim();
    const fallbackDisplay = toLocalDateTimeInputValue(new Date());

    if (!rawDate) {
      setCourierPaidDate(fallbackDisplay);
      setCourierPaidDateError('');
      return { ok: true, iso: new Date().toISOString() };
    }

    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      const message = 'Tarikh bayaran tidak sah.';
      setCourierPaidDateError(message);
      return { ok: false, message };
    }

    setCourierPaidDateError('');
    return { ok: true, iso: parsed.toISOString() };
  };

  const validateCourierPaidNotesInput = ({ normalize = false } = {}) => {
    const cleaned = String(courierPaidNotes || '').trim();

    if (cleaned.length > SHIPMENT_NOTES_MAX_LENGTH) {
      const message = `Catatan maksimum ${SHIPMENT_NOTES_MAX_LENGTH} aksara.`;
      setCourierPaidNotesError(message);
      return { ok: false, message };
    }

    if (normalize) {
      setCourierPaidNotes(cleaned);
    }

    setCourierPaidNotesError('');
    return { ok: true, value: cleaned };
  };

  const validateDeliveryInput = ({ commitNormalized = false } = {}) => {
    const validation = validateDeliveryTextFields(deliveryForm);
    setDeliveryFieldErrors(validation.errors);

    if (validation.hasError) {
      return { ok: false, errors: validation.errors };
    }

    if (commitNormalized) {
      setDeliveryForm(validation.values);
    }

    return { ok: true, values: validation.values };
  };

  const persistShippingCharged = async ({ silentSuccess = false } = {}) => {
    const currentCourierPaymentMode = resolveCourierPaymentModeForInvoice(invoice);
    const isPlatformMode = currentCourierPaymentMode === COURIER_PAYMENT_MODES.PLATFORM;
    const validated = validateShippingChargedInput({ commitDisplay: true });
    if (!validated.ok) {
      return false;
    }

    const nextShippingValue = isPlatformMode ? 0 : validated.value;
    if (isPlatformMode) {
      setShippingChargedInput('0.00');
      setShippingChargedError('');
    }

    const currentShipping = Math.max(parseFloat(invoice?.shipping_charged) || 0, 0);
    if (Math.abs(currentShipping - nextShippingValue) <= 0.0001) {
      return true;
    }

    try {
      await updateInvoiceShippingCharged.mutateAsync({
        invoiceId,
        shippingCharged: nextShippingValue,
      });

      if (!silentSuccess) {
        toast.success('Caj pos berjaya dikemaskini');
      }
      return true;
    } catch (shippingError) {
      const message = shippingError?.message || 'Gagal kemaskini caj pos';
      setShippingChargedError(message);
      toast.error(message);
      return false;
    }
  };

  const handleRemoveItem = async (itemId) => {
    try {
      await removeItem.mutateAsync({
        invoiceId,
        itemId,
      });
      toast.success('Item dibuang dari invois');
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error removing item:', error);
      toast.error('Gagal membuang item');
    }
  };

  const handleStatusChange = async (newStatus) => {
    try {
      if (newStatus === 'finalized' || newStatus === 'paid') {
        const shippingReady = await persistShippingCharged({ silentSuccess: true });
        if (!shippingReady) return;
      }

      if (newStatus === 'paid') {
        const availabilityCheck = await validateInvoiceAvailability();
        if (!availabilityCheck.ok) return;
      }

      await updateStatus.mutateAsync({
        invoiceId,
        status: newStatus,
      });
      toast.success(`Status diubah kepada ${newStatus}`);
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error updating status:', error);
      toast.error('Gagal mengubah status');
    }
  };

const handleDeleteInvoice = async () => {    try {      await deleteInvoice.mutateAsync({ invoiceId });      toast.success('Invois dihapus');      navigate('/invoices');    } catch (error) {      console.error('[InvoiceDetailsPage] Error deleting invoice:', error);      toast.error('Gagal menghapus invois');    }  };

  const prepareWhatsApp = async (isCurrent) => {
    const { data } = await withTimeout(supabase.auth.getSession(), 5000, 'Sesi tamat masa.');
    const actorUserId = data?.session?.user?.id;
    if (!actorUserId || actorUserId !== invoice.user_id || !isCurrent()) throw new Error('Sesi tidak sah.');

    const message = buildInvoiceWhatsAppMessage({ invoice, printSettings });
    const fileName = getInvoiceExportFileName(invoice, 'pdf');
    const invoiceBlob = await generateA4InvoiceBlob();
    if (!isCurrent()) return;

    let shareData;
    try {
      shareData = await withTimeout(uploadInvoiceAttachmentAndGetSignedShare({
        invoiceData: invoice, invoiceBlob, fileName, actorUserId,
      }), 20000, 'Muat naik tamat masa.');
    } catch {
      return { message, download: () => downloadBlobFile(invoiceBlob, fileName) };
    }

    // A recipient on another device cannot resolve a development server's /i/ URL.
    let url = shareData.signedUrl;
    if (isCurrent() && window.location.protocol === 'https:' &&
        !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
      try {
        url = await withTimeout(createInvoiceShortShareLink({
          invoiceData: invoice, targetUrl: url, expiresAtIso: shareData.expiresAtIso, actorUserId,
        }), 10000, 'Pautan pendek tamat masa.');
      } catch {
        // The original signed download remains usable if the shortener is unavailable.
      }
    }
    return { message: `${message}\n\nMuat turun invois (PDF A4):\n${url}` };
  };

  const printHtmlInIframe = (htmlContent, title) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', title);
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      return;
    }

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    doc.open();
    doc.write(htmlContent);
    doc.close();

    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    };

    iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(cleanup, 30000);
  };

  const generateA4InvoiceBlob = async () => {
    if (!invoice || settingsLoading || settingsError) throw new Error('Tetapan invois belum tersedia.');
    const generate = async () => {
      const { renderInvoicePdf } = await import('@/lib/invoices/a4Pdf');
      const qrDataUrl = printSettings.showQrA4 ? await getQrDataUrl(printSettings.qrUrl, 480) : '';
      if (printSettings.showQrA4 && !qrDataUrl) throw new Error('Kod QR gagal dijana.');
      return renderInvoicePdf({
        invoice, settings: printSettings, qrDataUrl,
        summary: getInvoiceFinancialSummary(invoice),
        shipping: getSellerCollectedShippingCharged(invoice),
      });
    };
    return withTimeout(generate(), 45000, 'Penjanaan PDF tamat masa.');
  };

  const buildThermalReceiptHtml = (invoiceData, options = {}) => {
    const escapeHtml = (value) => {
      if (value === null || value === undefined) return '';
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    };

    const itemsHtml = (invoiceData.invoice_items || [])
      .map((item) => {
        const name = item.is_manual ? item.item_name : item.item?.name;
        const qty = item.quantity || 1;
        const unitPrice = item.unit_price || 0;
        const lineTotal = item.line_total || 0;
        return `
          <div class="item-row">
            <div class="item-name">${escapeHtml(name || 'Item')}</div>
            <div class="item-line">
              <div class="item-meta">${qty} x ${escapeHtml(formatCurrency(unitPrice))}</div>
              <div class="item-total">${escapeHtml(formatCurrency(lineTotal))}</div>
            </div>
          </div>
        `;
      })
      .join('');

    const clientName = invoiceData.client?.name || 'Pelanggan';
    const invoiceDate = invoiceData.invoice_date
      ? format(new Date(invoiceData.invoice_date), 'dd MMM yyyy', { locale: ms })
      : '';
    const createdAt = invoiceData.created_at
      ? format(new Date(invoiceData.created_at), 'dd MMM yyyy, HH:mm', { locale: ms })
      : '';
    const companyName = printSettings.companyName;
    const addressLines = printSettings.addressLinesThermal;
    const contactLines = [
      (printSettings.thermalShowPhone && printSettings.phone) ? `Tel: ${printSettings.phone}` : '',
      (printSettings.thermalShowWebsite && printSettings.website) ? printSettings.website : '',
      (printSettings.thermalShowEmail && printSettings.email) ? printSettings.email : '',
    ].filter(Boolean);
    const thermalQrDataUrl = normalizeOptionalText(options.qrDataUrl);
    const showQr = Boolean(printSettings.showQrThermal && thermalQrDataUrl);
    const shippingCharged = getSellerCollectedShippingCharged(invoiceData);
    const financialSummary = getInvoiceFinancialSummary(invoiceData);
    const showShippingLine = shippingCharged > 0;

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Thermal Receipt</title>
          <style>
            * { box-sizing: border-box; }
            @page { size: 58mm auto; margin: 0; }
            html, body { margin: 0; padding: 0; }
            body { width: 58mm; font-family: "Inter", Arial, sans-serif; font-size: 12px; color: #111; }
            .receipt { width: 58mm; padding: 8px 10px; }
            .center { text-align: center; }
            .muted { color: #666; }
            .company-logo {
              max-width: 40px;
              max-height: 40px;
              width: auto;
              height: auto;
              object-fit: contain;
              margin: 0 auto 6px;
              display: block;
            }
            .company { font-weight: 700; font-size: 14px; line-height: 1.25; margin-top: 6px; }
            .contact { font-size: 11px; line-height: 1.2; }
            .title { font-weight: 700; font-size: 14px; letter-spacing: 0.2px; }
            .divider { border-top: 1px dashed #999; margin: 8px 0; }
            .row { display: flex; justify-content: space-between; }
            .item-row { margin-bottom: 6px; }
            .item-name { font-weight: 600; }
            .item-line { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
            .item-meta { font-size: 11px; color: #555; }
            .item-total { font-weight: 600; text-align: right; }
            .totals { margin-top: 8px; }
            .totals .row { margin-bottom: 4px; }
            .grand { font-weight: 700; font-size: 13px; }
            .qr-wrap { text-align: center; margin: 8px 0; }
            .qr-image {
              width: 112px;
              height: 112px;
              object-fit: contain;
              display: block;
              margin: 0 auto 5px;
            }
            .qr-label {
              font-size: 11px;
              line-height: 1.2;
              color: #444;
            }
            .footer-note { white-space: pre-wrap; line-height: 1.25; text-align: center; }
            .generated { margin-bottom: 6px; }
          </style>
        </head>
        <body>
          <div class="receipt">
            ${printSettings.showLogoThermal ? `<img class="company-logo" src="${escapeHtml(printSettings.logoUrl)}" alt="Logo" />` : ''}
            <div class="center company">${escapeHtml(companyName)}</div>
            ${addressLines.map((line) => `<div class="center muted contact">${escapeHtml(line)}</div>`).join('')}
            ${contactLines.map((line) => `<div class="center muted contact">${escapeHtml(line)}</div>`).join('')}
            <div class="divider"></div>
            <div class="center title">INVOIS</div>
            <div class="center muted">${escapeHtml(invoiceData.invoice_number || '')}</div>
            <div class="divider"></div>
            <div class="row"><span>Pelanggan</span><span>${escapeHtml(clientName)}</span></div>
            <div class="row"><span>Tarikh</span><span>${escapeHtml(invoiceDate)}</span></div>
            ${createdAt ? `<div class="row"><span>Masa</span><span>${escapeHtml(createdAt.split(', ')[1] || '')}</span></div>` : ''}
            <div class="divider"></div>
            ${itemsHtml}
            <div class="divider"></div>
            <div class="totals">
              ${showShippingLine ? `<div class="row"><span>Caj Pos</span><span>${escapeHtml(formatCurrency(shippingCharged))}</span></div>` : ''}
              ${financialSummary.adjustmentTotal > 0 ? `<div class="row"><span>Refund (Goodwill)</span><span>- ${escapeHtml(formatCurrency(financialSummary.adjustmentTotal))}</span></div>` : ''}
              ${financialSummary.returnedTotal > 0 ? `<div class="row"><span>Return/Cancel</span><span>- ${escapeHtml(formatCurrency(financialSummary.returnedTotal))}</span></div>` : ''}
              <div class="row grand"><span>Jumlah</span><span>${escapeHtml(formatCurrency(financialSummary.finalTotal || 0))}</span></div>
            </div>
            ${showQr ? `
              <div class="divider"></div>
              <div class="qr-wrap">
                <img class="qr-image" src="${escapeHtml(thermalQrDataUrl)}" alt="QR Code" />
                <div class="qr-label">${escapeHtml(printSettings.qrLabel)}</div>
              </div>
            ` : ''}
            ${invoiceData.notes ? `<div class="divider"></div><div class="muted footer-note">Nota: ${escapeHtml(invoiceData.notes)}</div>` : ''}
            ${printSettings.footerNotes ? `<div class="divider"></div><div class="muted footer-note">${escapeHtml(printSettings.footerNotes)}</div>` : ''}
            ${printSettings.showGeneratedByThermal ? '<div class="divider"></div><div class="center muted generated">Generated by RareBits</div>' : ''}
          </div>
        </body>
      </html>
    `;
  };

  const handlePrintThermal = async () => {
    if (!invoice) return;

    let qrDataUrl = '';
    if (printSettings.showQrThermal) {
      qrDataUrl = await getQrDataUrl(printSettings.qrUrl, 160);
    }

    printHtmlInIframe(buildThermalReceiptHtml(invoice, { qrDataUrl }), 'thermal-print');
  };

  const generateThermalInvoiceBlob = async (warn = () => {}) => {
    if (!invoice) throw new Error('Invois tidak dijumpai.');
    const qr = printSettings.showQrPaperang ? await getQrDataUrl(printSettings.qrUrl, 256) : '';
    return withTimeout(renderPaperang(invoice, printSettings, qr, warn), 15000, 'Penjanaan PNG tamat masa.');
  };

  async function validateInvoiceAvailability() {
    if (!invoice?.invoice_items || invoice.invoice_items.length === 0) return { ok: true };

    const requestedById = new Map();
    invoice.invoice_items.forEach((invItem) => {
      if (!invItem.item_id) return;
      const qty = parseInt(invItem.quantity, 10) || 0;
      requestedById.set(invItem.item_id, (requestedById.get(invItem.item_id) || 0) + qty);
    });

    const itemIds = Array.from(requestedById.keys());
    if (itemIds.length === 0) return { ok: true };

    const { data, error } = await supabase
      .from('items')
      .select('id, name, quantity, quantity_reserved, inventory_reservations(quantity_reserved)')
      .in('id', itemIds);

    if (error) {
      console.error('[InvoiceDetailsPage] Error validating availability:', error);
      toast.error('Gagal menyemak stok. Sila cuba lagi.');
      return { ok: false };
    }

    const availabilityById = new Map(
      (data || []).map((item) => [
        item.id,
        {
          available: getAvailableQuantityFromItem(item),
          name: item.name || 'Item',
        },
      ])
    );

    const shortages = [];
    requestedById.forEach((requested, itemId) => {
      const availability = availabilityById.get(itemId);
      const available = availability?.available ?? 0;
      const fallbackName = invoice.invoice_items.find((invItem) => invItem.item_id === itemId)?.item?.name || 'Item';
      const name = availability?.name || fallbackName;

      if (!availability || requested > available) {
        shortages.push({ name, available, requested });
      }
    });

    if (shortages.length > 0) {
      const first = shortages[0];
      toast.error(`Stok tidak mencukupi untuk ${first.name}. Available: ${first.available}, Requested: ${first.requested}`);
      return { ok: false, shortages };
    }

    return { ok: true };
  }

  const handleMarkAsPaid = async () => {
    try {
      const shippingReady = await persistShippingCharged({ silentSuccess: true });
      if (!shippingReady) return;

      const availabilityCheck = await validateInvoiceAvailability();
      if (!availabilityCheck.ok) return;

      await markInvoiceAsPaid.mutateAsync({
        invoiceId,
      });
      toast.success('Invois berjaya ditandai sebagai dibayar. Dompet diperbarui!');
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error marking as paid:', error);
      toast.error('Ralat: ' + (error.message || 'Gagal menandai sebagai dibayar'));
    }
  };

  const handleSaveTracking = async () => {
    try {
      if (!deliveryRequired) {
        toast.error('Penghantaran tidak diperlukan untuk invois ini.');
        return;
      }

      const deliveryValidation = validateDeliveryInput({ commitNormalized: true });
      if (!deliveryValidation.ok) {
        const message = deliveryValidation.errors.courier || deliveryValidation.errors.trackingNo;
        toast.error(message || 'Sila semak maklumat penghantaran');
        return;
      }

      await saveInvoiceShipment.mutateAsync({
        invoiceId,
        courier: deliveryValidation.values.courier,
        trackingNo: deliveryValidation.values.trackingNo,
      });
      toast.success('Tracking berjaya disimpan');
    } catch (saveError) {
      console.error('[InvoiceDetailsPage] Error saving shipment tracking:', saveError);
      toast.error(saveError?.message || 'Gagal simpan tracking');
    }
  };

  const handleUpdateShipmentStatus = async (shipStatus) => {
    try {
      if (!deliveryRequired) {
        toast.error('Penghantaran tidak diperlukan untuk invois ini.');
        return;
      }

      const deliveryValidation = validateDeliveryInput({ commitNormalized: true });
      if (!deliveryValidation.ok) {
        const message = deliveryValidation.errors.courier || deliveryValidation.errors.trackingNo;
        toast.error(message || 'Sila semak maklumat penghantaran');
        return;
      }

      await updateInvoiceShipmentStatus.mutateAsync({
        invoiceId,
        shipStatus,
        courier: deliveryValidation.values.courier,
        trackingNo: deliveryValidation.values.trackingNo,
      });
      if (shipStatus === 'shipped') {
        toast.success('Status penghantaran: Shipped');
      } else if (shipStatus === 'delivered') {
        toast.success('Status penghantaran: Delivered');
      } else {
        toast.success('Status penghantaran dikemaskini');
      }
    } catch (statusError) {
      console.error('[InvoiceDetailsPage] Error updating shipment status:', statusError);
      toast.error('Gagal kemaskini status penghantaran');
    }
  };

  const handleMarkCourierPaid = async () => {
    try {
      const currentCourierPaymentMode = resolveCourierPaymentModeForInvoice(invoice);
      if (currentCourierPaymentMode === COURIER_PAYMENT_MODES.PLATFORM) {
        toast.error('Mode platform: bayaran courier tidak direkodkan di wallet.');
        return;
      }

      if (!deliveryRequired) {
        toast.error('Penghantaran tidak diperlukan untuk invois ini.');
        return;
      }

      const shippingCostValidation = validateCourierPaidCostInput({ commitDisplay: true });
      if (!shippingCostValidation.ok) {
        toast.error(shippingCostValidation.message || 'Kos courier tidak sah');
        return;
      }

      const paidDateValidation = validateCourierPaidDateInput();
      if (!paidDateValidation.ok) {
        toast.error(paidDateValidation.message || 'Tarikh bayaran tidak sah');
        return;
      }

      const notesValidation = validateCourierPaidNotesInput({ normalize: true });
      if (!notesValidation.ok) {
        toast.error(notesValidation.message || 'Catatan tidak sah');
        return;
      }

      await markShipmentCourierPaid.mutateAsync({
        invoiceId,
        shippingCost: shippingCostValidation.value,
        paidAt: paidDateValidation.iso,
        notes: notesValidation.value,
      });
      toast.success('Bayaran courier berjaya direkod');
      setShowCourierPaidModal(false);
      setCourierPaidCost('');
      setCourierPaidDate(toLocalDateTimeInputValue(new Date()));
      setCourierPaidNotes('');
    } catch (markPaidError) {
      console.error('[InvoiceDetailsPage] Error marking courier paid:', markPaidError);
      toast.error(markPaidError.message || 'Gagal rekod bayaran courier');
    }
  };

  const handleSaveShippingCharged = async () => {
    await persistShippingCharged({ silentSuccess: false });
  };

  const handleReversePayment = async () => {
    if (!window.confirm('Batalkan bayaran ini? Baki dompet akan ditolak dan stok akan dikembalikan. Rekod bayaran asal akan dikekalkan.')) return;

    try {
      await reversePayment.mutateAsync({
        invoiceId,
      });
      toast.success('Pembayaran invois berjaya dibatalkan');
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error reversing payment:', error);
      toast.error('Ralat: ' + (error.message || 'Gagal membatalkan pembayaran'));
    }
  };

  const handleProcessRefund = async () => {
    try {
      const amount = parseFloat(refundAmount);
      const normalizedRefundType = normalizeAdjustmentType(refundType);
      const currentFinalTotal = getInvoiceFinancialSummary(invoice).finalTotal;
      if (!amount || amount <= 0) {
        toast.error('Amaun pelarasan mestilah lebih besar dari 0');
        return;
      }
      if (!normalizedRefundType) {
        toast.error('Jenis adjustment wajib dipilih.');
        return;
      }
      if (!INVOICE_ADJUSTMENT_TYPES.includes(normalizedRefundType)) {
        toast.error('Jenis adjustment tidak sah.');
        return;
      }
      if (normalizedRefundType === 'return') {
        toast.error('Jenis return sila guna proses pulangan item.');
        return;
      }

      if (amount > currentFinalTotal) {
        toast.error(`Amaun pelarasan tidak boleh melebihi RM${currentFinalTotal.toFixed(2)}`);
        return;
      }

      await processRefund.mutateAsync({
        invoiceId,
        refundAmount: amount,
        reason: refundReason?.trim() || '',
        notes: refundNotes || '',
        adjustmentType: normalizedRefundType,
      });

      toast.success('Invois telah diselaraskan');
      closeRefundModal();
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error processing refund:', error);
      toast.error('Ralat: ' + (error.message || 'Gagal memproses pelarasan'));
    }
  };

  const closeRefundModal = () => {
    setShowRefundModal(false);
    setRefundType('goodwill');
    setRefundAmount('');
    setRefundReason('');
    setRefundNotes('');
  };

  const openReturnModal = () => {
    if (returnableItems.length === 0) {
      toast.error('Tiada item yang boleh dipulangkan');
      return;
    }

    const firstItem = returnableItems[0];
    setSelectedReturnItemId(firstItem.invoiceItemId);
    setReturnQuantity('1');
    setReturnRefundAmount(suggestedReturnAmount(firstItem.unitPrice, 1, financialSummary.finalTotal));
    setReturnReason('');
    setReturnNotes('');
    setShowReturnModal(true);
  };

  const handleReturnItemChange = (invoiceItemId) => {
    setSelectedReturnItemId(invoiceItemId);
    const nextItem = returnableItems.find((entry) => entry.invoiceItemId === invoiceItemId);
    if (!nextItem) return;
    setReturnQuantity('1');
    setReturnRefundAmount(suggestedReturnAmount(nextItem.unitPrice, 1, financialSummary.finalTotal));
  };

  const handleReturnQuantityChange = (rawValue) => {
    const selectedItem = selectedReturnItem;
    if (!selectedItem) {
      setReturnQuantity(rawValue);
      return;
    }

    const parsed = parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) {
      setReturnQuantity('');
      setReturnRefundAmount('');
      return;
    }

    const clamped = Math.min(Math.max(parsed, 1), selectedItem.maxReturnQty);
    setReturnQuantity(String(clamped));
    setReturnRefundAmount(suggestedReturnAmount(selectedItem.unitPrice, clamped, financialSummary.finalTotal));
  };

  const handleProcessReturn = async () => {
    try {
      if (!selectedReturnItem) {
        toast.error('Pilih item untuk dipulangkan');
        return;
      }

      const quantity = parseInt(returnQuantity, 10);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        toast.error('Kuantiti pulangan tidak sah');
        return;
      }

      if (quantity > selectedReturnItem.maxReturnQty) {
        toast.error(`Kuantiti pulangan maksimum ${selectedReturnItem.maxReturnQty}`);
        return;
      }

      const amount = parseFloat(returnRefundAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        toast.error('Amaun pulangan tidak sah');
        return;
      }

      if (amount > financialSummary.finalTotal) {
        toast.error(`Amaun pulangan tidak boleh melebihi RM${financialSummary.finalTotal.toFixed(2)}`);
        return;
      }

      await processInvoiceReturn.mutateAsync({
        invoiceId,
        invoiceItemId: selectedReturnItem.invoiceItemId,
        returnQuantity: quantity,
        refundAmount: amount,
        reason: returnReason?.trim() || '',
        notes: returnNotes || '',
      });

      toast.success('Invois telah diselaraskan');
      setShowReturnModal(false);
      setSelectedReturnItemId('');
      setReturnQuantity('1');
      setReturnRefundAmount('');
      setReturnReason('');
      setReturnNotes('');
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error processing return:', error);
      toast.error('Ralat: ' + (error.message || 'Gagal memproses pulangan'));
    }
  };

  const getStatusBadgeColor = (status) => {
    const statusColors = {
      draft: 'bg-gray-100 text-gray-800',
      finalized: 'bg-blue-100 text-blue-800',
      paid: 'bg-green-100 text-green-800',
      partially_returned: 'bg-amber-100 text-amber-800',
      returned: 'bg-rose-100 text-rose-800',
      cancelled: 'bg-red-100 text-red-800',
    };
    return statusColors[status] || 'bg-gray-100 text-gray-800';
  };

  const getStatusLabel = (status) => {
    const labels = {
      draft: 'Draf',
      finalized: 'Muktamad',
      paid: 'Dibayar',
      partially_returned: 'Separa Pulang',
      returned: 'Dipulangkan',
      cancelled: 'Dibatalkan',
    };
    return labels[status] || status;
  };

  const getShipmentStatusBadgeColor = (shipStatus) => {
    const statusColors = {
      not_required: 'bg-slate-100 text-slate-700',
      pending: 'bg-amber-100 text-amber-800',
      shipped: 'bg-blue-100 text-blue-800',
      delivered: 'bg-emerald-100 text-emerald-800',
      returned: 'bg-rose-100 text-rose-800',
      cancelled: 'bg-red-100 text-red-800',
    };
    return statusColors[shipStatus] || 'bg-slate-100 text-slate-700';
  };

  const getShipmentStatusLabel = (shipStatus) => {
    const labels = {
      not_required: 'Tak Perlu Pos',
      pending: 'Pending',
      shipped: 'Shipped',
      delivered: 'Delivered',
      returned: 'Returned',
      cancelled: 'Cancelled',
    };
    return labels[shipStatus] || 'Pending';
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="text-center">Sedang memuatkan invois...</div>
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="p-6">
        <div className="text-center">Invois tidak ditemui</div>
      </div>
    );
  }

  const resolvedCourierPaymentMode = resolveCourierPaymentModeForInvoice(invoice);
  const courierPaymentModeLabel = getCourierPaymentModeLabel(resolvedCourierPaymentMode);
  const isPlatformCourierMode = resolvedCourierPaymentMode === COURIER_PAYMENT_MODES.PLATFORM;
  const shippingChargedAmount = isPlatformCourierMode
    ? 0
    : Math.max(parseFloat(invoice.shipping_charged) || 0, 0);
  const resolvedShippingMethod = resolveShippingMethodForInvoice(invoice);
  const shippingMethodLabel = getShippingMethodLabel(resolvedShippingMethod);
  const deliveryRequired = isDeliveryRequiredForInvoice(invoice);
  const isSettledInvoice = ['paid', 'partially_returned', 'returned'].includes(invoice.status);
  const shipmentStatus = deliveryRequired ? (shipment?.ship_status || 'pending') : 'not_required';
  const deliveryActionsDisabled = !isSettledInvoice;
  const isSavingDelivery = saveInvoiceShipment.isPending || updateInvoiceShipmentStatus.isPending;
  const isSavingShippingCharged = updateInvoiceShippingCharged.isPending;
  const hasCourierPaid = isPlatformCourierMode ? true : Boolean(shipment?.courier_paid);
  const hasShipmentRecord = Boolean(shipment?.id || invoice?.shipment_id);
  const canShowCourierPaidAction = deliveryRequired && isSettledInvoice && hasShipmentRecord && !isPlatformCourierMode;
  const shouldShowDeliveryCard = deliveryRequired || showOptionalDeliveryCard;
  const courierPayAllowedByStatus = ['pending', 'shipped', 'delivered'].includes(shipmentStatus);
  const canMarkCourierPaid = canShowCourierPaidAction && courierPayAllowedByStatus && !hasCourierPaid;
  const isMarkingCourierPaid = markShipmentCourierPaid.isPending;
  const shippingCostValue = isPlatformCourierMode ? 0 : Math.max(parseFloat(shipment?.shipping_cost) || 0, 0);
  const isShippingCostRecorded = isPlatformCourierMode
    ? true
    : Boolean(shipment && (shipment.courier_paid || shippingCostValue > 0));
  const shippingProfitValue = shippingChargedAmount - shippingCostValue;
  const channelFeeAmount = Math.max(parseFloat(invoice.channel_fee_amount) || 0, 0);
  const invoiceFeeLines = Array.isArray(invoice?.invoice_fees)
    ? [...invoice.invoice_fees].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0))
    : [];
  const invoiceFeeRows = invoiceFeeLines.map((fee) => {
    const autoAmount = Math.max(parseFloat(fee?.amount) || 0, 0);
    const overrideRaw = parseFloat(fee?.amount_override);
    const hasOverride = Number.isFinite(overrideRaw) && overrideRaw >= 0;
    const manualAmount = hasOverride ? overrideRaw : null;
    return {
      ...fee,
      auto_amount: autoAmount,
      amount_override: manualAmount,
      effective_amount: hasOverride ? manualAmount : autoAmount,
      is_overridden: hasOverride,
    };
  });
  const invoiceFeeTotal = invoiceFeeLines.length > 0
    ? invoiceFeeRows.reduce((sum, fee) => sum + Math.max(parseFloat(fee?.effective_amount) || 0, 0), 0)
    : channelFeeAmount;
  const financialSummary = getInvoiceFinancialSummary(invoice);
  const netAfterChannelFee = financialSummary.finalTotal - invoiceFeeTotal;
  const hasTrackingNumber = normalizeWhitespaceText(shipment?.tracking_no || deliveryForm.trackingNo || '').length > 0;
  const invoiceRefunds = Array.isArray(invoice?.invoice_refunds)
    ? [...invoice.invoice_refunds].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    : [];
  const goodwillRefundHistory = invoiceRefunds.filter((entry) => {
    const adjustmentType = resolveInvoiceAdjustmentType(entry);
    return adjustmentType === 'goodwill' || adjustmentType === 'cancel' || adjustmentType === 'correction';
  });
  const legacyGoodwillRefundHistory = Array.isArray(invoice?.refunds)
    ? [...invoice.refunds].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    : [];
  const goodwillLegacyRefundIds = new Set(
    goodwillRefundHistory
      .map((entry) => entry?.legacy_refund_id)
      .filter(Boolean)
  );
  const combinedGoodwillRefundHistory = [
    ...goodwillRefundHistory,
    ...legacyGoodwillRefundHistory.filter((entry) => !goodwillLegacyRefundIds.has(entry.id)),
  ].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  const invoiceItemReturns = Array.isArray(invoice?.invoice_item_returns) ? invoice.invoice_item_returns : [];
  const returnedQtyByInvoiceItemId = invoiceItemReturns.reduce((acc, entry) => {
    const key = entry?.invoice_item_id;
    if (!key) return acc;
    const qty = parseInt(entry?.returned_quantity, 10);
    acc[key] = (acc[key] || 0) + (Number.isNaN(qty) ? 0 : Math.max(qty, 0));
    return acc;
  }, {});
  const returnableItems = (invoice?.invoice_items || [])
    .filter((item) => item?.item_id)
    .map((item) => {
      const soldQty = Math.max(parseInt(item?.quantity, 10) || 0, 0);
      const returnedQty = Math.max(returnedQtyByInvoiceItemId[item.id] || 0, 0);
      const maxReturnQty = Math.max(soldQty - returnedQty, 0);
      const itemLabel = [item.item?.name || item.item_name || 'Item', itemReference(item.item, item.item_id)]
        .filter(Boolean).join(' · ');
      const unitPrice = Math.max(parseFloat(item?.unit_price) || 0, 0);
      return {
        invoiceItemId: item.id,
        itemId: item.item_id,
        itemLabel,
        unitPrice,
        soldQty,
        returnedQty,
        maxReturnQty,
      };
    })
    .filter((entry) => entry.maxReturnQty > 0);
  const selectedReturnItem = returnableItems.find((entry) => entry.invoiceItemId === selectedReturnItemId) || null;
  const canAdjustInvoice = ['paid', 'partially_returned'].includes(invoice.status) && financialSummary.finalTotal > 0;
  const canProcessReturn = canAdjustInvoice && returnableItems.length > 0;

  return (
    <div className="space-y-6 overflow-x-hidden p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/invoices')}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold">{invoice.invoice_number}</h1>
            <p className="mt-2 text-gray-600">Lihat dan urus butiran invois</p>
            <div className="mt-2">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  resolvedShippingMethod === SHIPPING_METHODS.COURIER
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {shippingMethodLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            size="default"
            disabled={settingsLoading}
            onClick={() => setShowPrintOptions(true)}
            className="gap-2 flex-1 sm:flex-initial h-10"
          >
            <Download className="h-5 w-5" />
            Cetak
          </Button>
          <InvoiceWhatsApp key={invoice.id} invoice={invoice} disabled={settingsLoading} prepare={prepareWhatsApp} />
          <Button
            variant="outline"
            size="default"
            onClick={() => navigate(`/invoices/${invoiceId}/edit`)}
            disabled={isSettledInvoice}
            className="gap-2 flex-1 sm:flex-initial h-10"
          >
            <Edit className="h-5 w-5" />
            Sunting
          </Button>

          {invoice.status === 'draft' && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={() => handleStatusChange('finalized')}
                disabled={updateStatus.isPending}
                className="gap-2 flex-1 sm:flex-initial h-10"
              >
                Muktamadkan
              </Button>
            </>
          )}

          {invoice.status === 'finalized' && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={handleMarkAsPaid}
                disabled={markInvoiceAsPaid.isPending}
                className="gap-2 flex-1 sm:flex-initial h-10"
              >
                Tandai Dibayar
              </Button>
            </>
          )}

          {canReversePayment(invoice, shipment) && (
            <Button
              variant="outline"
              onClick={handleReversePayment}
              disabled={reversePayment.isPending || processRefund.isPending || processInvoiceReturn.isPending}
              className="flex-1 sm:flex-initial h-10"
            >
              {reversePayment.isPending ? 'Membatalkan...' : 'Batalkan Bayaran'}
            </Button>
          )}

          {canAdjustInvoice && (
            <>
              <Button
                variant="outline"
                size="default"
                onClick={() => {
                  setRefundType('goodwill');
                  setShowRefundModal(true);
                }}
                disabled={processRefund.isPending}
                className="gap-2 flex-1 sm:flex-initial h-10"
              >
                <DollarSign className="h-5 w-5" />
                Adjust Price
              </Button>
              <Button
                variant="outline"
                size="default"
                onClick={openReturnModal}
                disabled={processInvoiceReturn.isPending || !canProcessReturn}
                className="gap-2 flex-1 sm:flex-initial h-10"
              >
                Return Item
              </Button>
            </>
          )}

          <Button
            variant="outline"
            size="default"
            onClick={() => {
              if (window.confirm('Adakah anda pasti ingin menghapus invois ini?')) {
                handleDeleteInvoice();
              }
            }}
            disabled={isSettledInvoice || Boolean(invoice.transactions?.length)}
            className="gap-2 flex-1 sm:flex-initial text-red-600 hover:text-red-800 h-10"
          >
            <Trash2 className="h-5 w-5" />
            Hapus
          </Button>
        </div>
      </div>

      <AlertDialog open={showPrintOptions} onOpenChange={(open) => {
        setShowPrintOptions(open);
        if (!open) setShowPaperang(false);
      }}>
        {showPrintOptions && (showPaperang ? (
          <PaperangPreview
            key={invoice.id}
            generate={generateThermalInvoiceBlob}
            fileName={getInvoiceExportFileName(invoice)}
          />
        ) : (
          <InvoicePrintOptions
            key={invoice.id}
            generate={generateA4InvoiceBlob}
            fileName={getInvoiceExportFileName(invoice, 'pdf')}
            onThermal={handlePrintThermal}
            onPaperang={() => setShowPaperang(true)}
          />
        ))}
      </AlertDialog>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="space-y-6 lg:col-span-2">
          {/* Buyer Information */}
          <Card>
            <CardHeader>
              <CardTitle>Maklumat Pembeli</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-medium text-gray-600">Nama</p>
                  <p className="break-words text-base font-semibold sm:text-lg">{invoice.client?.name}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-600">Email</p>
                  <p className="break-all text-base sm:text-lg">{invoice.client?.email || '-'}</p>
                </div>
              </div>

              {invoice.client?.client_phones?.[0] && (
                <div>
                  <p className="text-sm font-medium text-gray-600">Telefon</p>
                  <p className="break-all text-base sm:text-lg">
                    {invoice.client.client_phones.map((p) => p.phone_number).join(', ')}
                  </p>
                </div>
              )}

              {invoice.client?.client_addresses?.[0] && (
                <div>
                  <p className="text-sm font-medium text-gray-600">Alamat</p>
                  <p className="break-words text-base leading-relaxed sm:text-lg">
                    {invoice.client.client_addresses
                      .map((a) => a.address)
                      .join(' | ')}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Invoice Items */}
          <Card>
            <CardHeader>
              <CardTitle>Item Invois</CardTitle>
              <CardDescription>
                {invoice.invoice_items?.length || 0} item dalam invois ini
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {invoice.invoice_items?.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex-1">
                      <p className="font-medium">
                        {item.is_manual ? item.item_name : item.item?.name}
                      </p>
                      <p className="text-sm text-gray-600">
                        {item.is_manual ? 'Item Manual' : [item.item?.category, itemReference(item.item, item.item_id)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-right">
                      <div className="min-w-24">
                        <p className="text-sm text-gray-600">
                          {item.quantity} × {formatCurrency(item.unit_price)}
                        </p>
                        <p className="font-semibold">
                          {formatCurrency(item.line_total)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Notes */}
          {invoice.notes && (
            <Card>
              <CardHeader>
                <CardTitle>Nota</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap">{invoice.notes}</p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Summary Section */}
        <div>
          <Card>
            <CardHeader>
              <CardTitle>Ringkasan Invois</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Status */}
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-xs font-medium text-gray-600">Status</p>
                <span
                  className={`mt-2 inline-block rounded-full px-3 py-1 text-sm font-medium ${getStatusBadgeColor(invoice.status)}`}
                >
                  {getStatusLabel(invoice.status)}
                </span>
              </div>

              {/* Dates */}
              <div>
                <p className="text-xs font-medium text-gray-600">Tarikh Invois</p>
                <p className="mt-1 text-lg font-semibold">
                  {format(new Date(invoice.invoice_date), 'dd MMMM yyyy', {
                    locale: ms,
                  })}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-gray-600">Dibuat</p>
                <p className="mt-1 text-sm text-gray-600">
                  {format(new Date(invoice.created_at), 'dd MMM yyyy, HH:mm', {
                    locale: ms,
                  })}
                </p>
              </div>

              {/* Totals */}
              <div className="space-y-3 border-t border-b py-4">
                <div className="flex justify-between text-sm">
                  <span>Platform Jualan:</span>
                  <span className="font-medium">
                    {invoice.platform || 'Manual'}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Subtotal:</span>
                  <span className="font-medium">
                    {formatCurrency(invoice.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Caj Platform (tolak untung):</span>
                  <span className="font-medium">
                    - {formatCurrency(invoiceFeeTotal)}
                  </span>
                </div>
                {invoiceFeeRows.length > 0 && (
                  <div className="space-y-1 rounded-lg bg-muted/40 p-2 text-xs text-muted-foreground">
                    {invoiceFeeRows.map((fee) => (
                      <div key={fee.id || `${fee.name}-${fee.created_at}`} className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="truncate">{fee.name}</span>
                          {fee.is_overridden && (
                            <span className="ml-2 inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              Manual
                            </span>
                          )}
                          {fee.is_overridden && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Auto {formatCurrency(fee.auto_amount)} -&gt; Manual {formatCurrency(fee.amount_override)}
                            </p>
                          )}
                        </div>
                        <span className="font-medium text-foreground">- {formatCurrency(fee.effective_amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {!isPlatformCourierMode && (
                  <div className="flex justify-between text-sm">
                    <span>Caj Pos Dikutip:</span>
                    <span className="font-medium">
                      {formatCurrency(invoice.shipping_charged || 0)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <span>Original Amount:</span>
                  <span className="font-medium">
                    {formatCurrency(financialSummary.originalTotal)}
                  </span>
                </div>
                {financialSummary.adjustmentTotal > 0 && (
                  <div className="flex justify-between text-sm text-red-600">
                    <span>Refund (Goodwill):</span>
                    <span className="font-medium">
                      - {formatCurrency(financialSummary.adjustmentTotal)}
                    </span>
                  </div>
                )}
                {financialSummary.returnedTotal > 0 && (
                  <div className="flex justify-between text-sm text-rose-600">
                    <span>Return/Cancel:</span>
                    <span className="font-medium">
                      - {formatCurrency(financialSummary.returnedTotal)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex justify-between text-xl font-bold">
                <span>Final Paid:</span>
                <span>{formatCurrency(financialSummary.finalTotal)}</span>
              </div>
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>Bersih Selepas Caj Platform:</span>
                <span className="font-medium">{formatCurrency(netAfterChannelFee)}</span>
              </div>

              {/* Action Buttons */}
              {invoice.status === 'draft' && (
                <Button
                  onClick={() => handleStatusChange('finalized')}
                  size="default"
                  className="w-full h-10"
                  disabled={updateStatus.isPending || isSavingShippingCharged || Boolean(shippingChargedError)}
                >
                  Muktamadkan Invois
                </Button>
              )}

              {invoice.status === 'finalized' && (
                <Button
                  onClick={handleMarkAsPaid}
                  size="default"
                  className="w-full bg-green-600 hover:bg-green-700 h-10"
                  disabled={markInvoiceAsPaid.isPending || isSavingShippingCharged || Boolean(shippingChargedError)}
                >
                  {markInvoiceAsPaid.isPending ? 'Sedang Memproses...' : 'Tandai Dibayar'}
                </Button>
              )}

              {isSettledInvoice && (
                <>
                  <div className={`rounded-lg border p-3 ${
                    invoice.status === 'returned'
                      ? 'border-rose-200 bg-rose-50'
                      : invoice.status === 'partially_returned'
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-green-200 bg-green-50'
                  }`}>
                    <p className={`text-sm font-medium ${
                      invoice.status === 'returned'
                        ? 'text-rose-800'
                        : invoice.status === 'partially_returned'
                          ? 'text-amber-800'
                          : 'text-green-800'
                    }`}>
                      {invoice.status === 'returned'
                        ? 'Invois Dipulangkan Penuh'
                        : invoice.status === 'partially_returned'
                          ? 'Invois Separa Pulang'
                          : 'Invois Telah Dibayar'}
                    </p>
                    <p className={`mt-1 text-xs ${
                      invoice.status === 'returned'
                        ? 'text-rose-700'
                        : invoice.status === 'partially_returned'
                          ? 'text-amber-700'
                          : 'text-green-700'
                    }`}>
                      {invoice.status === 'returned'
                        ? 'Pulangan penuh direkod. Stok telah dipulangkan.'
                        : invoice.status === 'partially_returned'
                          ? 'Pulangan separa direkod. Baki jualan masih aktif.'
                          : 'Dompet dan rekod pelanggan telah diperbarui.'}
                    </p>
                  </div>

                  {/* Goodwill refund history */}
                  {combinedGoodwillRefundHistory.length > 0 && (
                    <div className="space-y-2 mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
                        Sejarah Refund Goodwill
                      </p>
                      {combinedGoodwillRefundHistory.map((refund) => (
                        <div key={refund.id} className="flex items-start justify-between p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                          <div className="flex-1">
                            <p className="font-semibold text-red-700 dark:text-red-300">RM {parseFloat(refund.amount).toFixed(2)}</p>
                            <p className="text-sm text-red-600 dark:text-red-400 mt-0.5">{refund.reason || 'Refund (Goodwill)'}</p>
                            {(refund.note || refund.notes) && <p className="text-xs text-red-500 dark:text-red-400 mt-1">Catatan: {refund.note || refund.notes}</p>}
                            <p className="text-xs text-red-500 dark:text-red-600 mt-1">{new Date(refund.created_at).toLocaleDateString()} - {new Date(refund.created_at).toLocaleTimeString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {invoiceItemReturns.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                        Sejarah Return Item
                      </p>
                      {invoiceItemReturns.map((entry) => (
                        <div key={entry.id} className="flex items-start justify-between rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                          <div className="flex-1">
                            <p className="font-semibold text-rose-700 dark:text-rose-300">
                              {(parseInt(entry.returned_quantity, 10) || 0)} unit - RM {(parseFloat(entry.refund_amount) || 0).toFixed(2)}
                            </p>
                            <p className="mt-0.5 text-sm text-rose-600 dark:text-rose-400">
                              {entry.return_item_name || 'Item Returned'}
                            </p>
                            <p className="mt-1 text-xs text-rose-500 dark:text-rose-400">
                              {entry.reason || 'Item Returned'}
                            </p>
                            {entry.notes && <p className="mt-1 text-xs text-rose-500 dark:text-rose-400">Catatan: {entry.notes}</p>}
                            <p className="mt-1 text-xs text-rose-500 dark:text-rose-600">
                              {new Date(entry.created_at).toLocaleDateString()} - {new Date(entry.created_at).toLocaleTimeString()}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {!shouldShowDeliveryCard && (
            <Card className="mt-6">
              <CardHeader>
                <CardTitle>Delivery</CardTitle>
                <CardDescription>
                  Penghantaran tidak diperlukan (Walk-in/Pickup).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                  Invois ini tidak memerlukan penghantaran.
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowOptionalDeliveryCard(true)}
                >
                  Lihat Butiran Delivery
                </Button>
              </CardContent>
            </Card>
          )}

          {shouldShowDeliveryCard && (
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>Delivery</CardTitle>
              <CardDescription>
                Urus tracking penghantaran. Caj pos ini bukan revenue.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border bg-slate-50 p-3">
                <div>
                  <p className="text-xs font-medium text-slate-600">Caj Pos Dikutip</p>
                  <p className="text-lg font-semibold text-slate-900">
                    {formatCurrency(shippingChargedAmount)}
                  </p>
                </div>
                <span className={`inline-block rounded-full px-3 py-1 text-xs font-medium ${getShipmentStatusBadgeColor(shipmentStatus)}`}>
                  {getShipmentStatusLabel(shipmentStatus)}
                </span>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-600">Bayaran Penghantaran</p>
                <p className="mt-1 text-sm font-medium text-slate-900">{courierPaymentModeLabel}</p>
                {isPlatformCourierMode ? (
                  <p className="mt-1 text-xs text-blue-700">
                    Platform urus bayaran courier. Tiada caj pos/rekod expense wallet.
                  </p>
                ) : null}
              </div>

              {!isPlatformCourierMode && (
                <div className="rounded-lg border p-3">
                  <label className="mb-1 block text-xs font-medium text-gray-600">Caj Pos Dikutip (RM)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={shippingChargedInput}
                    onChange={(event) => {
                      setShippingChargedInput(event.target.value);
                      if (shippingChargedError) {
                        setShippingChargedError('');
                      }
                    }}
                    onBlur={() => {
                      validateShippingChargedInput({ commitDisplay: true });
                    }}
                    disabled={isSettledInvoice || isSavingShippingCharged}
                    className="h-10"
                  />
                  {shippingChargedError && (
                    <p className="mt-1 text-xs text-red-600">{shippingChargedError}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-gray-500">
                      Kos pos yang dibayar pelanggan. Biar kosong untuk auto 0.
                    </p>
                    {!isSettledInvoice && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSaveShippingCharged}
                        disabled={isSavingShippingCharged}
                      >
                        {isSavingShippingCharged ? 'Menyimpan...' : 'Simpan Caj Pos'}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">Kos Courier</span>
                  <span className="font-medium text-slate-900">{formatCurrency(shippingCostValue)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Status Bayaran Courier</span>
                  <span className={`inline-block rounded-full px-2.5 py-0.5 font-medium ${hasCourierPaid ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                    {hasCourierPaid ? 'Telah Dibayar' : 'Belum Dibayar'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Untung/Rugi Pos</span>
                  {isShippingCostRecorded ? (
                    <span className={`inline-block rounded-full px-2.5 py-0.5 font-medium ${shippingProfitValue >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                      {formatCurrency(shippingProfitValue)}
                    </span>
                  ) : (
                    <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                      Pending kos courier
                    </span>
                  )}
                </div>
                {shipment?.courier_paid_at && (
                  <p className="text-xs text-slate-500">
                    Dibayar pada {format(new Date(shipment.courier_paid_at), 'dd MMM yyyy, HH:mm', { locale: ms })}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">Courier</label>
                  <Input
                    placeholder="Contoh: J&T, PosLaju"
                    value={deliveryForm.courier}
                    onChange={(event) => {
                      setDeliveryForm((prev) => ({ ...prev, courier: event.target.value }));
                      if (deliveryFieldErrors.courier) {
                        setDeliveryFieldErrors((prev) => ({ ...prev, courier: '' }));
                      }
                    }}
                    onBlur={() => {
                      const validation = validateDeliveryTextFields(deliveryForm);
                      setDeliveryFieldErrors(validation.errors);
                      setDeliveryForm((prev) => ({ ...prev, courier: validation.values.courier }));
                    }}
                    disabled={deliveryActionsDisabled}
                    className="h-10"
                  />
                  {deliveryFieldErrors.courier && (
                    <p className="mt-1 text-xs text-red-600">{deliveryFieldErrors.courier}</p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">Tracking No</label>
                  <Input
                    placeholder="Masukkan nombor tracking"
                    value={deliveryForm.trackingNo}
                    onChange={(event) => {
                      setDeliveryForm((prev) => ({ ...prev, trackingNo: event.target.value }));
                      if (deliveryFieldErrors.trackingNo) {
                        setDeliveryFieldErrors((prev) => ({ ...prev, trackingNo: '' }));
                      }
                    }}
                    onBlur={() => {
                      const validation = validateDeliveryTextFields(deliveryForm);
                      setDeliveryFieldErrors(validation.errors);
                      setDeliveryForm((prev) => ({ ...prev, trackingNo: validation.values.trackingNo }));
                    }}
                    disabled={deliveryActionsDisabled}
                    className="h-10"
                  />
                  {deliveryFieldErrors.trackingNo && (
                    <p className="mt-1 text-xs text-red-600">{deliveryFieldErrors.trackingNo}</p>
                  )}
                </div>
              </div>

              {shipment?.shipped_at && (
                <p className="text-xs text-gray-600">
                  Shipped: {format(new Date(shipment.shipped_at), 'dd MMM yyyy, HH:mm', { locale: ms })}
                </p>
              )}
              {shipment?.delivered_at && (
                <p className="text-xs text-gray-600">
                  Delivered: {format(new Date(shipment.delivered_at), 'dd MMM yyyy, HH:mm', { locale: ms })}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="default"
                  onClick={handleSaveTracking}
                  disabled={deliveryActionsDisabled || isSavingDelivery || isShipmentLoading}
                  className="h-10"
                >
                  Simpan Tracking
                </Button>
                <Button
                  variant="outline"
                  size="default"
                  onClick={() => handleUpdateShipmentStatus('shipped')}
                  disabled={deliveryActionsDisabled || isSavingDelivery || isShipmentLoading || shipmentStatus === 'shipped' || shipmentStatus === 'delivered'}
                  className="h-10"
                >
                  Mark Shipped
                </Button>
                <Button
                  variant="outline"
                  size="default"
                  onClick={() => handleUpdateShipmentStatus('delivered')}
                  disabled={deliveryActionsDisabled || isSavingDelivery || isShipmentLoading || shipmentStatus === 'delivered'}
                  className="h-10"
                >
                  Delivered
                </Button>
                {canShowCourierPaidAction && (
                  <Button
                    variant="outline"
                    size="default"
                    onClick={() => setShowCourierPaidModal(true)}
                    disabled={!canMarkCourierPaid || isMarkingCourierPaid || isShipmentLoading}
                    className="h-10"
                  >
                    {hasCourierPaid ? 'Courier Paid' : 'Mark Courier Paid'}
                  </Button>
                )}
              </div>

              {hasCourierPaid && (
                <p className="text-xs text-emerald-700">
                  {isPlatformCourierMode
                    ? 'Mode platform: bayaran courier diurus platform.'
                    : 'Courier telah dibayar. Kos courier dikunci dan tidak boleh diubah.'}
                </p>
              )}
              {isPlatformCourierMode && (
                <p className="text-xs text-blue-700">
                  Mark Courier Paid dinyahaktifkan kerana platform yang urus bayaran penghantaran.
                </p>
              )}
              {canShowCourierPaidAction && !hasCourierPaid && !hasTrackingNumber && (
                <p className="text-xs text-amber-700">
                  Tracking boleh dimasukkan kemudian.
                </p>
              )}
              {canShowCourierPaidAction && !hasCourierPaid && !courierPayAllowedByStatus && (
                <p className="text-xs text-amber-700">
                  Bayaran courier hanya untuk status Pending, Shipped atau Delivered.
                </p>
              )}

              {deliveryActionsDisabled && (
                <p className="text-xs text-gray-500">
                  Delivery boleh dikemaskini selepas invois ditandai sebagai dibayar.
                </p>
              )}
            </CardContent>
          </Card>
          )}
        </div>
      </div>

      {/* Return Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
              <div>
                <CardTitle>Return Item</CardTitle>
                <CardDescription className="mt-2">
                  Invois: <span className="font-semibold text-foreground">{invoice?.invoice_number}</span>
                </CardDescription>
                <CardDescription>
                  Baki Final Paid: <span className="font-semibold text-foreground">{formatCurrency(financialSummary.finalTotal || 0)}</span>
                </CardDescription>
              </div>
              <button
                onClick={() => setShowReturnModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
                <div className="text-sm text-amber-800">
                  <p className="font-medium">Pulangan Item Fizikal</p>
                  <p className="mt-1">
                    Aliran ini akan tambah semula stok, tolak hasil invois dan rekod keluar duit dari dompet.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Item Dipulangkan *</label>
                <select
                  value={selectedReturnItemId}
                  onChange={(event) => handleReturnItemChange(event.target.value)}
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {returnableItems.length === 0 ? (
                    <option value="">Tiada item boleh dipulangkan</option>
                  ) : (
                    returnableItems.map((entry) => (
                      <option key={entry.invoiceItemId} value={entry.invoiceItemId}>
                        {entry.itemLabel} (Baki: {entry.maxReturnQty} unit)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Kuantiti Return *</label>
                  <Input
                    type="number"
                    min="1"
                    max={selectedReturnItem?.maxReturnQty || 1}
                    value={returnQuantity}
                    onChange={(event) => handleReturnQuantityChange(event.target.value)}
                    className="h-10"
                  />
                  <p className="text-xs text-gray-600">
                    Maksimum: {selectedReturnItem?.maxReturnQty || 0} unit
                  </p>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Amaun Refund (RM) *</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max={financialSummary.finalTotal || 0}
                    value={returnRefundAmount}
                    onChange={(event) => setReturnRefundAmount(event.target.value)}
                    className="h-10"
                  />
                  <p className="text-xs text-gray-600">
                    Maksimum: RM{(financialSummary.finalTotal || 0).toFixed(2)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Sebab Return (Pilihan)</label>
                <select
                  value={returnReason}
                  onChange={(event) => setReturnReason(event.target.value)}
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Pilih sebab return (opsyenal)</option>
                  <option value="Customer Return">Pemulangan Pelanggan</option>
                  <option value="Defect Return">Return Barang Rosak</option>
                  <option value="Cancel Order">Batal Order</option>
                  <option value="Other">Lain-lain</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Catatan (Pilihan)</label>
                <Input
                  placeholder="Masukkan catatan return..."
                  value={returnNotes}
                  onChange={(event) => setReturnNotes(event.target.value)}
                  className="h-10"
                />
              </div>
            </CardContent>

            <div className="flex justify-end gap-3 border-t p-4">
              <Button
                variant="outline"
                onClick={() => setShowReturnModal(false)}
                disabled={processInvoiceReturn.isPending}
                className="h-10"
              >
                Batal
              </Button>
              <Button
                onClick={handleProcessReturn}
                disabled={processInvoiceReturn.isPending || !selectedReturnItem || !returnQuantity || !returnRefundAmount}
                className="h-10 bg-rose-600 hover:bg-rose-700"
              >
                {processInvoiceReturn.isPending ? 'Sedang Memproses...' : 'Process Return'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Adjustment Modal */}
      {showRefundModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
              <div>
                <CardTitle>Adjust Price</CardTitle>
                <CardDescription className="mt-2">
                  Invois: <span className="font-semibold text-foreground">{invoice?.invoice_number}</span>
                </CardDescription>
                <CardDescription>
                  Final Paid: <span className="font-semibold text-foreground">{formatCurrency(financialSummary.finalTotal || 0)}</span>
                </CardDescription>
              </div>
              <button
                onClick={closeRefundModal}
                className="text-gray-500 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Warning */}
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex gap-3">
                <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800">
                  <p className="font-medium">Maklumat Pelarasan</p>
                  <p className="mt-1">Pelarasan harga akan mengurangkan hasil invois dan baki dompet. Amaun mestilah {'<='} RM{financialSummary.finalTotal.toFixed(2)}</p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Jenis Adjustment *</label>
                <select
                  value={refundType}
                  onChange={(e) => setRefundType(e.target.value)}
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="goodwill">Goodwill (Gerak Budi / Diskaun)</option>
                  <option value="correction">Correction (Pembetulan)</option>
                  <option value="cancel">Cancel (Pembatalan)</option>
                  <option value="return" disabled>Return (guna butang Return Item)</option>
                </select>
                <p className="text-xs text-gray-600">
                  Jenis adjustment wajib dipilih sebelum simpan.
                </p>
              </div>

              {/* Adjustment Amount */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Amaun Pelarasan (RM) *</label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max={financialSummary.finalTotal || 0}
                  placeholder="0.00"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="h-10"
                />
                <p className="text-xs text-gray-600">
                  Maksimum: RM{financialSummary.finalTotal.toFixed(2)}
                </p>
              </div>

              {/* Adjustment Reason */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Sebab Pelarasan (Pilihan)</label>
                <select
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Pilih sebab pelarasan (opsyenal)</option>
                  <option value="Price Correction">Pembetulan Harga</option>
                  <option value="Courtesy">Gerak Budi / Diskaun</option>
                  <option value="Defect Compensation">Kompensasi Kerosakan</option>
                  <option value="Shipping Compensation">Kompensasi Penghantaran</option>
                  <option value="Other">Lain-lain</option>
                </select>
              </div>

              {/* Optional Notes */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Catatan (Pilihan)</label>
                <Input
                  placeholder="Masukkan catatan tambahan..."
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                  className="h-10"
                />
              </div>
            </CardContent>

            <div className="border-t p-4 flex gap-3 justify-end">
              <Button
                variant="outline"
                onClick={closeRefundModal}
                disabled={processRefund.isPending}
                className="h-10"
              >
                Batal
              </Button>
              <Button
                onClick={handleProcessRefund}
                disabled={processRefund.isPending || !refundAmount || !refundType}
                className="bg-amber-600 hover:bg-amber-700 h-10"
              >
                {processRefund.isPending ? 'Sedang Memproses...' : 'Simpan Pelarasan'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Courier Paid Modal */}
      {showCourierPaidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
              <div>
                <CardTitle>Mark Courier Paid</CardTitle>
                <CardDescription className="mt-2">
                  Invois: <span className="font-semibold text-foreground">{invoice?.invoice_number}</span>
                </CardDescription>
                <CardDescription>
                  Shipment: <span className="font-semibold text-foreground">{shipment?.id || invoice?.shipment_id || '-'}</span>
                </CardDescription>
              </div>
              <button
                onClick={() => setShowCourierPaidModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Kos Courier (RM) *</label>
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={courierPaidCost}
                  onChange={(event) => {
                    setCourierPaidCost(event.target.value);
                    if (courierPaidCostError) {
                      setCourierPaidCostError('');
                    }
                  }}
                  onBlur={() => {
                    validateCourierPaidCostInput({ commitDisplay: true });
                  }}
                  className="h-10"
                />
                {courierPaidCostError && (
                  <p className="text-xs text-red-600">{courierPaidCostError}</p>
                )}
                <p className="text-xs text-gray-600">
                  Nilai ini akan ditolak dari dompet Business dan direkod sebagai expense.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Tarikh Bayaran *</label>
                <Input
                  type="datetime-local"
                  value={courierPaidDate}
                  onChange={(event) => {
                    setCourierPaidDate(event.target.value);
                    if (courierPaidDateError) {
                      setCourierPaidDateError('');
                    }
                  }}
                  onBlur={() => {
                    validateCourierPaidDateInput();
                  }}
                  className="h-10"
                />
                {courierPaidDateError && (
                  <p className="text-xs text-red-600">{courierPaidDateError}</p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Catatan (Pilihan)</label>
                <textarea
                  value={courierPaidNotes}
                  onChange={(event) => {
                    setCourierPaidNotes(event.target.value);
                    if (courierPaidNotesError) {
                      setCourierPaidNotesError('');
                    }
                  }}
                  onBlur={() => {
                    validateCourierPaidNotesInput({ normalize: true });
                  }}
                  maxLength={SHIPMENT_NOTES_MAX_LENGTH}
                  rows={3}
                  className="flex w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Contoh: Bayar di kaunter J&T"
                />
                {courierPaidNotesError && (
                  <p className="text-xs text-red-600">{courierPaidNotesError}</p>
                )}
              </div>
            </CardContent>
            <div className="flex justify-end gap-3 border-t p-4">
              <Button
                variant="outline"
                onClick={() => setShowCourierPaidModal(false)}
                disabled={isMarkingCourierPaid}
                className="h-10"
              >
                Batal
              </Button>
              <Button
                onClick={handleMarkCourierPaid}
                disabled={
                  isMarkingCourierPaid
                  || Boolean(courierPaidCostError)
                  || Boolean(courierPaidDateError)
                  || Boolean(courierPaidNotesError)
                  || courierPaidCost.trim() === ''
                  || courierPaidDate.trim() === ''
                }
                className="h-10"
              >
                {isMarkingCourierPaid ? 'Sedang Memproses...' : 'Sahkan Bayaran'}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default InvoiceDetailsPage;

