import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { inventoryRows } from '@/lib/inventoryGroups';
import { ChevronDown, Layers, Trash2, Tag, Wallet, FileText, X, Star, Loader2, Package } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { getAvailableStock, inventoryBadge, inventoryLabels, getItemStock } from '@/lib/inventoryStatus';
import { cn, formatCurrency } from '@/lib/utils';

const ItemCard = ({
  item,
  groupCover,
  variantLabel, publication,
  onEdit,
  onDelete,
  onToggleFavorite,
  isFavoriteUpdating = false,
  isSelectMode = false,
  isSelected = false,
  onSelectToggle,
  index,
  categories = [],
  clients = []
}) => {
  const navigate = useNavigate();
  const { toast } = useToast();

  // Find category color
  const categoryColor = categories.find(cat => cat.name === item.category)?.color || '#e5e7eb';

  const handleDelete = (e) => {
    e.stopPropagation();
    if (window.confirm(`Anda pasti mahu padam "${item.name}"? Tindakan ini tidak boleh diundur.`)) {
      onDelete(item.id);
      toast({
        title: "Item Dipadam",
        description: `${item.name} telah dikeluarkan daripada inventori.`
      });
    }
  };

  const profit = item.status === 'terjual' && item.selling_price ? (parseFloat(item.selling_price) - parseFloat(item.cost_price)) : 0;
  const isLoss = profit < 0;
  const totalQuantity = getItemStock(item);
  const rawReservedQuantity = parseInt(item.quantity_reserved, 10);
  const legacyReservedQuantity = Number.isNaN(rawReservedQuantity) ? 0 : rawReservedQuantity;
  const legacyReservation = (legacyReservedQuantity > 0 || item.reserved_customer_id || item.reserved_customer_name || item.reserved_note)
    ? [{
        quantity_reserved: legacyReservedQuantity || 0,
        customer_id: item.reserved_customer_id || '',
        customer_name: item.reserved_customer_name || '',
        note: item.reserved_note || '',
      }]
    : [];
  const effectiveReservations = Array.isArray(item.inventory_reservations) && item.inventory_reservations.length > 0
    ? item.inventory_reservations
    : legacyReservation;
  const normalizedReservations = effectiveReservations.map((reservation, index) => {
    const quantity = parseInt(reservation.quantity_reserved, 10) || 0;
    const customerId = reservation.customer_id || '';
    const customerName = reservation.customer_name || clients.find(client => client.id === customerId)?.name || '';
    const fallbackName = 'Tanpa pelanggan';
    return {
      quantity,
      customerName: customerName || fallbackName,
    };
  });
  const reservedQuantity = normalizedReservations.reduce((sum, reservation) => sum + reservation.quantity, 0);
  const reservationCount = normalizedReservations.filter(reservation => reservation.quantity > 0).length;
  const availableQuantity = getAvailableStock(item, reservedQuantity);
  const displayStatus = inventoryBadge(item, reservedQuantity);
  const singleBuyerName = reservationCount === 1 ? normalizedReservations.find(reservation => reservation.quantity > 0)?.customerName : '';
  const reservationSummary = reservedQuantity > 0
    ? `Reserved: ${reservedQuantity} unit${reservationCount > 0 ? `, ${reservationCount} tempahan` : ''}`
    : '';
  const reservationTooltip = normalizedReservations
    .filter(reservation => reservation.quantity > 0)
    .map(reservation => `${reservation.customerName}: ${reservation.quantity} unit`)
    .join('\n');
  const sortedMedia = Array.isArray(item.item_media)
    ? [...item.item_media].sort((a, b) => {
        const aPosition = Number.isInteger(a.position) ? a.position : 0;
        const bPosition = Number.isInteger(b.position) ? b.position : 0;
        return aPosition - bPosition;
      })
    : [];
  const coverImageUrl = item.image_url || sortedMedia.find((media) => media.is_cover)?.url || sortedMedia[0]?.url || groupCover || '';
  const isFavorite = Boolean(item.is_favorite);
  const skuValue = (item.sku || '').trim();
  const rackLocationDisplay = (item.rack_location || '').trim() || '–';
  
  // Format prices - ensure no extra decimals or hidden characters
  const costPriceDisplay = formatCurrency(item.cost_price);
  const sellingPriceDisplay = item.selling_price ? formatCurrency(item.selling_price) : null;
  const profitDisplay = formatCurrency(Math.abs(profit));

  const statusClasses = {
    tersedia: 'status-available',
    terjual: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
    partial: 'status-reserved',
    reserved: 'status-reserved'
  };
  const agingDays = Number.isInteger(item.aging_days) ? item.aging_days : null;
  const hasAgingBadge = agingDays !== null && item.aging_status;
  const agingBadgeClasses = {
    aging_risk: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
    slow_moving: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-500/15 dark:text-yellow-300',
    normal: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300',
  };

  const handleCheckboxClick = (e) => {
    e.stopPropagation();
    if (isOutOfStock) return;
    onSelectToggle?.(item, availableQuantity);
  };

  const handleToggleFavorite = (e) => {
    e.stopPropagation();
    if (!onToggleFavorite || isFavoriteUpdating) return;
    onToggleFavorite(item);
  };

  const isOutOfStock = availableQuantity <= 0;
  const unavailableReason = displayStatus === 'reserved' ? 'Semua unit ditempah' : 'Stok habis';

  const handleCardClick = () => {
    if (isSelectMode) {
      if (!isOutOfStock) {
        onSelectToggle?.(item, availableQuantity);
      }
      return;
    }
    onEdit(item);
  };

  const handleQuickSell = (e) => {
    e.stopPropagation();
    if (isOutOfStock) return;

    navigate('/invoices/create', {
      state: {
        quickAddItem: {
          id: item.id,
          name: item.name,
          selling_price: item.selling_price,
          available_qty: availableQuantity,
        },
        // Keep legacy compatibility for flows still reading itemId directly.
        itemId: item.id,
      },
    });
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: Math.min(index, 6) * 0.05 }}
      onClick={handleCardClick}
      className="cursor-pointer group"
    >
      <Card className={cn(
        "overflow-hidden h-full flex flex-col transition-all duration-300 dark:group-hover:shadow-primary/10 relative",
        isSelected
          ? "border-primary border-2 bg-primary/5 shadow-lg"
          : "group-hover:border-primary/50 group-hover:shadow-lg"
      )}>
        {/* Selection Checkbox */}
        {isSelectMode && (
          <div className="absolute top-2 left-2 z-10 rounded-md bg-white p-1 dark:bg-slate-950">
            <span title={isOutOfStock ? unavailableReason : 'Pilih item'}>
              <Checkbox
                checked={isSelected}
                onClick={handleCheckboxClick}
                className="cursor-pointer"
                disabled={isOutOfStock}
              />
            </span>
          </div>
        )}
        {coverImageUrl ? (
          <div className="h-48 w-full overflow-hidden">
            <img 
              src={coverImageUrl} 
              alt={item.name}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          </div>
        ) : (
          <div className="h-48 w-full bg-secondary flex items-center justify-center">
            <Tag className="w-16 h-16 text-muted-foreground/20" />
          </div>
        )}
        
        <CardContent className="p-4 flex-1 flex flex-col">
          <div className={cn('flex items-start justify-between mb-2', displayStatus === 'partial' && 'flex-col gap-2')}>
            <h3 className="font-semibold text-md text-foreground line-clamp-2 flex-1">
              {item.name}
            </h3>
            <div className={cn('flex items-center gap-1', displayStatus !== 'partial' && 'ml-2')}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={handleToggleFavorite}
                title={isFavorite ? 'Buang dari kegemaran' : 'Tandakan sebagai kegemaran'}
                disabled={isFavoriteUpdating}
              >
                {isFavoriteUpdating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Star className={cn('h-4 w-4', isFavorite ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')} />
                )}
              </Button>
              <span className={cn('status-badge', statusClasses[displayStatus] || 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200')}>
                {inventoryLabels[displayStatus]}
              </span>
            </div>
          </div>
          <div className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
            <Package className="h-3.5 w-3.5" />
            <span className="line-clamp-1">{rackLocationDisplay}</span>
          </div>
          {publication && <p className="mb-2 text-xs font-medium text-teal-700 dark:text-teal-300">Kedai Online · {publication}</p>}
          {variantLabel && <p className="mb-2 break-words text-xs font-medium text-cyan-700 dark:text-cyan-300">{variantLabel}</p>}
          {skuValue ? (
            <div className="mb-2">
              <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                SKU: {skuValue}
              </span>
            </div>
          ) : null}

          <div className="space-y-2 text-sm text-muted-foreground flex-1">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4" />
              <span className={cn('status-badge')} style={{ backgroundColor: categoryColor, color: '#fff' }}>
                {item.category}
              </span>
              {item.quantity && item.quantity > 1 && (
                <span className="text-xs bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 px-2 py-1 rounded">
                  {item.quantity}x
                </span>
              )}
              {hasAgingBadge ? (
                <span
                  className={cn(
                    'inline-flex items-center rounded px-2 py-1 text-xs font-medium',
                    agingBadgeClasses[item.aging_status] || agingBadgeClasses.normal
                  )}
                  title={`Dalam stok selama ${agingDays} hari`}
                >
                  {agingDays}d
                </span>
              ) : null}
            </div>
            <div className="text-xs text-muted-foreground">
              {totalQuantity} unit{reservedQuantity > 0 ? ` (${reservedQuantity} reserved, ${reservationCount} tempahan)` : ''} • {availableQuantity} tersedia
            </div>
            {reservedQuantity > 0 && (
              <div
                className="flex items-center gap-2 text-xs text-muted-foreground"
                title={reservationTooltip || reservationSummary}
              >
                <span>
                  {reservationSummary}{singleBuyerName ? ` untuk ${singleBuyerName}` : ''}
                </span>
              </div>
            )}
            
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-primary" />
              <span>
                Kos: <span className="font-medium text-foreground" data-testid={`cost-${item.id}`}>RM {costPriceDisplay}</span>
                {sellingPriceDisplay && (
                  <span className="ml-2">
                    | Jual: <span className={cn("font-medium", isLoss ? "text-red-500 dark:text-red-400" : "text-green-600 dark:text-green-400")} data-testid={`selling-${item.id}`}>RM {sellingPriceDisplay}</span>
                  </span>
                )}
              </span>
            </div>

            {item.status === 'terjual' && item.selling_price && (
              <div className="text-sm">
                {isLoss ? 'Rugi' : 'Untung'}: <span className={cn("font-medium", isLoss ? "text-red-500 dark:text-red-400" : "text-green-600 dark:text-green-400")}>
                  RM {profitDisplay}
                </span>
              </div>
            )}
          </div>

          <div className="flex gap-2 justify-end mt-4 pt-4 border-t border-border">
            <span
              title={isOutOfStock ? unavailableReason : 'Tambah item ini ke invois baru'}
              onClick={(event) => event.stopPropagation()}
            >
              <Button
                variant="default"
                size="sm"
                className="gap-2 border-0 text-white brand-gradient brand-gradient-hover"
                onClick={handleQuickSell}
                disabled={isOutOfStock}
              >
                <FileText className="w-4 h-4" />
                Jual Item Ini
              </Button>
            </span>
            <Button variant="destructive" size="icon" onClick={handleDelete}><Trash2 className="w-4 h-4" /></Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
};

const grid = 'grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

function GroupRow({ entry, publications, renderItem, filtered, searching, selectedItems }) {
  const { group, children, available, held } = entry;
  const [expanded, setExpanded] = useState(searching);
  const cover = group.image_urls?.[0] || children.find(item => item.image_url)?.image_url;
  const selected = children.filter(item => selectedItems.has(item.id)).length;
  const published = children.filter(item => publications?.get(item.id) === 'Diterbitkan').length;
  const panelId = 'variants-' + group.id;
  return (
    <section className="col-span-full min-w-0 rounded-2xl border bg-card shadow-sm">
      <button type="button" aria-expanded={expanded} aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-muted/50 sm:gap-5 sm:p-4">
        {cover ? <img src={cover} alt="" className="size-16 shrink-0 rounded-xl object-cover sm:size-20" /> :
          <span className="grid size-16 shrink-0 place-items-center rounded-xl bg-cyan-500/10 text-cyan-600 sm:size-20"><Layers /></span>}
        <span className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0">
            <span className="block break-words font-semibold">{group.name}</span>
            {!!published && <span className="block text-xs text-teal-700 dark:text-teal-300">Kedai Online · {published}/{children.length} diterbitkan</span>}
            <span className="text-xs text-muted-foreground">{children.length} variasi{filtered && ' sepadan'}
              {selected > 0 && ' · ' + selected + ' dipilih'}
            </span>
          </span>
          <span className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm">
            <span>Stok <b>{available + held}</b></span>
            <span className="text-amber-700 dark:text-amber-300">Ditempah <b>{held}</b></span>
            <span className="text-emerald-700 dark:text-emerald-300">Tersedia <b>{available}</b></span>
          </span>
        </span>
        <ChevronDown aria-hidden className={cn('size-5 shrink-0 transition-transform', expanded && 'rotate-180')} />
      </button>
      <div id={panelId} hidden={!expanded}>
        {expanded && <div className={cn(grid, 'border-t bg-muted/30 p-3 sm:p-4')}>{children.map(renderItem)}</div>}
      </div>
    </section>
  );
}

const ItemList = ({
  owner, publications, links = new Map(), byAge, searching, filtered,
  items,
  onEdit,
  onDelete,
  onBulkDelete,
  onToggleFavorite,
  favoriteUpdatingIds = new Set(),
  categories = [],
  clients = []
}) => {
  const viewKey = 'rarebits:inventory-view:' + owner;
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(viewKey); } catch { return null; }
  });
  const grouped = view === 'groups' || (!view && links.size > 0);
  const rows = inventoryRows(items, links, grouped, byAge);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState(new Map());
  const navigate = useNavigate();
  const { toast } = useToast();
  const selectedCount = selectedItems.size;

  if (!filtered && !items.length && selectedCount === 0) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="text-center py-16"
      >
        <Card className="p-8 max-w-md mx-auto">
          <div className="w-16 h-16 mx-auto mb-4 bg-primary/10 rounded-full flex items-center justify-center">
            <Tag className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-xl font-semibold text-foreground mb-2">Tiada Item Dijumpai</h3>
          <p className="text-muted-foreground">Mulakan dengan menambah item pertama anda ke dalam inventori!</p>
        </Card>
      </motion.div>
    );
  }

  const handleSelectItem = (item, availableQuantity) => {
    if (!item?.id || availableQuantity <= 0) return;

    setSelectedItems((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.set(item.id, {
          id: item.id,
          name: item.name,
          selling_price: item.selling_price,
          available_qty: availableQuantity,
        });
      }
      return next;
    });
  };

  const handleEnterSelectMode = () => {
    setIsSelectMode(true);
  };

  const handleCancelSelection = () => {
    setSelectedItems(new Map());
    setIsSelectMode(false);
  };

  const handleCreateInvoiceFromSelection = () => {
    const quickAddItems = Array.from(selectedItems.values()).filter((item) => item.available_qty > 0);
    if (quickAddItems.length === 0) {
      toast({
        title: 'Tiada item boleh dipilih',
        description: 'Sila pilih item yang masih ada stok.',
        variant: 'destructive',
      });
      return;
    }

    navigate('/invoices/create', {
      state: {
        quickAddItems,
      },
    });

    setSelectedItems(new Map());
    setIsSelectMode(false);
  };

  function changeView(value) {
    if (value === grouped) return;
    // An ungrouped selection must not be added to an invoice from the groups tab.
    if (value) setSelectedItems(previous => new Map([...previous].filter(([id]) => links.has(id))));
    const next = value ? 'groups' : 'items';
    setView(next);
    try {
      localStorage.setItem(viewKey, next);
    } catch { /* Keep the in-memory choice if browser storage is unavailable. */ }
  }

  function renderItem(item, index) {
    const link = links.get(item.id);
    const variantLabel = link?.product_groups.attribute_names?.map(name => name + ' · ' + link.attributes[name]).join(' / ');
    return <ItemCard key={item.id} item={item} index={index}
      publication={publications?.get(item.id)} groupCover={link?.product_groups.image_urls?.[0]} variantLabel={variantLabel}
      onEdit={onEdit} onDelete={onDelete} onToggleFavorite={onToggleFavorite}
      isFavoriteUpdating={favoriteUpdatingIds.has(item.id)} isSelectMode={isSelectMode}
      isSelected={selectedItems.has(item.id)} onSelectToggle={handleSelectItem}
      categories={categories} clients={clients} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Paparan inventori" className="flex rounded-xl bg-muted p-1">
          {[[true, 'Berkumpulan'], [false, 'Setiap item']].map(([value, label]) => (
            <button key={label} type="button" aria-pressed={grouped === value} onClick={() => changeView(value)}
              className={cn('rounded-lg px-3 py-2 text-xs font-medium', grouped === value
                ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>
        {!isSelectMode ? (
          <Button
            variant="default"
            size="sm"
            disabled={!rows.length}
            onClick={handleEnterSelectMode}
            className="h-10 rounded-xl border-0 px-4 text-white brand-gradient brand-gradient-hover"
          >
            Pilih Banyak
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={handleCancelSelection} className="gap-1">
            <X className="h-4 w-4" />
            Keluar Mod Pilih
          </Button>
        )}
      </div>

      <motion.div layout className={grid}>
        {rows.map((entry, index) => entry.item
          ? renderItem(entry.item, index)
          : <GroupRow publications={publications} key={entry.group.id + '-' + searching} entry={entry} filtered={filtered}
              searching={searching} selectedItems={selectedItems} renderItem={renderItem} />)}
      </motion.div>

      {!rows.length && (
        <div role="status" className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {grouped ? (
            <>
              <p>{filtered ? 'Tiada kumpulan sepadan dengan carian atau penapis.' : 'Belum ada kumpulan variasi.'}</p>
              <Button type="button" variant="link" className="mt-1" onClick={() => changeView(false)}>
                Lihat setiap item
              </Button>
            </>
          ) : 'Tiada item sepadan. Laras carian atau penapis anda.'}
        </div>
      )}

      {isSelectMode && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed inset-x-0 bottom-4 z-50 px-4"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl border border-primary/30 bg-background/95 p-3 shadow-xl backdrop-blur sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium">{selectedCount} dipilih</p>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                variant="default"
                className="flex-1 sm:flex-none"
                onClick={handleCreateInvoiceFromSelection}
                disabled={selectedCount === 0}
              >
                Buat Invois
              </Button>
              <Button
                variant="outline"
                className="flex-1 sm:flex-none"
                onClick={handleCancelSelection}
              >
                Batal
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
};

export default ItemList;
