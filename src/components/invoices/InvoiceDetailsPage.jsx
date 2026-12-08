import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useInvoiceDetail, useRemoveItemFromInvoice, useUpdateInvoiceStatus, useDeleteInvoice, useMarkInvoiceAsPaid, useReverseInvoicePayment } from '@/hooks/useInvoices';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, Edit, Download, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { ms } from 'date-fns/locale';
import toast from 'react-hot-toast';

const InvoiceDetailsPage = () => {
  const navigate = useNavigate();
  const { invoiceId } = useParams();

  // Fetch invoice details
  const { data: invoice, isLoading, error } = useInvoiceDetail(invoiceId);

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

  const handlePrintInvoice = () => {
    window.print();
  };

  const handleMarkAsPaid = async () => {
    try {
      await markInvoiceAsPaid.mutateAsync({
        invoiceId,
      });
      toast.success('Invois berjaya ditandai sebagai dibayar. Dompet diperbarui!');
    } catch (error) {
      console.error('[InvoiceDetailsPage] Error marking as paid:', error);
      toast.error('Ralat: ' + (error.message || 'Gagal menandai sebagai dibayar'));
    }
  };

  const handleReversePayment = async () => {
    if (!window.confirm('Anda pasti mahu batalkan pembayaran invois ini?')) return;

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

  const getStatusBadgeColor = (status) => {
    const statusColors = {
      draft: 'bg-gray-100 text-gray-800',
      finalized: 'bg-blue-100 text-blue-800',
      paid: 'bg-green-100 text-green-800',
      cancelled: 'bg-red-100 text-red-800',
    };
    return statusColors[status] || 'bg-gray-100 text-gray-800';
  };

  const getStatusLabel = (status) => {
    const labels = {
      draft: 'Draf',
      finalized: 'Muktamad',
      paid: 'Dibayar',
      cancelled: 'Dibatalkan',
    };
    return labels[status] || status;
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

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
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
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={handlePrintInvoice}
            className="gap-2"
          >
            <Download className="h-4 w-4" />
            Cetak
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate(`/invoices/${invoiceId}/edit`)}
            className="gap-2"
          >
            <Edit className="h-4 w-4" />
            Sunting
          </Button>

          {invoice.status === 'draft' && (
            <>
              <Button
                variant="outline"
                onClick={() => handleStatusChange('finalized')}
                disabled={updateStatus.isPending}
                className="gap-2"
              >
                Muktamadkan
              </Button>
            </>
          )}

          {invoice.status === 'finalized' && (
            <>
              <Button
                variant="outline"
                onClick={() => handleStatusChange('paid')}
                disabled={updateStatus.isPending}
                className="gap-2"
              >
                Tandai Dibayar
              </Button>
            </>
          )}

          <Button
            variant="outline"
            onClick={() => {
              if (window.confirm('Adakah anda pasti ingin menghapus invois ini?')) {
                handleDeleteInvoice();
              }
            }}
            className="gap-2 text-red-600 hover:text-red-800"
          >
            <Trash2 className="h-4 w-4" />
            Hapus
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="space-y-6 lg:col-span-2">
          {/* Buyer Information */}
          <Card>
            <CardHeader>
              <CardTitle>Maklumat Pembeli</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-600">Nama</p>
                  <p className="text-lg font-semibold">{invoice.client?.name}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-600">Email</p>
                  <p className="text-lg">{invoice.client?.email || '-'}</p>
                </div>
              </div>

              {invoice.client?.client_phones?.[0] && (
                <div>
                  <p className="text-sm font-medium text-gray-600">Telefon</p>
                  <p className="text-lg">
                    {invoice.client.client_phones.map((p) => p.phone_number).join(', ')}
                  </p>
                </div>
              )}

              {invoice.client?.client_addresses?.[0] && (
                <div>
                  <p className="text-sm font-medium text-gray-600">Alamat</p>
                  <p className="text-lg">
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
                        {item.is_manual ? 'Item Manual' : item.item?.category}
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
                  <span>Subtotal:</span>
                  <span className="font-medium">
                    {formatCurrency(invoice.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Cukai:</span>
                  <span className="font-medium">
                    {formatCurrency(invoice.tax_amount)}
                  </span>
                </div>
              </div>

              <div className="flex justify-between text-xl font-bold">
                <span>Jumlah:</span>
                <span>{formatCurrency(invoice.total_amount)}</span>
              </div>

              {/* Action Buttons */}
              {invoice.status === 'draft' && (
                <Button
                  onClick={() => handleStatusChange('finalized')}
                  className="w-full"
                  disabled={updateStatus.isPending}
                >
                  Muktamadkan Invois
                </Button>
              )}

              {invoice.status === 'finalized' && (
                <Button
                  onClick={handleMarkAsPaid}
                  className="w-full bg-green-600 hover:bg-green-700"
                  disabled={markInvoiceAsPaid.isPending}
                >
                  {markInvoiceAsPaid.isPending ? 'Sedang Memproses...' : 'Tandai Dibayar'}
                </Button>
              )}

              {invoice.status === 'paid' && (
                <div className="space-y-2">
                  <div className="rounded-lg bg-green-50 p-3 border border-green-200">
                    <p className="text-sm font-medium text-green-800">✓ Invois Telah Dibayar</p>
                    <p className="text-xs text-green-700 mt-1">
                      Dompet dan rekod pelanggan telah diperbarui
                    </p>
                  </div>
                  <Button
                    onClick={handleReversePayment}
                    variant="outline"
                    className="w-full text-red-600 border-red-200 hover:bg-red-50"
                    disabled={reversePayment.isPending}
                  >
                    {reversePayment.isPending ? 'Sedang Membatalkan...' : 'Batalkan Pembayaran'}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

    </div>
  );
};

export default InvoiceDetailsPage;
