import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEMO_BATCH_CONSUMPTIONS,
  DEMO_FINISHED_BATCHES,
  DEMO_PRODUCTION_JOBS,
  DEMO_QC_INSPECTIONS,
  DemoBatchConsumption,
  DemoFinishedBatch,
  DemoProductionJob,
  DemoQcInspection,
} from '../data/rehabDemoFixtures';

export type QcUiStage =
  | 'awaiting_qc'
  | 'under_inspection'
  | 'qc_approved'
  | 'qc_rejected'
  | 'rework_required';

export interface RehabQcSnapshot {
  mode: 'live' | 'demo';
  demoReason?: string;
  batches: DemoFinishedBatch[];
  inspections: DemoQcInspection[];
  jobs: DemoProductionJob[];
  consumptions: DemoBatchConsumption[];
}

export interface RehabQcActionResult {
  success: boolean;
  isDemoBlocked?: boolean;
  error: string | null;
}

const DEMO_QC_WRITE_ERROR =
  'Live Rehab database migration not yet applied — QC inspection & release actions are disabled in read-only DEMO DATA preview.';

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

/**
 * Pure helper mapping finished batch + inspection record to canonical QC stage label.
 */
export function deriveQcUiStage(
  batch: Pick<DemoFinishedBatch, 'stock_status'>,
  inspection?: Pick<DemoQcInspection, 'status'> | null
): QcUiStage {
  if (batch.stock_status === 'available' || batch.stock_status === 'accepted' || batch.stock_status === 'reserved' || batch.stock_status === 'dispatched') {
    return 'qc_approved';
  }
  if (batch.stock_status === 'quarantined') {
    return inspection?.status === 'failed' ? 'qc_rejected' : 'rework_required';
  }
  if (inspection?.status === 'under_inspection') {
    return 'under_inspection';
  }
  if (inspection?.status === 'failed') return 'qc_rejected';
  if (inspection?.status === 'rework_required') return 'rework_required';
  if (inspection?.status === 'passed') return 'qc_approved';
  return 'awaiting_qc';
}

/**
 * Pure validation helper for QC split quantities, decision integrity, and Separation of Duties.
 */
export function validateQcSplitDecision(params: {
  producedQty: number;
  decision: 'passed' | 'rework_required' | 'failed';
  approvedQty: number;
  rejectedQty: number;
  reworkQty: number;
  producedBy?: string | null;
  actorId?: string | null;
  canRelease: boolean;
}): { valid: boolean; error: string | null } {
  if (!params.canRelease) {
    return { valid: false, error: 'Unauthorized: rehab.qc.release permission is required to finalize QC release.' };
  }
  if (params.producedBy && params.actorId && params.producedBy === params.actorId) {
    return {
      valid: false,
      error: 'Separation of Duties violation: the operator who produced this batch cannot inspect or release it.',
    };
  }

  const approved = Number(params.approvedQty);
  const rejected = Number(params.rejectedQty);
  const rework = Number(params.reworkQty);
  const produced = Number(params.producedQty);

  if (![approved, rejected, rework, produced].every((v) => Number.isFinite(v))) {
    return { valid: false, error: 'QC quantities must be valid numbers.' };
  }
  if (approved < 0 || rejected < 0 || rework < 0) {
    return { valid: false, error: 'Approved, Rejected, and Rework quantities cannot be negative.' };
  }
  if (approved + rejected + rework > produced) {
    return {
      valid: false,
      error: `Approved (${approved}) + Rejected (${rejected}) + Rework (${rework}) cannot exceed produced quantity (${produced}).`,
    };
  }
  if (params.decision === 'passed' && approved <= 0) {
    return { valid: false, error: 'Approved quantity must be greater than zero when approving a batch for stock release.' };
  }
  if ((params.decision === 'failed' || params.decision === 'rework_required') && approved > 0) {
    return {
      valid: false,
      error: 'Rejected or Rework batches cannot record positive approved quantity; choose Approved & Released for partial splits.',
    };
  }
  return { valid: true, error: null };
}

function getDemoQcSnapshot(reason: string): RehabQcSnapshot {
  return {
    mode: 'demo',
    demoReason: reason,
    batches: DEMO_FINISHED_BATCHES,
    inspections: DEMO_QC_INSPECTIONS,
    jobs: DEMO_PRODUCTION_JOBS,
    consumptions: DEMO_BATCH_CONSUMPTIONS,
  };
}

export class RehabQcService {
  /**
   * Loads QC batches, inspections, production observations, and material consumptions.
   * Never queries customer, quotation, sales order, or supplier cost columns.
   */
  static async loadSnapshot(): Promise<RehabQcSnapshot> {
    if (!isSupabaseConfigured) {
      return getDemoQcSnapshot('Supabase environment is not configured locally.');
    }

    try {
      const [batchRes, qcRes, jobsRes, consRes] = await Promise.all([
        supabase
          .from('rehab_finished_batches')
          .select('*, product:rehab_paint_products(name, sku), job:rehab_production_jobs(job_number)')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_qc_inspections')
          .select('*, job:rehab_production_jobs(job_number), batch:rehab_finished_batches(batch_number, product:rehab_paint_products(name))')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_production_jobs')
          .select('*, product:rehab_paint_products(name, sku), formula:rehab_product_formulas(formula_code), machine:rehab_factory_machines(name)')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_batch_consumptions')
          .select('*, job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, unit_of_measure)')
          .order('created_at', { ascending: false }),
      ]);

      const checkErr = batchRes.error || qcRes.error;
      if (isPendingMigrationError(checkErr)) {
        return getDemoQcSnapshot('Rehab QC schema is pending SQL migration in Supabase.');
      }
      if (checkErr) {
        return getDemoQcSnapshot(`Unable to load QC records (${checkErr.message}).`);
      }

      return {
        mode: 'live',
        batches: ((batchRes.data || []) as any[]).map((b) => ({
          ...b,
          approved_qty: Number(b.approved_qty ?? 0),
          job_number: b.job?.job_number || '-',
          product_name: b.product?.name || 'Paint Product',
          product_sku: b.product?.sku || '-',
          produced_by_name: b.produced_by || 'Factory Operator',
          qc_inspected_by_name: b.qc_inspected_by || null,
        })),
        inspections: ((qcRes.data || []) as any[]).map((q) => ({
          ...q,
          approved_qty: Number(q.approved_qty ?? 0),
          rejected_qty: Number(q.rejected_qty ?? 0),
          rework_qty: Number(q.rework_qty ?? 0),
          job_number: q.job?.job_number || '-',
          batch_number: q.batch?.batch_number || '-',
          product_name: q.batch?.product?.name || 'Paint Product',
        })),
        jobs: ((jobsRes.data || []) as any[]).map((j) => ({
          ...j,
          product_name: j.product?.name || 'Paint Product',
          product_sku: j.product?.sku || '-',
          formula_code: j.formula?.formula_code || '-',
          machine_name: j.machine?.name || null,
          assigned_operator_name: j.assigned_operator_id || 'Assigned Operator',
        })),
        consumptions: ((consRes.data || []) as any[]).map((c) => ({
          ...c,
          job_number: c.job?.job_number || '-',
          raw_material_name: c.raw_material?.name || 'Raw Material',
          unit_of_measure: c.raw_material?.unit_of_measure || 'kg',
        })),
      };
    } catch (err: any) {
      return getDemoQcSnapshot(err?.message || 'Unable to reach Supabase.');
    }
  }

  static async getEvidenceSignedUrls(paths: string[]): Promise<Record<string, string>> {
    if (!isSupabaseConfigured || paths.length === 0) return {};
    const out: Record<string, string> = {};
    await Promise.all(
      paths.map(async (path) => {
        if (!path || path.startsWith('http://') || path.startsWith('https://')) return;
        const { data } = await supabase.storage.from('rehab-qc-evidence').createSignedUrl(path, 3600);
        if (data?.signedUrl) {
          out[path] = data.signedUrl;
        }
      })
    );
    return out;
  }

  static async startInspection(mode: 'live' | 'demo', batchId: string): Promise<RehabQcActionResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_QC_WRITE_ERROR };
    }
    const { error } = await supabase.rpc('rehab_start_qc_inspection', {
      p_batch_id: batchId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async submitQcDecision(
    mode: 'live' | 'demo',
    params: {
      batchId: string;
      producedQty: number;
      producedBy?: string | null;
      actorId?: string | null;
      canRelease: boolean;
      decision: 'passed' | 'rework_required' | 'failed';
      viscosityCheck: string;
      colorMatchCheck: string;
      densityCheck: string;
      approvedQty: number;
      rejectedQty: number;
      reworkQty: number;
      inspectionFindings?: string;
      notes?: string;
      evidenceFile?: File | null;
    }
  ): Promise<RehabQcActionResult> {
    const check = validateQcSplitDecision({
      producedQty: params.producedQty,
      decision: params.decision,
      approvedQty: params.approvedQty,
      rejectedQty: params.rejectedQty,
      reworkQty: params.reworkQty,
      producedBy: params.producedBy,
      actorId: params.actorId,
      canRelease: params.canRelease,
    });
    if (!check.valid) {
      return { success: false, error: check.error };
    }

    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_QC_WRITE_ERROR };
    }

    let uploadedEvidencePaths: string[] | null = null;
    if (params.evidenceFile) {
      const safeName = params.evidenceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objectPath = `qc/${params.batchId}/${Date.now()}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from('rehab-qc-evidence')
        .upload(objectPath, params.evidenceFile, { upsert: false });
      if (upErr) {
        return { success: false, error: `QC evidence upload failed (${upErr.message}).` };
      }
      uploadedEvidencePaths = [objectPath];
    }

    const { error } = await supabase.rpc('rehab_qc_release_batch', {
      p_batch_id: params.batchId,
      p_decision: params.decision,
      p_viscosity_check: params.viscosityCheck,
      p_color_match_check: params.colorMatchCheck,
      p_density_check: params.densityCheck,
      p_notes: params.notes || null,
      p_approved_qty: params.approvedQty,
      p_rejected_qty: params.rejectedQty,
      p_rework_qty: params.reworkQty,
      p_inspection_findings: params.inspectionFindings || null,
      p_evidence_paths: uploadedEvidencePaths,
    });

    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }
}
