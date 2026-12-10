// Shared demonstration fixtures for Rehab Global Resources Ltd operational dashboards.
// Used ONLY in explicit Read-Only Demo Mode when Supabase is unconfigured or Rehab migrations are pending.
// Commercial/Customer/Supplier-Cost fixtures are kept cleanly separated so Machine Operator code NEVER imports them.

export interface DemoRawMaterial {
  id: string;
  sku: string;
  name: string;
  category: 'pigment' | 'binder' | 'solvent' | 'additive' | 'filler' | 'packaging' | 'other';
  unit_of_measure: string;
  current_stock: number;
  reserved_stock: number;
  quarantined_stock: number;
  reorder_level: number;
  min_order_qty: number;
  unit_cost?: number;
  storage_location: string;
  inspection_status: 'approved' | 'pending_inspection' | 'quarantined';
  status: 'active' | 'inactive';
}

export interface DemoRawMaterialLot {
  id: string;
  lot_number: string;
  raw_material_id: string;
  supplier_id: string | null;
  quantity_received: number;
  quantity_remaining: number;
  reserved_qty: number;
  expiry_date: string | null;
  qc_status: 'pending_inspection' | 'approved' | 'quarantined' | 'rejected';
  inspection_notes: string | null;
  received_at: string;
}

export interface DemoPaintProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand_line: string;
  finish_type: string;
  color: string | null;
  pack_size: string;
  current_stock: number;
  reorder_level: number;
  unit_cost_price?: number;
  unit_selling_price?: number;
}

export interface DemoMachine {
  id: string;
  machine_code: string;
  name: string;
  machine_type: 'high_speed_disperser' | 'bead_mill' | 'mixing_tank' | 'filling_line' | 'tin_seamer' | 'labeling_station' | 'other';
  line_zone: string;
  capacity_litres: number | null;
  status: 'idle' | 'running' | 'cleaning' | 'maintenance_required' | 'down';
  last_cleaned_at: string | null;
  last_inspected_at: string | null;
  notes: string | null;
}

export interface DemoFormula {
  id: string;
  formula_code: string;
  product_id: string;
  version_number: number;
  batch_yield_qty: number;
  yield_unit: string;
  mixing_time_mins: number;
  mixing_instructions: string;
  safety_precautions: string;
  is_active: boolean;
}

export interface DemoFormulaIngredient {
  id: string;
  formula_id: string;
  raw_material_id: string;
  raw_material_sku: string;
  raw_material_name: string;
  unit_of_measure: string;
  qty_per_batch: number;
  sequence_order: number;
  addition_stage: string;
  tolerance_pct: number;
}

export interface DemoProductionJob {
  id: string;
  job_number: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  formula_id: string;
  formula_code: string;
  machine_id: string | null;
  machine_name: string | null;
  target_qty: number;
  planned_unit: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  scheduled_date: string;
  assigned_operator_id: string | null;
  assigned_operator_name: string;
  status:
    | 'planned'
    | 'materials_requested'
    | 'materials_issued'
    | 'in_progress'
    | 'paused'
    | 'pending_qc'
    | 'qc_rejected_rework'
    | 'qc_released'
    | 'accepted_into_stock'
    | 'cancelled';
  started_at: string | null;
  paused_at: string | null;
  completed_at: string | null;
  stage_notes: string | null;
}

export interface DemoMaterialHandoverRequest {
  id: string;
  request_number: string;
  job_id: string;
  job_number: string;
  raw_material_id: string;
  raw_material_name: string;
  raw_material_sku: string;
  unit_of_measure: string;
  lot_id: string | null;
  lot_number: string | null;
  requested_qty: number;
  issued_qty: number;
  acknowledged_qty: number;
  returned_qty: number;
  extra_qty_reason: string | null;
  status:
    | 'pending_review'
    | 'partially_issued'
    | 'issued_pending_ack'
    | 'acknowledged'
    | 'discrepancy_flagged'
    | 'closed';
  requested_by: string;
  requested_by_name: string;
  issued_by: string | null;
  acknowledged_by: string | null;
  requested_at: string;
  issued_at: string | null;
  acknowledged_at: string | null;
  notes: string | null;
}

export interface DemoHandoverDiscrepancy {
  id: string;
  handover_request_id: string;
  request_number: string;
  job_id: string;
  job_number: string;
  raw_material_id: string;
  raw_material_name: string;
  unit_of_measure: string;
  requested_qty: number;
  issued_qty: number;
  acknowledged_qty: number;
  discrepancy_qty: number;
  reason: string;
  reported_by_name: string;
  status: 'open' | 'investigating' | 'resolved_adjusted' | 'resolved_reissued';
  resolution_notes: string | null;
  created_at: string;
}

export interface DemoFinishedBatch {
  id: string;
  batch_number: string;
  job_id: string;
  job_number: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  quantity_produced: number;
  approved_qty: number;
  containers_filled: number;
  containers_packaged: number;
  reject_qty: number;
  rework_qty: number;
  qc_sample_qty: number;
  yield_pct: number;
  stock_status: 'qc_hold' | 'available' | 'reserved' | 'quarantined' | 'accepted' | 'dispatched';
  warehouse_location: string;
  produced_by: string | null;
  produced_by_name: string;
  qc_started_at?: string | null;
  qc_inspected_by_name: string | null;
  qc_inspected_at: string | null;
  accepted_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface DemoQcInspection {
  id: string;
  job_id: string;
  job_number: string;
  batch_id: string;
  batch_number: string;
  product_name: string;
  status: 'pending' | 'under_inspection' | 'passed' | 'rework_required' | 'failed';
  viscosity_check: string | null;
  color_match_check: string | null;
  density_check: string | null;
  approved_qty: number;
  rejected_qty: number;
  rework_qty: number;
  inspection_findings: string | null;
  evidence_paths?: string[];
  notes: string | null;
  inspected_at: string | null;
  created_at: string;
}

export interface DemoBatchConsumption {
  id: string;
  job_id: string;
  job_number: string;
  raw_material_id: string;
  raw_material_name: string;
  unit_of_measure: string;
  expected_bom_qty: number;
  actual_consumed_qty: number;
  returned_qty: number;
  wastage_qty: number;
  spillage_qty: number;
  damaged_packaging_qty: number;
  variance_qty: number;
  variance_reason: string | null;
  created_at: string;
}

export interface DemoMachineChecklist {
  id: string;
  machine_id: string;
  machine_name: string;
  job_id: string | null;
  checklist_type: 'pre_operation' | 'cleaning' | 'post_batch';
  passed: boolean;
  notes: string | null;
  created_at: string;
}

export interface DemoDowntimeLog {
  id: string;
  machine_id: string;
  machine_name: string;
  job_id: string | null;
  category: 'mechanical_fault' | 'electrical' | 'power_outage' | 'material_wait' | 'cleaning' | 'other';
  reason: string;
  started_at: string;
  ended_at: string | null;
  duration_mins: number | null;
  notes: string | null;
}

export interface DemoMaintenanceRequest {
  id: string;
  request_number: string;
  machine_id: string;
  machine_name: string;
  job_id: string | null;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  status: 'open' | 'scheduled' | 'in_progress' | 'resolved';
  created_at: string;
}

export interface DemoSafetyChecklist {
  id: string;
  job_id: string | null;
  machine_id: string | null;
  ppe_verified: boolean;
  ventilation_ok: boolean;
  spill_kit_ready: boolean;
  fire_safety_ok: boolean;
  incident_reported: boolean;
  incident_notes: string | null;
  created_at: string;
}

export interface DemoRawMaterialMovement {
  id: string;
  raw_material_id: string;
  raw_material_name: string;
  lot_number: string | null;
  movement_type: string;
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface DemoFinishedStockMovement {
  id: string;
  product_id: string;
  product_name: string;
  product_sku: string;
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
  created_at: string;
}

// ============================================================================
// MANUFACTURING / FLOOR DEMO DATA (Safe for both Dashboard A & Operator)
// ============================================================================
export const DEMO_RAW_MATERIALS: DemoRawMaterial[] = [
  {
    id: 'demo-rm-tio2',
    sku: 'RM-PIG-TIO2',
    name: 'Titanium Dioxide (Rutile Grade R-902)',
    category: 'pigment',
    unit_of_measure: 'kg',
    current_stock: 840,
    reserved_stock: 250,
    quarantined_stock: 25,
    reorder_level: 300,
    min_order_qty: 500,
    unit_cost: 4250,
    storage_location: 'Raw Store Bay R1 - Rack A',
    inspection_status: 'approved',
    status: 'active',
  },
  {
    id: 'demo-rm-calc',
    sku: 'RM-FIL-CACO3',
    name: 'Calcium Carbonate (2 Micron Micronized)',
    category: 'filler',
    unit_of_measure: 'kg',
    current_stock: 2450,
    reserved_stock: 400,
    quarantined_stock: 0,
    reorder_level: 800,
    min_order_qty: 1000,
    unit_cost: 380,
    storage_location: 'Raw Store Bay R2 - Bulk Pallet',
    inspection_status: 'approved',
    status: 'active',
  },
  {
    id: 'demo-rm-acrylic',
    sku: 'RM-BND-ACR55',
    name: 'Styrene Acrylic Emulsion Binder (55% Solid)',
    category: 'binder',
    unit_of_measure: 'Litres',
    current_stock: 610,
    reserved_stock: 180,
    quarantined_stock: 0,
    reorder_level: 700,
    min_order_qty: 1000,
    unit_cost: 2850,
    storage_location: 'Liquid Tank Zone L1',
    inspection_status: 'approved',
    status: 'active',
  },
  {
    id: 'demo-rm-defoamer',
    sku: 'RM-ADD-DFM08',
    name: 'Silicone-Free Mineral Defoamer & Wetting Agent',
    category: 'additive',
    unit_of_measure: 'kg',
    current_stock: 95,
    reserved_stock: 15,
    quarantined_stock: 20,
    reorder_level: 60,
    min_order_qty: 100,
    unit_cost: 6900,
    storage_location: 'Additive Locker A3',
    inspection_status: 'approved',
    status: 'active',
  },
  {
    id: 'demo-rm-bucket20',
    sku: 'RM-PKG-BKT20',
    name: '20L HDPE Branded Paint Buckets w/ Tamper Lids',
    category: 'packaging',
    unit_of_measure: 'pcs',
    current_stock: 185,
    reserved_stock: 60,
    quarantined_stock: 0,
    reorder_level: 250,
    min_order_qty: 500,
    unit_cost: 1950,
    storage_location: 'Packaging Mezzanine P1',
    inspection_status: 'approved',
    status: 'active',
  },
];

export const DEMO_RAW_MATERIAL_LOTS: DemoRawMaterialLot[] = [
  {
    id: 'demo-lot-01',
    lot_number: 'LOT-TIO2-2611A',
    raw_material_id: 'demo-rm-tio2',
    supplier_id: 'demo-sup-1',
    quantity_received: 1000,
    quantity_remaining: 840,
    reserved_qty: 250,
    expiry_date: '2027-08-30',
    qc_status: 'approved',
    inspection_notes: 'Whiteness index 97.4%, moisture < 0.3%',
    received_at: '2026-11-28T10:15:00.000Z',
  },
  {
    id: 'demo-lot-02',
    lot_number: 'LOT-ACR-2610C',
    raw_material_id: 'demo-rm-acrylic',
    supplier_id: 'demo-sup-1',
    quantity_received: 1200,
    quantity_remaining: 610,
    reserved_qty: 180,
    expiry_date: '2026-12-24',
    qc_status: 'approved',
    inspection_notes: 'Near expiry — prioritize FIFO batch allocation',
    received_at: '2026-10-14T08:30:00.000Z',
  },
  {
    id: 'demo-lot-03',
    lot_number: 'LOT-DFM-2612Q',
    raw_material_id: 'demo-rm-defoamer',
    supplier_id: 'demo-sup-2',
    quantity_received: 20,
    quantity_remaining: 20,
    reserved_qty: 0,
    expiry_date: '2027-04-01',
    qc_status: 'quarantined',
    inspection_notes: 'Drum seal compromised on delivery — held in quarantine cage',
    received_at: '2026-12-08T14:20:00.000Z',
  },
];

export const DEMO_PAINT_PRODUCTS: DemoPaintProduct[] = [
  {
    id: 'demo-prod-silk-white',
    sku: 'RHB-SLK-WHT-20L',
    name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    category: 'Silk Emulsion',
    brand_line: 'Rehab Signature',
    finish_type: 'Silk Sheen',
    color: 'Brilliant White',
    pack_size: '20L Bucket',
    current_stock: 68,
    reorder_level: 25,
    unit_cost_price: 29500,
    unit_selling_price: 46500,
  },
  {
    id: 'demo-prod-matte-ivory',
    sku: 'RHB-MAT-IVR-20L',
    name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    category: 'Matte Emulsion',
    brand_line: 'Rehab Classic',
    finish_type: 'Dead Matte',
    color: 'Warm Ivory',
    pack_size: '20L Bucket',
    current_stock: 42,
    reorder_level: 20,
    unit_cost_price: 23000,
    unit_selling_price: 36000,
  },
  {
    id: 'demo-prod-texcote-sand',
    sku: 'RHB-TEX-SND-20L',
    name: 'Rehab WeatherShield Textured Exterior — Sandstone (20L)',
    category: 'Textured Coating',
    brand_line: 'Rehab Exterior Pro',
    finish_type: 'Fine Texture',
    color: 'Sandstone',
    pack_size: '20L Bucket',
    current_stock: 16,
    reorder_level: 20,
    unit_cost_price: 31000,
    unit_selling_price: 49500,
  },
  {
    id: 'demo-prod-primer-20l',
    sku: 'RHB-PRM-ALK-20L',
    name: 'Rehab Alkali-Resistant Wall Primer Sealer (20L)',
    category: 'Primer & Undercoat',
    brand_line: 'Rehab Foundation',
    finish_type: 'Matte Sealer',
    color: 'Off White',
    pack_size: '20L Bucket',
    current_stock: 54,
    reorder_level: 15,
    unit_cost_price: 18500,
    unit_selling_price: 29000,
  },
];

export const DEMO_MACHINES: DemoMachine[] = [
  {
    id: 'demo-mac-hsd1',
    machine_code: 'MAC-HSD-01',
    name: 'High-Speed Cowles Disperser 1500L #1',
    machine_type: 'high_speed_disperser',
    line_zone: 'Dispersion Bay A',
    capacity_litres: 1500,
    status: 'running',
    last_cleaned_at: '2026-12-10T06:30:00.000Z',
    last_inspected_at: '2026-12-10T07:05:00.000Z',
    notes: 'Primary pigment slurry & silk emulsion dispersion tank',
  },
  {
    id: 'demo-mac-mix2',
    machine_code: 'MAC-MIX-02',
    name: 'Stainless Let-Down Mixing Tank 1000L #2',
    machine_type: 'mixing_tank',
    line_zone: 'Let-Down Bay B',
    capacity_litres: 1000,
    status: 'idle',
    last_cleaned_at: '2026-12-09T18:10:00.000Z',
    last_inspected_at: '2026-12-10T07:15:00.000Z',
    notes: 'Ready for afternoon matte batch changeover',
  },
  {
    id: 'demo-mac-fill1',
    machine_code: 'MAC-FIL-01',
    name: 'Automated 20L Bucket Gravimetric Filling Line',
    machine_type: 'filling_line',
    line_zone: 'Packaging Line 1',
    capacity_litres: null,
    status: 'cleaning',
    last_cleaned_at: '2026-12-10T08:00:00.000Z',
    last_inspected_at: '2026-12-10T06:50:00.000Z',
    notes: 'Nozzle flush between Sandstone & Ivory runs',
  },
  {
    id: 'demo-mac-mill1',
    machine_code: 'MAC-BML-01',
    name: 'Horizontal Zirconia Bead Mill #1',
    machine_type: 'bead_mill',
    line_zone: 'Grinding Zone C',
    capacity_litres: 600,
    status: 'maintenance_required',
    last_cleaned_at: '2026-12-08T16:40:00.000Z',
    last_inspected_at: '2026-12-09T08:00:00.000Z',
    notes: 'Mechanical seal pressure fluctuation reported by shift operator',
  },
];

export const DEMO_FORMULAS: DemoFormula[] = [
  {
    id: 'demo-frm-silk-white',
    formula_code: 'FRM-SLK-WHT-v3',
    product_id: 'demo-prod-silk-white',
    version_number: 3,
    batch_yield_qty: 1200,
    yield_unit: 'Litres',
    mixing_time_mins: 65,
    mixing_instructions:
      '1. Charge deionized water + wetting agent at 450 RPM. 2. Gradually sift TiO2 R-902 over 15 mins; ramp to 1,450 RPM for 25 mins until Hegman fineness <= 15um. 3. Drop speed to 600 RPM, blend Styrene Acrylic Binder and defoamer for 20 mins. 4. Sample viscosity (95–102 KU) and pH (8.3–8.8) for QC Hold.',
    safety_precautions:
      'Mandatory N95 dust respirator during pigment charging; splash goggles, nitrile gloves, exhaust hood running >= 800 CFM.',
    is_active: true,
  },
  {
    id: 'demo-frm-matte-ivory',
    formula_code: 'FRM-MAT-IVR-v2',
    product_id: 'demo-prod-matte-ivory',
    version_number: 2,
    batch_yield_qty: 1000,
    yield_unit: 'Litres',
    mixing_time_mins: 50,
    mixing_instructions:
      '1. Disperse TiO2 & 2-micron CaCO3 in pre-mix slurry at 1,300 RPM for 20 mins. 2. Add acrylic emulsion binder slowly at 500 RPM. 3. Adjust tint paste to Warm Ivory master standard before QC sampling.',
    safety_precautions:
      'Eye wash station clear; grounding clamp attached before charging disperser.',
    is_active: true,
  },
];

export const DEMO_FORMULA_INGREDIENTS: DemoFormulaIngredient[] = [
  {
    id: 'demo-fi-1',
    formula_id: 'demo-frm-silk-white',
    raw_material_id: 'demo-rm-tio2',
    raw_material_sku: 'RM-PIG-TIO2',
    raw_material_name: 'Titanium Dioxide (Rutile Grade R-902)',
    unit_of_measure: 'kg',
    qty_per_batch: 250,
    sequence_order: 1,
    addition_stage: 'high_speed_dispersion',
    tolerance_pct: 1.5,
  },
  {
    id: 'demo-fi-2',
    formula_id: 'demo-frm-silk-white',
    raw_material_id: 'demo-rm-calc',
    raw_material_sku: 'RM-FIL-CACO3',
    raw_material_name: 'Calcium Carbonate (2 Micron Micronized)',
    unit_of_measure: 'kg',
    qty_per_batch: 180,
    sequence_order: 2,
    addition_stage: 'high_speed_dispersion',
    tolerance_pct: 2.0,
  },
  {
    id: 'demo-fi-3',
    formula_id: 'demo-frm-silk-white',
    raw_material_id: 'demo-rm-acrylic',
    raw_material_sku: 'RM-BND-ACR55',
    raw_material_name: 'Styrene Acrylic Emulsion Binder (55% Solid)',
    unit_of_measure: 'Litres',
    qty_per_batch: 320,
    sequence_order: 3,
    addition_stage: 'let_down',
    tolerance_pct: 1.0,
  },
  {
    id: 'demo-fi-4',
    formula_id: 'demo-frm-silk-white',
    raw_material_id: 'demo-rm-defoamer',
    raw_material_sku: 'RM-ADD-DFM08',
    raw_material_name: 'Silicone-Free Mineral Defoamer & Wetting Agent',
    unit_of_measure: 'kg',
    qty_per_batch: 12,
    sequence_order: 4,
    addition_stage: 'let_down',
    tolerance_pct: 2.5,
  },
  {
    id: 'demo-fi-5',
    formula_id: 'demo-frm-silk-white',
    raw_material_id: 'demo-rm-bucket20',
    raw_material_sku: 'RM-PKG-BKT20',
    raw_material_name: '20L HDPE Branded Paint Buckets w/ Tamper Lids',
    unit_of_measure: 'pcs',
    qty_per_batch: 60,
    sequence_order: 5,
    addition_stage: 'filling_packaging',
    tolerance_pct: 0,
  },
];

export const DEMO_PRODUCTION_JOBS: DemoProductionJob[] = [
  {
    id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    product_id: 'demo-prod-silk-white',
    product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    product_sku: 'RHB-SLK-WHT-20L',
    formula_id: 'demo-frm-silk-white',
    formula_code: 'FRM-SLK-WHT-v3',
    machine_id: 'demo-mac-hsd1',
    machine_name: 'High-Speed Cowles Disperser 1500L #1',
    target_qty: 60,
    planned_unit: 'Buckets (20L)',
    priority: 'urgent',
    scheduled_date: '2026-12-10',
    assigned_operator_id: null,
    assigned_operator_name: 'Chinedu Okafor (Shift A Lead Operator)',
    status: 'in_progress',
    started_at: '2026-12-10T07:35:00.000Z',
    paused_at: null,
    completed_at: null,
    stage_notes: 'Dispersion running — 5 kg TiO2 handover variance flagged prior to let-down',
  },
  {
    id: 'demo-job-015',
    job_number: 'JOB-2026-015',
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    product_sku: 'RHB-MAT-IVR-20L',
    formula_id: 'demo-frm-matte-ivory',
    formula_code: 'FRM-MAT-IVR-v2',
    machine_id: 'demo-mac-mix2',
    machine_name: 'Stainless Let-Down Mixing Tank 1000L #2',
    target_qty: 50,
    planned_unit: 'Buckets (20L)',
    priority: 'high',
    scheduled_date: '2026-12-10',
    assigned_operator_id: null,
    assigned_operator_name: 'Chinedu Okafor (Shift A Lead Operator)',
    status: 'materials_requested',
    started_at: null,
    paused_at: null,
    completed_at: null,
    stage_notes: 'Triggered from confirmed Customer Sales Order SO-RHB-2026-031',
  },
  {
    id: 'demo-job-013',
    job_number: 'JOB-2026-013',
    product_id: 'demo-prod-texcote-sand',
    product_name: 'Rehab WeatherShield Textured Exterior — Sandstone (20L)',
    product_sku: 'RHB-TEX-SND-20L',
    formula_id: 'demo-frm-matte-ivory',
    formula_code: 'FRM-MAT-IVR-v2',
    machine_id: 'demo-mac-fill1',
    machine_name: 'Automated 20L Bucket Gravimetric Filling Line',
    target_qty: 40,
    planned_unit: 'Buckets (20L)',
    priority: 'normal',
    scheduled_date: '2026-12-09',
    assigned_operator_id: null,
    assigned_operator_name: 'Chinedu Okafor (Shift A Lead Operator)',
    status: 'pending_qc',
    started_at: '2026-12-09T09:00:00.000Z',
    paused_at: null,
    completed_at: '2026-12-09T15:40:00.000Z',
    stage_notes: 'Submitted into QC HOLD cage; awaiting independent Technical QC test',
  },
  {
    id: 'demo-job-011',
    job_number: 'JOB-2026-011',
    product_id: 'demo-prod-primer-20l',
    product_name: 'Rehab Alkali-Resistant Wall Primer Sealer (20L)',
    product_sku: 'RHB-PRM-ALK-20L',
    formula_id: 'demo-frm-silk-white',
    formula_code: 'FRM-SLK-WHT-v3',
    machine_id: 'demo-mac-mix2',
    machine_name: 'Stainless Let-Down Mixing Tank 1000L #2',
    target_qty: 45,
    planned_unit: 'Buckets (20L)',
    priority: 'normal',
    scheduled_date: '2026-12-07',
    assigned_operator_id: null,
    assigned_operator_name: 'Chinedu Okafor (Shift A Lead Operator)',
    status: 'qc_rejected_rework',
    started_at: '2026-12-07T08:15:00.000Z',
    paused_at: null,
    completed_at: '2026-12-07T13:20:00.000Z',
    stage_notes: 'QC flagged low viscosity (81 KU vs 92 KU spec) — rework thickener blend required',
  },
];

// Explicit 250 requested -> 250 issued -> 245 acknowledged -> 5 discrepancy fixture!
export const DEMO_HANDOVER_REQUESTS: DemoMaterialHandoverRequest[] = [
  {
    id: 'demo-hnd-1042',
    request_number: 'HND-20261210-1042',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    raw_material_id: 'demo-rm-tio2',
    raw_material_name: 'Titanium Dioxide (Rutile Grade R-902)',
    raw_material_sku: 'RM-PIG-TIO2',
    unit_of_measure: 'kg',
    lot_id: 'demo-lot-01',
    lot_number: 'LOT-TIO2-2611A',
    requested_qty: 250,
    issued_qty: 250,
    acknowledged_qty: 245,
    returned_qty: 0,
    extra_qty_reason: null,
    status: 'discrepancy_flagged',
    requested_by: 'demo-op-1',
    requested_by_name: 'Chinedu Okafor',
    issued_by: 'demo-inv-1',
    acknowledged_by: 'demo-op-1',
    requested_at: '2026-12-10T07:10:00.000Z',
    issued_at: '2026-12-10T07:22:00.000Z',
    acknowledged_at: '2026-12-10T07:31:00.000Z',
    notes: '10 x 25kg bags issued from Bay R1; 1 bag leaked ~5kg at loading scale.',
  },
  {
    id: 'demo-hnd-1043',
    request_number: 'HND-20261210-1043',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    raw_material_id: 'demo-rm-acrylic',
    raw_material_name: 'Styrene Acrylic Emulsion Binder (55% Solid)',
    raw_material_sku: 'RM-BND-ACR55',
    unit_of_measure: 'Litres',
    lot_id: 'demo-lot-02',
    lot_number: 'LOT-ACR-2610C',
    requested_qty: 320,
    issued_qty: 320,
    acknowledged_qty: 0,
    returned_qty: 0,
    extra_qty_reason: null,
    status: 'issued_pending_ack',
    requested_by: 'demo-op-1',
    requested_by_name: 'Chinedu Okafor',
    issued_by: 'demo-inv-1',
    acknowledged_by: null,
    requested_at: '2026-12-10T07:45:00.000Z',
    issued_at: '2026-12-10T08:05:00.000Z',
    acknowledged_at: null,
    notes: 'Issued from Tank L1; operator must weigh/meter and acknowledge on floor.',
  },
  {
    id: 'demo-hnd-1044',
    request_number: 'HND-20261210-1044',
    job_id: 'demo-job-015',
    job_number: 'JOB-2026-015',
    raw_material_id: 'demo-rm-calc',
    raw_material_name: 'Calcium Carbonate (2 Micron Micronized)',
    raw_material_sku: 'RM-FIL-CACO3',
    unit_of_measure: 'kg',
    lot_id: null,
    lot_number: null,
    requested_qty: 200,
    issued_qty: 0,
    acknowledged_qty: 0,
    returned_qty: 0,
    extra_qty_reason: 'Added 20kg extra over standard BOM for higher exterior opacity',
    status: 'pending_review',
    requested_by: 'demo-op-1',
    requested_by_name: 'Chinedu Okafor',
    issued_by: null,
    acknowledged_by: null,
    requested_at: '2026-12-10T08:15:00.000Z',
    issued_at: null,
    acknowledged_at: null,
    notes: 'Awaiting Factory Inventory Officer lot allocation and issuance.',
  },
];

export const DEMO_HANDOVER_DISCREPANCIES: DemoHandoverDiscrepancy[] = [
  {
    id: 'demo-disc-001',
    handover_request_id: 'demo-hnd-1042',
    request_number: 'HND-20261210-1042',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    raw_material_id: 'demo-rm-tio2',
    raw_material_name: 'Titanium Dioxide (Rutile Grade R-902)',
    unit_of_measure: 'kg',
    requested_qty: 250,
    issued_qty: 250,
    acknowledged_qty: 245,
    discrepancy_qty: 5,
    reason: '1 x 25kg valve sack punctured at loading bay forklift pallet; only 20kg recovered into hopper (245kg verified on floor scale).',
    reported_by_name: 'Chinedu Okafor',
    status: 'open',
    resolution_notes: null,
    created_at: '2026-12-10T07:31:00.000Z',
  },
];

export const DEMO_FINISHED_BATCHES: DemoFinishedBatch[] = [
  {
    id: 'demo-batch-089',
    batch_number: 'BCH-20261210-089',
    job_id: 'demo-job-013',
    job_number: 'JOB-2026-013',
    product_id: 'demo-prod-texcote-sand',
    product_name: 'Rehab WeatherShield Textured Exterior — Sandstone (20L)',
    product_sku: 'RHB-TEX-SND-20L',
    quantity_produced: 40,
    approved_qty: 0,
    containers_filled: 40,
    containers_packaged: 40,
    reject_qty: 0,
    rework_qty: 0,
    qc_sample_qty: 1,
    yield_pct: 100,
    stock_status: 'qc_hold',
    warehouse_location: 'QC Holding Cage',
    produced_by: 'demo-op-1',
    produced_by_name: 'Chinedu Okafor',
    qc_started_at: null,
    qc_inspected_by_name: null,
    qc_inspected_at: null,
    accepted_at: null,
    notes: 'Held in QC HOLD — blocked from sale/transfer until Technical QC release.',
    created_at: '2026-12-09T15:42:00.000Z',
  },
  {
    id: 'demo-batch-087',
    batch_number: 'BCH-20261209-087',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    product_id: 'demo-prod-silk-white',
    product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    product_sku: 'RHB-SLK-WHT-20L',
    quantity_produced: 30,
    approved_qty: 29,
    containers_filled: 30,
    containers_packaged: 30,
    reject_qty: 1,
    rework_qty: 0,
    qc_sample_qty: 1,
    yield_pct: 98.4,
    stock_status: 'available',
    warehouse_location: 'Ready for Inventory Acceptance',
    produced_by: 'demo-op-1',
    produced_by_name: 'Chinedu Okafor',
    qc_started_at: '2026-12-09T16:30:00.000Z',
    qc_inspected_by_name: 'Engr. Tunde Adebayo (Technical QC)',
    qc_inspected_at: '2026-12-09T17:10:00.000Z',
    accepted_at: null,
    notes: 'QC Passed (Viscosity 99 KU, ΔE 0.21; 29 saleable buckets approved, 1 sample/damaged bucket rejected). Ready for Inventory acceptance.',
    created_at: '2026-12-09T16:00:00.000Z',
  },
  {
    id: 'demo-batch-084',
    batch_number: 'BCH-20261208-084',
    job_id: 'demo-job-015',
    job_number: 'JOB-2026-015',
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    product_sku: 'RHB-MAT-IVR-20L',
    quantity_produced: 48,
    approved_qty: 47,
    containers_filled: 48,
    containers_packaged: 48,
    reject_qty: 1,
    rework_qty: 0,
    qc_sample_qty: 1,
    yield_pct: 96.0,
    stock_status: 'accepted',
    warehouse_location: 'Finished Goods Bay B2',
    produced_by: 'demo-op-1',
    produced_by_name: 'Chinedu Okafor',
    qc_started_at: '2026-12-08T13:15:00.000Z',
    qc_inspected_by_name: 'Engr. Tunde Adebayo (Technical QC)',
    qc_inspected_at: '2026-12-08T14:00:00.000Z',
    accepted_at: '2026-12-08T15:10:00.000Z',
    notes: '47 QC-approved units accepted into sellable finished goods stock.',
    created_at: '2026-12-08T12:45:00.000Z',
  },
  {
    id: 'demo-batch-081',
    batch_number: 'BCH-20261207-081',
    job_id: 'demo-job-011',
    job_number: 'JOB-2026-011',
    product_id: 'demo-prod-primer-20l',
    product_name: 'Rehab Alkali-Resistant Wall Primer Sealer (20L)',
    product_sku: 'RHB-PRM-ALK-20L',
    quantity_produced: 45,
    approved_qty: 0,
    containers_filled: 45,
    containers_packaged: 0,
    reject_qty: 0,
    rework_qty: 45,
    qc_sample_qty: 1,
    yield_pct: 91.5,
    stock_status: 'quarantined',
    warehouse_location: 'QC Quarantine / Rework',
    produced_by: 'demo-op-1',
    produced_by_name: 'Chinedu Okafor',
    qc_started_at: '2026-12-07T14:00:00.000Z',
    qc_inspected_by_name: 'Engr. Tunde Adebayo (Technical QC)',
    qc_inspected_at: '2026-12-07T15:30:00.000Z',
    accepted_at: null,
    notes: 'Rework required: viscosity 81 KU below 92 KU minimum spec.',
    created_at: '2026-12-07T13:25:00.000Z',
  },
];

export const DEMO_QC_INSPECTIONS: DemoQcInspection[] = [
  {
    id: 'demo-qci-1',
    job_id: 'demo-job-013',
    job_number: 'JOB-2026-013',
    batch_id: 'demo-batch-089',
    batch_number: 'BCH-20261210-089',
    product_name: 'Rehab WeatherShield Textured Exterior — Sandstone (20L)',
    status: 'pending',
    viscosity_check: null,
    color_match_check: null,
    density_check: null,
    approved_qty: 0,
    rejected_qty: 0,
    rework_qty: 0,
    inspection_findings: null,
    evidence_paths: [],
    notes: 'Submitted by operator into QC HOLD.',
    inspected_at: null,
    created_at: '2026-12-09T15:42:00.000Z',
  },
  {
    id: 'demo-qci-3',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    batch_id: 'demo-batch-087',
    batch_number: 'BCH-20261209-087',
    product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    status: 'passed',
    viscosity_check: 'Pass (99 KU)',
    color_match_check: 'Pass (ΔE 0.21)',
    density_check: 'Pass (1.38 g/cm3)',
    approved_qty: 29,
    rejected_qty: 1,
    rework_qty: 0,
    inspection_findings: 'Film opacity 98.6%, Hegman grind <= 15um; 1 container rejected due to rim lid dent.',
    evidence_paths: [],
    notes: 'Released 29 saleable buckets to Finished Goods acceptance.',
    inspected_at: '2026-12-09T17:10:00.000Z',
    created_at: '2026-12-09T16:00:00.000Z',
  },
  {
    id: 'demo-qci-2',
    job_id: 'demo-job-011',
    job_number: 'JOB-2026-011',
    batch_id: 'demo-batch-081',
    batch_number: 'BCH-20261207-081',
    product_name: 'Rehab Alkali-Resistant Wall Primer Sealer (20L)',
    status: 'rework_required',
    viscosity_check: 'Fail (81 KU)',
    color_match_check: 'Pass',
    density_check: 'Pass (1.36 g/cm3)',
    approved_qty: 0,
    rejected_qty: 0,
    rework_qty: 45,
    inspection_findings: 'Viscosity below 92 KU tolerance; requires thickener correction.',
    evidence_paths: [],
    notes: 'Add 1.8kg cellulosic thickener in Tank #2 and resubmit sample.',
    inspected_at: '2026-12-07T15:30:00.000Z',
    created_at: '2026-12-07T13:25:00.000Z',
  },
];

export const DEMO_BATCH_CONSUMPTIONS: DemoBatchConsumption[] = [
  {
    id: 'demo-cons-1',
    job_id: 'demo-job-014',
    job_number: 'JOB-2026-014',
    raw_material_id: 'demo-rm-tio2',
    raw_material_name: 'Titanium Dioxide (Rutile Grade R-902)',
    unit_of_measure: 'kg',
    expected_bom_qty: 250,
    actual_consumed_qty: 245,
    returned_qty: 0,
    wastage_qty: 0,
    spillage_qty: 5,
    damaged_packaging_qty: 1,
    variance_qty: -5,
    variance_reason: '5kg spilled from torn bag during handover (HND-20261210-1042)',
    created_at: '2026-12-10T07:50:00.000Z',
  },
];

export const DEMO_MACHINE_CHECKLISTS: DemoMachineChecklist[] = [
  {
    id: 'demo-chk-1',
    machine_id: 'demo-mac-hsd1',
    machine_name: 'High-Speed Cowles Disperser 1500L #1',
    job_id: 'demo-job-014',
    checklist_type: 'pre_operation',
    passed: true,
    notes: 'Blade torque, clamp lock, and emergency stop tested OK.',
    created_at: '2026-12-10T07:05:00.000Z',
  },
  {
    id: 'demo-chk-2',
    machine_id: 'demo-mac-fill1',
    machine_name: 'Automated 20L Bucket Gravimetric Filling Line',
    job_id: null,
    checklist_type: 'cleaning',
    passed: true,
    notes: 'Deionized water flush cycle completed.',
    created_at: '2026-12-10T08:00:00.000Z',
  },
];

export const DEMO_DOWNTIME_LOGS: DemoDowntimeLog[] = [
  {
    id: 'demo-dt-1',
    machine_id: 'demo-mac-mill1',
    machine_name: 'Horizontal Zirconia Bead Mill #1',
    job_id: null,
    category: 'mechanical_fault',
    reason: 'Mechanical seal glycol pressure drop alarm',
    started_at: '2026-12-09T11:20:00.000Z',
    ended_at: '2026-12-09T12:05:00.000Z',
    duration_mins: 45,
    notes: 'Tagged out pending engineering seal replacement.',
  },
];

export const DEMO_MAINTENANCE_REQUESTS: DemoMaintenanceRequest[] = [
  {
    id: 'demo-mnt-1',
    request_number: 'MNT-20261209-018',
    machine_id: 'demo-mac-mill1',
    machine_name: 'Horizontal Zirconia Bead Mill #1',
    job_id: null,
    severity: 'high',
    description: 'Replace double mechanical seal cartridge and re-pressurize barrier fluid tank.',
    status: 'scheduled',
    created_at: '2026-12-09T12:10:00.000Z',
  },
];

export const DEMO_SAFETY_CHECKLISTS: DemoSafetyChecklist[] = [
  {
    id: 'demo-saf-1',
    job_id: 'demo-job-014',
    machine_id: 'demo-mac-hsd1',
    ppe_verified: true,
    ventilation_ok: true,
    spill_kit_ready: true,
    fire_safety_ok: true,
    incident_reported: false,
    incident_notes: 'Shift A morning HSE walkthrough clear.',
    created_at: '2026-12-10T07:00:00.000Z',
  },
];

export const DEMO_RM_MOVEMENTS: DemoRawMaterialMovement[] = [
  {
    id: 'demo-rmm-1',
    raw_material_id: 'demo-rm-tio2',
    raw_material_name: 'Titanium Dioxide (Rutile Grade R-902)',
    lot_number: 'LOT-TIO2-2611A',
    movement_type: 'issue_handover',
    quantity: -250,
    previous_stock: 1090,
    new_stock: 840,
    reference_type: 'handover_request',
    reference_id: 'HND-20261210-1042',
    notes: 'Issued to JOB-2026-014 (5kg discrepancy later flagged upon receipt)',
    created_at: '2026-12-10T07:22:00.000Z',
  },
  {
    id: 'demo-rmm-2',
    raw_material_id: 'demo-rm-defoamer',
    raw_material_name: 'Silicone-Free Mineral Defoamer & Wetting Agent',
    lot_number: 'LOT-DFM-2612Q',
    movement_type: 'quarantine',
    quantity: 20,
    previous_stock: 95,
    new_stock: 95,
    reference_type: 'raw_material_receipt',
    reference_id: 'RMR-20261208-0412',
    notes: 'Quarantined on receipt — damaged drum seal',
    created_at: '2026-12-08T14:20:00.000Z',
  },
];

export const DEMO_FINISHED_MOVEMENTS: DemoFinishedStockMovement[] = [
  {
    id: 'demo-fsm-1',
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    product_sku: 'RHB-MAT-IVR-20L',
    movement_type: 'production_in',
    quantity: 48,
    previous_stock: 14,
    new_stock: 62,
    reference_id: 'BCH-20261208-084',
    destination_project_id: null,
    customer_name: null,
    unit_price: 23000,
    total_price: 1104000,
    notes: 'Accepted QC-released production batch',
    created_at: '2026-12-08T15:10:00.000Z',
  },
  {
    id: 'demo-fsm-2',
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    product_sku: 'RHB-MAT-IVR-20L',
    movement_type: 'internal_transfer_davejoe',
    quantity: -20,
    previous_stock: 62,
    new_stock: 42,
    reference_id: 'TRF-RHB-20261209-4418',
    destination_project_id: null,
    customer_name: 'Davejoe Interiors — Lekki Phase 1 Villa',
    unit_price: 36000,
    total_price: 720000,
    notes: 'Atomic intercompany paint transfer against REQ-DJ-2026-009',
    created_at: '2026-12-09T11:30:00.000Z',
  },
];

// ============================================================================
// COMMERCIAL / CUSTOMER SERVICE / SUPPLIER COST FIXTURES (Dashboard A ONLY)
// Machine Operator modules & services MUST NEVER import any symbol below!
// ============================================================================
export interface DemoSupplier {
  id: string;
  supplier_code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  category: string;
  lead_time_days: number;
  status: 'active' | 'inactive' | 'blacklisted';
}

export interface DemoCustomer {
  id: string;
  customer_code: string;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  customer_type: 'distributor' | 'contractor' | 'retail' | 'corporate';
  credit_status: 'good_standing' | 'cash_only' | 'credit_hold';
}

export interface DemoEnquiryFollowUp {
  date: string;
  note: string;
  actor?: string;
}

export interface DemoCustomerEnquiry {
  id: string;
  enquiry_number: string;
  customer_id: string | null;
  customer_name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  enquiry_date: string;
  channel: 'phone' | 'whatsapp' | 'email' | 'walk_in' | 'referral' | 'website' | 'social_media' | 'other';
  enquiry_source: string | null;
  product_id: string | null;
  product_interest: string | null;
  colour_preference: string | null;
  finish_preference: string | null;
  estimated_quantity: number | null;
  subject: string;
  requirements: string | null;
  requested_summary: string;
  status: 'open' | 'quoted' | 'won' | 'lost' | 'closed';
  follow_up_date: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  follow_up_activities: DemoEnquiryFollowUp[];
  converted_quotation_id: string | null;
  converted_order_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface DemoQuotationLineItem {
  product_id: string;
  sku?: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface DemoQuotation {
  id: string;
  quote_number: string;
  customer_id: string;
  customer_name: string;
  enquiry_id: string | null;
  items: DemoQuotationLineItem[];
  subtotal: number;
  discount_pct: number;
  discount_amount: number;
  discount_reason: string | null;
  tax_rate_pct: number;
  tax_amount: number;
  delivery_charge: number;
  total_amount: number;
  valid_until: string | null;
  terms_conditions: string | null;
  prepared_by_name: string | null;
  status: 'draft' | 'sent' | 'accepted' | 'expired' | 'converted';
  summary: string;
  notes: string | null;
  converted_order_id: string | null;
  created_at: string;
}

export interface DemoSalesOrder {
  id: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  order_date: string;
  delivery_due_date: string | null;
  status: 'draft' | 'confirmed' | 'reserved' | 'dispatched' | 'delivered' | 'closed' | 'cancelled';
  stock_availability_state: 'checking' | 'available' | 'partial' | 'backorder_production_requested';
  production_requested: boolean;
  total_amount: number;
  product_id: string;
  product_name: string;
  quantity: number;
  notes: string | null;
}

export interface DemoDispatchWaybill {
  id: string;
  waybill_number: string;
  order_id: string;
  order_number: string;
  customer_name: string;
  driver_name: string | null;
  vehicle_number: string | null;
  dispatch_date: string;
  delivery_status: 'preparing' | 'dispatched' | 'delivered' | 'returned';
  customer_feedback: string | null;
  return_damage_notes: string | null;
}

export interface DemoCustomerTicket {
  id: string;
  ticket_number: string;
  customer_id: string;
  customer_name: string;
  order_id: string | null;
  order_number: string | null;
  category: 'delivery' | 'quality' | 'billing' | 'packaging' | 'general';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'escalated' | 'resolved' | 'closed';
  resolution_notes: string | null;
  created_at: string;
}

export interface DemoPurchaseRequisition {
  id: string;
  pr_number: string;
  raw_material_id: string;
  raw_material_name: string;
  supplier_id: string | null;
  supplier_name: string | null;
  requested_qty: number;
  estimated_unit_cost: number;
  reason: string;
  urgency: 'normal' | 'urgent' | 'critical';
  status: 'pending_approval' | 'approved' | 'po_issued' | 'partially_delivered' | 'received' | 'rejected';
  po_number: string | null;
  expected_delivery_date: string | null;
  requested_by: string;
  requested_by_name: string;
  created_at: string;
}

export interface DemoIntercompanyRequisition {
  id: string;
  req_number: string;
  project_id: string | null;
  project_name: string;
  product_id: string;
  product_name: string;
  requested_qty: number;
  approved_qty: number;
  fulfilled_qty: number;
  status: 'requested' | 'approved' | 'reserved' | 'dispatched_to_davejoe' | 'received' | 'rejected';
  transfer_code: string | null;
  notes: string | null;
  created_at: string;
}

export const DEMO_SUPPLIERS: DemoSupplier[] = [
  {
    id: 'demo-sup-1',
    supplier_code: 'SUP-RHB-001',
    name: 'Kemika Polymers & Pigments Nigeria Ltd',
    contact_person: 'Mr. Segun Adeyemi',
    phone: '+234 803 441 9012',
    email: 'orders@kemikapolymers.ng',
    category: 'Pigments & Binders',
    lead_time_days: 5,
    status: 'active',
  },
  {
    id: 'demo-sup-2',
    supplier_code: 'SUP-RHB-002',
    name: 'Apex Specialty Additives & Containers',
    contact_person: 'Mrs. Bimbo Lawal',
    phone: '+234 809 221 7740',
    email: 'sales@apexcontainers.ng',
    category: 'Additives & HDPE Packaging',
    lead_time_days: 3,
    status: 'active',
  },
];

export const DEMO_CUSTOMERS: DemoCustomer[] = [
  {
    id: 'demo-cust-1',
    customer_code: 'CUST-RHB-101',
    company_name: 'Crescendo Real Estate & Developers Ltd',
    contact_name: 'Arc. Femi Balogun',
    phone: '+234 802 910 3341',
    email: 'procurement@crescendodevelopers.ng',
    address: 'Plot 14 Admiralty Way, Lekki Phase 1, Lagos',
    customer_type: 'contractor',
    credit_status: 'good_standing',
  },
  {
    id: 'demo-cust-2',
    customer_code: 'CUST-RHB-102',
    company_name: 'Horizon Paint Distributors Ikeja',
    contact_name: 'Alhaji Musa Ibrahim',
    phone: '+234 805 612 8809',
    email: 'horizonpaints@yahoo.com',
    address: '28 Opebi Road, Ikeja, Lagos',
    customer_type: 'distributor',
    credit_status: 'good_standing',
  },
];

export const DEMO_CUSTOMER_ENQUIRIES: DemoCustomerEnquiry[] = [
  {
    id: 'demo-enq-1',
    enquiry_number: 'ENQ-RHB-2026-088',
    customer_id: 'demo-cust-1',
    customer_name: 'Crescendo Real Estate & Developers Ltd',
    contact_person: 'Arc. Femi Balogun',
    phone: '+234 802 910 3341',
    email: 'procurement@crescendodevelopers.ng',
    enquiry_date: '2026-12-09',
    channel: 'whatsapp',
    enquiry_source: 'Existing Developer Account',
    product_id: 'demo-prod-silk-white',
    product_interest: 'Rehab Luxury Silk Emulsion & Exterior WeatherShield',
    colour_preference: 'Brilliant White / Sandstone',
    finish_preference: 'Silk Sheen & Fine Texture',
    estimated_quantity: 75,
    subject: 'Bulk Silk & Exterior Sandstone supply for Banana Island Terrace',
    requirements: '75 x 20L buckets across Silk White & Sandstone with batch COA prior to site delivery.',
    requested_summary: '45 buckets Silk White 20L + 30 buckets Sandstone 20L',
    status: 'quoted',
    follow_up_date: '2026-12-11',
    assigned_to: null,
    assigned_to_name: 'Factory Inventory & CS Officer',
    follow_up_activities: [
      {
        date: '2026-12-09',
        note: 'Initial specification reviewed via WhatsApp; quotation QT-RHB-2026-052 prepared and dispatched.',
        actor: 'Factory CS Desk',
      },
    ],
    converted_quotation_id: 'demo-qt-1',
    converted_order_id: null,
    notes: 'Customer requested staggered morning delivery slot once PO is signed.',
    created_at: '2026-12-09T10:20:00.000Z',
  },
];

export const DEMO_QUOTATIONS: DemoQuotation[] = [
  {
    id: 'demo-qt-1',
    quote_number: 'QT-RHB-2026-052',
    customer_id: 'demo-cust-1',
    customer_name: 'Crescendo Real Estate & Developers Ltd',
    enquiry_id: 'demo-enq-1',
    items: [
      {
        product_id: 'demo-prod-silk-white',
        sku: 'RHB-SLK-WHT-20L',
        product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
        quantity: 45,
        unit_price: 46500,
        line_total: 2092500,
      },
      {
        product_id: 'demo-prod-texcote-sand',
        sku: 'RHB-TEX-SND-20L',
        product_name: 'Rehab WeatherShield Textured Exterior — Sandstone (20L)',
        quantity: 30,
        unit_price: 49500,
        line_total: 1485000,
      },
    ],
    subtotal: 3577500,
    discount_pct: 0,
    discount_amount: 0,
    discount_reason: null,
    tax_rate_pct: 0,
    tax_amount: 0,
    delivery_charge: 0,
    total_amount: 3577500,
    valid_until: '2026-12-18',
    terms_conditions: 'Payment before dispatch; batch COA provided upon factory release.',
    prepared_by_name: 'Factory Inventory & CS Officer',
    status: 'sent',
    summary: '45x Silk White (20L) + 30x WeatherShield Sandstone (20L)',
    notes: 'Prepared against ENQ-RHB-2026-088.',
    converted_order_id: null,
    created_at: '2026-12-09T12:00:00.000Z',
  },
];

export const DEMO_SALES_ORDERS: DemoSalesOrder[] = [
  {
    id: 'demo-so-031',
    order_number: 'SO-RHB-2026-031',
    customer_id: 'demo-cust-2',
    customer_name: 'Horizon Paint Distributors Ikeja',
    order_date: '2026-12-09',
    delivery_due_date: '2026-12-12',
    status: 'confirmed',
    stock_availability_state: 'backorder_production_requested',
    production_requested: true,
    total_amount: 1800000,
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    quantity: 50,
    notes: 'Production job JOB-2026-015 triggered due to 42-bucket current stock balance',
  },
  {
    id: 'demo-so-030',
    order_number: 'SO-RHB-2026-030',
    customer_id: 'demo-cust-1',
    customer_name: 'Crescendo Real Estate & Developers Ltd',
    order_date: '2026-12-08',
    delivery_due_date: '2026-12-10',
    status: 'dispatched',
    stock_availability_state: 'available',
    production_requested: false,
    total_amount: 1395000,
    product_id: 'demo-prod-silk-white',
    product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    quantity: 30,
    notes: 'Waybill WB-RHB-2026-019 dispatched',
  },
];

export const DEMO_DISPATCH_WAYBILLS: DemoDispatchWaybill[] = [
  {
    id: 'demo-wb-019',
    waybill_number: 'WB-RHB-2026-019',
    order_id: 'demo-so-030',
    order_number: 'SO-RHB-2026-030',
    customer_name: 'Crescendo Real Estate & Developers Ltd',
    driver_name: 'Suleiman Abdullahi',
    vehicle_number: 'LAG-482-XR',
    dispatch_date: '2026-12-10T08:10:00.000Z',
    delivery_status: 'dispatched',
    customer_feedback: null,
    return_damage_notes: null,
  },
];

export const DEMO_CUSTOMER_TICKETS: DemoCustomerTicket[] = [
  {
    id: 'demo-tkt-007',
    ticket_number: 'TKT-RHB-2026-007',
    customer_id: 'demo-cust-1',
    customer_name: 'Crescendo Real Estate & Developers Ltd',
    order_id: 'demo-so-030',
    order_number: 'SO-RHB-2026-030',
    category: 'packaging',
    priority: 'normal',
    subject: 'Request batch COA & colour shade card prior to site offloading',
    description: 'Site engineer requested QC certificate for Silk White batch ahead of delivery arrival.',
    status: 'in_progress',
    resolution_notes: null,
    created_at: '2026-12-10T08:25:00.000Z',
  },
];

export const DEMO_PURCHASE_REQUISITIONS: DemoPurchaseRequisition[] = [
  {
    id: 'demo-pr-012',
    pr_number: 'PR-RHB-2026-012',
    raw_material_id: 'demo-rm-acrylic',
    raw_material_name: 'Styrene Acrylic Emulsion Binder (55% Solid)',
    supplier_id: 'demo-sup-1',
    supplier_name: 'Kemika Polymers & Pigments Nigeria Ltd',
    requested_qty: 1000,
    estimated_unit_cost: 2850,
    reason: 'Below 700L reorder threshold + upcoming Silk & Matte orders',
    urgency: 'urgent',
    status: 'pending_approval',
    po_number: null,
    expected_delivery_date: '2026-12-14',
    requested_by: 'demo-inv-1',
    requested_by_name: 'Factory Inventory & CS Officer',
    created_at: '2026-12-10T07:55:00.000Z',
  },
];

export const DEMO_INTERCOMPANY_REQUISITIONS: DemoIntercompanyRequisition[] = [
  {
    id: 'demo-icr-010',
    req_number: 'REQ-DJ-2026-010',
    project_id: null,
    project_name: 'Davejoe Interiors — Ikoyi Penthouse Finishing',
    product_id: 'demo-prod-silk-white',
    product_name: 'Rehab Luxury Silk Emulsion — Brilliant White (20L)',
    requested_qty: 25,
    approved_qty: 25,
    fulfilled_qty: 0,
    status: 'approved',
    transfer_code: null,
    notes: 'Requested by Davejoe Procurement for Monday ceiling & corridor second coat',
    created_at: '2026-12-10T08:00:00.000Z',
  },
  {
    id: 'demo-icr-009',
    req_number: 'REQ-DJ-2026-009',
    project_id: null,
    project_name: 'Davejoe Interiors — Lekki Phase 1 Villa',
    product_id: 'demo-prod-matte-ivory',
    product_name: 'Rehab Architectural Matte Emulsion — Warm Ivory (20L)',
    requested_qty: 20,
    approved_qty: 20,
    fulfilled_qty: 20,
    status: 'dispatched_to_davejoe',
    transfer_code: 'TRF-RHB-20261209-4418',
    notes: 'Transferred via atomic dual-ledger RPC',
    created_at: '2026-12-09T10:00:00.000Z',
  },
];
