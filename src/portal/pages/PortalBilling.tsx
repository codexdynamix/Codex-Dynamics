import React, { useState } from 'react';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  Printer,
  X,
  FileText,
  DollarSign,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import { portalDb, type PortalClient, type ClientInvoice, type ClientPayment } from '../../services/portalDatabase';

interface PortalBillingProps {
  client: PortalClient;
  onNavigate: (path: string) => void;
}

export function PortalBilling({ client, onNavigate }: PortalBillingProps) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [activeTab, setActiveTab] = useState<'invoices' | 'payments'>('invoices');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [currency, setCurrency] = useState('USD');
  const [selectedInvoice, setSelectedInvoice] = useState<ClientInvoice | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<ClientPayment | null>(null);

  const invoices = portalDb.getInvoices(client.id).map((invoice) => {
    const legacy = invoice as ClientInvoice & {
      amount?: number;
      paidAt?: string;
      items?: { description: string; amount: number }[];
    };
    const rawLineItems = Array.isArray(legacy.lineItems)
      ? legacy.lineItems
      : (Array.isArray(legacy.items) ? legacy.items : []).map((item, index) => ({
        id: `${invoice.id}-item-${index}`,
        description: item.description,
        quantity: 1,
        unitPrice: item.amount,
        total: item.amount,
      }));
    const lineItems = rawLineItems.map((item, index) => {
      const quantity = Number(item.quantity || 1);
      const unitPrice = Number(item.unitPrice ?? (item as typeof item & { unit_price?: number }).unit_price ?? 0);
      return {
        ...item,
        id: item.id || `${invoice.id}-item-${index}`,
        quantity,
        unitPrice,
        total: item.total == null ? quantity * unitPrice : Number(item.total),
      };
    });
    const total = Number.isFinite(Number(invoice.total)) ? Number(invoice.total) : Number(legacy.amount) || 0;
    const amountPaid = Number.isFinite(Number(invoice.amountPaid))
      ? Number(invoice.amountPaid)
      : invoice.status === 'Paid' ? total : 0;
    const tax = Number.isFinite(Number(invoice.tax)) ? Number(invoice.tax) : 0;
    const isPastDue = invoice.dueDate < today;
    const status = Number.isFinite(Number(invoice.balanceDue))
      ? Number(invoice.balanceDue) > 0 && isPastDue ? 'Overdue' : invoice.status
      : total > amountPaid && isPastDue ? 'Overdue' : invoice.status;

    return {
      ...invoice,
      status,
      currency: invoice.currency || 'USD',
      lineItems,
      subtotal: Number.isFinite(Number(invoice.subtotal)) ? Number(invoice.subtotal) : total - tax,
      tax,
      total,
      amountPaid,
      balanceDue: Number.isFinite(Number(invoice.balanceDue)) ? Number(invoice.balanceDue) : Math.max(0, total - amountPaid),
      paidDate: invoice.paidDate || legacy.paidAt,
    };
  });
  const payments = portalDb.getPayments(client.id).filter(
    (payment) => String(payment.status || '').toLowerCase() !== 'voided',
  );
  const selectedReceiptInvoice = selectedReceipt
    ? invoices.find((invoice) => invoice.id === selectedReceipt.invoiceId)
    : undefined;

  const paymentCurrency = (payment: ClientPayment) =>
    invoices.find((invoice) => invoice.id === payment.invoiceId)?.currency || payment.currency || 'USD';
  const currencies = [...new Set([
    ...invoices.map((invoice) => invoice.currency || 'USD'),
    ...payments.map(paymentCurrency),
  ])];
  const displayCurrency = currencies.includes(currency) ? currency : currencies[0] || currency;
  const formatMoney = (amount: number, code = displayCurrency) => {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(Number(amount) || 0);
    } catch {
      return `${code} ${(Number(amount) || 0).toFixed(2)}`;
    }
  };
  const displayedInvoices = invoices.filter((invoice) => (invoice.currency || 'USD') === displayCurrency);
  const totalInvoiced = displayedInvoices.reduce((sum, i) => sum + i.total, 0);
  const totalPaid = displayedInvoices.reduce((sum, i) => sum + i.amountPaid, 0) +
    payments.filter((payment) => !payment.invoiceId && paymentCurrency(payment) === displayCurrency).reduce((sum, payment) => sum + payment.amount, 0);
  const totalBalanceDue = displayedInvoices.reduce((sum, i) => sum + i.balanceDue, 0);

  const filteredInvoices = invoices.filter((i) => {
    if (statusFilter === 'all') return true;
    return i.status.toLowerCase() === statusFilter.toLowerCase()
      || (statusFilter === 'pending' && i.status === 'Partially Paid');
  });

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-3 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-black/[0.06] dark:border-white/[0.08]">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3] mb-1">
            Financial Management
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
            Billing, Invoices &amp; Receipts
          </h1>
          <p className="text-sm text-[#86868B] mt-1">
            Complete account balance, itemized invoices, and official payment receipts for <strong className="text-[#1D1D1F] dark:text-white font-medium">{client.company}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {currencies.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-[#86868B]">
              Currency
              <select value={displayCurrency} onChange={(event) => setCurrency(event.target.value)} className="rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#1C1C1E] px-3 py-2 text-xs text-[#1D1D1F] dark:text-white">
                {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
          )}
          <button
            onClick={() => onNavigate('/portal/support')}
            className="px-4 py-2 rounded-2xl bg-black/[0.04] dark:bg-white/[0.08] hover:bg-black/[0.07] dark:hover:bg-white/[0.12] text-[#1D1D1F] dark:text-[#F5F5F7] text-xs font-semibold border border-black/[0.04] dark:border-white/[0.06] transition-all"
          >
            Billing Inquiry
          </button>
        </div>
      </div>

      {/* Financial Overview Cards - Apple Wallet Style */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        {/* Outstanding Balance */}
        <div className="p-7 rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
          <div className="text-xs text-[#86868B] font-medium uppercase tracking-wider">Outstanding Balance</div>
          <div className={`text-3xl sm:text-4xl font-semibold mt-3 font-mono tabular-nums tracking-tight ${totalBalanceDue > 0 ? 'text-[#B26A00] dark:text-[#FF9F0A]' : 'text-[#1D1D1F] dark:text-[#F5F5F7]'}`}>
            {formatMoney(totalBalanceDue)}
          </div>
          <div className="text-xs text-[#86868B] mt-2">
            {totalBalanceDue > 0 ? 'Payment due via bank wire or credit card' : 'All accounts settled in full'}
          </div>
        </div>

        {/* Total Settled */}
        <div className="p-7 rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
          <div className="text-xs text-[#86868B] font-medium uppercase tracking-wider">Total Settled to Date</div>
          <div className="text-3xl sm:text-4xl font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mt-3 font-mono tabular-nums tracking-tight">
            {formatMoney(totalPaid)}
          </div>
          <div className="text-xs text-[#248A3D] dark:text-[#32D74B] mt-2 flex items-center gap-1.5 font-medium">
            <CheckCircle2 size={14} />
            <span>{payments.length} verified receipts issued</span>
          </div>
        </div>

        {/* Total Contract Volume */}
        <div className="p-7 rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
          <div className="text-xs text-[#86868B] font-medium uppercase tracking-wider">Total Contract Volume</div>
          <div className="text-3xl sm:text-4xl font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mt-3 font-mono tabular-nums tracking-tight">
            {formatMoney(totalInvoiced)}
          </div>
          <div className="text-xs text-[#86868B] mt-2">
            <span>{displayedInvoices.length} billing statements · {displayCurrency}</span>
          </div>
        </div>
      </div>

      {/* Segmented Control & Status Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Apple Segmented Tab Selector */}
        <div className="inline-flex p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold self-start">
          <button
            onClick={() => setActiveTab('invoices')}
            className={`px-4 py-2 rounded-xl transition-all ${
              activeTab === 'invoices'
                ? 'bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-white shadow-xs'
                : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            Invoices ({invoices.length})
          </button>
          <button
            onClick={() => setActiveTab('payments')}
            className={`px-4 py-2 rounded-xl transition-all ${
              activeTab === 'payments'
                ? 'bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-white shadow-xs'
                : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
            }`}
          >
            Payment Receipts ({payments.length})
          </button>
        </div>

        {activeTab === 'invoices' && (
          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            {['all', 'paid', 'pending', 'overdue'].map((filter) => (
              <button
                key={filter}
                onClick={() => setStatusFilter(filter)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition-all ${
                  statusFilter === filter
                    ? 'bg-[#0071E3] text-white shadow-xs'
                    : 'bg-black/[0.04] dark:bg-white/[0.08] text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Invoices Tab */}
      {activeTab === 'invoices' && (
        <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FBFBFC] dark:bg-[#252528] text-[#86868B] border-b border-black/[0.06] dark:border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-4 px-6">Invoice #</th>
                  <th className="py-4 px-6">Description</th>
                  <th className="py-4 px-6">Issued</th>
                  <th className="py-4 px-6">Due Date</th>
                  <th className="py-4 px-6 text-right">Total</th>
                  <th className="py-4 px-6 text-right">Balance Due</th>
                  <th className="py-4 px-6 text-center">Status</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#86868B]">
                      No invoices found matching criteria.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02] transition-colors">
                      <td className="py-4 px-6 font-mono font-semibold text-[#1D1D1F] dark:text-white">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-4 px-6 text-[#1D1D1F] dark:text-white font-medium max-w-xs truncate">
                        {inv.lineItems[0]?.description || 'Agency Services'}
                      </td>
                      <td className="py-4 px-6 text-[#86868B]">{inv.issueDate}</td>
                      <td className="py-4 px-6 text-[#86868B]">{inv.dueDate}</td>
                      <td className="py-4 px-6 text-right font-mono font-semibold text-[#1D1D1F] dark:text-white tabular-nums">
                        {formatMoney(inv.total, inv.currency || 'USD')}
                      </td>
                      <td className="py-4 px-6 text-right font-mono font-semibold tabular-nums text-[#1D1D1F] dark:text-white">
                        {formatMoney(inv.balanceDue, inv.currency || 'USD')}
                      </td>
                      <td className="py-4 px-6 text-center">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                            inv.status === 'Paid'
                              ? 'bg-[#30D158]/10 text-[#248A3D] dark:text-[#32D74B]'
                              : inv.status === 'Pending' || inv.status === 'Partially Paid'
                              ? 'bg-[#FF9F0A]/10 text-[#B26A00] dark:text-[#FF9F0A]'
                              : 'bg-[#FF3B30]/10 text-[#FF3B30]'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-right space-x-2">
                        <button
                          onClick={() => setSelectedInvoice(inv)}
                          className="px-3 py-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.08] hover:bg-black/[0.07] dark:hover:bg-white/[0.12] text-[#0071E3] font-semibold text-xs transition-colors"
                        >
                          View &amp; Print
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payments Tab */}
      {activeTab === 'payments' && (
        <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FBFBFC] dark:bg-[#252528] text-[#86868B] border-b border-black/[0.06] dark:border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-4 px-6">Receipt #</th>
                  <th className="py-4 px-6">Payment Date</th>
                  <th className="py-4 px-6">Method</th>
                  <th className="py-4 px-6">Transaction Ref</th>
                  <th className="py-4 px-6 text-right">Amount Settled</th>
                  <th className="py-4 px-6 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {payments.map((p) => (
                  <tr
                    key={p.id}
                    tabIndex={0}
                    aria-label={`Open receipt ${p.receiptNumber}`}
                    onClick={() => setSelectedReceipt(p)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedReceipt(p);
                      }
                    }}
                    className="cursor-pointer hover:bg-black/[0.035] dark:hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0071E3] focus-visible:outline-offset-[-2px] transition-colors"
                  >
                    <td className="py-4 px-6 font-mono font-semibold text-[#1D1D1F] dark:text-white">{p.receiptNumber}</td>
                    <td className="py-4 px-6 text-[#86868B]">{p.paymentDate}</td>
                    <td className="py-4 px-6 text-[#1D1D1F] dark:text-white font-medium">{p.paymentMethod}</td>
                    <td className="py-4 px-6 font-mono text-[11px] text-[#86868B]">{p.transactionReference || '—'}</td>
                    <td className="py-4 px-6 text-right font-mono font-semibold text-[#248A3D] dark:text-[#32D74B] tabular-nums">
                      {formatMoney(p.amount, paymentCurrency(p))}
                    </td>
                    <td className="py-4 px-6 text-right">
                      <span className="inline-flex items-center gap-1 text-[#0071E3] font-semibold">
                        View receipt <ChevronRight size={14} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoice Modal Simulation */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div>
                <h3 className="text-base font-semibold text-[#1D1D1F] dark:text-white">
                  Invoice {selectedInvoice.invoiceNumber}
                </h3>
                <p className="text-xs text-[#86868B]">Official Billing Statement</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="px-3.5 py-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-black/[0.07]"
                >
                  <Printer size={13} />
                  <span>Print</span>
                </button>
                <button
                  onClick={() => setSelectedInvoice(null)}
                  className="p-1.5 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Printable Invoice Sheet */}
            <div className="p-6 rounded-2xl bg-[#FBFBFC] dark:bg-[#252528] border border-black/[0.05] dark:border-white/[0.07] text-xs space-y-6 text-[#1D1D1F] dark:text-[#F5F5F7]">
              {/* Header Issuer / Recipient */}
              <div className="flex flex-col sm:flex-row justify-between gap-6 pb-6 border-b border-black/[0.06] dark:border-white/[0.08]">
                <div>
                  <div className="text-sm font-semibold text-[#1D1D1F] dark:text-white">Codex Dynamics Ltd.</div>
                  <div className="text-[#86868B] mt-0.5">High-Performance Web Architecture</div>
                  <div className="text-[#86868B]">London · Kyiv · New York</div>
                  <div className="text-[#86868B]">contact@codexdynamics.com</div>
                </div>

                <div className="sm:text-right">
                  <div className="text-[10px] uppercase font-semibold text-[#86868B]">Billed To</div>
                  <div className="text-sm font-semibold text-[#1D1D1F] dark:text-white mt-0.5">{client.company}</div>
                  <div className="text-[#86868B]">{client.name}</div>
                  <div className="text-[#86868B]">{client.address}</div>
                  <div className="text-[#86868B]">{client.email}</div>
                </div>
              </div>

              {/* Dates & Reference */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-black/[0.06] dark:border-white/[0.08] text-xs">
                <div>
                  <div className="text-[#86868B]">Invoice Number:</div>
                  <div className="font-mono font-semibold text-[#1D1D1F] dark:text-white mt-0.5">{selectedInvoice.invoiceNumber}</div>
                </div>
                <div>
                  <div className="text-[#86868B]">Issue Date:</div>
                  <div className="font-medium text-[#1D1D1F] dark:text-white mt-0.5">{selectedInvoice.issueDate}</div>
                </div>
                <div>
                  <div className="text-[#86868B]">Due Date:</div>
                  <div className="font-medium text-[#1D1D1F] dark:text-white mt-0.5">{selectedInvoice.dueDate}</div>
                </div>
                <div>
                  <div className="text-[#86868B]">Status:</div>
                  <div className={`font-semibold mt-0.5 ${selectedInvoice.status === 'Paid' ? 'text-[#248A3D] dark:text-[#32D74B]' : 'text-[#B26A00] dark:text-[#FF9F0A]'}`}>
                    {selectedInvoice.status}
                  </div>
                </div>
              </div>

              {/* Line Items */}
              <div>
                <table className="w-full text-left text-xs">
                  <thead className="text-[#86868B] border-b border-black/[0.06] dark:border-white/[0.08] text-[10px] uppercase font-semibold">
                    <tr>
                      <th className="py-2.5">Item Description</th>
                      <th className="py-2.5 text-center">Qty</th>
                      <th className="py-2.5 text-right">Unit Price</th>
                      <th className="py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {selectedInvoice.lineItems.map((li) => (
                      <tr key={li.id}>
                        <td className="py-3 text-[#1D1D1F] dark:text-white font-medium">{li.description}</td>
                        <td className="py-3 text-center text-[#86868B]">{li.quantity}</td>
                        <td className="py-3 text-right font-mono tabular-nums">{formatMoney(li.unitPrice, selectedInvoice.currency || 'USD')}</td>
                        <td className="py-3 text-right font-mono font-semibold text-[#1D1D1F] dark:text-white tabular-nums">{formatMoney(li.total, selectedInvoice.currency || 'USD')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08] flex justify-end">
                <div className="w-64 space-y-2 text-xs">
                  <div className="flex justify-between text-[#86868B]">
                    <span>Subtotal:</span>
                    <span className="font-mono text-[#1D1D1F] dark:text-white">{formatMoney(selectedInvoice.subtotal, selectedInvoice.currency || 'USD')}</span>
                  </div>
                  <div className="flex justify-between text-[#86868B]">
                    <span>Tax:</span>
                    <span className="font-mono text-[#1D1D1F] dark:text-white">{formatMoney(selectedInvoice.tax, selectedInvoice.currency || 'USD')}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-[#1D1D1F] dark:text-white pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                    <span>Total Amount:</span>
                    <span className="font-mono text-[#0071E3]">{formatMoney(selectedInvoice.total, selectedInvoice.currency || 'USD')}</span>
                  </div>
                  <div className="flex justify-between text-xs font-semibold text-[#248A3D] dark:text-[#32D74B]">
                    <span>Amount Paid:</span>
                    <span className="font-mono">{formatMoney(selectedInvoice.amountPaid, selectedInvoice.currency || 'USD')}</span>
                  </div>
                  <div className="flex justify-between text-xs font-semibold text-[#B26A00] dark:text-[#FF9F0A] pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                    <span>Balance Due:</span>
                    <span className="font-mono">{formatMoney(selectedInvoice.balanceDue, selectedInvoice.currency || 'USD')}</span>
                  </div>
                </div>
              </div>

              {selectedInvoice.status === 'Paid' ? (
                <div className="p-4 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs space-y-1">
                  <div className="font-semibold text-[#1D1D1F] dark:text-white">Payment recorded</div>
                  <div className="text-[#86868B]">
                    Paid in full{selectedInvoice.paidDate ? ` on ${selectedInvoice.paidDate}` : ''}. No further payment is due.
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs space-y-1">
                  <div className="font-semibold text-[#1D1D1F] dark:text-white">Bank Remittance Instructions:</div>
                  <div className="text-[#86868B]">Bank: Barclays Bank UK PLC · Sort Code: 20-00-00 · Account: 83920194</div>
                  <div className="text-[#86868B]">SWIFT/BIC: BUKBGB22 · Reference: {selectedInvoice.invoiceNumber}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official Payment Receipt */}
      {selectedReceipt && (
        <div
          className="client-payment-receipt-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-md animate-in fade-in"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedReceipt(null);
          }}
        >
          <style>{`
            @media print {
              @page { margin: 14mm; }
              body * { visibility: hidden !important; }
              #client-payment-receipt, #client-payment-receipt * { visibility: visible !important; }
              .client-payment-receipt-backdrop { position: static !important; display: block !important; padding: 0 !important; background: #fff !important; }
              .client-payment-receipt-dialog { display: block !important; width: 100% !important; max-width: none !important; max-height: none !important; overflow: visible !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; }
              .client-payment-receipt-toolbar { display: none !important; }
              #client-payment-receipt { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; max-width: none !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
            }
          `}</style>
          <section
            className="client-payment-receipt-dialog w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl bg-[#F2F4F7] p-4 sm:p-7 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-payment-receipt-title"
          >
            <div className="client-payment-receipt-toolbar flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#687386]">Official document</div>
                <h2 id="client-payment-receipt-title" className="text-lg font-semibold text-[#20252D]">Payment receipt</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#152234] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#243851]"
                >
                  <Printer size={14} />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedReceipt(null)}
                  aria-label="Close receipt"
                  className="rounded-xl bg-white p-2.5 text-[#687386] hover:text-[#20252D]"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <article id="client-payment-receipt" className="mx-auto max-w-[680px] overflow-hidden rounded-xl border border-[#E1E5EB] bg-white text-[#20252D] shadow-sm">
              <header className="bg-[#152234] px-6 py-7 text-white sm:px-8">
                <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#A8C6DF]">Codex Dynamics</div>
                <div className="mt-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#A8C6DF]">Payment confirmation</div>
                    <h1 className="mt-1 text-2xl font-semibold">Payment receipt</h1>
                  </div>
                  <div className="text-sm font-medium text-[#D9E2EC]">{selectedReceipt.receiptNumber}</div>
                </div>
                <div className="mt-4 inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                  {selectedReceipt.status}
                </div>
              </header>

              <div className="space-y-6 px-6 py-7 text-sm sm:px-8">
                <div className="grid gap-5 border-b border-[#E1E5EB] pb-5 sm:grid-cols-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#707988]">Received from</div>
                    <div className="mt-1 font-semibold">{client.company || client.name}</div>
                    {client.email && <div className="text-xs text-[#586273]">{client.email}</div>}
                  </div>
                  <div className="sm:text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#707988]">Issued by</div>
                    <div className="mt-1 font-semibold">Codex Dynamics</div>
                    <div className="text-xs text-[#586273]">codexdynamics.com</div>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-4 border-b border-[#E1E5EB] pb-5 sm:grid-cols-4">
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#707988]">Receipt number</dt>
                    <dd className="mt-1 break-all font-mono text-xs font-semibold">{selectedReceipt.receiptNumber}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#707988]">Payment date</dt>
                    <dd className="mt-1 font-medium">{selectedReceipt.paymentDate}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#707988]">Payment method</dt>
                    <dd className="mt-1 font-medium">{selectedReceipt.paymentMethod}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#707988]">Applied to</dt>
                    <dd className="mt-1 font-medium">{selectedReceiptInvoice?.invoiceNumber || selectedReceipt.invoiceId || 'Unallocated'}</dd>
                  </div>
                </dl>

                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E1E5EB] bg-[#F5F7FA] text-[10px] uppercase tracking-wider text-[#707988]">
                      <th className="px-3 py-3 font-semibold">Item</th>
                      <th className="px-3 py-3 font-semibold">Details</th>
                      <th className="px-3 py-3 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedReceiptInvoice?.lineItems.length
                      ? selectedReceiptInvoice.lineItems.map((item, index) => {
                        const service = (item as typeof item & { service?: string }).service;
                        const amount = Number(item.total ?? Number(item.quantity || 1) * Number(item.unitPrice || 0));
                        return (
                          <tr key={item.id || `${selectedReceiptInvoice.id}-receipt-item-${index}`} className="border-b border-[#E1E5EB]">
                            <td className="px-3 py-4 font-medium">{service || 'Service'}</td>
                            <td className="break-words px-3 py-4">{item.description || 'Payment received'}</td>
                            <td className="whitespace-nowrap px-3 py-4 text-right font-mono">{formatMoney(amount, paymentCurrency(selectedReceipt))}</td>
                          </tr>
                        );
                      })
                      : <tr className="border-b border-[#E1E5EB]">
                        <td colSpan={2} className="break-words px-3 py-4">{selectedReceipt.description || 'Payment received'}</td>
                        <td className="whitespace-nowrap px-3 py-4 text-right font-mono">{formatMoney(selectedReceipt.amount, paymentCurrency(selectedReceipt))}</td>
                      </tr>}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th className="px-3 py-4 text-left text-sm font-semibold">Total received</th>
                      <td className="px-3 py-4 text-right font-mono text-lg font-bold">{formatMoney(selectedReceipt.amount, paymentCurrency(selectedReceipt))}</td>
                    </tr>
                  </tfoot>
                </table>

                <div className="grid gap-3 border-t border-[#E1E5EB] pt-4 text-xs sm:grid-cols-2">
                  <div>
                    <div className="font-semibold">Transaction reference</div>
                    <div className="mt-1 break-all text-[#586273]">{selectedReceipt.transactionReference || '—'}</div>
                  </div>
                  <div className="sm:text-right">
                    <div className="font-semibold">Receipt status</div>
                    <div className="mt-1 text-[#248A3D]">{selectedReceipt.status}</div>
                  </div>
                </div>

                <footer className="border-t border-[#E1E5EB] pt-4 text-xs text-[#707988]">
                  This electronic receipt confirms payment recorded by Codex Dynamics.
                  <span className="mt-1 block">{selectedReceipt.receiptNumber} · {paymentCurrency(selectedReceipt)}</span>
                </footer>
              </div>
            </article>
          </section>
        </div>
      )}
    </div>
  );
}
