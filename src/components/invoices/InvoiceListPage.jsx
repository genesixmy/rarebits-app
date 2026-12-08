import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useInvoices } from '@/hooks/useInvoices';
import { supabase } from '@/lib/customSupabaseClient';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronRight, Plus, Search, ChevronDown } from 'lucide-react';
import { format } from 'date-fns';
import { ms } from 'date-fns/locale';

const InvoiceListPage = () => {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('date-desc');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [showSortDropdown, setShowSortDropdown] = useState(false);

  // Get current user
  const { data: authData } = useQuery({
    queryKey: ['auth'],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data;
    },
  });

  // Fetch all invoices
  const { data: invoices = [], isLoading, error } = useInvoices({
    clientId: '',
    status: statusFilter || undefined,
  });

  // Filter and sort invoices
  const filteredInvoices = useMemo(() => {
    let filtered = invoices.filter((invoice) => {
      const matchesSearch =
        invoice.invoice_number?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        invoice.client?.name?.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesStatus = !statusFilter || invoice.status === statusFilter;

      const invoiceDate = new Date(invoice.invoice_date);
      const matchesDateRange =
        (!dateRange.start || invoiceDate >= new Date(dateRange.start)) &&
        (!dateRange.end || invoiceDate <= new Date(dateRange.end));

      return matchesSearch && matchesStatus && matchesDateRange;
    });

    // Sort
    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'date-desc':
          return new Date(b.invoice_date) - new Date(a.invoice_date);
        case 'date-asc':
          return new Date(a.invoice_date) - new Date(b.invoice_date);
        case 'amount-desc':
          return b.total_amount - a.total_amount;
        case 'amount-asc':
          return a.total_amount - b.total_amount;
        case 'buyer-asc':
          return (a.client?.name || '').localeCompare(b.client?.name || '');
        case 'buyer-desc':
          return (b.client?.name || '').localeCompare(a.client?.name || '');
        default:
          return 0;
      }
    });

    return filtered;
  }, [invoices, searchTerm, statusFilter, sortBy, dateRange]);

  const handleCreateInvoice = () => {
    navigate('/invoices/create');
  };

  const handleViewInvoice = (invoiceId) => {
    navigate(`/invoices/${invoiceId}`);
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

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="text-center">Sedang memuatkan invois...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Senarai Invois</h1>
          <p className="mt-2 text-gray-600">Urus dan lihat semua invois anda</p>
        </div>
        <Button onClick={handleCreateInvoice} className="gap-2">
          <Plus className="h-4 w-4" />
          Buat Invois
        </Button>
      </div>

      {/* Filters */}
      <div className="space-y-4 rounded-lg border bg-white p-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Cari nombor invois atau pembeli..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>

          {/* Status Filter - Button Group */}
          <div className="flex gap-2">
            {['', 'draft', 'finalized', 'paid', 'cancelled'].map((status) => (
              <Button
                key={status}
                variant={statusFilter === status ? 'default' : 'outline'}
                size="sm"
                onClick={() => setStatusFilter(status)}
                className="text-xs"
              >
                {status === '' && 'Semua'}
                {status === 'draft' && 'Draf'}
                {status === 'finalized' && 'Muktamad'}
                {status === 'paid' && 'Dibayar'}
                {status === 'cancelled' && 'Dibatalkan'}
              </Button>
            ))}
          </div>

          {/* Sort - Dropdown */}
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSortDropdown(!showSortDropdown)}
              className="w-full justify-between"
            >
              <span className="text-xs">
                {[
                  { value: 'date-desc', label: 'Terbaru' },
                  { value: 'date-asc', label: 'Tertua' },
                  { value: 'amount-desc', label: 'Tertinggi' },
                  { value: 'amount-asc', label: 'Terendah' },
                  { value: 'buyer-asc', label: 'Pembeli A-Z' },
                  { value: 'buyer-desc', label: 'Pembeli Z-A' },
                ].find((opt) => opt.value === sortBy)?.label || 'Isihan'}
              </span>
              <ChevronDown className="h-4 w-4" />
            </Button>
            {showSortDropdown && (
              <div className="absolute right-0 top-full z-10 mt-1 w-full rounded-lg border bg-white shadow-lg">
                {[
                  { value: 'date-desc', label: 'Terbaru' },
                  { value: 'date-asc', label: 'Tertua' },
                  { value: 'amount-desc', label: 'Tertinggi' },
                  { value: 'amount-asc', label: 'Terendah' },
                  { value: 'buyer-asc', label: 'Pembeli A-Z' },
                  { value: 'buyer-desc', label: 'Pembeli Z-A' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => {
                      setSortBy(option.value);
                      setShowSortDropdown(false);
                    }}
                    className={`block w-full px-4 py-2 text-left text-sm hover:bg-gray-100 first:rounded-t-lg last:rounded-b-lg ${
                      sortBy === option.value ? 'bg-blue-50 font-medium text-blue-600' : ''
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Date Range */}
        <div className="flex gap-4">
          <Input
            type="date"
            value={dateRange.start}
            onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
            placeholder="Dari Tarikh"
          />
          <Input
            type="date"
            value={dateRange.end}
            onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
            placeholder="Hingga Tarikh"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDateRange({ start: '', end: '' })}
            className="whitespace-nowrap"
          >
            Kosongkan Tarikh
          </Button>
        </div>
      </div>

      {/* Results Info */}
      <div className="text-sm text-gray-600">
        Menunjukkan {filteredInvoices.length} dari {invoices.length} invois
      </div>

      {/* Invoices List */}
      {filteredInvoices.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-white p-8 text-center">
          <p className="mb-4 text-gray-600">Tiada invois ditemui</p>
          <Button onClick={handleCreateInvoice} variant="outline">
            Buat Invois Pertama Anda
          </Button>
        </div>
      ) : (
        <div className="rounded-lg border bg-white overflow-hidden">
          {/* Table Header */}
          <div className="grid grid-cols-12 gap-4 bg-gray-50 px-4 py-3 border-b text-xs font-medium text-gray-700">
            <div className="col-span-4 md:col-span-3">Nombor Invois</div>
            <div className="col-span-0 md:col-span-2 hidden md:block">Tarikh</div>
            <div className="col-span-0 lg:col-span-2 hidden lg:block">Item</div>
            <div className="col-span-4 md:col-span-2 text-right">Jumlah</div>
            <div className="col-span-3 md:col-span-2 text-right">Status</div>
            <div className="col-span-1 text-right"></div>
          </div>

          {/* Table Rows */}
          <div className="divide-y">
            {filteredInvoices.map((invoice) => (
              <div
                key={invoice.id}
                className="grid grid-cols-12 gap-4 px-4 py-4 cursor-pointer items-center hover:bg-gray-50 transition-colors"
                onClick={() => handleViewInvoice(invoice.id)}
              >
                {/* Invoice Number & Client */}
                <div className="col-span-4 md:col-span-3">
                  <p className="font-medium text-sm">{invoice.invoice_number}</p>
                  <p className="text-xs text-gray-600">{invoice.client?.name || '-'}</p>
                </div>

                {/* Date */}
                <div className="col-span-0 md:col-span-2 hidden md:block">
                  <p className="text-sm text-gray-600">
                    {format(new Date(invoice.invoice_date), 'dd MMM yyyy', {
                      locale: ms,
                    })}
                  </p>
                </div>

                {/* Item Count */}
                <div className="col-span-0 lg:col-span-2 hidden lg:block">
                  <p className="text-sm text-gray-600">
                    {invoice.invoice_items?.length || 0} item{(invoice.invoice_items?.length || 0) !== 1 ? 's' : ''}
                  </p>
                </div>

                {/* Amount */}
                <div className="col-span-4 md:col-span-2 text-right">
                  <p className="font-semibold text-sm">
                    {formatCurrency(invoice.total_amount)}
                  </p>
                </div>

                {/* Status */}
                <div className="col-span-3 md:col-span-2 text-right">
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${getStatusBadgeColor(invoice.status)}`}>
                    {invoice.status === 'draft' && 'Draf'}
                    {invoice.status === 'finalized' && 'Muktamad'}
                    {invoice.status === 'paid' && 'Dibayar'}
                    {invoice.status === 'cancelled' && 'Dibatalkan'}
                  </span>
                </div>

                {/* Chevron */}
                <div className="col-span-1 text-right">
                  <ChevronRight className="h-4 w-4 text-gray-400" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceListPage;
