import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEMO_CUSTOMERS,
  DEMO_CUSTOMER_ENQUIRIES,
  DEMO_CUSTOMER_TICKETS,
  DEMO_DISPATCH_WAYBILLS,
  DEMO_FINISHED_BATCHES,
  DEMO_FINISHED_MOVEMENTS,
  DEMO_FORMULAS,
  DEMO_HANDOVER_DISCREPANCIES,
  DEMO_HANDOVER_REQUESTS,
  DEMO_INTERCOMPANY_REQUISITIONS,
  DEMO_MACHINES,
  DEMO_PAINT_PRODUCTS,
  DEMO_PRODUCTION_JOBS,
  DEMO_PURCHASE_REQUISITIONS,
  DEMO_QUOTATIONS,
  DEMO_RAW_MATERIALS,
  DEMO_RAW_MATERIAL_LOTS,
  DEMO_RM_MOVEMENTS,
  DEMO_SALES_ORDERS,
  DEMO_SUPPLIERS,
  DemoCustomer,
  DemoCustomerEnquiry,
  DemoCustomerTicket,
  DemoDispatchWaybill,
  DemoEnquiryFollowUp,
  DemoFinishedBatch,
  DemoFinishedStockMovement,
  DemoFormula,
  DemoHandoverDiscrepancy,
  DemoIntercompanyRequisition,
  DemoMachine,
  DemoMaterialHandoverRequest,
  DemoPaintProduct,
  DemoProductionJob,
  DemoPurchaseRequisition,
  DemoQuotation,
  DemoQuotationLineItem,
  DemoRawMaterial,
  DemoRawMaterialLot,
  DemoRawMaterialMovement,
  DemoSalesOrder,
  DemoSupplier,
} from '../data/rehabDemoFixtures';

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export interface QuotationTotalsResult {
  lineTotals: number[];
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  taxableAmount: number;
  taxRatePct: number;
  taxAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

/**
 * Pure quotation calculation helper.
 * Does NOT invent company tax or discount defaults: taxRatePct=0 unless entered.
 */
export function computeQuotationTotals(params: {
  items: Array<{ quantity: number; unit_price: number }>;
  discountMode: 'none' | 'percent' | 'fixed';
  discountValue: number;
  taxRatePct: number;
  deliveryCharge: number;
}): QuotationTotalsResult {
  const lineTotals = params.items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unit_price) || 0);
    return round2(qty * price);
  });
  const subtotal = round2(lineTotals.reduce((acc, v) => acc + v, 0));

  let discountPct = 0;
  let discountAmount = 0;
  if (subtotal > 0 && params.discountMode === 'percent') {
    discountPct = Math.min(100, Math.max(0, round2(Number(params.discountValue) || 0)));
    discountAmount = round2(subtotal * (discountPct / 100));
  } else if (subtotal > 0 && params.discountMode === 'fixed') {
    discountAmount = Math.min(subtotal, Math.max(0, round2(Number(params.discountValue) || 0)));
    discountPct = round2((discountAmount / subtotal) * 100);
  }

  const taxableAmount = Math.max(0, round2(subtotal - discountAmount));
  const taxRatePct = Math.min(100, Math.max(0, round2(Number(params.taxRatePct) || 0)));
  const taxAmount = round2(taxableAmount * (taxRatePct / 100));
  const deliveryCharge = Math.max(0, round2(Number(params.deliveryCharge) || 0));
  const totalAmount = round2(taxableAmount + taxAmount + deliveryCharge);

  return {
    lineTotals,
    subtotal,
    discountPct,
    discountAmount,
    taxableAmount,
    taxRatePct,
    taxAmount,
    deliveryCharge,
    totalAmount,
  };
}

export interface RehabInventoryCsSnapshot {
  mode: 'live' | 'demo';
  demoReason?: string;
  rawMaterials: DemoRawMaterial[];
  rawMaterialLots: DemoRawMaterialLot[];
  paintProducts: DemoPaintProduct[];
  finishedBatches: DemoFinishedBatch[];
  rawMaterialMovements: DemoRawMaterialMovement[];
  finishedStockMovements: DemoFinishedStockMovement[];
  handoverRequests: DemoMaterialHandoverRequest[];
  handoverDiscrepancies: DemoHandoverDiscrepancy[];
  productionJobs: DemoProductionJob[];
  formulas: DemoFormula[];
  machines: DemoMachine[];
  suppliers: DemoSupplier[];
  customers: DemoCustomer[];
  enquiries: DemoCustomerEnquiry[];
  quotations: DemoQuotation[];
  salesOrders: DemoSalesOrder[];
  waybills: DemoDispatchWaybill[];
  tickets: DemoCustomerTicket[];
  purchaseRequisitions: DemoPurchaseRequisition[];
  intercompanyRequisitions: DemoIntercompanyRequisition[];
  davejoeProjects: Array<{ id: string; name: string; project_code?: string | null }>;
}

export interface RehabMutationResult {
  success: boolean;
  isDemoBlocked?: boolean;
  reference?: string | null;
  error: string | null;
}

const DEMO_WRITE_ERROR =
  'Live Rehab database migration not yet applied — write actions are disabled in read-only DEMO DATA preview.';

function isPendingMigrationError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

function getDemoSnapshot(reason: string): RehabInventoryCsSnapshot {
  return {
    mode: 'demo',
    demoReason: reason,
    rawMaterials: DEMO_RAW_MATERIALS,
    rawMaterialLots: DEMO_RAW_MATERIAL_LOTS,
    paintProducts: DEMO_PAINT_PRODUCTS,
    finishedBatches: DEMO_FINISHED_BATCHES,
    rawMaterialMovements: DEMO_RM_MOVEMENTS,
    finishedStockMovements: DEMO_FINISHED_MOVEMENTS,
    handoverRequests: DEMO_HANDOVER_REQUESTS,
    handoverDiscrepancies: DEMO_HANDOVER_DISCREPANCIES,
    productionJobs: DEMO_PRODUCTION_JOBS,
    formulas: DEMO_FORMULAS,
    machines: DEMO_MACHINES,
    suppliers: DEMO_SUPPLIERS,
    customers: DEMO_CUSTOMERS,
    enquiries: DEMO_CUSTOMER_ENQUIRIES,
    quotations: DEMO_QUOTATIONS,
    salesOrders: DEMO_SALES_ORDERS,
    waybills: DEMO_DISPATCH_WAYBILLS,
    tickets: DEMO_CUSTOMER_TICKETS,
    purchaseRequisitions: DEMO_PURCHASE_REQUISITIONS,
    intercompanyRequisitions: DEMO_INTERCOMPANY_REQUISITIONS,
    davejoeProjects: [
      { id: 'demo-proj-ikoyi', name: 'Ikoyi Penthouse Finishing', project_code: 'PRJ-IKY-01' },
      { id: 'demo-proj-lekki', name: 'Lekki Phase 1 Luxury Villa', project_code: 'PRJ-LEK-04' },
    ],
  };
}

export class RehabInventoryCsService {
  static async loadSnapshot(): Promise<RehabInventoryCsSnapshot> {
    if (!isSupabaseConfigured) {
      return getDemoSnapshot('Supabase environment is not configured locally.');
    }

    try {
      const [
        rmRes,
        lotsRes,
        prodRes,
        batchRes,
        rmMovRes,
        finMovRes,
        hndRes,
        discRes,
        jobsRes,
        frmRes,
        macRes,
        supRes,
        custRes,
        enqRes,
        qtRes,
        soRes,
        wbRes,
        tktRes,
        prRes,
        icrRes,
        projRes,
      ] = await Promise.all([
        supabase.from('rehab_raw_materials').select('*').order('name'),
        supabase.from('rehab_raw_material_lots').select('*').order('received_at', { ascending: false }),
        supabase.from('rehab_paint_products').select('*').order('name'),
        supabase.from('rehab_finished_batches').select('*, product:rehab_paint_products(name, sku), job:rehab_production_jobs(job_number)').order('created_at', { ascending: false }),
        supabase.from('rehab_raw_material_movements').select('*, raw_material:rehab_raw_materials(name), lot:rehab_raw_material_lots(lot_number)').order('created_at', { ascending: false }).limit(100),
        supabase.from('rehab_stock_movements').select('*, product:rehab_paint_products(name, sku)').order('created_at', { ascending: false }).limit(100),
        supabase.from('rehab_material_handover_requests').select('*, job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, sku, unit_of_measure), lot:rehab_raw_material_lots(lot_number)').order('requested_at', { ascending: false }),
        supabase.from('rehab_material_handover_discrepancies').select('*, request:rehab_material_handover_requests(request_number), job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, unit_of_measure)').order('created_at', { ascending: false }),
        supabase.from('rehab_production_jobs').select('*, product:rehab_paint_products(name, sku), formula:rehab_product_formulas(formula_code), machine:rehab_factory_machines(name)').order('created_at', { ascending: false }),
        supabase.from('rehab_product_formulas').select('*').eq('is_active', true).order('formula_code'),
        supabase.from('rehab_factory_machines').select('*').order('machine_code'),
        supabase.from('rehab_suppliers').select('*').order('name'),
        supabase.from('rehab_customers').select('*').order('company_name'),
        supabase.from('rehab_customer_enquiries').select('*').order('created_at', { ascending: false }),
        supabase.from('rehab_quotations').select('*, customer:rehab_customers(company_name)').order('created_at', { ascending: false }),
        supabase.from('rehab_sales_orders').select('*, customer:rehab_customers(company_name), items:rehab_sales_order_items(*, product:rehab_paint_products(name))').order('created_at', { ascending: false }),
        supabase.from('rehab_dispatch_waybills').select('*, order:rehab_sales_orders(order_number, customer:rehab_customers(company_name))').order('dispatch_date', { ascending: false }),
        supabase.from('rehab_customer_tickets').select('*, customer:rehab_customers(company_name), order:rehab_sales_orders(order_number)').order('created_at', { ascending: false }),
        supabase.from('rehab_purchase_requisitions').select('*, raw_material:rehab_raw_materials(name), supplier:rehab_suppliers(name)').order('created_at', { ascending: false }),
        supabase.from('rehab_intercompany_requisitions').select('*, product:rehab_paint_products(name), project:projects(name)').order('created_at', { ascending: false }),
        supabase.from('projects').select('id, name, project_code').order('name').limit(50),
      ]);

      const checkErr = rmRes.error || hndRes.error || custRes.error || batchRes.error;
      if (isPendingMigrationError(checkErr)) {
        return getDemoSnapshot('Rehab domain tables are pending SQL migration in Supabase.');
      }
      if (checkErr) {
        return getDemoSnapshot(`Unable to query Rehab live schema (${checkErr.message}).`);
      }

      return {
        mode: 'live',
        rawMaterials: (rmRes.data || []) as DemoRawMaterial[],
        rawMaterialLots: (lotsRes.data || []) as DemoRawMaterialLot[],
        paintProducts: (prodRes.data || []) as DemoPaintProduct[],
        finishedBatches: ((batchRes.data || []) as any[]).map((b) => ({
          ...b,
          approved_qty: Number(b.approved_qty ?? 0),
          qc_started_at: b.qc_started_at || null,
          job_number: b.job?.job_number || '-',
          product_name: b.product?.name || 'Paint Product',
          product_sku: b.product?.sku || '-',
          produced_by_name: b.produced_by || 'Operator',
          qc_inspected_by_name: b.qc_inspected_by || null,
        })),
        rawMaterialMovements: ((rmMovRes.data || []) as any[]).map((m) => ({
          ...m,
          raw_material_name: m.raw_material?.name || 'Raw Material',
          lot_number: m.lot?.lot_number || null,
        })),
        finishedStockMovements: ((finMovRes.data || []) as any[]).map((m) => ({
          ...m,
          product_name: m.product?.name || 'Paint Product',
          product_sku: m.product?.sku || '-',
        })),
        handoverRequests: ((hndRes.data || []) as any[]).map((h) => ({
          ...h,
          job_number: h.job?.job_number || '-',
          raw_material_name: h.raw_material?.name || 'Raw Material',
          raw_material_sku: h.raw_material?.sku || '-',
          unit_of_measure: h.raw_material?.unit_of_measure || 'kg',
          lot_number: h.lot?.lot_number || null,
          requested_by_name: h.requested_by || 'Operator',
        })),
        handoverDiscrepancies: ((discRes.data || []) as any[]).map((d) => ({
          ...d,
          request_number: d.request?.request_number || '-',
          job_number: d.job?.job_number || '-',
          raw_material_name: d.raw_material?.name || 'Raw Material',
          unit_of_measure: d.raw_material?.unit_of_measure || 'kg',
          reported_by_name: d.reported_by || 'Operator',
        })),
        productionJobs: ((jobsRes.data || []) as any[]).map((j) => ({
          ...j,
          product_name: j.product?.name || 'Paint Product',
          product_sku: j.product?.sku || '-',
          formula_code: j.formula?.formula_code || '-',
          machine_name: j.machine?.name || null,
          assigned_operator_name: j.assigned_operator_id || 'Unassigned',
        })),
        formulas: (frmRes.data || []) as DemoFormula[],
        machines: (macRes.data || []) as DemoMachine[],
        suppliers: (supRes.data || []) as DemoSupplier[],
        customers: (custRes.data || []) as DemoCustomer[],
        enquiries: ((enqRes.data || []) as any[]).map((e) => {
          const itemSummary = Array.isArray(e.requested_items)
            ? e.requested_items.map((x: any) => `${x.quantity || 1}x ${x.name || 'Item'}`).join(', ')
            : '';
          const interestSummary = [
            e.estimated_quantity ? `${e.estimated_quantity} units` : null,
            e.product_interest || null,
            e.colour_preference ? `Colour: ${e.colour_preference}` : null,
          ]
            .filter(Boolean)
            .join(' • ');
          return {
            ...e,
            contact_person: e.contact_person || null,
            phone: e.phone || null,
            email: e.email || null,
            enquiry_date: e.enquiry_date || (e.created_at ? String(e.created_at).slice(0, 10) : ''),
            enquiry_source: e.enquiry_source || null,
            product_id: e.product_id || null,
            product_interest: e.product_interest || null,
            colour_preference: e.colour_preference || null,
            finish_preference: e.finish_preference || null,
            estimated_quantity: e.estimated_quantity != null ? Number(e.estimated_quantity) : null,
            requirements: e.requirements || null,
            assigned_to_name: e.assigned_to_name || null,
            follow_up_activities: Array.isArray(e.follow_up_activities)
              ? (e.follow_up_activities as DemoEnquiryFollowUp[])
              : [],
            converted_quotation_id: e.converted_quotation_id || null,
            converted_order_id: e.converted_order_id || null,
            requested_summary: itemSummary || interestSummary || e.requirements || '',
          };
        }),
        quotations: ((qtRes.data || []) as any[]).map((q) => {
          const items: DemoQuotationLineItem[] = Array.isArray(q.items)
            ? q.items.map((x: any) => ({
                product_id: String(x.product_id || ''),
                sku: x.sku || undefined,
                product_name: String(x.product_name || 'Paint Product'),
                quantity: Number(x.quantity || 0),
                unit_price: Number(x.unit_price || 0),
                line_total: Number(x.line_total ?? Number(x.quantity || 0) * Number(x.unit_price || 0)),
              }))
            : [];
          return {
            ...q,
            enquiry_id: q.enquiry_id || null,
            customer_name: q.customer?.company_name || 'Customer',
            items,
            subtotal: Number(q.subtotal ?? 0),
            discount_pct: Number(q.discount_pct ?? 0),
            discount_amount: Number(q.discount_amount ?? 0),
            discount_reason: q.discount_reason || null,
            tax_rate_pct: Number(q.tax_rate_pct ?? 0),
            tax_amount: Number(q.tax_amount ?? 0),
            delivery_charge: Number(q.delivery_charge ?? 0),
            total_amount: Number(q.total_amount ?? 0),
            terms_conditions: q.terms_conditions || null,
            prepared_by_name: q.prepared_by_name || null,
            converted_order_id: q.converted_order_id || null,
            summary:
              items.length > 0
                ? items.map((x) => `${x.quantity}x ${x.product_name}`).join(', ')
                : 'Standard Quote',
          };
        }),
        salesOrders: ((soRes.data || []) as any[]).map((o) => {
          const firstItem = Array.isArray(o.items) ? o.items[0] : null;
          return {
            ...o,
            customer_name: o.customer?.company_name || 'Customer',
            product_id: firstItem?.product_id || '',
            product_name: firstItem?.product?.name || 'Paint Order',
            quantity: Number(firstItem?.quantity || 0),
          };
        }),
        waybills: ((wbRes.data || []) as any[]).map((w) => ({
          ...w,
          order_number: w.order?.order_number || '-',
          customer_name: w.order?.customer?.company_name || 'Customer',
        })),
        tickets: ((tktRes.data || []) as any[]).map((t) => ({
          ...t,
          customer_name: t.customer?.company_name || 'Customer',
          order_number: t.order?.order_number || null,
        })),
        purchaseRequisitions: ((prRes.data || []) as any[]).map((p) => ({
          ...p,
          raw_material_name: p.raw_material?.name || 'Raw Material',
          supplier_name: p.supplier?.name || null,
          requested_by_name: p.requested_by || 'Staff',
        })),
        intercompanyRequisitions: ((icrRes.data || []) as any[]).map((r) => ({
          ...r,
          product_name: r.product?.name || 'Paint Product',
          project_name: r.project?.name || 'Davejoe Central Store',
        })),
        davejoeProjects: (projRes.data || []) as Array<{ id: string; name: string; project_code?: string | null }>,
      };
    } catch (err: any) {
      return getDemoSnapshot(err?.message || 'Unable to reach Supabase.');
    }
  }

  static async receiveRawMaterial(
    mode: 'live' | 'demo',
    params: {
      rawMaterialId: string;
      supplierId?: string;
      lotNumber: string;
      quantity: number;
      unitCost: number;
      expiryDate?: string;
      deliveryNoteRef?: string;
      quarantine?: boolean;
      notes?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_receive_raw_material', {
      p_raw_material_id: params.rawMaterialId,
      p_supplier_id: params.supplierId || null,
      p_lot_number: params.lotNumber,
      p_quantity: params.quantity,
      p_unit_cost: params.unitCost,
      p_expiry_date: params.expiryDate || null,
      p_delivery_note_ref: params.deliveryNoteRef || null,
      p_quarantine: Boolean(params.quarantine),
      p_notes: params.notes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: (data as any)?.receipt_number || null, error: null };
  }

  static async issueMaterialHandover(
    mode: 'live' | 'demo',
    params: {
      requestId: string;
      lotId?: string;
      issuedQty: number;
      notes?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_issue_material_handover', {
      p_request_id: params.requestId,
      p_lot_id: params.lotId || null,
      p_issued_qty: params.issuedQty,
      p_notes: params.notes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: (data as any)?.status || null, error: null };
  }

  static async resolveHandoverDiscrepancy(
    mode: 'live' | 'demo',
    params: {
      discrepancyId: string;
      status: 'investigating' | 'resolved_adjusted' | 'resolved_reissued';
      resolutionNotes: string;
      actorId: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { error } = await supabase
      .from('rehab_material_handover_discrepancies')
      .update({
        status: params.status,
        resolution_notes: params.resolutionNotes,
        resolved_by: params.actorId,
        resolved_at: params.status.startsWith('resolved') ? new Date().toISOString() : null,
      })
      .eq('id', params.discrepancyId);
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async acceptFinishedBatch(
    mode: 'live' | 'demo',
    params: {
      batchId: string;
      stockStatus: string;
      warehouseLocation: string;
      notes?: string;
    }
  ): Promise<RehabMutationResult> {
    if (params.stockStatus === 'qc_hold' || params.stockStatus === 'quarantined') {
      return {
        success: false,
        error: `Blocked: Batch is currently in "${params.stockStatus}" and cannot be accepted into available inventory without independent QC release.`,
      };
    }
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_accept_finished_batch', {
      p_batch_id: params.batchId,
      p_warehouse_location: params.warehouseLocation,
      p_notes: params.notes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: (data as any)?.batch_number || null, error: null };
  }

  static async createCustomer(
    mode: 'live' | 'demo',
    params: {
      companyName: string;
      contactName: string;
      phone: string;
      email?: string;
      address?: string;
      customerType: 'distributor' | 'contractor' | 'retail' | 'corporate';
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const code = 'CUST-RHB-' + Math.floor(1000 + Math.random() * 9000);
    const { error } = await supabase.from('rehab_customers').insert({
      customer_code: code,
      company_name: params.companyName,
      contact_name: params.contactName,
      phone: params.phone,
      email: params.email || null,
      address: params.address || null,
      customer_type: params.customerType,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: code, error: null };
  }

  static async createEnquiry(
    mode: 'live' | 'demo',
    params: {
      customerId?: string;
      customerName: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      enquiryDate?: string;
      channel: 'phone' | 'whatsapp' | 'email' | 'walk_in' | 'referral' | 'website' | 'social_media' | 'other';
      enquirySource?: string;
      productId?: string;
      productInterest?: string;
      colourPreference?: string;
      finishPreference?: string;
      estimatedQuantity?: number | null;
      subject: string;
      requirements?: string;
      assignedTo?: string;
      assignedToName?: string;
      followUpDate?: string;
      status?: 'open' | 'quoted' | 'won' | 'lost' | 'closed';
      notes?: string;
      actorName?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const num = 'ENQ-RHB-' + new Date().getFullYear() + '-' + Math.floor(100 + Math.random() * 900);
    const today = new Date().toISOString().slice(0, 10);
    const initialActivities: DemoEnquiryFollowUp[] = [
      {
        date: params.enquiryDate || today,
        note: params.notes?.trim() || `Enquiry logged (${params.subject})`,
        actor: params.actorName || params.assignedToName || 'CS Officer',
      },
    ];
    const requestedItems = params.productInterest
      ? [{ name: params.productInterest, quantity: params.estimatedQuantity || 1 }]
      : [];

    const { error } = await supabase.from('rehab_customer_enquiries').insert({
      enquiry_number: num,
      customer_id: params.customerId || null,
      customer_name: params.customerName.trim(),
      contact_person: params.contactPerson?.trim() || null,
      phone: params.phone?.trim() || null,
      email: params.email?.trim() || null,
      enquiry_date: params.enquiryDate || today,
      channel: params.channel,
      enquiry_source: params.enquirySource?.trim() || null,
      product_id: params.productId || null,
      product_interest: params.productInterest?.trim() || null,
      colour_preference: params.colourPreference?.trim() || null,
      finish_preference: params.finishPreference?.trim() || null,
      estimated_quantity:
        params.estimatedQuantity != null && Number(params.estimatedQuantity) > 0
          ? Number(params.estimatedQuantity)
          : null,
      subject: params.subject.trim(),
      requirements: params.requirements?.trim() || null,
      requested_items: requestedItems,
      status: params.status || 'open',
      follow_up_date: params.followUpDate || null,
      assigned_to: params.assignedTo || null,
      assigned_to_name: params.assignedToName?.trim() || null,
      follow_up_activities: initialActivities,
      notes: params.notes?.trim() || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: num, error: null };
  }

  static async updateEnquiry(
    mode: 'live' | 'demo',
    params: {
      enquiryId: string;
      status?: 'open' | 'quoted' | 'won' | 'lost' | 'closed';
      followUpDate?: string | null;
      assignedToName?: string | null;
      requirements?: string | null;
      notes?: string | null;
      convertedQuotationId?: string | null;
      convertedOrderId?: string | null;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (params.status !== undefined) patch.status = params.status;
    if (params.followUpDate !== undefined) patch.follow_up_date = params.followUpDate || null;
    if (params.assignedToName !== undefined) patch.assigned_to_name = params.assignedToName || null;
    if (params.requirements !== undefined) patch.requirements = params.requirements || null;
    if (params.notes !== undefined) patch.notes = params.notes || null;
    if (params.convertedQuotationId !== undefined) patch.converted_quotation_id = params.convertedQuotationId;
    if (params.convertedOrderId !== undefined) patch.converted_order_id = params.convertedOrderId;

    const { error } = await supabase.from('rehab_customer_enquiries').update(patch).eq('id', params.enquiryId);
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async addEnquiryFollowUp(
    mode: 'live' | 'demo',
    params: {
      enquiryId: string;
      existingActivities: DemoEnquiryFollowUp[];
      note: string;
      actor?: string;
      nextFollowUpDate?: string;
      status?: 'open' | 'quoted' | 'won' | 'lost' | 'closed';
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    if (!params.note.trim()) {
      return { success: false, error: 'Follow-up activity note cannot be empty.' };
    }
    const nextActivities: DemoEnquiryFollowUp[] = [
      ...(params.existingActivities || []),
      {
        date: new Date().toISOString().slice(0, 10),
        note: params.note.trim(),
        actor: params.actor || 'CS Officer',
      },
    ];
    const patch: Record<string, any> = {
      follow_up_activities: nextActivities,
      updated_at: new Date().toISOString(),
    };
    if (params.nextFollowUpDate !== undefined) {
      patch.follow_up_date = params.nextFollowUpDate || null;
    }
    if (params.status !== undefined) {
      patch.status = params.status;
    }
    const { error } = await supabase.from('rehab_customer_enquiries').update(patch).eq('id', params.enquiryId);
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async createQuotation(
    mode: 'live' | 'demo',
    params: {
      customerId: string;
      enquiryId?: string | null;
      items: DemoQuotationLineItem[];
      discountMode: 'none' | 'percent' | 'fixed';
      discountValue: number;
      discountReason?: string;
      taxRatePct: number;
      deliveryCharge: number;
      validUntil?: string;
      termsConditions?: string;
      notes?: string;
      status: 'draft' | 'sent';
      preparedById?: string;
      preparedByName?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    if (!params.customerId) {
      return { success: false, error: 'Please select a registered customer for the quotation.' };
    }
    if (!params.items.length) {
      return { success: false, error: 'Quotation must include at least one paint line item.' };
    }
    const totals = computeQuotationTotals({
      items: params.items,
      discountMode: params.discountMode,
      discountValue: params.discountValue,
      taxRatePct: params.taxRatePct,
      deliveryCharge: params.deliveryCharge,
    });
    const quoteNumber = 'QT-RHB-' + new Date().getFullYear() + '-' + Math.floor(100 + Math.random() * 900);

    const { data, error } = await supabase
      .from('rehab_quotations')
      .insert({
        quote_number: quoteNumber,
        customer_id: params.customerId,
        enquiry_id: params.enquiryId || null,
        items: params.items.map((item, idx) => ({
          ...item,
          line_total: totals.lineTotals[idx],
        })),
        subtotal: totals.subtotal,
        discount_pct: totals.discountPct,
        discount_amount: totals.discountAmount,
        discount_reason: params.discountReason?.trim() || null,
        tax_rate_pct: totals.taxRatePct,
        tax_amount: totals.taxAmount,
        delivery_charge: totals.deliveryCharge,
        total_amount: totals.totalAmount,
        valid_until: params.validUntil || null,
        terms_conditions: params.termsConditions?.trim() || null,
        notes: params.notes?.trim() || null,
        status: params.status,
        prepared_by: params.preparedById || null,
        prepared_by_name: params.preparedByName?.trim() || null,
      })
      .select('id')
      .single();

    if (error) return { success: false, error: error.message };

    if (params.enquiryId && data?.id) {
      await supabase
        .from('rehab_customer_enquiries')
        .update({
          status: 'quoted',
          converted_quotation_id: data.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.enquiryId);
    }

    return { success: true, reference: quoteNumber, error: null };
  }

  static async updateQuotation(
    mode: 'live' | 'demo',
    params: {
      quotationId: string;
      customerId?: string;
      items?: DemoQuotationLineItem[];
      discountMode?: 'none' | 'percent' | 'fixed';
      discountValue?: number;
      discountReason?: string | null;
      taxRatePct?: number;
      deliveryCharge?: number;
      validUntil?: string | null;
      termsConditions?: string | null;
      notes?: string | null;
      status?: 'draft' | 'sent' | 'accepted' | 'expired';
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (params.customerId) patch.customer_id = params.customerId;
    if (params.items && params.items.length > 0) {
      const totals = computeQuotationTotals({
        items: params.items,
        discountMode: params.discountMode || 'none',
        discountValue: params.discountValue || 0,
        taxRatePct: params.taxRatePct || 0,
        deliveryCharge: params.deliveryCharge || 0,
      });
      patch.items = params.items.map((item, idx) => ({
        ...item,
        line_total: totals.lineTotals[idx],
      }));
      patch.subtotal = totals.subtotal;
      patch.discount_pct = totals.discountPct;
      patch.discount_amount = totals.discountAmount;
      patch.tax_rate_pct = totals.taxRatePct;
      patch.tax_amount = totals.taxAmount;
      patch.delivery_charge = totals.deliveryCharge;
      patch.total_amount = totals.totalAmount;
    }
    if (params.discountReason !== undefined) patch.discount_reason = params.discountReason || null;
    if (params.validUntil !== undefined) patch.valid_until = params.validUntil || null;
    if (params.termsConditions !== undefined) patch.terms_conditions = params.termsConditions || null;
    if (params.notes !== undefined) patch.notes = params.notes || null;
    if (params.status !== undefined) patch.status = params.status;

    const { error } = await supabase.from('rehab_quotations').update(patch).eq('id', params.quotationId);
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async convertQuotationToOrder(
    mode: 'live' | 'demo',
    params: {
      quotationId: string;
      deliveryDueDate?: string;
      requestProductionIfShort?: boolean;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_convert_quotation_to_order', {
      p_quotation_id: params.quotationId,
      p_delivery_due_date: params.deliveryDueDate || null,
      p_request_production_if_short: Boolean(params.requestProductionIfShort ?? true),
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: (data as any)?.order_number || null, error: null };
  }

  static async createSalesOrder(
    mode: 'live' | 'demo',
    params: {
      customerId: string;
      productId: string;
      quantity: number;
      unitPrice: number;
      deliveryDueDate?: string;
      requestProductionIfShort?: boolean;
      availableStock: number;
      actorId?: string;
      notes?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const orderNumber = 'SO-RHB-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(100 + Math.random() * 900);
    const totalAmount = params.quantity * params.unitPrice;
    const stockState =
      params.availableStock >= params.quantity
        ? 'available'
        : params.requestProductionIfShort
        ? 'backorder_production_requested'
        : 'partial';

    const { data: order, error: oErr } = await supabase
      .from('rehab_sales_orders')
      .insert({
        order_number: orderNumber,
        customer_id: params.customerId,
        delivery_due_date: params.deliveryDueDate || null,
        status: 'confirmed',
        stock_availability_state: stockState,
        production_requested: Boolean(params.requestProductionIfShort && params.availableStock < params.quantity),
        total_amount: totalAmount,
        notes: params.notes || null,
        created_by: params.actorId || null,
      })
      .select('id')
      .single();

    if (oErr) return { success: false, error: oErr.message };

    const { error: itemErr } = await supabase.from('rehab_sales_order_items').insert({
      order_id: order.id,
      product_id: params.productId,
      quantity: params.quantity,
      unit_price: params.unitPrice,
      line_total: totalAmount,
    });

    if (itemErr) return { success: false, error: itemErr.message };
    return { success: true, reference: orderNumber, error: null };
  }

  static async triggerProductionJob(
    mode: 'live' | 'demo',
    params: {
      productId: string;
      formulaId: string;
      machineId?: string;
      targetQty: number;
      priority: 'low' | 'normal' | 'high' | 'urgent';
      scheduledDate: string;
      stageNotes?: string;
      actorId?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const jobNumber = 'JOB-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000);
    const { error } = await supabase.from('rehab_production_jobs').insert({
      job_number: jobNumber,
      product_id: params.productId,
      formula_id: params.formulaId,
      machine_id: params.machineId || null,
      target_qty: params.targetQty,
      priority: params.priority,
      scheduled_date: params.scheduledDate,
      stage_notes: params.stageNotes || null,
      created_by: params.actorId || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: jobNumber, error: null };
  }

  static async createDispatchWaybill(
    mode: 'live' | 'demo',
    params: {
      orderId: string;
      driverName: string;
      vehicleNumber: string;
      actorId?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const waybillNumber = 'WB-RHB-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(100 + Math.random() * 900);
    const { error } = await supabase.from('rehab_dispatch_waybills').insert({
      waybill_number: waybillNumber,
      order_id: params.orderId,
      driver_name: params.driverName,
      vehicle_number: params.vehicleNumber,
      delivery_status: 'dispatched',
      dispatched_by: params.actorId || null,
    });
    if (error) return { success: false, error: error.message };
    await supabase.from('rehab_sales_orders').update({ status: 'dispatched' }).eq('id', params.orderId);
    return { success: true, reference: waybillNumber, error: null };
  }

  static async createCustomerTicket(
    mode: 'live' | 'demo',
    params: {
      customerId: string;
      orderId?: string;
      category: 'delivery' | 'quality' | 'billing' | 'packaging' | 'general';
      priority: 'low' | 'normal' | 'high' | 'urgent';
      subject: string;
      description: string;
      actorId?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const ticketNumber = 'TKT-RHB-' + Math.floor(1000 + Math.random() * 9000);
    const { error } = await supabase.from('rehab_customer_tickets').insert({
      ticket_number: ticketNumber,
      customer_id: params.customerId,
      order_id: params.orderId || null,
      category: params.category,
      priority: params.priority,
      subject: params.subject,
      description: params.description,
      created_by: params.actorId || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: ticketNumber, error: null };
  }

  static async createPurchaseRequisition(
    mode: 'live' | 'demo',
    params: {
      rawMaterialId: string;
      supplierId?: string;
      requestedQty: number;
      estimatedUnitCost: number;
      reason: string;
      urgency: 'normal' | 'urgent' | 'critical';
      expectedDeliveryDate?: string;
      actorId: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const prNumber = 'PR-RHB-' + Math.floor(1000 + Math.random() * 9000);
    const { error } = await supabase.from('rehab_purchase_requisitions').insert({
      pr_number: prNumber,
      raw_material_id: params.rawMaterialId,
      supplier_id: params.supplierId || null,
      requested_qty: params.requestedQty,
      estimated_unit_cost: params.estimatedUnitCost,
      reason: params.reason,
      urgency: params.urgency,
      expected_delivery_date: params.expectedDeliveryDate || null,
      requested_by: params.actorId,
      status: 'pending_approval',
      approved_by: null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: prNumber, error: null };
  }

  static async approvePurchaseRequisition(
    mode: 'live' | 'demo',
    params: {
      prId: string;
      approve: boolean;
      poNumber?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const { error } = await supabase.rpc('rehab_approve_purchase_requisition', {
      p_pr_id: params.prId,
      p_approve: params.approve,
      p_po_number: params.poNumber || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async fulfillIntercompanyRequisition(
    mode: 'live' | 'demo',
    params: {
      requisitionId: string;
      productId: string;
      quantity: number;
      destinationProjectId?: string;
      authorizedBy?: string;
      notes?: string;
    }
  ): Promise<RehabMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_WRITE_ERROR };
    }
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `icr_${crypto.randomUUID()}`
        : `icr_${Date.now()}`;

    const { data, error } = await supabase.rpc('transfer_rehab_paint_to_davejoe', {
      p_rehab_product_id: params.productId,
      p_quantity: params.quantity,
      p_destination_project_id: params.destinationProjectId || null,
      p_authorized_by: params.authorizedBy || null,
      p_notes: params.notes || null,
      p_idempotency_key: idempotencyKey,
    });
    if (error) return { success: false, error: error.message };
    const payload = data as { success?: boolean; transfer_code?: string; error?: string } | null;
    if (!payload?.success || !payload.transfer_code) {
      return { success: false, error: payload?.error || 'Intercompany paint transfer failed.' };
    }

    await supabase
      .from('rehab_intercompany_requisitions')
      .update({
        status: 'dispatched_to_davejoe',
        fulfilled_qty: params.quantity,
        transfer_code: payload.transfer_code,
        fulfilled_by: params.authorizedBy || null,
      })
      .eq('id', params.requisitionId);

    return { success: true, reference: payload.transfer_code, error: null };
  }

  static exportCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
    const escape = (val: string | number | null | undefined) => {
      const s = val == null ? '' : String(val);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
