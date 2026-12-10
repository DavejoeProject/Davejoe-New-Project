import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEMO_BATCH_CONSUMPTIONS,
  DEMO_DOWNTIME_LOGS,
  DEMO_FINISHED_BATCHES,
  DEMO_FORMULAS,
  DEMO_FORMULA_INGREDIENTS,
  DEMO_HANDOVER_DISCREPANCIES,
  DEMO_HANDOVER_REQUESTS,
  DEMO_MACHINES,
  DEMO_MACHINE_CHECKLISTS,
  DEMO_MAINTENANCE_REQUESTS,
  DEMO_PRODUCTION_JOBS,
  DEMO_QC_INSPECTIONS,
  DEMO_RAW_MATERIALS,
  DEMO_SAFETY_CHECKLISTS,
  DemoBatchConsumption,
  DemoDowntimeLog,
  DemoFinishedBatch,
  DemoFormula,
  DemoFormulaIngredient,
  DemoHandoverDiscrepancy,
  DemoMachine,
  DemoMachineChecklist,
  DemoMaintenanceRequest,
  DemoMaterialHandoverRequest,
  DemoProductionJob,
  DemoQcInspection,
  DemoSafetyChecklist,
} from '../data/rehabDemoFixtures';

// Strictly operator-safe material reference (no unit_cost or supplier pricing exposed)
export interface OperatorMaterialOption {
  id: string;
  sku: string;
  name: string;
  unit_of_measure: string;
}

export interface RehabOperatorSnapshot {
  mode: 'live' | 'demo';
  demoReason?: string;
  jobs: DemoProductionJob[];
  formulas: DemoFormula[];
  formulaIngredients: DemoFormulaIngredient[];
  rawMaterialOptions: OperatorMaterialOption[];
  handoverRequests: DemoMaterialHandoverRequest[];
  handoverDiscrepancies: DemoHandoverDiscrepancy[];
  batchConsumptions: DemoBatchConsumption[];
  finishedBatches: DemoFinishedBatch[];
  qcInspections: DemoQcInspection[];
  machines: DemoMachine[];
  machineChecklists: DemoMachineChecklist[];
  downtimeLogs: DemoDowntimeLog[];
  maintenanceRequests: DemoMaintenanceRequest[];
  safetyChecklists: DemoSafetyChecklist[];
}

export interface OperatorMutationResult {
  success: boolean;
  isDemoBlocked?: boolean;
  reference?: string | null;
  error: string | null;
}

const DEMO_OPERATOR_WRITE_ERROR =
  'Live Rehab database migration not yet applied — floor submissions are disabled in read-only DEMO DATA preview.';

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

function getOperatorDemoSnapshot(reason: string): RehabOperatorSnapshot {
  return {
    mode: 'demo',
    demoReason: reason,
    jobs: DEMO_PRODUCTION_JOBS,
    formulas: DEMO_FORMULAS,
    formulaIngredients: DEMO_FORMULA_INGREDIENTS,
    rawMaterialOptions: DEMO_RAW_MATERIALS.map((m) => ({
      id: m.id,
      sku: m.sku,
      name: m.name,
      unit_of_measure: m.unit_of_measure,
    })),
    handoverRequests: DEMO_HANDOVER_REQUESTS,
    handoverDiscrepancies: DEMO_HANDOVER_DISCREPANCIES,
    batchConsumptions: DEMO_BATCH_CONSUMPTIONS,
    finishedBatches: DEMO_FINISHED_BATCHES,
    qcInspections: DEMO_QC_INSPECTIONS,
    machines: DEMO_MACHINES,
    machineChecklists: DEMO_MACHINE_CHECKLISTS,
    downtimeLogs: DEMO_DOWNTIME_LOGS,
    maintenanceRequests: DEMO_MAINTENANCE_REQUESTS,
    safetyChecklists: DEMO_SAFETY_CHECKLISTS,
  };
}

export class RehabOperatorService {
  /**
   * Loads strictly manufacturing-floor, machine, BOM, handover, and QC-hold records.
   * NEVER queries customer, order, quotation, ticket, or supplier cost tables.
   */
  static async loadSnapshot(): Promise<RehabOperatorSnapshot> {
    if (!isSupabaseConfigured) {
      return getOperatorDemoSnapshot('Supabase environment is not configured locally.');
    }

    try {
      const [
        jobsRes,
        bomRes,
        rmOptsRes,
        hndRes,
        discRes,
        consRes,
        batchRes,
        qcRes,
        macRes,
        chkRes,
        dtRes,
        mntRes,
        safRes,
      ] = await Promise.all([
        supabase
          .from('rehab_production_jobs')
          .select('*, product:rehab_paint_products(name, sku), formula:rehab_product_formulas(formula_code), machine:rehab_factory_machines(name)')
          .order('scheduled_date', { ascending: true }),
        supabase.from('rehab_operator_job_bom_view').select('*'),
        supabase.from('rehab_raw_materials').select('id, sku, name, unit_of_measure').eq('status', 'active').order('name'),
        supabase
          .from('rehab_material_handover_requests')
          .select('*, job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, sku, unit_of_measure), lot:rehab_raw_material_lots(lot_number)')
          .order('requested_at', { ascending: false }),
        supabase
          .from('rehab_material_handover_discrepancies')
          .select('*, request:rehab_material_handover_requests(request_number), job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, unit_of_measure)')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_batch_consumptions')
          .select('*, job:rehab_production_jobs(job_number), raw_material:rehab_raw_materials(name, unit_of_measure)')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_finished_batches')
          .select('*, product:rehab_paint_products(name, sku), job:rehab_production_jobs(job_number)')
          .order('created_at', { ascending: false }),
        supabase
          .from('rehab_qc_inspections')
          .select('*, job:rehab_production_jobs(job_number), batch:rehab_finished_batches(batch_number, product:rehab_paint_products(name))')
          .order('created_at', { ascending: false }),
        supabase.from('rehab_factory_machines').select('*').order('machine_code'),
        supabase
          .from('rehab_machine_checklists')
          .select('*, machine:rehab_factory_machines(name)')
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('rehab_machine_downtime_logs')
          .select('*, machine:rehab_factory_machines(name)')
          .order('started_at', { ascending: false })
          .limit(30),
        supabase
          .from('rehab_machine_maintenance_requests')
          .select('*, machine:rehab_factory_machines(name)')
          .order('created_at', { ascending: false }),
        supabase.from('rehab_safety_checklists').select('*').order('created_at', { ascending: false }).limit(30),
      ]);

      const checkErr = jobsRes.error || hndRes.error || macRes.error;
      if (isPendingMigrationError(checkErr)) {
        return getOperatorDemoSnapshot('Rehab factory floor tables are pending SQL migration in Supabase.');
      }
      if (checkErr) {
        return getOperatorDemoSnapshot(`Unable to query Rehab floor schema (${checkErr.message}).`);
      }

      const bomRows = (bomRes.data || []) as any[];
      const formulaMap = new Map<string, DemoFormula>();
      const ingredients: DemoFormulaIngredient[] = [];

      for (const row of bomRows) {
        if (row.formula_id && !formulaMap.has(row.formula_id)) {
          formulaMap.set(row.formula_id, {
            id: row.formula_id,
            formula_code: row.formula_code,
            product_id: '',
            version_number: row.version_number,
            batch_yield_qty: Number(row.batch_yield_qty || 0),
            yield_unit: row.yield_unit || 'Litres',
            mixing_time_mins: Number(row.mixing_time_mins || 45),
            mixing_instructions: row.mixing_instructions || '',
            safety_precautions: row.safety_precautions || '',
            is_active: true,
          });
        }
        if (row.ingredient_id && !ingredients.some((i) => i.id === row.ingredient_id)) {
          ingredients.push({
            id: row.ingredient_id,
            formula_id: row.formula_id,
            raw_material_id: row.raw_material_id,
            raw_material_sku: row.raw_material_sku,
            raw_material_name: row.raw_material_name,
            unit_of_measure: row.unit_of_measure,
            qty_per_batch: Number(row.qty_per_batch || 0),
            sequence_order: Number(row.sequence_order || 1),
            addition_stage: row.addition_stage || 'dispersion',
            tolerance_pct: Number(row.tolerance_pct || 2),
          });
        }
      }

      return {
        mode: 'live',
        jobs: ((jobsRes.data || []) as any[]).map((j) => ({
          ...j,
          product_name: j.product?.name || 'Paint Product',
          product_sku: j.product?.sku || '-',
          formula_code: j.formula?.formula_code || '-',
          machine_name: j.machine?.name || null,
          assigned_operator_name: j.assigned_operator_id || 'Assigned Shift Operator',
        })),
        formulas: Array.from(formulaMap.values()),
        formulaIngredients: ingredients,
        rawMaterialOptions: (rmOptsRes.data || []) as OperatorMaterialOption[],
        handoverRequests: ((hndRes.data || []) as any[]).map((h) => ({
          ...h,
          job_number: h.job?.job_number || '-',
          raw_material_name: h.raw_material?.name || 'Raw Material',
          raw_material_sku: h.raw_material?.sku || '-',
          unit_of_measure: h.raw_material?.unit_of_measure || 'kg',
          lot_number: h.lot?.lot_number || null,
          requested_by_name: 'Operator',
        })),
        handoverDiscrepancies: ((discRes.data || []) as any[]).map((d) => ({
          ...d,
          request_number: d.request?.request_number || '-',
          job_number: d.job?.job_number || '-',
          raw_material_name: d.raw_material?.name || 'Raw Material',
          unit_of_measure: d.raw_material?.unit_of_measure || 'kg',
          reported_by_name: 'Operator',
        })),
        batchConsumptions: ((consRes.data || []) as any[]).map((c) => ({
          ...c,
          job_number: c.job?.job_number || '-',
          raw_material_name: c.raw_material?.name || 'Raw Material',
          unit_of_measure: c.raw_material?.unit_of_measure || 'kg',
        })),
        finishedBatches: ((batchRes.data || []) as any[]).map((b) => ({
          ...b,
          job_number: b.job?.job_number || '-',
          product_name: b.product?.name || 'Paint Product',
          product_sku: b.product?.sku || '-',
          produced_by_name: 'Operator',
          qc_inspected_by_name: b.qc_inspected_by || null,
        })),
        qcInspections: ((qcRes.data || []) as any[]).map((q) => ({
          ...q,
          job_number: q.job?.job_number || '-',
          batch_number: q.batch?.batch_number || '-',
          product_name: q.batch?.product?.name || 'Paint Product',
        })),
        machines: (macRes.data || []) as DemoMachine[],
        machineChecklists: ((chkRes.data || []) as any[]).map((c) => ({
          ...c,
          machine_name: c.machine?.name || 'Machine',
        })),
        downtimeLogs: ((dtRes.data || []) as any[]).map((d) => ({
          ...d,
          machine_name: d.machine?.name || 'Machine',
        })),
        maintenanceRequests: ((mntRes.data || []) as any[]).map((m) => ({
          ...m,
          machine_name: m.machine?.name || 'Machine',
        })),
        safetyChecklists: (safRes.data || []) as DemoSafetyChecklist[],
      };
    } catch (err: any) {
      return getOperatorDemoSnapshot(err?.message || 'Unable to reach Supabase.');
    }
  }

  static async requestMaterialHandover(
    mode: 'live' | 'demo',
    params: {
      jobId: string;
      rawMaterialId: string;
      requestedQty: number;
      extraQtyReason?: string;
      notes?: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_request_material_handover', {
      p_job_id: params.jobId,
      p_raw_material_id: params.rawMaterialId,
      p_requested_qty: params.requestedQty,
      p_extra_qty_reason: params.extraQtyReason || null,
      p_notes: params.notes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: (data as any)?.request_number || null, error: null };
  }

  static async acknowledgeMaterialHandover(
    mode: 'live' | 'demo',
    params: {
      requestId: string;
      acknowledgedQty: number;
      discrepancyReason?: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { data, error } = await supabase.rpc('rehab_acknowledge_material_handover', {
      p_request_id: params.requestId,
      p_acknowledged_qty: params.acknowledgedQty,
      p_discrepancy_reason: params.discrepancyReason || null,
    });
    if (error) return { success: false, error: error.message };
    const payload = data as { status?: string } | null;
    return { success: true, reference: payload?.status || null, error: null };
  }

  static async updateJobStage(
    mode: 'live' | 'demo',
    params: {
      jobId: string;
      nextStatus: 'in_progress' | 'paused' | 'pending_qc';
      stageNotes?: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { error } = await supabase.rpc('rehab_update_job_stage', {
      p_job_id: params.jobId,
      p_next_status: params.nextStatus,
      p_stage_notes: params.stageNotes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  /**
   * Submits completed batch output strictly into QC HOLD ('qc_hold').
   * Operators NEVER have permission or UI controls to release batches from QC HOLD.
   */
  static async submitBatchToQcHold(
    mode: 'live' | 'demo',
    params: {
      jobId: string;
      batchNumber: string;
      quantityProduced: number;
      containersFilled: number;
      containersPackaged: number;
      rejectQty: number;
      reworkQty: number;
      qcSampleQty: number;
      consumptions: Array<{
        raw_material_id: string;
        expected_bom_qty: number;
        actual_consumed_qty: number;
        returned_qty: number;
        wastage_qty: number;
        spillage_qty: number;
        damaged_packaging_qty: number;
        variance_reason?: string;
      }>;
      notes?: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { error } = await supabase.rpc('rehab_submit_batch_output_qc_hold', {
      p_job_id: params.jobId,
      p_batch_number: params.batchNumber,
      p_quantity_produced: params.quantityProduced,
      p_containers_filled: params.containersFilled,
      p_containers_packaged: params.containersPackaged,
      p_reject_qty: params.rejectQty,
      p_rework_qty: params.reworkQty,
      p_qc_sample_qty: params.qcSampleQty,
      p_consumptions: params.consumptions,
      p_notes: params.notes || null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: params.batchNumber, error: null };
  }

  static async logMachineChecklist(
    mode: 'live' | 'demo',
    params: {
      machineId: string;
      jobId?: string;
      checklistType: 'pre_operation' | 'cleaning' | 'post_batch';
      passed: boolean;
      notes?: string;
      operatorId: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { error } = await supabase.from('rehab_machine_checklists').insert({
      machine_id: params.machineId,
      job_id: params.jobId || null,
      checklist_type: params.checklistType,
      passed: params.passed,
      notes: params.notes || null,
      operator_id: params.operatorId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async logDowntime(
    mode: 'live' | 'demo',
    params: {
      machineId: string;
      jobId?: string;
      category: 'mechanical_fault' | 'electrical' | 'power_outage' | 'material_wait' | 'cleaning' | 'other';
      reason: string;
      durationMins: number;
      operatorId: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { error } = await supabase.from('rehab_machine_downtime_logs').insert({
      machine_id: params.machineId,
      job_id: params.jobId || null,
      category: params.category,
      reason: params.reason,
      duration_mins: params.durationMins,
      operator_id: params.operatorId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }

  static async requestMaintenance(
    mode: 'live' | 'demo',
    params: {
      machineId: string;
      jobId?: string;
      severity: 'low' | 'medium' | 'high' | 'critical';
      description: string;
      operatorId: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const requestNumber = 'MNT-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(100 + Math.random() * 900);
    const { error } = await supabase.from('rehab_machine_maintenance_requests').insert({
      request_number: requestNumber,
      machine_id: params.machineId,
      job_id: params.jobId || null,
      severity: params.severity,
      description: params.description,
      requested_by: params.operatorId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, reference: requestNumber, error: null };
  }

  static async logSafetyChecklist(
    mode: 'live' | 'demo',
    params: {
      jobId?: string;
      machineId?: string;
      ppeVerified: boolean;
      ventilationOk: boolean;
      spillKitReady: boolean;
      fireSafetyOk: boolean;
      incidentReported: boolean;
      incidentNotes?: string;
      operatorId: string;
    }
  ): Promise<OperatorMutationResult> {
    if (mode === 'demo' || !isSupabaseConfigured) {
      return { success: false, isDemoBlocked: true, error: DEMO_OPERATOR_WRITE_ERROR };
    }
    const { error } = await supabase.from('rehab_safety_checklists').insert({
      job_id: params.jobId || null,
      machine_id: params.machineId || null,
      ppe_verified: params.ppeVerified,
      ventilation_ok: params.ventilationOk,
      spill_kit_ready: params.spillKitReady,
      fire_safety_ok: params.fireSafetyOk,
      incident_reported: params.incidentReported,
      incident_notes: params.incidentNotes || null,
      operator_id: params.operatorId,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, error: null };
  }
}
