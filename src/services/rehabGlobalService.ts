import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { AuditLogger } from '../lib/audit';

export interface RehabPaintProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  color: string | null;
  pack_size: string;
  current_stock: number;
  reorder_level: number;
  unit_cost_price: number;
  unit_selling_price: number;
  created_at: string;
  updated_at: string;
}

export interface RehabProductionRun {
  id: string;
  batch_number: string;
  product_id: string | null;
  quantity_produced: number;
  raw_materials_consumed: any[];
  status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  supervisor_id: string | null;
  start_date: string;
  completed_date: string | null;
  notes: string | null;
  created_at: string;
  product?: RehabPaintProduct | null;
}

export interface RehabStockMovement {
  id: string;
  product_id: string;
  movement_type: 'production_in' | 'internal_transfer_davejoe' | 'third_party_sale' | 'stock_adjustment' | 'damaged_loss';
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reference_id: string | null;
  destination_project_id: string | null;
  customer_name: string | null;
  unit_price: number;
  total_price: number;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
  product?: RehabPaintProduct | null;
  project?: { name: string } | null;
}

export class RehabGlobalService {
  /**
   * Fetch all Rehab Global paint products
   */
  static async getProducts(): Promise<RehabPaintProduct[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('rehab_paint_products')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[RehabGlobalService] Error fetching products:', err);
      return [];
    }
  }

  /**
   * Fetch paint batch production runs
   */
  static async getProductionRuns(): Promise<RehabProductionRun[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('rehab_production_runs')
        .select(`
          *,
          product:rehab_paint_products(id, name, sku, pack_size)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[RehabGlobalService] Error fetching production runs:', err);
      return [];
    }
  }

  /**
   * Fetch inventory movements: transfers to Davejoe & 3rd party sales
   */
  static async getStockMovements(): Promise<RehabStockMovement[]> {
    if (!isSupabaseConfigured) return [];
    try {
      const { data, error } = await supabase
        .from('rehab_stock_movements')
        .select(`
          *,
          product:rehab_paint_products(id, name, sku, pack_size),
          project:projects(id, name)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[RehabGlobalService] Error fetching stock movements:', err);
      return [];
    }
  }

  /**
   * Legacy direct production intake is disabled for SoD & QC Hold compliance.
   * Production outputs must be submitted via Machine Operator Dashboard -> QC Hold -> QC Release -> Inventory Accept.
   */
  static async recordProductionRun(params: {
    productId: string;
    batchNumber: string;
    quantityProduced: number;
    rawMaterials?: any[];
    notes?: string;
  }): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Production batch recording requires live database access.');
    }

    if (!params.productId || !params.batchNumber?.trim() || !Number.isFinite(params.quantityProduced) || params.quantityProduced <= 0) {
      throw new Error('Valid product, batch number, and positive production quantity are required.');
    }

    throw new Error(
      'Direct finished-goods stock increments are disabled to enforce QC Hold and Separation of Duties. Submit finished batches via the Machine Operator Dashboard into QC HOLD, then complete QC Release before Inventory acceptance.'
    );
  }

  /**
   * Record stock movement: routes intercompany transfers to Davejoe through atomic RPC;
   * prohibits direct client-side stock mutations.
   */
  static async recordStockMovement(params: {
    productId: string;
    movementType: 'internal_transfer_davejoe' | 'third_party_sale' | 'stock_adjustment' | 'damaged_loss';
    quantity: number;
    destinationProjectId?: string;
    customerName?: string;
    unitPrice?: number;
    notes?: string;
  }): Promise<void> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Stock movements require live database RPC execution.');
    }

    if (!params.productId || !Number.isFinite(params.quantity) || params.quantity <= 0) {
      throw new Error('Valid product and strictly positive quantity are required.');
    }

    if (params.movementType === 'internal_transfer_davejoe') {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `trf_rhb_${crypto.randomUUID()}`
          : `trf_rhb_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      const { data, error } = await supabase.rpc('transfer_rehab_paint_to_davejoe', {
        p_rehab_product_id: params.productId,
        p_quantity: params.quantity,
        p_destination_project_id: params.destinationProjectId || null,
        p_authorized_by: null,
        p_notes: params.notes || null,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        throw new Error(error.message || 'Intercompany transfer RPC failed.');
      }

      const payload = data as { success?: boolean; transfer_code?: string; error?: string } | null;
      if (!payload || !payload.success || !payload.transfer_code) {
        throw new Error(payload?.error || 'Intercompany transfer was rejected by the database.');
      }

      await AuditLogger.log({
        action: 'rehab.internal_transfer_davejoe',
        module: 'rehab_global',
        tableName: 'rehab_stock_movements',
        recordId: payload.transfer_code,
        newValues: {
          product_id: params.productId,
          quantity: params.quantity,
          destination_project_id: params.destinationProjectId || null,
        },
      }).catch(() => {});

      return;
    }

    throw new Error(
      `Direct "${params.movementType}" stock mutations are disabled to protect ledger integrity. Use the Rehab Factory Inventory & Customer Service Dashboard sales, dispatch, or approved adjustment workflows.`
    );
  }
}
