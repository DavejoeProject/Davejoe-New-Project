import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileText,
  Headphones,
  Lock,
  MessageSquarePlus,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import {
  DemoCustomerEnquiry,
  DemoQuotation,
  DemoQuotationLineItem,
} from '../../../data/rehabDemoFixtures';
import {
  computeQuotationTotals,
  RehabInventoryCsService,
  RehabInventoryCsSnapshot,
} from '../../../services/rehabInventoryCsService';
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
  const { profile, user, hasPermission } = useAuth();
  const canApplyDiscount = hasPermission('rehab.quotations.discount');
  const actorName =
    profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    'Factory CS Officer';

  const [subTab, setSubTab] = useState<'orders' | 'customers' | 'enquiries' | 'quotations' | 'dispatch' | 'tickets'>('orders');
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [prodJobOrder, setProdJobOrder] = useState<string | null>(null);
  const [dispatchOrderId, setDispatchOrderId] = useState<string | null>(null);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  // Enquiry modals & filter state
  const [enquiryFilter, setEnquiryFilter] = useState<'all' | 'open' | 'quoted' | 'won' | 'lost' | 'closed'>('all');
  const [newEnquiryOpen, setNewEnquiryOpen] = useState(false);
  const [activeEnquiry, setActiveEnquiry] = useState<DemoCustomerEnquiry | null>(null);
  const [enqCustId, setEnqCustId] = useState('');
  const [enqCustName, setEnqCustName] = useState('');
  const [enqContactPerson, setEnqContactPerson] = useState('');
  const [enqPhone, setEnqPhone] = useState('');
  const [enqEmail, setEnqEmail] = useState('');
  const [enqDate, setEnqDate] = useState(new Date().toISOString().slice(0, 10));
  const [enqChannel, setEnqChannel] = useState<DemoCustomerEnquiry['channel']>('phone');
  const [enqSource, setEnqSource] = useState('');
  const [enqProdId, setEnqProdId] = useState('');
  const [enqProdInterest, setEnqProdInterest] = useState('');
  const [enqColourPref, setEnqColourPref] = useState('');
  const [enqFinishPref, setEnqFinishPref] = useState('');
  const [enqEstQty, setEnqEstQty] = useState<string>('25');
  const [enqSubject, setEnqSubject] = useState('');
  const [enqRequirements, setEnqRequirements] = useState('');
  const [enqAssignedTo, setEnqAssignedTo] = useState(actorName);
  const [enqFollowUpDate, setEnqFollowUpDate] = useState('');
  const [enqInitialStatus, setEnqInitialStatus] = useState<'open' | 'quoted' | 'closed'>('open');
  const [enqNotes, setEnqNotes] = useState('');

  // Enquiry Follow-Up drawer state
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpNextDate, setFollowUpNextDate] = useState('');
  const [followUpStatus, setFollowUpStatus] = useState<DemoCustomerEnquiry['status']>('open');

  // Quotation modal state (create & edit draft)
  const [quotationModalOpen, setQuotationModalOpen] = useState(false);
  const [editingQuotationId, setEditingQuotationId] = useState<string | null>(null);
  const [qtCustId, setQtCustId] = useState(snapshot.customers[0]?.id || '');
  const [qtEnquiryId, setQtEnquiryId] = useState('');
  const [qtItems, setQtItems] = useState<DemoQuotationLineItem[]>(() => {
    const p = snapshot.paintProducts[0];
    return p
      ? [
          {
            product_id: p.id,
            sku: p.sku,
            product_name: p.name,
            quantity: 20,
            unit_price: Number(p.unit_selling_price || 0),
            line_total: 20 * Number(p.unit_selling_price || 0),
          },
        ]
      : [];
  });
  const [qtDiscountMode, setQtDiscountMode] = useState<'none' | 'percent' | 'fixed'>('none');
  const [qtDiscountValue, setQtDiscountValue] = useState<number>(0);
  const [qtDiscountReason, setQtDiscountReason] = useState('');
  const [qtTaxRatePct, setQtTaxRatePct] = useState<number>(0);
  const [qtDeliveryCharge, setQtDeliveryCharge] = useState<number>(0);
  const [qtValidUntil, setQtValidUntil] = useState('2026-12-24');
  const [qtTerms, setQtTerms] = useState('Payment before dispatch; batch COA provided upon factory release.');
  const [qtNotes, setQtNotes] = useState('');

  // Convert Quotation to Sales Order modal state
  const [convertQuoteTarget, setConvertQuoteTarget] = useState<DemoQuotation | null>(null);
  const [convertDueDate, setConvertDueDate] = useState('2026-12-18');
  const [convertReqProd, setConvertReqProd] = useState(true);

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

  const quotationTotals = useMemo(
    () =>
      computeQuotationTotals({
        items: qtItems,
        discountMode: canApplyDiscount ? qtDiscountMode : 'none',
        discountValue: canApplyDiscount ? qtDiscountValue : 0,
        taxRatePct: qtTaxRatePct,
        deliveryCharge: qtDeliveryCharge,
      }),
    [qtItems, qtDiscountMode, qtDiscountValue, qtTaxRatePct, qtDeliveryCharge, canApplyDiscount]
  );

  const filteredEnquiries = useMemo(
    () =>
      snapshot.enquiries.filter((e) => (enquiryFilter === 'all' ? true : e.status === enquiryFilter)),
    [snapshot.enquiries, enquiryFilter]
  );

  const resetEnquiryForm = () => {
    setEnqCustId('');
    setEnqCustName('');
    setEnqContactPerson('');
    setEnqPhone('');
    setEnqEmail('');
    setEnqDate(new Date().toISOString().slice(0, 10));
    setEnqChannel('phone');
    setEnqSource('');
    setEnqProdId('');
    setEnqProdInterest('');
    setEnqColourPref('');
    setEnqFinishPref('');
    setEnqEstQty('25');
    setEnqSubject('');
    setEnqRequirements('');
    setEnqAssignedTo(actorName);
    setEnqFollowUpDate('');
    setEnqInitialStatus('open');
    setEnqNotes('');
  };

  const openNewQuotationModal = (prefill?: {
    customerId?: string | null;
    enquiryId?: string | null;
    productId?: string | null;
    qty?: number | null;
    notes?: string | null;
  }) => {
    setEditingQuotationId(null);
    setQtCustId(prefill?.customerId || snapshot.customers[0]?.id || '');
    setQtEnquiryId(prefill?.enquiryId || '');
    const targetProd =
      snapshot.paintProducts.find((p) => p.id === prefill?.productId) || snapshot.paintProducts[0];
    const defaultQty = prefill?.qty && prefill.qty > 0 ? Number(prefill.qty) : 20;
    setQtItems(
      targetProd
        ? [
            {
              product_id: targetProd.id,
              sku: targetProd.sku,
              product_name: targetProd.name,
              quantity: defaultQty,
              unit_price: Number(targetProd.unit_selling_price || 0),
              line_total: defaultQty * Number(targetProd.unit_selling_price || 0),
            },
          ]
        : []
    );
    setQtDiscountMode('none');
    setQtDiscountValue(0);
    setQtDiscountReason('');
    setQtTaxRatePct(0);
    setQtDeliveryCharge(0);
    setQtValidUntil('2026-12-24');
    setQtTerms('Payment before dispatch; batch COA provided upon factory release.');
    setQtNotes(prefill?.notes || '');
    setQuotationModalOpen(true);
  };

  const openEditDraftQuotation = (q: DemoQuotation) => {
    setEditingQuotationId(q.id);
    setQtCustId(q.customer_id);
    setQtEnquiryId(q.enquiry_id || '');
    setQtItems(q.items.length > 0 ? q.items : []);
    if (q.discount_amount > 0 && q.discount_pct > 0) {
      setQtDiscountMode('percent');
      setQtDiscountValue(q.discount_pct);
    } else if (q.discount_amount > 0) {
      setQtDiscountMode('fixed');
      setQtDiscountValue(q.discount_amount);
    } else {
      setQtDiscountMode('none');
      setQtDiscountValue(0);
    }
    setQtDiscountReason(q.discount_reason || '');
    setQtTaxRatePct(q.tax_rate_pct || 0);
    setQtDeliveryCharge(q.delivery_charge || 0);
    setQtValidUntil(q.valid_until || '');
    setQtTerms(q.terms_conditions || '');
    setQtNotes(q.notes || '');
    setQuotationModalOpen(true);
  };

  const handleCreateEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await RehabInventoryCsService.createEnquiry(snapshot.mode, {
      customerId: enqCustId || undefined,
      customerName: enqCustName,
      contactPerson: enqContactPerson,
      phone: enqPhone,
      email: enqEmail,
      enquiryDate: enqDate,
      channel: enqChannel,
      enquirySource: enqSource,
      productId: enqProdId || undefined,
      productInterest: enqProdInterest,
      colourPreference: enqColourPref,
      finishPreference: enqFinishPref,
      estimatedQuantity: enqEstQty ? Number(enqEstQty) : null,
      subject: enqSubject,
      requirements: enqRequirements,
      assignedTo: actorId,
      assignedToName: enqAssignedTo,
      followUpDate: enqFollowUpDate || undefined,
      status: enqInitialStatus,
      notes: enqNotes,
      actorName,
    });
    if (res.success) {
      onBanner('success', `Customer Enquiry ${res.reference} logged.`);
      setNewEnquiryOpen(false);
      resetEnquiryForm();
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to log enquiry.');
    }
  };

  const handleAddFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEnquiry) return;
    const res = await RehabInventoryCsService.addEnquiryFollowUp(snapshot.mode, {
      enquiryId: activeEnquiry.id,
      existingActivities: activeEnquiry.follow_up_activities || [],
      note: followUpNote,
      actor: actorName,
      nextFollowUpDate: followUpNextDate || undefined,
      status: followUpStatus,
    });
    if (res.success) {
      onBanner('success', `Follow-up logged for ${activeEnquiry.enquiry_number}.`);
      setFollowUpNote('');
      setActiveEnquiry(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to update enquiry follow-up.');
    }
  };

  const handleUpdateEnquiryStatus = async (status: DemoCustomerEnquiry['status']) => {
    if (!activeEnquiry) return;
    const res = await RehabInventoryCsService.updateEnquiry(snapshot.mode, {
      enquiryId: activeEnquiry.id,
      status,
      followUpDate: followUpNextDate || activeEnquiry.follow_up_date || null,
    });
    if (res.success) {
      onBanner('success', `Enquiry ${activeEnquiry.enquiry_number} updated to ${status.toUpperCase()}.`);
      setActiveEnquiry(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to update enquiry.');
    }
  };

  const handleSaveQuotation = async (targetStatus: 'draft' | 'sent') => {
    const res = editingQuotationId
      ? await RehabInventoryCsService.updateQuotation(snapshot.mode, {
          quotationId: editingQuotationId,
          customerId: qtCustId,
          items: qtItems,
          discountMode: canApplyDiscount ? qtDiscountMode : 'none',
          discountValue: canApplyDiscount ? qtDiscountValue : 0,
          discountReason: canApplyDiscount ? qtDiscountReason : null,
          taxRatePct: qtTaxRatePct,
          deliveryCharge: qtDeliveryCharge,
          validUntil: qtValidUntil || null,
          termsConditions: qtTerms || null,
          notes: qtNotes || null,
          status: targetStatus,
        })
      : await RehabInventoryCsService.createQuotation(snapshot.mode, {
          customerId: qtCustId,
          enquiryId: qtEnquiryId || null,
          items: qtItems,
          discountMode: canApplyDiscount ? qtDiscountMode : 'none',
          discountValue: canApplyDiscount ? qtDiscountValue : 0,
          discountReason: canApplyDiscount ? qtDiscountReason : undefined,
          taxRatePct: qtTaxRatePct,
          deliveryCharge: qtDeliveryCharge,
          validUntil: qtValidUntil || undefined,
          termsConditions: qtTerms || undefined,
          notes: qtNotes || undefined,
          status: targetStatus,
          preparedById: actorId,
          preparedByName: actorName,
        });

    if (res.success) {
      onBanner(
        'success',
        editingQuotationId
          ? `Quotation updated (${targetStatus.toUpperCase()}).`
          : `Quotation ${res.reference} saved (${targetStatus.toUpperCase()}).`
      );
      setQuotationModalOpen(false);
      setEditingQuotationId(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to save quotation.');
    }
  };

  const handleQuotationStatusAction = async (q: DemoQuotation, nextStatus: 'sent' | 'accepted' | 'expired') => {
    const res = await RehabInventoryCsService.updateQuotation(snapshot.mode, {
      quotationId: q.id,
      status: nextStatus,
    });
    if (res.success) {
      onBanner('success', `Quotation ${q.quote_number} marked ${nextStatus.toUpperCase()}.`);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Failed to update quotation status.');
    }
  };

  const handleConvertQuotationToOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertQuoteTarget) return;
    const res = await RehabInventoryCsService.convertQuotationToOrder(snapshot.mode, {
      quotationId: convertQuoteTarget.id,
      deliveryDueDate: convertDueDate || undefined,
      requestProductionIfShort: convertReqProd,
    });
    if (res.success) {
      onBanner('success', `Quotation ${convertQuoteTarget.quote_number} converted to Sales Order ${res.reference}.`);
      setConvertQuoteTarget(null);
      await onRefresh();
    } else {
      onBanner('error', res.error || 'Quotation conversion failed.');
    }
  };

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
            onClick={() => {
              resetEnquiryForm();
              setNewEnquiryOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            New Enquiry
          </button>
          <button
            type="button"
            onClick={() => openNewQuotationModal()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            New Quotation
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
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', 'open', 'quoted', 'won', 'lost', 'closed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setEnquiryFilter(s)}
                  className={`px-2.5 py-1 rounded-md font-bold uppercase text-[10px] cursor-pointer ${
                    enquiryFilter === s ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                resetEnquiryForm();
                setNewEnquiryOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Log New Enquiry
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Enquiry # &amp; Date</th>
                    <th className="px-4 py-3 font-bold">Customer / Contact</th>
                    <th className="px-4 py-3 font-bold">Channel</th>
                    <th className="px-4 py-3 font-bold">Product &amp; Requirement</th>
                    <th className="px-4 py-3 font-bold">Follow-Up</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEnquiries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                        No enquiries match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEnquiries.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-slate-900">{e.enquiry_number}</p>
                          <p className="text-[11px] text-slate-500">{e.enquiry_date}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-800">{e.customer_name}</p>
                          <p className="text-[11px] text-slate-500">
                            {[e.contact_person, e.phone].filter(Boolean).join(' • ') || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="uppercase text-[10px] font-bold text-slate-700">
                            {e.channel.replace('_', ' ')}
                          </span>
                          {e.enquiry_source && <p className="text-[11px] text-slate-500">{e.enquiry_source}</p>}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="font-semibold text-slate-800">{e.subject}</p>
                          <p className="text-[11px] text-slate-500 truncate">{e.requested_summary || e.requirements || '—'}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-700 font-medium">{e.follow_up_date || '—'}</p>
                          <p className="text-[11px] text-slate-400">
                            {e.follow_up_activities?.length || 0} log(s)
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                              e.status === 'won'
                                ? 'bg-emerald-100 text-emerald-800'
                                : e.status === 'quoted'
                                ? 'bg-blue-100 text-blue-800'
                                : e.status === 'lost'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {e.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveEnquiry(e);
                              setFollowUpNextDate(e.follow_up_date || '');
                              setFollowUpStatus(e.status);
                              setFollowUpNote('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-bold rounded-md cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Follow Up
                          </button>
                          {e.customer_id && e.status !== 'won' && e.status !== 'closed' && (
                            <button
                              type="button"
                              onClick={() =>
                                openNewQuotationModal({
                                  customerId: e.customer_id,
                                  enquiryId: e.id,
                                  productId: e.product_id,
                                  qty: e.estimated_quantity,
                                  notes: `Prepared against Enquiry ${e.enquiry_number}: ${e.subject}`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-md cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              Quote
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'quotations' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-600">
              Multi-line paint quotations convert atomically to confirmed Sales Orders.
              {!canApplyDiscount && (
                <span className="ml-2 inline-flex items-center gap-1 text-amber-700 font-semibold">
                  <Lock className="w-3 h-3" />
                  Discount concessions restricted to Leadership
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => openNewQuotationModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#18b892] hover:bg-[#149e7d] text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Quotation
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Quote #</th>
                    <th className="px-4 py-3 font-bold">Customer</th>
                    <th className="px-4 py-3 font-bold">Line Items</th>
                    <th className="px-4 py-3 font-bold text-right">Subtotal / Adj.</th>
                    <th className="px-4 py-3 font-bold text-right">Grand Total</th>
                    <th className="px-4 py-3 font-bold">Valid Until</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.quotations.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900">{q.quote_number}</p>
                        {q.prepared_by_name && <p className="text-[11px] text-slate-500">{q.prepared_by_name}</p>}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-800">{q.customer_name}</td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs">
                        <p className="truncate">{q.summary}</p>
                        <p className="text-[11px] text-slate-400">{q.items.length} line item(s)</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-600">
                        <p>{formatNaira(q.subtotal)}</p>
                        {(q.discount_amount > 0 || q.tax_amount > 0 || q.delivery_charge > 0) && (
                          <p className="text-slate-400">
                            {q.discount_amount > 0 ? `-${formatNaira(q.discount_amount)} disc ` : ''}
                            {q.tax_amount > 0 ? `+${formatNaira(q.tax_amount)} tax ` : ''}
                            {q.delivery_charge > 0 ? `+${formatNaira(q.delivery_charge)} del` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                        {formatNaira(q.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{q.valid_until || '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm ${
                            q.status === 'converted' || q.status === 'accepted'
                              ? 'bg-emerald-100 text-emerald-800'
                              : q.status === 'sent'
                              ? 'bg-blue-100 text-blue-800'
                              : q.status === 'expired'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {q.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        {q.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditDraftQuotation(q)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-bold rounded-md cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit Draft
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuotationStatusAction(q, 'sent')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-md cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              Submit
                            </button>
                          </>
                        )}
                        {q.status === 'sent' && (
                          <button
                            type="button"
                            onClick={() => handleQuotationStatusAction(q, 'accepted')}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-md cursor-pointer"
                          >
                            Mark Accepted
                          </button>
                        )}
                        {(q.status === 'sent' || q.status === 'accepted') && (
                          <button
                            type="button"
                            onClick={() => {
                              setConvertQuoteTarget(q);
                              setConvertDueDate('2026-12-18');
                              setConvertReqProd(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-md cursor-pointer"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            Convert to Order
                          </button>
                        )}
                        {q.status === 'converted' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Order Created
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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

      {/* New Enquiry Modal */}
      {newEnquiryOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-4 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Log Customer Paint Enquiry</h3>
                <p className="text-[11px] text-slate-500">Capture prospect or account specification, colour preference, and follow-up schedule.</p>
              </div>
              <button type="button" onClick={() => setNewEnquiryOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateEnquiry} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Registered Customer (Optional)</label>
                  <select
                    value={enqCustId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEnqCustId(val);
                      const cust = snapshot.customers.find((c) => c.id === val);
                      if (cust) {
                        setEnqCustName(cust.company_name);
                        setEnqContactPerson(cust.contact_name);
                        setEnqPhone(cust.phone);
                        setEnqEmail(cust.email || '');
                      }
                    }}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="">-- Walk-in / New Prospect --</option>
                    {snapshot.customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.company_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Customer / Prospect Name *</label>
                  <input
                    type="text"
                    required
                    value={enqCustName}
                    onChange={(e) => setEnqCustName(e.target.value)}
                    placeholder="e.g. Victoria Island Estates Ltd"
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Contact Person</label>
                  <input type="text" value={enqContactPerson} onChange={(e) => setEnqContactPerson(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input type="tel" value={enqPhone} onChange={(e) => setEnqPhone(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input type="email" value={enqEmail} onChange={(e) => setEnqEmail(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Enquiry Date *</label>
                  <input type="date" required value={enqDate} onChange={(e) => setEnqDate(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Channel *</label>
                  <select value={enqChannel} onChange={(e) => setEnqChannel(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="phone">Phone</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="referral">Referral</option>
                    <option value="website">Website</option>
                    <option value="social_media">Social Media</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Enquiry Source Detail</label>
                  <input type="text" value={enqSource} onChange={(e) => setEnqSource(e.target.value)} placeholder="e.g. Architect Referral" className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Paint Product SKU Interest</label>
                  <select
                    value={enqProdId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setEnqProdId(pid);
                      const prod = snapshot.paintProducts.find((p) => p.id === pid);
                      if (prod) {
                        setEnqProdInterest(prod.name);
                        if (prod.color && !enqColourPref) setEnqColourPref(prod.color);
                        if (prod.finish_type && !enqFinishPref) setEnqFinishPref(prod.finish_type);
                      }
                    }}
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="">-- Custom / Multiple SKUs --</option>
                    {snapshot.paintProducts.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Interest Description</label>
                  <input
                    type="text"
                    value={enqProdInterest}
                    onChange={(e) => setEnqProdInterest(e.target.value)}
                    placeholder="e.g. Luxury Silk Emulsion & Primer"
                    className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Colour Preference</label>
                  <input type="text" value={enqColourPref} onChange={(e) => setEnqColourPref(e.target.value)} placeholder="e.g. Brilliant White" className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Finish Preference</label>
                  <input type="text" value={enqFinishPref} onChange={(e) => setEnqFinishPref(e.target.value)} placeholder="e.g. Silk Sheen / Matte" className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estimated Quantity</label>
                  <input type="number" min="1" value={enqEstQty} onChange={(e) => setEnqEstQty(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Enquiry Subject *</label>
                <input
                  type="text"
                  required
                  value={enqSubject}
                  onChange={(e) => setEnqSubject(e.target.value)}
                  placeholder="Summary of paint order enquiry"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Technical Requirements &amp; Delivery Notes</label>
                <textarea
                  rows={2}
                  value={enqRequirements}
                  onChange={(e) => setEnqRequirements(e.target.value)}
                  placeholder="Pack sizes, COA requirements, tinting instructions, or delivery schedule..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assigned CS Officer</label>
                  <input type="text" value={enqAssignedTo} onChange={(e) => setEnqAssignedTo(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Next Follow-Up Date</label>
                  <input type="date" value={enqFollowUpDate} onChange={(e) => setEnqFollowUpDate(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Initial Status</label>
                  <select value={enqInitialStatus} onChange={(e) => setEnqInitialStatus(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="open">Open</option>
                    <option value="quoted">Quoted</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Internal Notes</label>
                <textarea rows={2} value={enqNotes} onChange={(e) => setEnqNotes(e.target.value)} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setNewEnquiryOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] text-white font-bold rounded-lg">Save Enquiry</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enquiry Detail, Follow-Up & Conversion Modal */}
      {activeEnquiry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-4 my-8 max-h-[92vh] overflow-y-auto text-xs">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-slate-900 text-sm">{activeEnquiry.enquiry_number}</span>
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-blue-100 text-blue-800 rounded-sm">
                    {activeEnquiry.status}
                  </span>
                </div>
                <p className="font-bold text-slate-800 mt-1">{activeEnquiry.customer_name}</p>
                <p className="text-[11px] text-slate-500">
                  {[activeEnquiry.contact_person, activeEnquiry.phone, activeEnquiry.email].filter(Boolean).join(' • ') || 'No contact details logged'}
                </p>
              </div>
              <button type="button" onClick={() => setActiveEnquiry(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Product Interest</span>
                <p className="font-semibold text-slate-800">{activeEnquiry.product_interest || activeEnquiry.subject}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Colour / Finish</span>
                <p className="font-semibold text-slate-800">
                  {[activeEnquiry.colour_preference, activeEnquiry.finish_preference].filter(Boolean).join(' / ') || '—'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Est. Quantity</span>
                <p className="font-mono font-bold text-slate-800">{activeEnquiry.estimated_quantity ?? '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400">Assigned Officer</span>
                <p className="font-semibold text-slate-800">{activeEnquiry.assigned_to_name || 'CS Desk'}</p>
              </div>
            </div>

            {activeEnquiry.requirements && (
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[10px] uppercase font-bold text-slate-400 mb-1">Technical Requirements</p>
                <p className="text-slate-700">{activeEnquiry.requirements}</p>
              </div>
            )}

            {/* Conversion Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <div>
                <p className="font-bold text-emerald-950">Commercial Conversion</p>
                <p className="text-[11px] text-emerald-800">
                  {activeEnquiry.customer_id
                    ? 'Convert this enquiry directly into a formal quotation or sales order.'
                    : 'Register this prospect as a Rehab customer first to link quotations or sales orders.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeEnquiry.customer_id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const enq = activeEnquiry;
                        setActiveEnquiry(null);
                        openNewQuotationModal({
                          customerId: enq.customer_id,
                          enquiryId: enq.id,
                          productId: enq.product_id,
                          qty: enq.estimated_quantity,
                          notes: `Prepared against Enquiry ${enq.enquiry_number}: ${enq.subject}`,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Create Quotation
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const enq = activeEnquiry;
                        setActiveEnquiry(null);
                        setCustId(enq.customer_id || snapshot.customers[0]?.id || '');
                        if (enq.product_id) setProdId(enq.product_id);
                        if (enq.estimated_quantity) setOrderQty(enq.estimated_quantity);
                        setNewOrderOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-lg cursor-pointer"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      Convert to Order
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyName(activeEnquiry.customer_name);
                      setContactName(activeEnquiry.contact_person || '');
                      setPhone(activeEnquiry.phone || '');
                      setActiveEnquiry(null);
                      setCustomerModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white font-bold rounded-lg cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Register Customer First
                  </button>
                )}
              </div>
            </div>

            {/* Follow-up activity timeline */}
            <div className="space-y-2">
              <p className="font-bold text-slate-900 flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-[#18b892]" />
                Follow-Up Activity Log ({activeEnquiry.follow_up_activities?.length || 0})
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {(activeEnquiry.follow_up_activities || []).length === 0 ? (
                  <p className="text-slate-400 italic">No follow-up notes recorded yet.</p>
                ) : (
                  activeEnquiry.follow_up_activities.map((act, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex justify-between gap-2">
                      <div>
                        <p className="text-slate-800 font-medium">{act.note}</p>
                        <p className="text-[10px] text-slate-400">{act.actor || 'CS Officer'}</p>
                      </div>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">{act.date}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Add Follow-up & Status Form */}
            <form onSubmit={handleAddFollowUp} className="space-y-3 border-t border-slate-100 pt-3">
              <p className="font-bold text-slate-900 flex items-center gap-1.5">
                <MessageSquarePlus className="w-4 h-4 text-[#18b892]" />
                Log Follow-Up Activity &amp; Status
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Enquiry Status</label>
                  <select value={followUpStatus} onChange={(e) => setFollowUpStatus(e.target.value as any)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <option value="open">Open</option>
                    <option value="quoted">Quoted</option>
                    <option value="won">Won</option>
                    <option value="lost">Lost</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Next Follow-Up Date</label>
                  <input type="date" value={followUpNextDate} onChange={(e) => setFollowUpNextDate(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Follow-Up Summary *</label>
                <textarea
                  rows={2}
                  required
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                  placeholder="Call outcome, sample request, or customer decision..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleUpdateEnquiryStatus('lost')}
                    className="px-3 py-2 border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold rounded-lg cursor-pointer"
                  >
                    Mark Lost
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateEnquiryStatus('closed')}
                    className="px-3 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold rounded-lg cursor-pointer"
                  >
                    Close Enquiry
                  </button>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setActiveEnquiry(null)} className="px-4 py-2 border border-slate-200 rounded-lg">
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-lg cursor-pointer">
                    Save Follow-Up
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Multi-Line Quotation Create / Edit Draft Modal */}
      {quotationModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full p-6 space-y-4 my-8 max-h-[92vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingQuotationId ? 'Edit Draft Quotation' : 'Create Commercial Paint Quotation'}
                </h3>
                <p className="text-[11px] text-slate-500">Prepared by {actorName} • Server-enforced discount &amp; conversion rules.</p>
              </div>
              <button type="button" onClick={() => setQuotationModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Registered Customer *</label>
                <select value={qtCustId} onChange={(e) => setQtCustId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {snapshot.customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.company_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Linked Enquiry (Optional)</label>
                <select value={qtEnquiryId} onChange={(e) => setQtEnquiryId(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <option value="">-- Direct Quote --</option>
                  {snapshot.enquiries.map((e) => (
                    <option key={e.id} value={e.id}>{e.enquiry_number} — {e.customer_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Valid Until</label>
                <input type="date" value={qtValidUntil} onChange={(e) => setQtValidUntil(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
            </div>

            {/* Line Items Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Paint Line Items</span>
                <button
                  type="button"
                  onClick={() => {
                    const p = snapshot.paintProducts[0];
                    if (!p) return;
                    setQtItems((prev) => [
                      ...prev,
                      {
                        product_id: p.id,
                        sku: p.sku,
                        product_name: p.name,
                        quantity: 10,
                        unit_price: Number(p.unit_selling_price || 0),
                        line_total: 10 * Number(p.unit_selling_price || 0),
                      },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-md cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add Line
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-bold">Finished Paint SKU</th>
                      <th className="px-3 py-2 font-bold w-24">Qty</th>
                      <th className="px-3 py-2 font-bold w-32">Unit Price (NGN)</th>
                      <th className="px-3 py-2 font-bold text-right w-32">Line Total</th>
                      <th className="px-2 py-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qtItems.map((line, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <select
                            value={line.product_id}
                            onChange={(e) => {
                              const prod = snapshot.paintProducts.find((p) => p.id === e.target.value);
                              if (!prod) return;
                              setQtItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        product_id: prod.id,
                                        sku: prod.sku,
                                        product_name: prod.name,
                                        unit_price: Number(prod.unit_selling_price || 0),
                                      }
                                    : it
                                )
                              );
                            }}
                            className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-md"
                          >
                            {snapshot.paintProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} (Stock: {p.current_stock})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="1"
                            value={line.quantity}
                            onChange={(e) => {
                              const q = Number(e.target.value);
                              setQtItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, quantity: q } : it))
                              );
                            }}
                            className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-md font-mono"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.unit_price}
                            onChange={(e) => {
                              const up = Number(e.target.value);
                              setQtItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, unit_price: up } : it))
                              );
                            }}
                            className="w-full h-8 px-2 bg-slate-50 border border-slate-200 rounded-md font-mono"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                          {formatNaira(quotationTotals.lineTotals[idx] || 0)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          {qtItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setQtItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Discount, Tax & Delivery Governance */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Commercial Adjustments</span>
                  {!canApplyDiscount && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
                      <Lock className="w-3 h-3" />
                      Discount Restricted
                    </span>
                  )}
                </div>
                {!canApplyDiscount && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 p-2 rounded-lg">
                    Discount concessions require <span className="font-mono font-bold">rehab.quotations.discount</span> permission (Leadership approval). Company discount tier limits are pending policy sign-off.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Discount Type</label>
                    <select
                      disabled={!canApplyDiscount}
                      value={qtDiscountMode}
                      onChange={(e) => setQtDiscountMode(e.target.value as any)}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md disabled:opacity-50"
                    >
                      <option value="none">No Discount</option>
                      <option value="percent">Percent (%)</option>
                      <option value="fixed">Fixed Amount (NGN)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Discount Value</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={!canApplyDiscount || qtDiscountMode === 'none'}
                      value={qtDiscountValue}
                      onChange={(e) => setQtDiscountValue(Number(e.target.value))}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md font-mono disabled:opacity-50"
                    />
                  </div>
                </div>
                {canApplyDiscount && qtDiscountMode !== 'none' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Discount Justification</label>
                    <input
                      type="text"
                      value={qtDiscountReason}
                      onChange={(e) => setQtDiscountReason(e.target.value)}
                      placeholder="Volume concession or approved contract pricing"
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Tax Rate (%) — Default 0%</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={qtTaxRatePct}
                      onChange={(e) => setQtTaxRatePct(Number(e.target.value))}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Delivery Charge (NGN)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={qtDeliveryCharge}
                      onChange={(e) => setQtDeliveryCharge(Number(e.target.value))}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  Tax defaults to 0% — company VAT/WHT policy is not auto-applied unless entered manually.
                </p>
              </div>

              <div className="space-y-3 p-3 rounded-xl bg-slate-900 text-slate-100 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <p className="text-[10px] uppercase font-bold tracking-wider text-emerald-400">Quotation Financial Summary</p>
                  <div className="flex justify-between text-slate-300">
                    <span>Subtotal</span>
                    <span className="font-mono">{formatNaira(quotationTotals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Discount ({quotationTotals.discountPct}%)</span>
                    <span className="font-mono text-rose-300">-{formatNaira(quotationTotals.discountAmount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Tax ({quotationTotals.taxRatePct}%)</span>
                    <span className="font-mono">{formatNaira(quotationTotals.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Delivery Charge</span>
                    <span className="font-mono">{formatNaira(quotationTotals.deliveryCharge)}</span>
                  </div>
                </div>
                <div className="border-t border-slate-700 pt-2.5 flex justify-between items-center text-sm font-extrabold">
                  <span>Grand Total</span>
                  <span className="font-mono text-emerald-400 text-base">{formatNaira(quotationTotals.totalAmount)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Terms &amp; Conditions</label>
                <textarea rows={2} value={qtTerms} onChange={(e) => setQtTerms(e.target.value)} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Commercial Notes</label>
                <textarea rows={2} value={qtNotes} onChange={(e) => setQtNotes(e.target.value)} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setQuotationModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveQuotation('draft')}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold rounded-lg cursor-pointer"
              >
                Save as Draft
              </button>
              <button
                type="button"
                onClick={() => handleSaveQuotation('sent')}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Submit Quotation (Sent)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Convert Quotation -> Sales Order Modal */}
      {convertQuoteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Convert Quotation to Sales Order</h3>
              <button type="button" onClick={() => setConvertQuoteTarget(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConvertQuotationToOrder} className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p className="font-mono font-bold text-slate-900">{convertQuoteTarget.quote_number}</p>
                <p className="font-semibold text-slate-700">{convertQuoteTarget.customer_name}</p>
                <p className="text-slate-600">{convertQuoteTarget.summary}</p>
                <p className="font-mono font-bold text-emerald-700 pt-1">
                  Total: {formatNaira(convertQuoteTarget.total_amount)}
                </p>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Due Date</label>
                <input type="date" value={convertDueDate} onChange={(e) => setConvertDueDate(e.target.value)} className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <label className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <input type="checkbox" checked={convertReqProd} onChange={(e) => setConvertReqProd(e.target.checked)} />
                <span>Flag backorder production request automatically if any SKU is short</span>
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setConvertQuoteTarget(null)} className="px-4 py-2 border border-slate-200 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 bg-[#18b892] hover:bg-[#149e7d] text-white font-bold rounded-lg cursor-pointer">
                  Convert to Sales Order
                </button>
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
      description: 'All production batches across QC Hold, Approved/Rejected/Rework split, and Accepted.',
      count: snapshot.finishedBatches.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_05_finished_batches_qc.csv',
          ['Batch #', 'Job #', 'Product', 'Qty Produced', 'Approved Qty', 'Rejected Qty', 'Rework Qty', 'Yield %', 'Status', 'QC Started At', 'QC Inspected At', 'QC Inspector'],
          snapshot.finishedBatches.map((b) => [
            b.batch_number,
            b.job_number,
            b.product_name,
            b.quantity_produced,
            b.approved_qty,
            b.reject_qty,
            b.rework_qty,
            b.yield_pct,
            b.stock_status,
            b.qc_started_at,
            b.qc_inspected_at,
            b.qc_inspected_by_name,
          ])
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
      title: 'Customer Service Support Tickets Log',
      description: 'Customer delivery, quality, packaging, and billing support tickets.',
      count: snapshot.tickets.length,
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
    {
      code: 'RPT-14',
      title: 'Customer Enquiries & Follow-Up Pipeline',
      description: 'Enquiry intake channels, colour/finish requirements, follow-up schedule, and conversion outcomes.',
      count: snapshot.enquiries.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_14_customer_enquiries.csv',
          ['Enquiry #', 'Date', 'Customer', 'Contact', 'Phone', 'Channel', 'Product Interest', 'Colour', 'Finish', 'Est Qty', 'Follow-Up Date', 'Assigned To', 'Status'],
          snapshot.enquiries.map((e) => [
            e.enquiry_number,
            e.enquiry_date,
            e.customer_name,
            e.contact_person,
            e.phone,
            e.channel,
            e.product_interest || e.subject,
            e.colour_preference,
            e.finish_preference,
            e.estimated_quantity,
            e.follow_up_date,
            e.assigned_to_name,
            e.status,
          ])
        ),
    },
    {
      code: 'RPT-15',
      title: 'Quotations & Order Conversion Register',
      description: 'Multi-line quotations with subtotal, discount, tax, delivery charges, and conversion status.',
      count: snapshot.quotations.length,
      onExport: () =>
        RehabInventoryCsService.exportCsv(
          'rpt_15_quotations_register.csv',
          ['Quote #', 'Customer', 'Line Items', 'Subtotal', 'Discount', 'Tax', 'Delivery', 'Total Amount', 'Valid Until', 'Status', 'Prepared By'],
          snapshot.quotations.map((q) => [
            q.quote_number,
            q.customer_name,
            q.summary,
            q.subtotal,
            q.discount_amount,
            q.tax_amount,
            q.delivery_charge,
            q.total_amount,
            q.valid_until,
            q.status,
            q.prepared_by_name,
          ])
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Factory Inventory &amp; Customer Service Reports (15 Standard Exports)</h2>
        <p className="text-xs text-slate-500">One-click CSV downloads across inventory custody, QC hold, enquiries, quotations, commercial orders, and intercompany transfers.</p>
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
