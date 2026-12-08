
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { X, Save, Upload, Loader2, Image as ImageIcon, Trash2, Plus } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext.jsx';
import { supabase } from '@/lib/customSupabaseClient';
import ClientFormModal from '@/components/clients/ClientFormModal';
import { useItemForm } from '@/contexts/ItemFormContext';
import imageCompression from 'browser-image-compression';

const AddItemForm = ({ item, onSave, onCancel, categories, clients, wallets, onClientAdded, isSaving }) => {
  const { toast } = useToast();
  const { user } = useAuth();
  const { formData, updateFormField, initializeFromItem, handleStatusChange, clearDraft } = useItemForm();
  const [uploading, setUploading] = useState(false);
  const [showClientModal, setShowClientModal] = useState(false);
  const lastInitializedItemIdRef = useRef(null);

  // Initialize form when item prop changes (opening edit modal)
  // ALWAYS initialize from server data first - this ensures details load immediately
  // ItemFormContext will override with draft data if it exists
  useLayoutEffect(() => {
    if (!item) {
      console.log('[AddItemForm] New item, initializing from null');
      initializeFromItem(null);
      lastInitializedItemIdRef.current = null;
      return;
    }
    
    // Only initialize once per item ID
    if (lastInitializedItemIdRef.current !== item.id) {
      console.log('[AddItemForm] First time opening item:', item.id, '- initializing from server');
      initializeFromItem(item);
      lastInitializedItemIdRef.current = item.id;
    } else {
      console.log('[AddItemForm] Already initialized this item:', item.id);
    }
  }, [item?.id, initializeFromItem]);

  // Log when formData changes to debug rendering
  useEffect(() => {
    console.log('[AddItemForm] formData updated:', {
      id: formData.id,
      name: formData.name,
      image_url: formData.image_url,
      status: formData.status
    });
  }, [formData.id, formData.name, formData.image_url]);

  // CRITICAL: Save form data to sessionStorage AND localStorage whenever it changes
  // This ensures data persists when switching browser tabs
  useEffect(() => {
    console.log('[AddItemForm] Save effect triggered. item:', item?.id, 'formData.name:', formData.name);
    if (item) {
      try {
        // Save to sessionStorage (quick access, cleared on browser close)
        sessionStorage.setItem('rarebit_editing_item', JSON.stringify(item));
        sessionStorage.setItem('rarebit_form_data_backup', JSON.stringify(formData));
        
        // ALSO save to localStorage (persists, used by ItemFormContext)
        const storageKey = `rarebit_item_form_draft_${item.id}`;
        localStorage.setItem(storageKey, JSON.stringify(formData));
        
        // Verify it was saved
        const saved = localStorage.getItem(storageKey);
        console.log(`[AddItemForm] ✅ Saved to localStorage key: ${storageKey}`);
        console.log('[AddItemForm] Saved data:', JSON.parse(saved));
      } catch (error) {
        console.error('[AddItemForm] Error saving to storage:', error);
      }
    } else {
      console.log('[AddItemForm] item is falsy, skipping save');
    }
  }, [formData, item]);

  // Fallback: Use item prop as source of truth for image_url until context updates
  const displayImageUrl = formData.image_url || item?.image_url;


  const platformOptions = [
    'Carousell', 'Shopee', 'TikTok Shop', 'Lazada', 
    'Facebook Marketplace', 'Instagram', 'Mudah.my'
  ];

  const handlePlatformChange = (platform, checked) => {
    updateFormField('platforms', checked 
      ? [...formData.platforms, platform]
      : formData.platforms.filter(p => p !== platform)
    );
  };

  const handleSoldPlatformChange = (platform, checked) => {
    updateFormField('sold_platforms', checked 
      ? [...formData.sold_platforms, platform]
      : formData.sold_platforms.filter(p => p !== platform)
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.costPrice) {
      toast({ title: "Ralat Pengesahan", description: "Sila isi semua medan yang bertanda *.", variant: "destructive" });
      return;
    }
    
    // Strict validation for sold items
    if (formData.status === 'terjual') {
        if (!formData.sellingPrice || !formData.dateSold || !formData.wallet_id) {
            toast({ title: "Ralat Pengesahan Jualan", description: "Untuk item terjual, sila isi Harga Jual, Tarikh Jual, dan pilih Akaun Wallet.", variant: "destructive" });
            return;
        }
    }

    onSave(formData);
    clearDraft();
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files[0];
    if (!file || !user) return;

    setUploading(true);
    const originalSize = (file.size / 1024 / 1024).toFixed(2); // Convert to MB

    try {
      // Compress image before uploading
      const options = {
        maxSizeMB: 0.5, // Max 500 KB
        maxWidthOrHeight: 1024, // Max dimensions
        useWebWorker: true,
        quality: 0.8, // 80% quality for good balance
      };

      const compressedFile = await imageCompression(file, options);
      const compressedSize = (compressedFile.size / 1024 / 1024).toFixed(2); // Convert to MB

      console.log(`[AddItemForm] Image compressed: ${originalSize}MB → ${compressedSize}MB`);

      const fileExt = file.name.split('.').pop();
      const filePath = `${user.id}/${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('item_images')
        .upload(filePath, compressedFile);

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('item_images')
        .getPublicUrl(filePath);

      updateFormField('image_url', urlData.publicUrl);
      toast({
        title: "Gambar berjaya dimuat naik!",
        description: `Dipadatkan: ${originalSize}MB → ${compressedSize}MB`
      });
    } catch (error) {
      toast({ title: "Gagal memuat naik gambar", description: error.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async () => {
    if (!formData.image_url) return;
    const filePath = formData.image_url.split('/item_images/')[1];
    if (!filePath) {
      toast({ title: "Gagal memadam gambar", description: "Path gambar tidak sah.", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      await supabase.storage.from('item_images').remove([filePath]);
      updateFormField('image_url', '');
      toast({ title: "Gambar berjaya dipadam" });
    } catch (error) {
      toast({ title: "Gagal memadam gambar", description: error.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const handleClientChange = (e) => {
    if (e.target.value === 'add_new') {
      setShowClientModal(true);
    } else {
      updateFormField('client_id', e.target.value);
    }
  };

  const handleClientSaved = (newClient) => {
    onClientAdded(newClient);
    updateFormField('client_id', newClient.id);
    setShowClientModal(false);
  };
  
  const isSold = formData.status === 'terjual';

  // Handle form cancellation - clear draft when closing without saving
  const handleCancel = () => {
    console.log('[AddItemForm] Cancel clicked, clearing draft for item:', item?.id);
    
    // Clear from both storage sources immediately (don't rely on context itemId)
    if (item?.id) {
      try {
        // Remove localStorage draft
        const storageKey = `rarebit_item_form_draft_${item.id}`;
        localStorage.removeItem(storageKey);
        console.log(`[AddItemForm.handleCancel] Removed localStorage key: ${storageKey}`);
      } catch (error) {
        console.error('[AddItemForm.handleCancel] Error removing localStorage:', error);
      }
    }
    
    // Remove sessionStorage backup
    try {
      sessionStorage.removeItem('rarebit_form_data_backup');
      console.log('[AddItemForm.handleCancel] Removed sessionStorage backup');
    } catch (error) {
      console.error('[AddItemForm.handleCancel] Error removing sessionStorage:', error);
    }
    
    // Call clearDraft from context as well for consistency
    clearDraft();
    
    // Finally close the form
    onCancel();
  };

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="w-full max-w-3xl">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="gradient-text">{item ? 'Sunting Item' : 'Tambah Item Baharu'}</CardTitle>
              <Button variant="ghost" size="icon" onClick={handleCancel}><X className="w-5 h-5" /></Button>
            </CardHeader>
            <CardContent className="max-h-[80vh] overflow-y-auto pr-2">
              <form onSubmit={handleSubmit} className="space-y-6 pr-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Nama Item *</label>
                    <Input value={formData.name} onChange={(e) => updateFormField('name', e.target.value)} placeholder="cth: DX Gokaioh" required />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Kategori *</label>
                    <Select value={formData.category} onChange={(e) => updateFormField('category', e.target.value)}>
                      {categories && categories.length > 0 ? (
                          categories.map(cat => (
                              <option key={cat.id} value={cat.name}>{cat.name}</option>
                          ))
                      ) : (
                          <option value="" disabled>Tiada kategori. Sila tambah di Tetapan.</option>
                      )}
                    </Select>
                  </div>
                   <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Harga Kos *</label>
                    <div className="relative"><span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-primary font-medium">RM</span><Input type="number" step="0.01" min="0" value={formData.costPrice} onChange={(e) => updateFormField('costPrice', e.target.value)} placeholder="0.00" className="pl-12" required /></div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Kuantiti (Stock) *</label>
                    <Input type="number" min="1" step="1" value={formData.quantity} onChange={(e) => updateFormField('quantity', parseInt(e.target.value) || 1)} placeholder="1" required />
                  </div>
                   <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Tarikh Beli *</label>
                    <Input type="date" value={formData.dateBought} onChange={(e) => updateFormField('dateBought', e.target.value)} required />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Harga Jual *</label>
                    <div className="relative"><span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-primary font-medium">RM</span><Input type="number" step="0.01" min="0" value={formData.sellingPrice} onChange={(e) => updateFormField('sellingPrice', e.target.value)} placeholder="0.00" className="pl-12" required /></div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Status</label>
                    <Select value={formData.status} onChange={(e) => handleStatusChange(e.target.value)}>
                      <option value="tersedia">Tersedia</option>
                      <option value="reserved">Reserved</option>
                      <option value="terjual">Terjual</option>
                    </Select>
                  </div>

                  {isSold && (
                    <>
                       <div>
                        <label className="block text-sm font-medium text-muted-foreground mb-2">Tarikh Jual *</label>
                        <Input type="date" value={formData.dateSold} onChange={(e) => updateFormField('dateSold', e.target.value)} required={isSold} />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-muted-foreground mb-2">Akaun Wallet (Perniagaan) *</label>
                        <Select value={formData.wallet_id} onChange={(e) => updateFormField('wallet_id', e.target.value)} required={isSold}>
                          <option value="">-- Sila pilih akaun --</option>
                          {wallets && wallets.length > 0 ? (
                              wallets.map(wallet => (
                                  <option key={wallet.id} value={wallet.id}>{wallet.name}</option>
                              ))
                          ) : (
                              <option value="" disabled>Tiada akaun perniagaan.</option>
                          )}
                        </Select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-muted-foreground mb-2">Pelanggan (Pilihan)</label>
                        <Select value={formData.client_id} onChange={handleClientChange}>
                          <option value="">Tiada Pelanggan</option>
                          {clients && clients.map(client => (
                            <option key={client.id} value={client.id}>{client.name}</option>
                          ))}
                          <option value="add_new" className="font-bold text-primary">
                            + Tambah Pelanggan Baharu
                          </option>
                        </Select>
                      </div>
                    </>
                  )}


                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-muted-foreground mb-2">Gambar Item</label>
                    {displayImageUrl ? (
                      <div className="relative group w-48 h-48">
                        <img src={displayImageUrl} alt="Pratonton item" className="w-full h-full object-cover rounded-md border" />
                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button type="button" variant="destructive" size="icon" onClick={removeImage} disabled={uploading}>
                            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-32 border-2 border-dashed rounded-md flex flex-col items-center justify-center">
                        {uploading ? (
                          <Loader2 className="w-8 h-8 animate-spin text-primary" />
                        ) : (
                          <>
                            <ImageIcon className="w-8 h-8 text-muted-foreground mb-2" />
                            <Button type="button" variant="link" asChild><label htmlFor="image-upload" className="cursor-pointer">Muat Naik Gambar</label></Button>
                            <Input id="image-upload" type="file" className="hidden" accept="image/png, image/jpeg, image/webp" onChange={handleImageUpload} />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-muted-foreground mb-3">Platform Jualan (Tempat Iklan)</label>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      {platformOptions.map((platform) => (
                        <div key={platform} className="flex items-center space-x-2">
                          <Checkbox id={platform} checked={formData.platforms.includes(platform)} onCheckedChange={(checked) => handlePlatformChange(platform, checked)} />
                          <label htmlFor={platform} className="text-sm font-medium leading-none">{platform}</label>
                        </div>
                      ))}
                    </div>
                  </div>
                  {isSold && (
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-muted-foreground mb-3">Platform Tempat Terjual</label>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        {formData.platforms.map((platform) => (
                          <div key={`sold-${platform}`} className="flex items-center space-x-2">
                            <Checkbox id={`sold-${platform}`} checked={formData.sold_platforms.includes(platform)} onCheckedChange={(checked) => handleSoldPlatformChange(platform, checked)} />
                            <label htmlFor={`sold-${platform}`} className="text-sm font-medium leading-none">{platform}</label>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex gap-3 pt-4">
                  <Button type="submit" className="flex-1 brand-gradient brand-gradient-hover" disabled={isSaving || uploading}>
                    {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                    <span className="whitespace-nowrap">{item ? 'Kemas Kini' : 'Tambah'}</span>
                  </Button>
                  <Button type="button" variant="destructive" onClick={handleCancel} className="sm:w-auto sm:flex-1" disabled={isSaving || uploading}>
                    <X className="w-4 h-4 sm:hidden" />
                    <span className="hidden sm:inline">Batal</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>
      {showClientModal && (
        <ClientFormModal 
          onSave={handleClientSaved}
          onCancel={() => {
            setShowClientModal(false);
            updateFormField('client_id', '');
          }}
        />
      )}
    </>
  );
};

export default AddItemForm;
