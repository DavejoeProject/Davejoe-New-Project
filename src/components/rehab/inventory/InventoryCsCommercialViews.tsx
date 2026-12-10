import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  Factory,
  FileText,
  Headphones,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { RehabInventoryCsService, RehabInventoryCsSnapshot } from '../../../services/rehabInventoryCsService';
import { formatNaira } from '../../../services/materialsService';

interface CommercialViewProps {
  snapshot: RehabInventoryCsSnapshot;
  actorId?: string;
  canApprovePR: boolean;
  onRefresh: () => Promise<void>;
  onBanner: (type: 'success' | 'error', msg: string) => void;
}

// ----------------------------------------------------------------------------
// 5. COMMERCIAL ORDERS & CUSTOMER SERVICE VIEW
// ----------------------------------------------------------------------------
export const CommercialCsView: React.FC<CommercialViewProps> = ({ snapshot, actorId, onRefresh, onBanner }) => {
  const [subTab, setSubTab] = useState<'orders' | 'customers' | 'enquiries' | 'quotations' | 'dispatch' | 'tickets'>('orders');
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [prodJobOrder, setProdJobOrder] = useState<string | null>(null);
  const [dispatchOrderId, setDispatchOrderId] = useState<string | null>(null);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  // Order form state
  const [custId, setCustId] = useState(snapshot.customers[0]?.id || '');
  const [prodId, setProdId] = useState(snapshot.paintProducts[0]?.id || '');
  const [orderQty, setOrderQty] = useState(20);
  const [dueDate, setDueDate] = useState('2026-12-15');
  const [reqProdIfShort, setReqProdIfShort] = useState(true);

  // Production job trigger state
  const [jobFormulaId, setJobFormulaId] = useState(snapshot.formulas[0]?.id || '');
  const [jobMachineId, setJobMachineId] = useState(snapshot.machines[0]?.id || '');
  const [jobQty, setJobQty] = useState(50);

  // Dispatch waybill state
  const [driverName, setDriverName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');

  // Ticket state
  const [tktSubject, setTktSubject] = useState('');
  const [tktCategory, setTktCategory] = useState<'delivery' | 'quality' | 'billing' | 'packaging' | 'general'>('delivery');
  const [tktPriority, setTktPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [tktDesc, setTktDesc] = useState('');

  // Customer state
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerType, setCustomerType] = useState<'distributor' | 'contractor' | 'retail' | 'corporate'>('contractor');

  const selectedProduct = snapshot.paintProducts.find((p) => p.id === prodId);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    const res = await RehabInventoryCsService.createSalesOrder(snapshot.mode, {
      customerId: custId,
      productId: prodId,
      quantity: orderQty,
      unitPrice: Number(selectedProduct.unit_selling_price || 0),
      deliveryDueDate: dueDate,
      requestProductionIfShort: reqProdIfShort,
      availableStock: selectedProduct.current_stock,
      actorId,
    });
    if (res.success) {
      onBanner('success', `Sales Order ${res.reference} created.`);
      setNewOrderOpen(false);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to create sales order.');
    }
  };

  const handleTriggerJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const order = snapshot.salesOrders.find((o) => o.id === prodJobOrder);
    if (!order) return;
    const res = await RehabInventoryCsService.triggerProductionJob(snapshot.mode, {
      productId: order.product_id || snapshot.paintProducts[0]?.id || '',
      formulaId: jobFormulaId,
      machineId: jobMachineId || undefined,
      targetQty: jobQty,
      priority: 'high',
      scheduledDate: new Date().toISOString().split('T')[0],
      stageNotes: `Triggered from Sales Order ${order.order_number}`,
      actorId,
    });
    if (res.success) {
      onBanner('success', `Production Job ${res.reference} queued for factory floor.`);
      setProdJobOrder(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to trigger production job.');
    }
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchOrderId) return;
    const res = await RehabInventoryCsService.createDispatchWaybill(snapshot.mode, {
      orderId: dispatchOrderId,
      driverName: driverName.trim(),
      vehicleNumber: vehicleNumber.trim(),
      actorId,
    });
    if (res.success) {
      onBanner('success', `Dispatch Waybill ${res.reference} issued.`);
      setDispatchOrderId(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to issue waybill.');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabInventoryCsService.createCustomerTicket(snapshot.mode, {
      customerId: custId,
      category: tktCategory,
      priority: tktPriority,
      subject: tktSubject.trim(),
      description: tktDesc.trim(),
      actorId,
    });
    if (res.success) {
      onBanner('success', `Customer Ticket ${res.reference} logged.`);
      setTicketModalOpen(false);
      setTktSubject('');
      setTktDesc('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to log ticket.');
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabInventoryCsService.createCustomer(snapshot.mode, {
      companyName: companyName.trim(),
      contactName: contactName.trim(),
      phone: phone.trim(),
      customerType,
    });
    if (res.success) {
      onBanner('success', `Customer ${res.reference} registered.`);
      setCustomerModalOpen(false);
      setCompanyName('');
      setContactName('');
      setPhone('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to register customer.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Third-Party Sales &amp; Customer Service Operations</h2>
          <p className="text-xs text-slate-500">Strict commercial boundary: isolated from factory machine operators.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCustomerModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            New Customer
          </button>
          <button
            type="button"
            onClick={() => setTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Headphones className="w-3.5 h-3.5" />
            Log CS Ticket
          </button>
          <button
            type="button"
            onClick={() => setNewOrderOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Sales Order
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'orders', label: `Sales Orders (${snapshot.salesOrders.length})` },
          { id: 'customers', label: `Customers (${snapshot.customers.length})` },
          { id: 'enquiries', label: `Enquiries (${snapshot.enquiries.length})` },
          { id: 'quotations', label: `Quotations (${snapshot.quotations.length})` },
          { id: 'dispatch', label: `Dispatch & Waybills (${snapshot.waybills.length})` },
          { id: 'tickets', label: `CS Tickets (${snapshot.tickets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as any)}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
              subTab === t.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'orders' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-3 font-bold">Order / Customer</th>
                  <th className="px-4 py-3 font-bold">Paint Product &amp; Qty</th>
                  <th className="px-4 py-3 font-bold">Stock Availability</th>
                  <th className="px-4 py-3 font-bold text-right">Amount</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.salesOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{o.order_number}</p>
                      <p className="text-slate-600">{o.customer_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{o.product_name}</p>
                      <p className="text-[11px] font-mono text-slate-500">Qty: {o.quantity} buckets</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          o.stock_availability_state === 'available'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {o.stock_availability_state.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">{formatNaira(o.total_amount)}</td>
                    <td className="px-4 py-3 uppercase text-[10px] font-bold text-slate-700">{o.status}</td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      {o.stock_availability_state !== 'available' && (
                        <button
                          type="button"
                          onClick={() => {
                            setProdJobOrder(o.id);
                            setJobQty(o.quantity || 50);
                          }}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-md cursor-pointer"
                        >
                          Trigger Production Job
                        </button>
                      )}
                      {o.status !== 'dispatched' && o.status !== 'delivered' && (
                        <button
                          type="button"
                          onClick={() => setDispatchOrderId(o.id)}
                          className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-md cursor-pointer"
                        >
                          Issue Waybill
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'customers' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Code / Company</th>
                <th className="px-4 py-3 font-bold">Contact</th>
                <th className="px-4 py-3 font-bold">Segment</th>
                <th className="px-4 py-3 font-bold">Credit Standing</th>
                <th className="px-4 py-3 font-bold">Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">{c.company_name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{c.customer_code}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-slate-800">{c.contact_name}</p>
                    <p className="text-[11px] text-slate-500">{c.phone}</p>
                  </td>
                  <td className="px-4 py-3 capitalize">{c.customer_type}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 rounded-sm">
                      {c.credit_status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{c.address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'enquiries' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Enquiry #</th>
                <th className="px-4 py-3 font-bold">Customer</th>
                <th className="px-4 py-3 font-bold">Channel</th>
                <th className="px-4 py-3 font-bold">Subject &amp; Requirement</th>
                <th className="px-4 py-3 font-bold">Follow-Up</th>
                <th className="px-4 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.enquiries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900">{e.enquiry_number}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{e.customer_name}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-slate-600">{e.channel}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{e.subject}</p>
                    <p className="text-[11px] text-slate-500">{e.requested_summary}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{e.follow_up_date || '—'}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-blue-700">{e.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'quotations' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Quote #</th>
                <th className="px-4 py-3 font-bold">Customer</th>
                <th className="px-4 py-3 font-bold">Items Summary</th>
                <th className="px-4 py-3 font-bold text-right">Total</th>
                <th className="px-4 py-3 font-bold">Valid Until</th>
                <th className="px-4 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.quotations.map((q) => (
                <tr key={q.id}>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900">{q.quote_number}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{q.customer_name}</td>
                  <td className="px-4 py-3 text-slate-600">{q.summary}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold">{formatNaira(q.total_amount)}</td>
                  <td className="px-4 py-3 text-slate-600">{q.valid_until || '—'}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-emerald-700">{q.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'dispatch' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Waybill #</th>
                <th className="px-4 py-3 font-bold">Sales Order &amp; Customer</th>
                <th className="px-4 py-3 font-bold">Driver &amp; Vehicle</th>
                <th className="px-4 py-3 font-bold">Dispatch Date</th>
                <th className="px-4 py-3 font-bold">Delivery Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.waybills.map((w) => (
                <tr key={w.id}>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900">{w.waybill_number}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{w.customer_name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{w.order_number}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-slate-800">{w.driver_name || 'Assigned Driver'}</p>
                    <p className="text-[11px] font-mono text-slate-500">{w.vehicle_number || '—'}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{new Date(w.dispatch_date).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-blue-100 text-blue-800 rounded-sm">
                      {w.delivery_status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'tickets' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Ticket #</th>
                <th className="px-4 py-3 font-bold">Customer</th>
                <th className="px-4 py-3 font-bold">Category / Priority</th>
                <th className="px-4 py-3 font-bold">Subject</th>
                <th className="px-4 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.tickets.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900">{t.ticket_number}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{t.customer_name}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-slate-600">
                    {t.category} • {t.priority}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-800">{t.subject}</p>
                    <p className="text-[11px] text-slate-500">{t.description}</p>
                  </td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-amber-700">{t.status.replace('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* New Sales Order Modal */}
      {newOrderOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Create Rehab Customer Sales Order</h3>
              <button type="button" onClick={() => setNewOrderOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateOrder} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer *</label>
                <select value={custId} onChange={(e) => setCustId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.company_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Finished Paint SKU *</label>
                <select value={prodId} onChange={(e) => setProdId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.paintProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Available: {p.current_stock})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Order Quantity *</label>
                  <input type="number" min="1" value={orderQty} onChange={(e) => setOrderQty(Number(e.target.value))} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Delivery Due Date</label>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>
              <label className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <input type="checkbox" checked={reqProdIfShort} onChange={(e) => setReqProdIfShort(e.target.checked)} />
                <span>Flag backorder production request if stock is insufficient</span>
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setNewOrderOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">Confirm Order</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Trigger Production Job Modal */}
      {prodJobOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Trigger Factory Production Job</h3>
              <button type="button" onClick={() => setProdJobOrder(null)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleTriggerJob} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Approved Master Formula *</label>
                <select value={jobFormulaId} onChange={(e) => setJobFormulaId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.formulas.map((f) => (
                    <option key={f.id} value={f.id}>{f.formula_code} (v{f.version_number})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Machine Line</label>
                <select value={jobMachineId} onChange={(e) => setJobMachineId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.machines.map((m) => (
                    <option key={m.id} value={m.id}>{m.machine_code} — {m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Batch Quantity (Buckets)</label>
                <input type="number" min="1" value={jobQty} onChange={(e) => setJobQty(Number(e.target.value))} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setProdJobOrder(null)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-amber-600 text-white font-bold rounded-lg">Queue Production Job</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dispatch Waybill Modal */}
      {dispatchOrderId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Issue Dispatch Waybill</h3>
              <button type="button" onClick={() => setDispatchOrderId(null)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleDispatch} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Driver Name *</label>
                <input type="text" required value={driverName} onChange={(e) => setDriverName(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Vehicle Plate Number *</label>
                <input type="text" required value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setDispatchOrderId(null)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-slate-900 text-white font-bold rounded-lg">Dispatch Order</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Customer Ticket Modal */}
      {ticketModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Log Customer Service Ticket</h3>
              <button type="button" onClick={() => setTicketModalOpen(false)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer *</label>
                <select value={custId} onChange={(e) => setCustId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.customers.map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="delivery">Delivery</option>
                    <option value="quality">Quality / Shade</option>
                    <option value="packaging">Packaging</option>
                    <option value="billing">Billing</option>
                    <option value="general">General</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Priority</label>
                  <select value={tktPriority} onChange={(e) => setTktPriority(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subject *</label>
                <input type="text" required value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Details *</label>
                <textarea required rows={3} value={tktDesc} onChange={(e) => setTktDesc(e.target.value)} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setTicketModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">Log Ticket</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Customer Modal */}
      {customerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Register Rehab Paint Customer</h3>
              <button type="button" onClick={() => setCustomerModalOpen(false)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Company / Customer Name *</label>
                <input type="text" required value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Contact Person *</label>
                  <input type="text" required value={contactName} onChange={(e) => setContactName(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone *</label>
                  <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Segment</label>
                <select value={customerType} onChange={(e) => setCustomerType(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <option value="contractor">Contractor</option>
                  <option value="distributor">Distributor</option>
                  <option value="corporate">Corporate</option>
                  <option value="retail">Retail</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setCustomerModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">Save Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 6. DAVEJOE INTERCOMPANY ORDERS VIEW
// ----------------------------------------------------------------------------
export const DavejoeIntercompanyView: React.FC<CommercialViewProps> = ({ snapshot, actorId, onRefresh, onBanner }) => {
  const [fulfillingId, setFulfillingId] = useState<string | null>(null);
  const [selectedProjId, setSelectedProjId] = useState('');

  const handleFulfill = async (reqId: string, productId: string, qty: number, projectId?: string) => {
    setFulfillingId(reqId);
    const res = await RehabInventoryCsService.fulfillIntercompanyRequisition(snapshot.mode, {
      requisitionId: reqId,
      productId,
      quantity: qty,
      destinationProjectId: projectId || selectedProjId || undefined,
      authorizedBy: actorId,
      notes: 'Intercompany transfer dispatched from Rehab Factory to Davejoe Interiors',
    });
    setFulfillingId(null);
    if (res.success) {
      onBanner('success', `Atomic Intercompany Transfer completed (#${res.reference}). Both Rehab & Davejoe ledgers updated.`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Intercompany transfer failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Davejoe Interiors — Intercompany Paint Orders</h2>
          <p className="text-xs text-slate-500">
            Fulfilling an approved requisition atomically deducts Rehab finished stock and credits Davejoe Inventory via RPC.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">Default Project Target:</span>
          <select
            value={selectedProjId}
            onChange={(e) => setSelectedProjId(e.target.value)}
            className="h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs"
          >
            <option value="">Davejoe Central Store</option>
            {snapshot.davejoeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code ? `[${p.project_code}] ` : ''}{p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">Requisition #</th>
                <th className="px-4 py-3 font-bold">Destination Project</th>
                <th className="px-4 py-3 font-bold">Paint Product</th>
                <th className="px-4 py-3 font-bold text-right">Requested / Fulfilled</th>
                <th className="px-4 py-3 font-bold">Status &amp; Transfer Code</th>
                <th className="px-4 py-3 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.intercompanyRequisitions.map((r) => {
                const canFulfill = r.status === 'requested' || r.status === 'approved' || r.status === 'reserved';
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{r.req_number}</td>
                    <td className="px-4 py-3 text-slate-800">{r.project_name}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{r.product_name}</td>
                    <td className="px-4 py-3 text-right font-mono">
                      {r.requested_qty} / <strong className="text-emerald-700">{r.fulfilled_qty}</strong>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                          r.status === 'dispatched_to_davejoe' || r.status === 'received'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {r.status.replace(/_/g, ' ')}
                      </span>
                      {r.transfer_code && <p className="font-mono text-[11px] text-slate-500 mt-0.5">{r.transfer_code}</p>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canFulfill ? (
                        <button
                          type="button"
                          disabled={fulfillingId === r.id}
                          onClick={() => handleFulfill(r.id, r.product_id, r.requested_qty, r.project_id || undefined)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-md cursor-pointer disabled:opacity-50"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          {fulfillingId === r.id ? 'Transferring...' : 'Dispatch to Davejoe'}
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-700">Transferred</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ----------------------------------------------------------------------------
// 7. PURCHASE REQUISITIONS & SUPPLIERS VIEW (WITH STRICT SoD)
// ----------------------------------------------------------------------------
export const PurchaseRequisitionsView: React.FC<CommercialViewProps> = ({
  snapshot,
  actorId,
  canApprovePR,
  onRefresh,
  onBanner,
}) => {
  const [prOpen, setPrOpen] = useState(false);
  const [matId, setMatId] = useState(snapshot.rawMaterials[0]?.id || '');
  const [supId, setSupId] = useState(snapshot.suppliers[0]?.id || '');
  const [qty, setQty] = useState(500);
  const [unitCost, setUnitCost] = useState(3000);
  const [reason, setReason] = useState('');
  const [urgency, setUrgency] = useState<'normal' | 'urgent' | 'critical'>('normal');

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabInventoryCsService.createPurchaseRequisition(snapshot.mode, {
      rawMaterialId: matId,
      supplierId: supId || undefined,
      requestedQty: qty,
      estimatedUnitCost: unitCost,
      reason: reason.trim(),
      urgency,
      actorId: actorId || '',
    });
    if (res.success) {
      onBanner('success', `Purchase Requisition ${res.reference} submitted for Leadership approval.`);
      setPrOpen(false);
      setReason('');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to submit PR.');
    }
  };

  const handleApprovePr = async (prId: string, approve: boolean) => {
    const res = await RehabInventoryCsService.approvePurchaseRequisition(snapshot.mode, {
      prId,
      approve,
    });
    if (res.success) {
      onBanner('success', approve ? 'Purchase Requisition approved.' : 'Purchase Requisition rejected.');
      await onRefresh();
    } else {
      onBanner('error', res.error || 'PR decision failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Raw Material Purchase Requisitions &amp; Suppliers</h2>
          <p className="text-xs text-slate-500">
            Separation of Duties enforced: staff who submit replenishment requisitions cannot self-approve them.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPrOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Purchase Requisition
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3 font-bold">PR # / Urgency</th>
                <th className="px-4 py-3 font-bold">Raw Material &amp; Supplier</th>
                <th className="px-4 py-3 font-bold text-right">Qty &amp; Est. Cost</th>
                <th className="px-4 py-3 font-bold">Justification</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold text-right">Approval</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.purchaseRequisitions.map((pr) => {
                const isSelfRequested = Boolean(actorId && pr.requested_by === actorId);
                return (
                  <tr key={pr.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-slate-900">{pr.pr_number}</p>
                      <span className="text-[10px] font-bold uppercase text-amber-700">{pr.urgency}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800">{pr.raw_material_name}</p>
                      <p className="text-[11px] text-slate-500">{pr.supplier_name || 'Open Supplier'}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <p className="font-bold">{pr.requested_qty.toLocaleString()}</p>
                      <p className="text-[11px] text-slate-500">{formatNaira(pr.requested_qty * pr.estimated_unit_cost)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{pr.reason}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-amber-100 text-amber-800 rounded-sm">
                        {pr.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {pr.status === 'pending_approval' && canApprovePR && !isSelfRequested ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleApprovePr(pr.id, true)}
                            className="px-2.5 py-1 bg-emerald-600 text-white font-bold rounded-md cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprovePr(pr.id, false)}
                            className="px-2.5 py-1 bg-rose-600 text-white font-bold rounded-md cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {isSelfRequested ? 'SoD: Pending Leadership' : pr.status === 'pending_approval' ? 'Pending Leadership' : 'Processed'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Suppliers Directory */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-900">Approved Chemical &amp; Packaging Suppliers</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5 font-bold">Supplier Code &amp; Name</th>
                <th className="px-4 py-2.5 font-bold">Contact</th>
                <th className="px-4 py-2.5 font-bold">Category</th>
                <th className="px-4 py-2.5 font-bold text-right">Lead Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5">
                    <p className="font-bold text-slate-900">{s.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{s.supplier_code}</p>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{s.contact_person} • {s.phone}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.category}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{s.lead_time_days} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {prOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Raise Raw Material Purchase Requisition</h3>
              <button type="button" onClick={() => setPrOpen(false)} className="text-slate-400"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreatePr} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Raw Material *</label>
                <select value={matId} onChange={(e) => setMatId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.rawMaterials.map((m) => (
                    <option key={m.id} value={m.id}>{m.sku} — {m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Preferred Supplier</label>
                <select value={supId} onChange={(e) => setSupId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Qty *</label>
                  <input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Est. Unit Cost</label>
                  <input type="number" min="0" value={unitCost} onChange={(e) => setUnitCost(Number(e.target.value))} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Urgency</label>
                  <select value={urgency} onChange={(e) => setUrgency(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Replenishment Reason *</label>
                <input type="text" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Stock below reorder threshold" className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setPrOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">Submit Requisition</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// 8. 13-REPORT EXPORT SUITE VIEW
// ----------------------------------------------------------------------------
export const RehabReportsView: React.FC<{ snapshot: RehabInventoryCsSnapshot }> = ({ snapshot }) => {
  const reports: Array<{
    code: string;
    title: string;
    description: string;
    count: number;
    onExport: () => void;
  }> = [
    {
      code: 'RPT-01',
      title: 'Raw Material Valuation & Stock Balance',
      description: 'Available, reserved, quarantined stock, and cost valuation per SKU.',
      count: snapshot.rawMaterials.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_01_raw_material_valuation.csv',
          ['SKU', 'Material', 'Available', 'Reserved', 'Quarantined', 'Unit Cost', 'Valuation'],
          snapshot.rawMaterials.map((m) => [
            m.sku,
            m.name,
            m.current_stock,
            m.reserved_stock,
            m.quarantined_stock,
            m.unit_cost || 0,
            m.current_stock * (m.unit_cost || 0),
          ])
        ),
    },
    {
      code: 'RPT-02',
      title: 'Raw Material Lot Expiry & Quarantine Register',
      description: 'Lot-level quantities, expiry horizon, and QC hold flags.',
      count: snapshot.rawMaterialLots.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_02_lot_expiry_quarantine.csv',
          ['Lot', 'Material ID', 'Remaining', 'Expiry Date', 'QC Status', 'Notes'],
          snapshot.rawMaterialLots.map((l) => [l.lot_number, l.raw_material_id, l.quantity_remaining, l.expiry_date, l.qc_status, l.inspection_notes])
        ),
    },
    {
      code: 'RPT-03',
      title: 'Low Stock & Reorder Replenishment Alert Report',
      description: 'Raw materials and finished SKUs at or below safety reorder threshold.',
      count: snapshot.rawMaterials.filter((m) => m.current_stock <= m.reorder_level).length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_03_low_stock_alerts.csv',
          ['SKU', 'Material', 'Current Stock', 'Reorder Level', 'Min Order Qty'],
          snapshot.rawMaterials
            .filter((m) => m.current_stock <= m.reorder_level)
            .map((m) => [m.sku, m.name, m.current_stock, m.reorder_level, m.min_order_qty])
        ),
    },
    {
      code: 'RPT-04',
      title: 'Finished Paint Catalogue & Stock Valuation',
      description: 'Finished paint SKUs, pack sizes, factory stock, and commercial price.',
      count: snapshot.paintProducts.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_04_finished_paint_stock.csv',
          ['SKU', 'Product', 'Category', 'Stock', 'Unit Cost', 'Selling Price'],
          snapshot.paintProducts.map((p) => [p.sku, p.name, p.category, p.current_stock, p.unit_cost_price || 0, p.unit_selling_price || 0])
        ),
    },
    {
      code: 'RPT-05',
      title: 'Batch Output, Yield & QC Hold Queue',
      description: 'All production batches across QC Hold, Available, Quarantined, and Accepted.',
      count: snapshot.finishedBatches.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_05_finished_batches_qc.csv',
          ['Batch #', 'Job #', 'Product', 'Qty Produced', 'Yield %', 'Status', 'QC Inspector'],
          snapshot.finishedBatches.map((b) => [b.batch_number, b.job_number, b.product_name, b.quantity_produced, b.yield_pct, b.stock_status, b.qc_inspected_by_name])
        ),
    },
    {
      code: 'RPT-06',
      title: 'Material Handover Custody & Acknowledgement Audit',
      description: 'Requested vs Issued vs Operator Acknowledged quantities by production job.',
      count: snapshot.handoverRequests.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_06_handover_custody.csv',
          ['Request #', 'Job #', 'Material', 'Requested', 'Issued', 'Acknowledged', 'Status'],
          snapshot.handoverRequests.map((h) => [h.request_number, h.job_number, h.raw_material_name, h.requested_qty, h.issued_qty, h.acknowledged_qty, h.status])
        ),
    },
    {
      code: 'RPT-07',
      title: 'Handover Discrepancy & Shrinkage Exception Log',
      description: 'All quantity mismatches flagged upon floor receipt (including 250/250/245/5kg variances).',
      count: snapshot.handoverDiscrepancies.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_07_handover_discrepancies.csv',
          ['Request #', 'Job #', 'Material', 'Requested', 'Issued', 'Acknowledged', 'Discrepancy', 'Reason', 'Status'],
          snapshot.handoverDiscrepancies.map((d) => [d.request_number, d.job_number, d.raw_material_name, d.requested_qty, d.issued_qty, d.acknowledged_qty, d.discrepancy_qty, d.reason, d.status])
        ),
    },
    {
      code: 'RPT-08',
      title: 'Immutable Raw Material Movement Ledger',
      description: 'Append-only receipts, handover issues, returns, and quarantine logs.',
      count: snapshot.rawMaterialMovements.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_08_raw_material_ledger.csv',
          ['Date', 'Material', 'Lot', 'Type', 'Qty', 'Prev', 'New', 'Ref'],
          snapshot.rawMaterialMovements.map((m) => [m.created_at, m.raw_material_name, m.lot_number, m.movement_type, m.quantity, m.previous_stock, m.new_stock, m.reference_id])
        ),
    },
    {
      code: 'RPT-09',
      title: 'Finished Paint Ledger & Third-Party Dispatch History',
      description: 'Production intakes, Davejoe transfers, and commercial sales movements.',
      count: snapshot.finishedStockMovements.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_09_finished_paint_ledger.csv',
          ['Date', 'Product', 'Type', 'Qty', 'Prev', 'New', 'Ref', 'Total Value'],
          snapshot.finishedStockMovements.map((m) => [m.created_at, m.product_name, m.movement_type, m.quantity, m.previous_stock, m.new_stock, m.reference_id, m.total_price])
        ),
    },
    {
      code: 'RPT-10',
      title: 'Third-Party Sales Orders & Fulfillment Pipeline',
      description: 'Confirmed orders, stock availability flags, and backorder production triggers.',
      count: snapshot.salesOrders.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_10_sales_orders.csv',
          ['Order #', 'Customer', 'Product', 'Qty', 'Total Amount', 'Stock State', 'Status'],
          snapshot.salesOrders.map((o) => [o.order_number, o.customer_name, o.product_name, o.quantity, o.total_amount, o.stock_availability_state, o.status])
        ),
    },
    {
      code: 'RPT-11',
      title: 'Dispatch Waybills & Proof of Delivery Log',
      description: 'Drivers, vehicles, dispatch timestamps, and delivery statuses.',
      count: snapshot.waybills.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_11_dispatch_waybills.csv',
          ['Waybill #', 'Order #', 'Customer', 'Driver', 'Vehicle', 'Dispatch Date', 'Status'],
          snapshot.waybills.map((w) => [w.waybill_number, w.order_number, w.customer_name, w.driver_name, w.vehicle_number, w.dispatch_date, w.delivery_status])
        ),
    },
    {
      code: 'RPT-12',
      title: 'Customer Service Enquiries, Quotations & Tickets',
      description: 'Active commercial enquiries, quotes, and customer support tickets.',
      count: snapshot.tickets.length + snapshot.enquiries.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_12_customer_service_tickets.csv',
          ['Ticket #', 'Customer', 'Category', 'Priority', 'Subject', 'Status'],
          snapshot.tickets.map((t) => [t.ticket_number, t.customer_name, t.category, t.priority, t.subject, t.status])
        ),
    },
    {
      code: 'RPT-13',
      title: 'Davejoe Intercompany Paint Requisitions & Transfers',
      description: 'Internal transfers between Rehab Global Paint Factory and Davejoe Interiors.',
      count: snapshot.intercompanyRequisitions.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_13_davejoe_intercompany_transfers.csv',
          ['Req #', 'Project', 'Product', 'Requested Qty', 'Fulfilled Qty', 'Status', 'Transfer Code'],
          snapshot.intercompanyRequisitions.map((r) => [r.req_number, r.project_name, r.product_name, r.requested_qty, r.fulfilled_qty, r.status, r.transfer_code])
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Factory Inventory &amp; Customer Service Reports (13 Standard Exports)</h2>
        <p className="text-xs text-slate-500">One-click CSV downloads across inventory custody, QC hold, commercial orders, and intercompany transfers.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {reports.map((r) => (
          <div key={r.code} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3 shadow-2xs">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-900 text-white rounded-sm">{r.code}</span>
                <span className="text-[11px] font-semibold text-slate-500">{r.count} record(s)</span>
              </div>
              <h4 className="text-sm font-bold text-slate-900">{r.title}</h4>
              <p className="text-xs text-slate-500 mt-1">{r.description}</p>
            </div>
            <button
              type="button"
              onClick={r.onExport}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
