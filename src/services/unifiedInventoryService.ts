import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { AuditLogger } from '../lib/audit';

export type InventoryBusinessUnit = 'davejoe' | 'rehab_global' | 'partner';
export type StockOwnership = 'davejoe_owned' | 'rehab_owned' | 'partner_owned' | 'consignment';

export interface InventoryCategoryConfig {
  id: string;
  name: string;
  iconName?: string;
  description: string;
}

export const DEFAULT_INVENTORY_CATEGORIES: InventoryCategoryConfig[] = [
  { id: 'paints', name: 'Paints & Coatings', description: 'Rehab Global emulsions, gloss, primer, and specialized coatings' },
  { id: 'tools', name: 'Tools & Equipment', description: 'Hand tools, power equipment, rollers, safety gear, and measuring devices' },
  { id: 'screeding', name: 'Screeding Materials', description: 'POP plaster, wall putty, skim coats, and smoothing compounds' },
  { id: 'diffusers', name: 'Aroma Diffusers & Fragrance', description: 'Luxury architectural aroma diffusers, fragrance oils, and reeds' },
  { id: 'flower_vases', name: 'Flower Vases & Planters', description: 'Ceramic, glass, acrylic, and metallic interior vases of all types' },
  { id: 'finishing', name: 'Interior Finishing Materials', description: 'Wallpapers, mouldings, acoustic panels, edge trimmings' },
  { id: 'building', name: 'Decorative & Building Items', description: 'Architectural accents, decorative panels, and fittings' },
  { id: 'partner_items', name: 'Partner / Vendor Products', description: 'Consignment and externally supplied partner merchandise' },
];

export interface UnifiedInventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  description: string | null;
  unit_of_measure: string;
  cost_price: number;
  selling_price: number;
  current_stock: number;
  reorder_level: number;
  business_unit: InventoryBusinessUnit;
  ownership: StockOwnership;
  partner_name: string | null;
  partner_commission_pct: number;
  supplier: string | null;
  storage_location: string | null;
  image_url: string | null;
  status: 'active' | 'inactive' | 'discontinued';
  created_at: string;
  updated_at: string;
}

export interface InventoryTransactionRecord {
  id: string;
  item_id: string;
  transaction_type:
    | 'stock_in'
    | 'sale'
    | 'issue_project'
    | 'issue_workforce'
    | 'return'
    | 'internal_transfer'
    | 'adjustment'
    | 'damaged';
  quantity: number;
  previous_stock: number;
  new_stock: number;
  unit_price: number;
  total_price: number;
  business_unit: string;
  project_id: string | null;
  recipient_workforce_id: string | null;
  recipient_name: string | null;
  authorized_by: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  payment_status: string | null;
  payment_method: string | null;
  reference_code: string | null;
  notes: string | null;
  created_at: string;
  item?: UnifiedInventoryItem | null;
  project?: { id: string; name: string; project_code: string } | null;
}

export interface InventoryIssuanceRecord {
  id: string;
  issuance_code: string;
  item_id: string;
  quantity_issued: number;
  quantity_returned: number;
  project_id: string | null;
  workforce_member_id: string | null;
  recipient_name: string;
  authorized_by: string | null;
  issued_at: string;
  returned_at: string | null;
  status: 'outstanding' | 'partially_returned' | 'fully_returned' | 'consumed';
  notes: string | null;
  item?: UnifiedInventoryItem | null;
  project?: { id: string; name: string; project_code: string } | null;
}

export interface InventorySaleRecord {
  id: string;
  sale_number: string;
  item_id: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  payment_status: 'paid' | 'pending' | 'partially_paid';
  payment_method: 'transfer' | 'cash' | 'pos' | 'cheque';
  business_unit: InventoryBusinessUnit;
  salesperson_id: string | null;
  notes: string | null;
  sale_date: string;
  created_at: string;
  item?: UnifiedInventoryItem | null;
}

export interface InventoryEnquiryRecord {
  id: string;
  enquiry_number: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  item_id: string | null;
  item_name: string;
  quantity_required: number;
  quoted_price: number | null;
  enquiry_date: string;
  availability_status: 'in_stock' | 'low_stock' | 'out_of_stock' | 'requires_order';
  status:
    | 'new'
    | 'awaiting_stock_confirmation'
    | 'quotation_sent'
    | 'awaiting_payment'
    | 'converted_to_sale'
    | 'not_converted'
    | 'closed';
  follow_up_notes: string | null;
  created_at: string;
  item?: UnifiedInventoryItem | null;
}

export interface InventoryOverviewMetrics {
  totalItems: number;
  totalPhysicalQuantity: number;
  totalStockValue: number;
  totalQuantitySold: number;
  totalSalesRevenue: number;
  lowStockItemsCount: number;
  outOfStockItemsCount: number;
  itemsIssuedToProjects: number;
  itemsIssuedToArtisans: number;
  partnerSuppliedCount: number;
  pendingEnquiriesCount: number;
}

// Read-only demonstration snapshot returned ONLY when Supabase is unconfigured or remote tables are pending migration.
// Mutations NEVER write to localStorage and ALWAYS fail closed when live RPCs are unavailable.
const DEFAULT_READONLY_INVENTORY_ITEMS: UnifiedInventoryItem[] = [
  {
    id: 'inv_1',
    sku: 'RHB-PNT-EML-20L',
    name: 'Rehab Premium Emulsion (Brilliant White 20L)',
    category: 'paints',
    description: 'Ultra-durable interior and exterior wall coating formulated by Rehab Global.',
    unit_of_measure: 'Bucket (20L)',
    cost_price: 24000,
    selling_price: 36000,
    current_stock: 45,
    reorder_level: 15,
    business_unit: 'rehab_global',
    ownership: 'rehab_owned',
    partner_name: 'Rehab Global Paints',
    partner_commission_pct: 0,
    supplier: 'Rehab Global Factory',
    storage_location: 'Central Store - Bay A1',
    image_url: null,
    status: 'active',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'inv_2',
    sku: 'DJ-SCR-PUT-40KG',
    name: 'Davejoe Screeding Wall Putty (40KG)',
    category: 'screeding',
    description: 'Finely milled smoothing compound for interior walls and architectural skim coats.',
    unit_of_measure: 'Bag (40KG)',
    cost_price: 6500,
    selling_price: 9500,
    current_stock: 120,
    reorder_level: 30,
    business_unit: 'davejoe',
    ownership: 'davejoe_owned',
    partner_name: null,
    partner_commission_pct: 0,
    supplier: 'Dangote / Elephant',
    storage_location: 'Warehouse - Pallet 3',
    image_url: null,
    status: 'active',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'inv_3',
    sku: 'DJ-VAS-CER-TALL',
    name: 'Modern Fluted Ceramic Floor Vase (80cm Matte Cream)',
    category: 'flower_vases',
    description: 'Handcrafted architectural tall ceramic vase suitable for luxury reception areas and living rooms.',
    unit_of_measure: 'Piece',
    cost_price: 32000,
    selling_price: 58000,
    current_stock: 18,
    reorder_level: 5,
    business_unit: 'davejoe',
    ownership: 'davejoe_owned',
    partner_name: null,
    partner_commission_pct: 0,
    supplier: 'Zenith Decor Importers',
    storage_location: 'Showroom Gallery A',
    image_url: null,
    status: 'active',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'inv_4',
    sku: 'PTN-DIF-LUX-500ML',
    name: 'Oud & Amber Ultrasonic Ambient Diffuser (500ml Set)',
    category: 'diffusers',
    description: 'Smart ambient diffuser with cold-air nebulization, supplied on consignment by AromaVibe Partners.',
    unit_of_measure: 'Unit Set',
    cost_price: 45000,
    selling_price: 72000,
    current_stock: 12,
    reorder_level: 4,
    business_unit: 'partner',
    ownership: 'partner_owned',
    partner_name: 'AromaVibe Studio Ltd',
    partner_commission_pct: 20,
    supplier: 'AromaVibe Studio Ltd',
    storage_location: 'Executive Display Cabinet',
    image_url: null,
    status: 'active',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'inv_5',
    sku: 'DJ-TLS-BOSCH-DRL',
    name: 'Bosch Professional Cordless Hammer Drill (18V)',
    category: 'tools',
    description: 'Heavy duty brushless drill for site artisans with dual batteries and carrying case.',
    unit_of_measure: 'Kit',
    cost_price: 85000,
    selling_price: 115000,
    current_stock: 8,
    reorder_level: 2,
    business_unit: 'davejoe',
    ownership: 'davejoe_owned',
    partner_name: null,
    partner_commission_pct: 0,
    supplier: 'Tools Depot Ikeja',
    storage_location: 'Tool Room Secure Locker',
    image_url: null,
    status: 'active',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
  },
];

function createIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export class UnifiedInventoryService {
  /**
   * Fetch all inventory items with optional filters
   */
  static async getItems(filter?: {
    category?: string;
    businessUnit?: string;
    ownership?: string;
    search?: string;
    lowStockOnly?: boolean;
  }): Promise<{ data: UnifiedInventoryItem[]; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        data: this.filterReadOnlyItems(DEFAULT_READONLY_INVENTORY_ITEMS, filter),
        error: null,
      };
    }

    try {
      let query = supabase.from('inventory_items').select('*').order('created_at', { ascending: false });

      if (filter?.category && filter.category !== 'all') {
        query = query.eq('category', filter.category);
      }
      if (filter?.businessUnit && filter.businessUnit !== 'all') {
        query = query.eq('business_unit', filter.businessUnit);
      }
      if (filter?.ownership && filter.ownership !== 'all') {
        query = query.eq('ownership', filter.ownership);
      }

      const { data, error } = await query;

      if (error) {
        if (error.code === 'PGRST205' || error.message?.includes('does not exist')) {
          console.warn('[UnifiedInventoryService] Remote tables pending migration. Returning read-only preview snapshot.');
          return {
            data: this.filterReadOnlyItems(DEFAULT_READONLY_INVENTORY_ITEMS, filter),
            error: null,
          };
        }
        throw error;
      }

      let result = (data as UnifiedInventoryItem[]) || [];

      if (filter?.search && filter.search.trim()) {
        const term = filter.search.trim().toLowerCase();
        result = result.filter(
          (i) =>
            i.name.toLowerCase().includes(term) ||
            i.sku.toLowerCase().includes(term) ||
            (i.partner_name || '').toLowerCase().includes(term) ||
            (i.storage_location || '').toLowerCase().includes(term)
        );
      }

      if (filter?.lowStockOnly) {
        result = result.filter((i) => i.current_stock <= i.reorder_level);
      }

      return { data: result, error: null };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] getItems error:', err);
      return { data: [], error: err?.message || 'Failed to fetch inventory items.' };
    }
  }

  private static filterReadOnlyItems(
    items: UnifiedInventoryItem[],
    filter?: {
      category?: string;
      businessUnit?: string;
      ownership?: string;
      search?: string;
      lowStockOnly?: boolean;
    }
  ): UnifiedInventoryItem[] {
    let result = [...items];
    if (filter?.category && filter.category !== 'all') {
      result = result.filter((i) => i.category === filter.category);
    }
    if (filter?.businessUnit && filter.businessUnit !== 'all') {
      result = result.filter((i) => i.business_unit === filter.businessUnit);
    }
    if (filter?.ownership && filter.ownership !== 'all') {
      result = result.filter((i) => i.ownership === filter.ownership);
    }
    if (filter?.search && filter.search.trim()) {
      const term = filter.search.trim().toLowerCase();
      result = result.filter(
        (i) =>
          i.name.toLowerCase().includes(term) ||
          i.sku.toLowerCase().includes(term) ||
          (i.partner_name || '').toLowerCase().includes(term)
      );
    }
    if (filter?.lowStockOnly) {
      result = result.filter((i) => i.current_stock <= i.reorder_level);
    }
    return result;
  }

  /**
   * Register a new inventory item
   */
  static async createItem(
    item: Omit<UnifiedInventoryItem, 'id' | 'created_at' | 'updated_at'>,
    userId?: string
  ): Promise<{ data: UnifiedInventoryItem | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        data: null,
        error: 'Supabase is not configured. Inventory registration requires a live database connection.',
      };
    }

    if (item.current_stock < 0) {
      return { data: null, error: 'Initial stock cannot be negative.' };
    }

    const now = new Date().toISOString();
    const payload = { ...item, created_at: now, updated_at: now };

    try {
      const { data, error } = await supabase
        .from('inventory_items')
        .insert(payload)
        .select('*')
        .single();

      if (error) {
        if (error.code === 'PGRST205' || error.message?.includes('does not exist')) {
          return {
            data: null,
            error: 'Inventory tables are pending database migration. Item creation is disabled.',
          };
        }
        throw error;
      }

      if (item.current_stock > 0) {
        const { error: txErr } = await supabase.from('inventory_transactions').insert({
          item_id: data.id,
          transaction_type: 'stock_in',
          quantity: item.current_stock,
          previous_stock: 0,
          new_stock: item.current_stock,
          unit_price: item.cost_price,
          total_price: item.current_stock * item.cost_price,
          business_unit: item.business_unit,
          notes: 'Initial stock intake upon item registration',
          created_by: userId || null,
        });
        if (txErr) {
          console.warn('[UnifiedInventoryService] Initial stock ledger warning:', txErr.message);
        }
      }

      return { data: data as UnifiedInventoryItem, error: null };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] createItem error:', err);
      return { data: null, error: err?.message || 'Failed to create inventory item.' };
    }
  }

  /**
   * Execute atomic sales checkout via PostgreSQL RPC record_inventory_sale
   */
  static async recordSale(params: {
    itemId: string;
    quantity: number;
    unitPrice: number;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    paymentMethod: 'transfer' | 'cash' | 'pos' | 'cheque';
    paymentStatus?: 'paid' | 'pending' | 'partially_paid';
    notes?: string;
    salespersonId?: string;
    idempotencyKey?: string;
  }): Promise<{ success: boolean; saleNumber: string | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        saleNumber: null,
        error: 'Supabase is not configured. Sales checkout requires live database RPC execution.',
      };
    }

    if (!params.itemId || !params.customerName?.trim()) {
      return { success: false, saleNumber: null, error: 'Product and customer name are required.' };
    }

    if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
      return { success: false, saleNumber: null, error: 'Sale quantity must be greater than zero.' };
    }

    if (!Number.isFinite(params.unitPrice) || params.unitPrice < 0) {
      return { success: false, saleNumber: null, error: 'Unit price cannot be negative.' };
    }

    try {
      const idempotencyKey = params.idempotencyKey || createIdempotencyKey('sale');
      const { data: rpcData, error: rpcErr } = await supabase.rpc('record_inventory_sale', {
        p_item_id: params.itemId,
        p_quantity: params.quantity,
        p_unit_price: params.unitPrice,
        p_customer_name: params.customerName.trim(),
        p_customer_phone: params.customerPhone || null,
        p_customer_email: params.customerEmail || null,
        p_payment_method: params.paymentMethod,
        p_payment_status: params.paymentStatus || 'paid',
        p_notes: params.notes || null,
        p_salesperson_id: params.salespersonId || null,
        p_idempotency_key: idempotencyKey,
      });

      if (rpcErr) {
        return {
          success: false,
          saleNumber: null,
          error: rpcErr.message || 'Atomic sale checkout RPC failed.',
        };
      }

      if (!rpcData || typeof rpcData !== 'object') {
        return {
          success: false,
          saleNumber: null,
          error: 'Sale RPC returned an empty or unexpected response.',
        };
      }

      const res = rpcData as { success?: boolean; sale_number?: string; error?: string };
      if (!res.success || !res.sale_number) {
        return {
          success: false,
          saleNumber: null,
          error: res.error || 'Sale transaction could not be completed.',
        };
      }

      return { success: true, saleNumber: res.sale_number, error: null };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] recordSale error:', err);
      return { success: false, saleNumber: null, error: err?.message || 'Sale checkout failed.' };
    }
  }

  /**
   * Record inventory issuance to a project or artisan via atomic RPC record_inventory_issuance
   */
  static async recordIssuance(params: {
    itemId: string;
    quantity: number;
    recipientName: string;
    projectId?: string;
    workforceMemberId?: string;
    authorizedBy?: string;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<{ success: boolean; issuanceCode: string | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        issuanceCode: null,
        error: 'Supabase is not configured. Material issuance requires live database RPC execution.',
      };
    }

    if (!params.itemId || !params.recipientName?.trim()) {
      return { success: false, issuanceCode: null, error: 'Product and recipient name are required.' };
    }

    if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
      return { success: false, issuanceCode: null, error: 'Issuance quantity must be greater than zero.' };
    }

    try {
      const idempotencyKey = params.idempotencyKey || createIdempotencyKey('iss');
      const { data: rpcData, error: rpcErr } = await supabase.rpc('record_inventory_issuance', {
        p_item_id: params.itemId,
        p_quantity: params.quantity,
        p_recipient_name: params.recipientName.trim(),
        p_project_id: params.projectId || null,
        p_workforce_member_id: params.workforceMemberId || null,
        p_authorized_by: params.authorizedBy || null,
        p_notes: params.notes || null,
        p_idempotency_key: idempotencyKey,
      });

      if (rpcErr) {
        return {
          success: false,
          issuanceCode: null,
          error: rpcErr.message || 'Atomic issuance RPC failed.',
        };
      }

      if (!rpcData || typeof rpcData !== 'object') {
        return {
          success: false,
          issuanceCode: null,
          error: 'Issuance RPC returned an empty or invalid response.',
        };
      }

      const res = rpcData as { success?: boolean; issuance_code?: string; error?: string };
      if (!res.success || !res.issuance_code) {
        return {
          success: false,
          issuanceCode: null,
          error: res.error || 'Material issuance could not be completed.',
        };
      }

      return { success: true, issuanceCode: res.issuance_code, error: null };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] recordIssuance error:', err);
      return { success: false, issuanceCode: null, error: err?.message || 'Issuance failed.' };
    }
  }

  /**
   * Register a customer enquiry
   */
  static async recordEnquiry(params: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    itemId?: string;
    itemName: string;
    quantityRequired: number;
    quotedPrice?: number;
    followUpNotes?: string;
  }): Promise<{ success: boolean; enquiryNumber: string | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        enquiryNumber: null,
        error: 'Supabase is not configured. Logging customer enquiries requires live database access.',
      };
    }

    const enquiryNumber =
      'ENQ-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000);

    try {
      const { error } = await supabase.from('inventory_enquiries').insert({
        enquiry_number: enquiryNumber,
        customer_name: params.customerName,
        customer_phone: params.customerPhone,
        customer_email: params.customerEmail || null,
        item_id: params.itemId || null,
        item_name: params.itemName,
        quantity_required: params.quantityRequired,
        quoted_price: params.quotedPrice || null,
        follow_up_notes: params.followUpNotes || null,
      });

      if (error) throw error;
      return { success: true, enquiryNumber, error: null };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] recordEnquiry error:', err);
      return { success: false, enquiryNumber: null, error: err?.message || 'Failed to record enquiry.' };
    }
  }

  /**
   * Transfer paint stock from Rehab Global to Davejoe Interiors via atomic RPC.
   * NEVER fabricates success when RPC fails or Supabase is unconfigured.
   */
  static async transferRehabPaintToDavejoe(params: {
    rehabProductId: string;
    quantity: number;
    destinationProjectId?: string;
    notes?: string;
    authorizedBy?: string;
    idempotencyKey?: string;
  }): Promise<{ success: boolean; transferCode: string | null; error: string | null }> {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        transferCode: null,
        error: 'Supabase is not configured. Intercompany paint transfer requires live database RPC execution.',
      };
    }

    if (!params.rehabProductId) {
      return {
        success: false,
        transferCode: null,
        error: 'A valid Rehab paint product must be selected.',
      };
    }

    if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
      return {
        success: false,
        transferCode: null,
        error: 'Transfer quantity must be greater than zero.',
      };
    }

    try {
      const idempotencyKey = params.idempotencyKey || createIdempotencyKey('trf_rhb');
      const { data, error } = await supabase.rpc('transfer_rehab_paint_to_davejoe', {
        p_rehab_product_id: params.rehabProductId,
        p_quantity: params.quantity,
        p_destination_project_id: params.destinationProjectId || null,
        p_authorized_by: params.authorizedBy || null,
        p_notes: params.notes || null,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        return {
          success: false,
          transferCode: null,
          error: error.message || 'Intercompany paint transfer RPC failed.',
        };
      }

      if (!data || typeof data !== 'object') {
        return {
          success: false,
          transferCode: null,
          error: 'Intercompany transfer RPC returned no confirmation payload.',
        };
      }

      const payload = data as { success?: boolean; transfer_code?: string; error?: string };
      if (!payload.success || !payload.transfer_code) {
        return {
          success: false,
          transferCode: null,
          error: payload.error || 'Intercompany transfer was rejected by the database.',
        };
      }

      await AuditLogger.log({
        action: 'rehab.intercompany_transfer_completed',
        module: 'rehab_global',
        tableName: 'rehab_stock_movements',
        recordId: payload.transfer_code,
        newValues: {
          rehab_product_id: params.rehabProductId,
          quantity: params.quantity,
          destination_project_id: params.destinationProjectId || null,
        },
      }).catch(() => {});

      return {
        success: true,
        transferCode: payload.transfer_code,
        error: null,
      };
    } catch (err: any) {
      console.error('[UnifiedInventoryService] transferRehabPaintToDavejoe error:', err);
      return { success: false, transferCode: null, error: err?.message || 'Transfer failed.' };
    }
  }

  /**
   * Fetch comprehensive metrics for dashboard overview
   */
  static async getOverviewMetrics(): Promise<InventoryOverviewMetrics> {
    const [{ data: items }, sales, issuances, enquiries] = await Promise.all([
      this.getItems(),
      this.getSales(),
      this.getIssuances(),
      this.getEnquiries(),
    ]);

    let totalPhysical = 0;
    let totalValue = 0;
    let lowStock = 0;
    let outOfStock = 0;
    let partnerCount = 0;

    for (const item of items) {
      totalPhysical += Number(item.current_stock || 0);
      totalValue += Number(item.current_stock || 0) * Number(item.cost_price || 0);
      if (item.current_stock <= 0) outOfStock++;
      else if (item.current_stock <= item.reorder_level) lowStock++;
      if (item.business_unit === 'partner' || item.ownership === 'partner_owned' || item.ownership === 'consignment') {
        partnerCount++;
      }
    }

    let totalSold = 0;
    let totalRevenue = 0;
    for (const s of sales) {
      totalSold += Number(s.quantity || 0);
      totalRevenue += Number(s.total_price || 0);
    }

    let issuedToProj = 0;
    let issuedToArtisans = 0;
    for (const iss of issuances) {
      if (iss.project_id) issuedToProj += Number(iss.quantity_issued || 0);
      else issuedToArtisans += Number(iss.quantity_issued || 0);
    }

    return {
      totalItems: items.length,
      totalPhysicalQuantity: totalPhysical,
      totalStockValue: totalValue,
      totalQuantitySold: totalSold,
      totalSalesRevenue: totalRevenue,
      lowStockItemsCount: lowStock,
      outOfStockItemsCount: outOfStock,
      itemsIssuedToProjects: issuedToProj,
      itemsIssuedToArtisans: issuedToArtisans,
      partnerSuppliedCount: partnerCount,
      pendingEnquiriesCount: enquiries.filter((e) => e.status !== 'closed').length,
    };
  }

  /**
   * Fetch recent stock transactions
   */
  static async getTransactions(limit = 20): Promise<InventoryTransactionRecord[]> {
    if (!isSupabaseConfigured) {
      return [];
    }

    try {
      const { data, error } = await supabase
        .from('inventory_transactions')
        .select(`
          *,
          item:inventory_items(id, name, sku, category, unit_of_measure),
          project:projects(id, name, project_code)
        `)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        return [];
      }
      return (data as InventoryTransactionRecord[]) || [];
    } catch {
      return [];
    }
  }

  /**
   * Fetch issuance register
   */
  static async getIssuances(): Promise<InventoryIssuanceRecord[]> {
    if (!isSupabaseConfigured) {
      return [];
    }
    try {
      const { data, error } = await supabase
        .from('inventory_issuances')
        .select(`
          *,
          item:inventory_items(id, name, sku, unit_of_measure),
          project:projects(id, name, project_code)
        `)
        .order('issued_at', { ascending: false });

      if (error) return [];
      return (data as InventoryIssuanceRecord[]) || [];
    } catch {
      return [];
    }
  }

  /**
   * Fetch sales records
   */
  static async getSales(): Promise<InventorySaleRecord[]> {
    if (!isSupabaseConfigured) {
      return [];
    }
    try {
      const { data, error } = await supabase
        .from('inventory_sales')
        .select(`
          *,
          item:inventory_items(id, name, sku, unit_of_measure)
        `)
        .order('created_at', { ascending: false });

      if (error) return [];
      return (data as InventorySaleRecord[]) || [];
    } catch {
      return [];
    }
  }

  /**
   * Fetch customer enquiries
   */
  static async getEnquiries(): Promise<InventoryEnquiryRecord[]> {
    if (!isSupabaseConfigured) {
      return [];
    }
    try {
      const { data, error } = await supabase
        .from('inventory_enquiries')
        .select(`
          *,
          item:inventory_items(id, name, sku)
        `)
        .order('created_at', { ascending: false });

      if (error) return [];
      return (data as InventoryEnquiryRecord[]) || [];
    } catch {
      return [];
    }
  }
}
