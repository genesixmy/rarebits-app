import { canConfigure, usePluginPreferences } from '@/plugins/runtime/usePluginPreferences';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import React from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Puzzle, ShieldCheck, ArrowRight } from 'lucide-react';
import { getAvailablePlugins } from '@/plugins/runtime/pluginRuntime';
import { PLUGIN_STATUS, PLUGIN_STATUS_LABEL } from '@/plugins/shared/pluginLifecycle';

const statusClassMap = {
  [PLUGIN_STATUS.COMING_SOON]: 'border-amber-300 bg-amber-50 text-amber-700',
  [PLUGIN_STATUS.AVAILABLE]: 'border-cyan-300 bg-cyan-50 text-cyan-700',
  [PLUGIN_STATUS.ENABLED]: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  [PLUGIN_STATUS.DISABLED]: 'border-slate-300 bg-slate-100 text-slate-600',
};

const PluginsPage = () => {
  const plugins = getAvailablePlugins();
  const { canManage, ready, isError, refetch, save } = usePluginPreferences();
  const [confirm, setConfirm] = React.useState(null);
  const [saving, setSaving] = React.useState(null);
  const [failed, setFailed] = React.useState(null);
  const update = async (plugin, active) => {
    setSaving(plugin.slug);
    setFailed(null);
    try {
      await save(plugin.slug, active);
    } catch {
      setFailed(plugin.slug);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-primary/20 bg-card p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2 text-primary">
            <Puzzle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="page-title mb-1">Plugin Center</h1>
            <p className="text-sm text-muted-foreground">
              Urus plugin untuk akaun anda. Menyahaktifkan plugin tidak memadam data atau menutup pautan awam.
            </p>
            <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Data dikekalkan
            </div>
          </div>
        </div>
      </div>

      {isError ? (
        <div role="alert">
          <p>Gagal memuatkan tetapan plugin.</p>
          <Button className="mt-3" onClick={() => refetch()}>Cuba lagi</Button>
        </div>
      ) : !ready ? <p role="status">Memuatkan tetapan plugin…</p> : (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {plugins.map((plugin) => (
          <Card key={plugin.id} className="border-primary/20">
            <CardHeader className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">{plugin.name}</CardTitle>
                {!canConfigure(plugin.slug) && (
                  <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${statusClassMap[plugin.status]}`}>
                    {PLUGIN_STATUS_LABEL[plugin.status] || plugin.status}
                  </span>
                )}
              </div>
              <CardDescription>{plugin.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">Version</p>
                <p className="text-sm font-semibold">{plugin.version}</p>
              </div>

              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">Harga</p>
                <p className="text-sm font-semibold">
                  {plugin.price?.amount > 0
                    ? `${plugin.price.currency} ${plugin.price.amount.toFixed(2)}`
                    : (plugin.price?.label || 'Included')}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">Roadmap Dalam Plugin</p>
                <ul className="space-y-1 text-sm text-foreground/90">
                  {plugin.capabilities.map((capability) => (
                    <li key={capability}>- {capability}</li>
                  ))}
                </ul>
              </div>

              {canConfigure(plugin.slug) && (
                <div className="space-y-2">
                  <button
                    type="button"
                    role="switch"
                    aria-label={plugin.name}
                    aria-checked={canManage(plugin.slug)}
                    disabled={!!saving}
                    onClick={() => canManage(plugin.slug) ? setConfirm(plugin) : update(plugin, true)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                  >
                    {saving === plugin.slug ? 'Menyimpan…' : canManage(plugin.slug) ? 'Aktif' : 'Tidak aktif'}
                    <span className={`flex h-6 w-11 rounded-full p-0.5 ${canManage(plugin.slug) ? 'bg-emerald-600' : 'bg-slate-400'}`}>
                      <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${canManage(plugin.slug) ? 'translate-x-5' : ''}`} />
                    </span>
                  </button>
                  {failed === plugin.slug && (
                    <p role="alert" className="text-sm text-destructive">Tetapan gagal disimpan. Sila cuba lagi.</p>
                  )}
                </div>
              )}
              {canManage(plugin.slug) ? (
                <Button asChild className="w-full brand-gradient brand-gradient-hover text-white">
                  <Link to={plugin.route}>
                    Buka Plugin
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              ) : canConfigure(plugin.slug) ? null : (
                <Button type="button" className="w-full" variant="outline" disabled>
                  {plugin.status === PLUGIN_STATUS.COMING_SOON ? 'Coming Soon' : 'Tidak Tersedia'}
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      )}

      <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(null); }}>
        <AlertDialogContent className="w-[calc(100%-2rem)] rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Nyahaktifkan {confirm?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Menu dan akses pengurusan akan ditutup untuk akaun anda. Semua data disimpan dan pautan awam kekal boleh dibuka. Anda boleh mengaktifkan semula plugin ini pada bila-bila masa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => update(confirm, false)}>Nyahaktifkan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {plugins.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Tiada plugin aktif buat masa ini.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};

export default PluginsPage;
