import { usePluginPreferences } from './usePluginPreferences';
import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { getPluginAccessState } from '@/plugins/runtime/pluginRuntime';

const accessMessageMap = {
  inactive: 'Plugin ini dinyahaktifkan untuk akaun anda. Aktifkan semula di Plugin Center.',
  not_found: 'Plugin tidak dijumpai dalam registry.',
  disabled: 'Plugin ini dimatikan (kill switch aktif).',
  coming_soon: 'Plugin ini belum dibuka untuk penggunaan.',
  purchase_required: 'Plugin ini memerlukan pembelian sebelum akses.',
  denied: 'Akses plugin disekat.',
};

const PluginUnavailablePage = ({ pluginSlug }) => {
  const accessState = getPluginAccessState(pluginSlug);
  const pluginName = accessState.plugin?.name || 'Plugin';
  const { ready, isError, refetch } = usePluginPreferences();
  if (isError) return (
    <div role="alert">
      <p>Gagal memuatkan tetapan plugin.</p>
      <Button className="mt-3" onClick={() => refetch()}>Cuba lagi</Button>
    </div>
  );
  if (!ready) return <p role="status">Memuatkan tetapan plugin…</p>;
  const reason = accessState.canAccess ? 'inactive' : accessState.reason;
  const message = accessMessageMap[reason] || accessMessageMap.denied;

  return (
    <div className="space-y-5">
      <Button asChild variant="outline" size="sm">
        <Link to="/plugins">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Kembali Ke Plugin Center
        </Link>
      </Button>

      <Card className="border-amber-300">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <CardTitle>{pluginName} tidak tersedia</CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Data sedia ada dikekalkan.
        </CardContent>
      </Card>
    </div>
  );
};

export default PluginUnavailablePage;

