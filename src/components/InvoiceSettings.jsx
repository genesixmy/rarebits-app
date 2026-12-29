import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SwitchToggle } from '@/components/ui/switch-toggle';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, Save } from 'lucide-react';
import { DEFAULT_INVOICE_SETTINGS } from '@/hooks/useInvoiceSettings';
import { BusinessSummary } from '@/components/BusinessSettings';

const normalizeTextValue = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const isValidHttpUrl = (value) => {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (_error) {
    return false;
  }
};

const normalizeQrMode = (mode, qrUrl) => {
  const normalizedMode = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  if (normalizedMode === 'none' || normalizedMode === 'url') return normalizedMode;
  return normalizeTextValue(qrUrl) ? 'url' : 'none';
};

const extractCatalogCodeFromUrl = (value) => {
  if (typeof value !== 'string' || value.trim().length === 0) return '';
  try {
    const parsed = new URL(value.trim());
    const matched = parsed.pathname.match(/^\/(?:cat|c)\/([^/]+)\/?$/i);
    return matched?.[1] || '';
  } catch (_error) {
    return '';
  }
};

const mapSettingsToForm = (settings) => ({
  footer_notes: settings?.footer_notes || '',
  show_logo_a4: settings?.show_logo_a4 ?? settings?.show_logo ?? true,
  show_logo_thermal: settings?.show_logo_thermal ?? false,
  show_logo_paperang: settings?.show_logo_paperang ?? false,
  qr_enabled_a4: settings?.qr_enabled_a4 ?? false,
  qr_enabled_thermal: settings?.qr_enabled_thermal ?? false,
  qr_enabled_paperang: settings?.qr_enabled_paperang ?? false,
  qr_mode: normalizeQrMode(settings?.qr_mode, settings?.qr_url),
  qr_label: settings?.qr_label || DEFAULT_INVOICE_SETTINGS.qr_label,
  qr_url: settings?.qr_url || '',
  thermal_show_address: settings?.thermal_show_address ?? false,
  thermal_show_phone: settings?.thermal_show_phone ?? true,
  thermal_show_email: settings?.thermal_show_email ?? false,
  thermal_show_website: settings?.thermal_show_website ?? true,
  show_generated_by: settings?.show_generated_by ?? true,
  show_generated_by_a4: settings?.show_generated_by_a4 ?? settings?.show_generated_by ?? true,
  show_generated_by_thermal: settings?.show_generated_by_thermal ?? false,
  show_generated_by_paperang: settings?.show_generated_by_paperang ?? false,
});

const InvoiceSettings = ({ userId, settings, saveSettings, isSaving, onEditBusiness }) => {
  const { toast } = useToast();
  const [draft, setDraft] = useState(null);
  const formData = draft || mapSettingsToForm(settings);
  const initialCode = extractCatalogCodeFromUrl(settings.qr_url);
  const [qrUrlSource, setQrUrlSource] = useState(initialCode ? 'catalog' : 'custom');
  const [selectedCatalogCode, setSelectedCatalogCode] = useState(initialCode);

  const { data: catalogLinks = [], isLoading: isCatalogLinksLoading } = useQuery({
    queryKey: ['catalog-links-for-qr', userId],
    queryFn: async () => {
      if (!userId) return [];

      const { data, error } = await supabase
        .from('catalogs')
        .select('id, title, public_code')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        if (error.code === '42P01') return [];
        throw error;
      }

      return Array.isArray(data) ? data : [];
    },
    enabled: !!userId,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const catalogLinkOptions = useMemo(
    () => catalogLinks.map((catalog) => ({
      ...catalog,
      url: `${window.location.origin}/cat/${catalog.public_code}`,
    })),
    [catalogLinks]
  );

  const isQrDisabled = formData.qr_mode === 'none';
  const qrUrlError = useMemo(() => {
    if (isQrDisabled) return '';
    if (!formData.qr_url || formData.qr_url.trim().length === 0) return '';
    return isValidHttpUrl(formData.qr_url)
      ? ''
      : 'URL tidak sah. Guna format penuh seperti https://example.com';
  }, [formData.qr_url, isQrDisabled]);
  const qrCatalogError = useMemo(() => {
    if (isQrDisabled) return '';
    if (qrUrlSource !== 'catalog') return '';
    if (catalogLinkOptions.length === 0) return 'Belum ada link katalog. Cipta katalog dahulu.';
    if (!selectedCatalogCode) return 'Sila pilih satu link katalog.';
    if (!catalogLinkOptions.some((option) => option.public_code === selectedCatalogCode)) {
      return 'Link katalog dipilih tidak ditemui.';
    }
    return '';
  }, [catalogLinkOptions, isQrDisabled, qrUrlSource, selectedCatalogCode]);
  const setField = (field, value) => {
    setDraft(previous => ({ ...(previous || formData), [field]: value }));
  };

  const buildSavePayload = (baseData) => ({
    show_logo_a4: Boolean(baseData.show_logo_a4),
    show_logo_thermal: Boolean(baseData.show_logo_thermal),
    show_logo_paperang: Boolean(baseData.show_logo_paperang),
    qr_enabled_a4: Boolean(baseData.qr_enabled_a4),
    qr_enabled_thermal: Boolean(baseData.qr_enabled_thermal),
    qr_enabled_paperang: Boolean(baseData.qr_enabled_paperang),
    qr_mode: normalizeQrMode(baseData.qr_mode, baseData.qr_url),
    qr_label: normalizeTextValue(baseData.qr_label) || DEFAULT_INVOICE_SETTINGS.qr_label,
    qr_url: normalizeTextValue(baseData.qr_url),
    thermal_show_address: Boolean(baseData.thermal_show_address),
    thermal_show_phone: Boolean(baseData.thermal_show_phone),
    thermal_show_email: Boolean(baseData.thermal_show_email),
    thermal_show_website: Boolean(baseData.thermal_show_website),
    footer_notes: normalizeTextValue(baseData.footer_notes),
    show_generated_by: Boolean(baseData.show_generated_by_a4),
    show_generated_by_a4: Boolean(baseData.show_generated_by_a4),
    show_generated_by_thermal: Boolean(baseData.show_generated_by_thermal),
    show_generated_by_paperang: Boolean(baseData.show_generated_by_paperang),
  });

  const handleSave = async (event) => {
    event.preventDefault();
    if (!isQrDisabled && qrCatalogError) {
      toast({
        variant: 'destructive',
        title: 'Pilihan URL QR tidak lengkap',
        description: qrCatalogError,
      });
      return;
    }
    if (!isQrDisabled && qrUrlError) {
      toast({
        variant: 'destructive',
        title: 'URL QR tidak sah',
        description: qrUrlError,
      });
      return;
    }
    try {
      await saveSettings(buildSavePayload(formData));
      setDraft(null);
      toast({ title: 'Tetapan invois berjaya disimpan' });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Gagal menyimpan tetapan invois',
        description: error.message,
      });
    }
  };

  const handleQrModeChange = (nextModeRaw) => {
    const nextMode = nextModeRaw === 'none' ? 'none' : 'url';
    setField('qr_mode', nextMode);

    if (nextMode === 'url' && qrUrlSource === 'catalog') {
      const fallbackCode = selectedCatalogCode || catalogLinkOptions[0]?.public_code || '';
      setSelectedCatalogCode(fallbackCode);
      const selectedOption = catalogLinkOptions.find((option) => option.public_code === fallbackCode);
      if (selectedOption?.url) {
        setField('qr_url', selectedOption.url);
      }
    }
  };

  const handleQrSourceChange = (source) => {
    const nextSource = source === 'catalog' ? 'catalog' : 'custom';
    setQrUrlSource(nextSource);

    if (nextSource === 'catalog') {
      const fallbackCode = selectedCatalogCode || catalogLinkOptions[0]?.public_code || '';
      setSelectedCatalogCode(fallbackCode);
      const selectedOption = catalogLinkOptions.find((option) => option.public_code === fallbackCode);
      setField('qr_url', selectedOption?.url || '');
    }
  };

  const handleCatalogLinkChange = (publicCode) => {
    setSelectedCatalogCode(publicCode);
    const selectedOption = catalogLinkOptions.find((option) => option.public_code === publicCode);
    setField('qr_url', selectedOption?.url || '');
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <BusinessSummary settings={settings} onEdit={onEditBusiness} />
      <fieldset disabled={isSaving} className="min-w-0 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Invois &amp; Resit</CardTitle>
            <CardDescription>Tetapan cetakan untuk A4, Thermal, dan Paperang.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-semibold text-foreground">A4 Template</p>
                <p className="text-xs text-muted-foreground">Tetapan khusus untuk cetakan invois A4.</p>
              </div>
              <div className="flex items-start gap-3 rounded-lg border p-3">
                <SwitchToggle
                  id="show-logo-a4"
                  checked={formData.show_logo_a4}
                  onCheckedChange={(checked) => setField('show_logo_a4', checked === true)}
                />
                <div>
                  <label htmlFor="show-logo-a4" className="text-sm font-medium text-foreground">
                    Papar logo pada A4
                  </label>
                  <p className="text-xs text-muted-foreground">Sesuai untuk letterhead profesional.</p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border p-3">
                <SwitchToggle
                  id="show-generated-by-a4"
                  checked={formData.show_generated_by_a4}
                  onCheckedChange={(checked) => setField('show_generated_by_a4', checked === true)}
                />
                <div>
                  <label htmlFor="show-generated-by-a4" className="text-sm font-medium text-foreground">
                    Papar "Generated by RareBits" pada A4
                  </label>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border p-3">
                <SwitchToggle
                  id="qr-enabled-a4"
                  checked={formData.qr_enabled_a4}
                  onCheckedChange={(checked) => setField('qr_enabled_a4', checked === true)}
                />
                <div>
                  <label htmlFor="qr-enabled-a4" className="text-sm font-medium text-foreground">
                    Papar QR pada A4
                  </label>
                  <p className="text-xs text-muted-foreground">QR akan diletak di bahagian bawah kanan dokumen A4.</p>
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Thermal Template</p>
                <p className="text-xs text-muted-foreground">Tetapan khusus untuk cetakan thermal.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="show-logo-thermal"
                    checked={formData.show_logo_thermal}
                    onCheckedChange={(checked) => setField('show_logo_thermal', checked === true)}
                  />
                  <label htmlFor="show-logo-thermal" className="text-sm font-medium text-foreground">
                    Logo pada Thermal
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="qr-enabled-thermal"
                    checked={formData.qr_enabled_thermal}
                    onCheckedChange={(checked) => setField('qr_enabled_thermal', checked === true)}
                  />
                  <label htmlFor="qr-enabled-thermal" className="text-sm font-medium text-foreground">
                    QR pada Thermal
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="thermal-show-address"
                    checked={formData.thermal_show_address}
                    onCheckedChange={(checked) => setField('thermal_show_address', checked === true)}
                  />
                  <label htmlFor="thermal-show-address" className="text-sm font-medium text-foreground">
                    Papar alamat
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="thermal-show-phone"
                    checked={formData.thermal_show_phone}
                    onCheckedChange={(checked) => setField('thermal_show_phone', checked === true)}
                  />
                  <label htmlFor="thermal-show-phone" className="text-sm font-medium text-foreground">
                    Papar telefon
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="thermal-show-email"
                    checked={formData.thermal_show_email}
                    onCheckedChange={(checked) => setField('thermal_show_email', checked === true)}
                  />
                  <label htmlFor="thermal-show-email" className="text-sm font-medium text-foreground">
                    Papar emel
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="thermal-show-website"
                    checked={formData.thermal_show_website}
                    onCheckedChange={(checked) => setField('thermal_show_website', checked === true)}
                  />
                  <label htmlFor="thermal-show-website" className="text-sm font-medium text-foreground">
                    Papar website
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="show-generated-by-thermal"
                    checked={formData.show_generated_by_thermal}
                    onCheckedChange={(checked) => setField('show_generated_by_thermal', checked === true)}
                  />
                  <label htmlFor="show-generated-by-thermal" className="text-sm font-medium text-foreground">
                    Generated by (Thermal)
                  </label>
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Paperang Template</p>
                <p className="text-xs text-muted-foreground">Tetapan khusus untuk export Paperang.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="show-logo-paperang"
                    checked={formData.show_logo_paperang}
                    onCheckedChange={(checked) => setField('show_logo_paperang', checked === true)}
                  />
                  <label htmlFor="show-logo-paperang" className="text-sm font-medium text-foreground">
                    Logo pada Paperang
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <SwitchToggle
                    id="qr-enabled-paperang"
                    checked={formData.qr_enabled_paperang}
                    onCheckedChange={(checked) => setField('qr_enabled_paperang', checked === true)}
                  />
                  <label htmlFor="qr-enabled-paperang" className="text-sm font-medium text-foreground">
                    QR pada Paperang
                  </label>
                </div>
                <div className="flex items-start gap-3 rounded-lg border p-3 md:col-span-2">
                  <SwitchToggle
                    id="show-generated-by-paperang"
                    checked={formData.show_generated_by_paperang}
                    onCheckedChange={(checked) => setField('show_generated_by_paperang', checked === true)}
                  />
                  <label htmlFor="show-generated-by-paperang" className="text-sm font-medium text-foreground">
                    Generated by (Paperang)
                  </label>
                </div>
              </div>

              <p className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                Maklumat telefon/website/emel/alamat untuk Paperang ikut tetapan Thermal di atas.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Kandungan QR</CardTitle>
            <CardDescription>Tetapan ini dikongsi untuk A4, Thermal, dan Paperang.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label htmlFor="qr-mode" className="mb-1 block text-sm font-medium text-muted-foreground">
                Kandungan QR
              </label>
              <Select
                id="qr-mode"
                value={formData.qr_mode || 'none'}
                onChange={(event) => handleQrModeChange(event.target.value)}
              >
                <option value="none">Tiada (Jangan letak QR)</option>
                <option value="url">Pautan (URL)</option>
              </Select>
            </div>

            {isQrDisabled ? (
              <p className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                QR tidak akan dipaparkan pada resit.
              </p>
            ) : (
              <>
                <div>
                  <label htmlFor="qr-label" className="mb-1 block text-sm font-medium text-muted-foreground">
                    Label QR
                  </label>
                  <Input
                    id="qr-label"
                    value={formData.qr_label}
                    onChange={(event) => setField('qr_label', event.target.value)}
                    placeholder="Scan untuk lihat katalog"
                  />
                </div>
                <div>
                  <label htmlFor="qr-url-source" className="mb-1 block text-sm font-medium text-muted-foreground">
                    Sumber URL QR
                  </label>
                  <Select
                    id="qr-url-source"
                    value={qrUrlSource}
                    onChange={(event) => handleQrSourceChange(event.target.value)}
                  >
                    <option value="custom">Custom URL</option>
                    <option value="catalog" disabled={catalogLinkOptions.length === 0}>
                      Link Katalog Sedia Ada
                    </option>
                  </Select>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Hanya satu pilihan boleh digunakan pada satu masa.
                  </p>
                </div>
                <div>
                  <label htmlFor="qr-catalog-link" className="mb-1 block text-sm font-medium text-muted-foreground">
                    Pilih Link Katalog
                  </label>
                  <Select
                    id="qr-catalog-link"
                    value={selectedCatalogCode}
                    onChange={(event) => handleCatalogLinkChange(event.target.value)}
                    disabled={qrUrlSource !== 'catalog' || catalogLinkOptions.length === 0}
                  >
                    <option value="">
                      {isCatalogLinksLoading ? 'Memuatkan link katalog...' : 'Pilih link katalog'}
                    </option>
                    {catalogLinkOptions.map((option) => (
                      <option key={option.id} value={option.public_code}>
                        {option.title || 'Katalog'} - {option.public_code}
                      </option>
                    ))}
                  </Select>
                  {qrCatalogError ? (
                    <p className="mt-1 text-xs text-red-600">{qrCatalogError}</p>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Jika pilih katalog, URL QR auto ikut link katalog terpilih.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="qr-url" className="mb-1 block text-sm font-medium text-muted-foreground">
                    URL QR
                  </label>
                  <Input
                    id="qr-url"
                    value={formData.qr_url}
                    onChange={(event) => setField('qr_url', event.target.value)}
                    placeholder="https://rarebits.my/catalog/xyz"
                    disabled={qrUrlSource !== 'custom'}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Contoh: https://rarebits.my/catalog/xyz atau https://wa.me/60123456789?text=Hai
                  </p>
                  {qrUrlError && <p className="mt-1 text-xs text-red-600">{qrUrlError}</p>}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nota kaki</CardTitle>
            <CardDescription>Nota ini boleh dipaparkan pada invois, resit dan katalog aktif.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label htmlFor="footer-notes" className="mb-1 block text-sm font-medium text-muted-foreground">
                Nota kaki dokumen
              </label>
              <textarea
                id="footer-notes"
                value={formData.footer_notes}
                onChange={(event) => setField('footer_notes', event.target.value)}
                placeholder="Contoh: Barangan yang dijual tidak boleh dipulangkan."
                className="min-h-[110px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" className="brand-gradient brand-gradient-hover text-white" disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Simpan tetapan cetakan
          </Button>
        </div>
      </fieldset>
    </form>
  );
};

export default InvoiceSettings;
