import { usePluginPreferences } from '@/plugins/runtime/usePluginPreferences';
import React from 'react';
import { version } from '../../../package.json';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Home, Package, Receipt, Settings, Users, Wallet, FileText, Link2, Bell, Paperclip, BookOpen, Puzzle, Trophy, Plus } from 'lucide-react';
import { getEnabledPluginSidebarSections } from '@/plugins/runtime/pluginRuntime';

const Sidebar = ({ isSidebarOpen, setSidebarOpen }) => {
  const location = useLocation();
  const normalizePath = (path) => {
    const normalized = String(path || '').trim();
    if (!normalized || normalized === '/') return '/';
    return normalized.replace(/\/+$/, '');
  };

  const matchesRoutePattern = (pathname, pattern) => {
    const normalizedPathname = normalizePath(pathname);
    const normalizedPattern = normalizePath(pattern);

    if (normalizedPattern === '/') {
      return normalizedPathname === '/';
    }

    const pathSegments = normalizedPathname.split('/').filter(Boolean);
    const patternSegments = normalizedPattern.split('/').filter(Boolean);

    if (pathSegments.length !== patternSegments.length) return false;

    return patternSegments.every((segment, index) => (
      segment.startsWith(':') || segment === pathSegments[index]
    ));
  };

  const isPrefixActive = (path) => {
    const normalizedPath = normalizePath(path);
    const normalizedPathname = normalizePath(location.pathname);
    if (normalizedPath === '/') return normalizedPathname === '/';
    return normalizedPathname === normalizedPath || normalizedPathname.startsWith(`${normalizedPath}/`);
  };

  const isExactActive = (path) => normalizePath(location.pathname) === normalizePath(path);

  const isActive = ({ path, activeRoutes = null, activeExcludes = null, matchMode = 'prefix' }) => {
    if (Array.isArray(activeExcludes) && activeExcludes.length > 0) {
      const isExcluded = activeExcludes.some((routePattern) => matchesRoutePattern(location.pathname, routePattern));
      if (isExcluded) return false;
    }

    if (Array.isArray(activeRoutes) && activeRoutes.length > 0) {
      return activeRoutes.some((routePattern) => matchesRoutePattern(location.pathname, routePattern));
    }

    if (matchMode === 'exact') {
      return isExactActive(path);
    }

    return isPrefixActive(path);
  };

  const coreNavItems = [
    { path: '/', label: 'Papan Pemuka', icon: <Home className="w-5 h-5" /> },
    {
      path: '/inventory',
      label: 'Inventori',
      icon: <Package className="w-5 h-5" />,
      children: [
        { path: '/inventory/catalogs', label: 'Katalog', icon: <Link2 className="w-4 h-4" /> },
      ],
    },
    { path: '/sales', label: 'Jualan', icon: <Receipt className="w-5 h-5" /> },
    { path: '/reminders', label: 'Peringatan', icon: <Bell className="w-5 h-5" /> },
    { path: '/invoices', label: 'Invois', icon: <FileText className="w-5 h-5" /> },
    { path: '/clients', label: 'Pelanggan', icon: <Users className="w-5 h-5" /> },
    {
      path: '/wallet',
      label: 'Wallet',
      icon: <Wallet className="w-5 h-5" />,
      children: [
        { path: '/wallet/receipts', label: 'Resit', icon: <Paperclip className="w-4 h-4" /> },
      ],
    },
    { path: '/settings', label: 'Tetapan', icon: <Settings className="w-5 h-5" /> },
  ];

  const { canManage } = usePluginPreferences();
  const pluginSidebarSections = getEnabledPluginSidebarSections().filter(section => canManage(section.pluginSlug));
  const showPluginSections = pluginSidebarSections.length > 0;

  const pluginIconMap = {
    plus: <Plus className="w-4 h-4" />,
    trophy: <Trophy className="w-4 h-4" />,
    users: <Users className="w-4 h-4" />,
    puzzle: <Puzzle className="w-4 h-4" />,
  };

  const renderSectionTitle = (title) => (
    <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">
      {title}
    </p>
  );

  const renderNavButton = ({ path, label, icon, isChild = false, variant = 'core', activeRoutes = null, activeExcludes = null, matchMode = 'prefix' }) => (
    <Button
      asChild
      variant="ghost"
      onClick={() => setSidebarOpen(false)}
      className={cn(
        isChild
          ? "h-10 w-full justify-start gap-2 rounded-lg border border-transparent text-sm transition-colors"
          : "h-12 w-full justify-start gap-3 rounded-lg border border-transparent text-base transition-colors",
        variant === 'system'
          ? (
            isActive({ path, activeRoutes, activeExcludes, matchMode })
              ? "border-primary/30 bg-primary/10 font-semibold text-primary hover:bg-primary/15 hover:text-cyan-700"
              : "border-border/80 text-muted-foreground hover:border-primary/40 hover:bg-white hover:text-primary"
          )
          : (
            isActive({ path, activeRoutes, activeExcludes, matchMode })
              ? "border-primary/20 bg-primary/10 font-semibold text-primary hover:bg-primary/15 hover:text-cyan-700"
              : "text-muted-foreground hover:border-primary/40 hover:bg-white hover:text-primary"
          )
      )}
    >
      <Link to={path}>
        {icon}
        {label}
      </Link>
    </Button>
  );

  return (
    <>
      <aside className={cn(
        "fixed inset-y-0 left-0 z-50 w-64 bg-card transform transition-transform duration-300 ease-in-out md:relative md:translate-x-0",
        isSidebarOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex flex-col h-full">
          <div className="p-6 flex flex-col items-center text-center">
            <h1 className="text-3xl font-bold gradient-text">RAREBITS</h1>
            <p className="text-sm text-muted-foreground mt-1">Sistem Pengurusan Jualan</p>
          </div>
          <nav className="flex-1 overflow-y-auto px-4 py-2">
            <div className="space-y-2">
              {renderSectionTitle('Core Features')}
              {coreNavItems.map((item) => (
                <div key={item.path} className="space-y-1">
                  {renderNavButton({
                    path: item.path,
                    label: item.label,
                    icon: item.icon,
                  })}

                  {Array.isArray(item.children) && item.children.length > 0 ? (
                    <div className="space-y-1 pl-7">
                      {item.children.map((child) => (
                        <div key={child.path}>
                          {renderNavButton({
                            path: child.path,
                            label: child.label,
                            icon: child.icon,
                            isChild: true,
                          })}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            {showPluginSections ? (
              <div className="mt-6 space-y-4 border-t border-border/70 pt-5">
                {pluginSidebarSections.map((section) => (
                  <div key={section.pluginSlug} className="space-y-1">
                    {renderSectionTitle(section.label)}
                    <div className="space-y-1 pl-2">
                      {section.items.map((item) => (
                        <div key={item.key}>
                          {renderNavButton({
                            path: item.route,
                            label: item.label,
                            icon: pluginIconMap[item.icon] || pluginIconMap.puzzle,
                            isChild: true,
                            activeRoutes: item.activeRoutes,
                            activeExcludes: item.activeExcludes,
                            matchMode: 'exact',
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="mt-6 space-y-2 border-t border-border/70 pt-5">
              {renderSectionTitle('Plugins')}
              {renderNavButton({
                path: '/plugins',
                label: 'Plugin Center',
                icon: <Puzzle className="w-5 h-5" />,
                variant: 'system',
                matchMode: 'exact',
              })}
            </div>

            <div className="mt-6 space-y-2 border-t border-border/70 pt-5">
              {renderSectionTitle('Panduan')}
              {renderNavButton({
                path: '/knowledge-base',
                label: 'Panduan',
                icon: <BookOpen className="w-5 h-5" />,
                variant: 'system',
                matchMode: 'exact',
              })}
            </div>
          </nav>
          <div className="p-4 text-center text-xs text-muted-foreground">
            <p className="font-semibold text-sm text-foreground">RareBits Bisness</p>
            <p className="mb-1 mt-0.5 text-[11px] tabular-nums">Versi {version}{import.meta.env.DEV && ' · Dev'}</p>
            <p>© 2025 Genesix MY</p>
            <p>Direka dengan ❤️ oleh Khalid Zainal</p>
          </div>
        </div>
      </aside>
      {isSidebarOpen && <div className="fixed inset-0 bg-black/60 z-40 md:hidden" onClick={() => setSidebarOpen(false)}></div>}
    </>
  );
};

export default Sidebar;
