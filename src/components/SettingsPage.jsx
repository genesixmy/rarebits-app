import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ProfileSettings from '@/components/ProfileSettings';
import CategorySettings from '@/components/CategorySettings';
import InvoiceSettings from '@/components/InvoiceSettings';
import ShippingSettings from '@/components/ShippingSettings';
import BusinessSettings from '@/components/BusinessSettings';
import PlatformFeeSettings from '@/components/PlatformFeeSettings';
import DataSafetySettings from '@/components/DataSafetySettings';
import { User, Tag, FileText, Store, ShieldCheck, Building2, Truck } from 'lucide-react';
import { ProfileFormProvider } from '@/contexts/ProfileFormContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { Button } from '@/components/ui/button';

const tabs = [
  ['profile', 'Profil Akaun', User],
  ['business', 'Profil Perniagaan', Building2],
  ['categories', 'Kategori', Tag],
  ['sales-channel', 'Caj Platform', Store],
  ['shipping', 'Penghantaran', Truck],
  ['invoice', 'Invois & Resit', FileText],
  ['data-safety', 'Keselamatan Data', ShieldCheck],
];

const sharedTabs = ['business', 'shipping', 'invoice'];

// These forms share one row. Keep visited forms mounted so switching tabs preserves edits.
function SharedSettings({ userId, active, navigate }) {
  const { settings, isLoading, loadError, refetch, saveSettings, isSaving } = useInvoiceSettings(userId);
  const [visited, setVisited] = useState({});
  useEffect(() => {
    if (sharedTabs.includes(active)) setVisited(previous => ({ ...previous, [active]: true }));
  }, [active]);
  return sharedTabs.map(tab => (
    <TabsContent key={tab} value={tab} forceMount={visited[tab]} className="mt-6 data-[state=inactive]:hidden">
      {isLoading ? <p role="status">Memuatkan tetapan…</p> : loadError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          Tetapan tidak dapat dimuatkan.
          <Button variant="outline" onClick={() => refetch()}>Cuba lagi</Button>
        </div>
      ) : tab === 'business' ? (
        <BusinessSettings userId={userId} settings={settings} saveSettings={saveSettings} isSaving={isSaving} />
      ) : tab === 'shipping' ? (
        <ShippingSettings settings={settings} saveSettings={saveSettings} isSaving={isSaving} />
      ) : (
        <InvoiceSettings userId={userId} settings={settings} saveSettings={saveSettings} isSaving={isSaving}
          onEditBusiness={() => navigate('business')} />
      )}
    </TabsContent>
  ));
}

const SettingsPage = ({ user, categories, onUpdateCategories, onUpdateProfile }) => {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const active = tabs.some(([key]) => key === requested) ? requested : 'profile';
  const navigate = value => {
    const next = new URLSearchParams(params);
    next.set('tab', value);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <h1 className="page-title">Tetapan</h1>
      <Tabs value={active} onValueChange={navigate} className="w-full">
        <TabsList aria-label="Tetapan" className="!grid w-full !h-auto grid-cols-2 gap-1 rounded-xl border border-primary/20 bg-white p-1 sm:grid-cols-4 2xl:grid-cols-7">
          {tabs.map(([key, title, Icon]) => (
            <TabsTrigger key={key} value={key} className="min-h-11 min-w-0 gap-2 whitespace-normal rounded-lg border border-transparent px-1 text-xs hover:border-primary/40 hover:bg-white data-[state=active]:border-primary/20 data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary sm:text-sm">
              <Icon className="h-4 w-4 shrink-0" /> {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="profile" className="mt-6">
          <ProfileFormProvider userId={user.id}>
            <ProfileSettings user={user} onUpdateProfile={onUpdateProfile} />
          </ProfileFormProvider>
        </TabsContent>
        <SharedSettings key={user.id} userId={user.id} active={active} navigate={navigate} />
        <TabsContent value="categories" className="mt-6">
          <CategorySettings categories={categories} onUpdate={onUpdateCategories} userId={user.id} />
        </TabsContent>
        <TabsContent value="sales-channel" className="mt-6">
          <PlatformFeeSettings userId={user.id} />
        </TabsContent>
        <TabsContent value="data-safety" className="mt-6">
          <DataSafetySettings />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default SettingsPage;
