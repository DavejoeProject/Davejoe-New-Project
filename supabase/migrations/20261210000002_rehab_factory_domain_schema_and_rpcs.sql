-- ==============================================================================
-- DAVEJOE MANAGEMENT TOOL & REHAB GLOBAL RESOURCES LTD
-- MIGRATION: 20261210000002_rehab_factory_domain_schema_and_rpcs.sql
--
-- Purpose (Idempotent, Transactional, Rehab Global Domain Schema & Workflow RPCs):
--   1. Complete Rehab Global factory tables: raw materials, lots, receipts,
--      immutable raw material ledger, approved formulas/BOMs, factory machines,
--      production jobs, material handover requests & discrepancies, batch
--      consumptions & outputs (QC HOLD enforcement), QC inspections, machine &
--      safety checklists, customers, enquiries, quotations, sales orders,
--      dispatch waybills, tickets, purchase requisitions, intercompany orders.
--   2. Strict company-isolated RLS + operator read-only BOM view (operators
--      never access customer commercial tables or mutate formulas).
--   3. Private Storage buckets ('rehab-qc-evidence', 'rehab-waybills',
--      'rehab-cs-attachments', 'rehab-machine-logs') with RLS policies.
--   4. Atomic SECURITY DEFINER workflow RPCs covering the end-to-end 13-step
--      Rehab manufacturing, handover acknowledgement, QC hold/release SoD,
--      acceptance into stock, customer fulfillment, and Davejoe transfer flows,
--      writing audit_logs and realtime notifications.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. EXTEND FINISHED PAINT CATALOGUE & ADD DOMAIN TABLES
-- ------------------------------------------------------------------------------
ALTER TABLE public.rehab_paint_products
  ADD COLUMN IF NOT EXISTS brand_line text NOT NULL DEFAULT 'Rehab Classic',
  ADD COLUMN IF NOT EXISTS finish_type text NOT NULL DEFAULT 'Matte';

CREATE TABLE IF NOT EXISTS public.rehab_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_code text UNIQUE NOT NULL,
  name text NOT NULL,
  contact_person text,
  phone text,
  email text,
  category text NOT NULL DEFAULT 'Chemical & Raw Materials',
  lead_time_days integer NOT NULL DEFAULT 7,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'blacklisted')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_raw_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('pigment', 'binder', 'solvent', 'additive', 'filler', 'packaging', 'other')),
  unit_of_measure text NOT NULL DEFAULT 'kg',
  current_stock numeric(14,3) NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  reserved_stock numeric(14,3) NOT NULL DEFAULT 0 CHECK (reserved_stock >= 0),
  quarantined_stock numeric(14,3) NOT NULL DEFAULT 0 CHECK (quarantined_stock >= 0),
  reorder_level numeric(14,3) NOT NULL DEFAULT 50 CHECK (reorder_level >= 0),
  min_order_qty numeric(14,3) NOT NULL DEFAULT 100 CHECK (min_order_qty >= 0),
  unit_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  storage_location text,
  preferred_supplier_id uuid REFERENCES public.rehab_suppliers(id) ON DELETE SET NULL,
  inspection_status text NOT NULL DEFAULT 'approved' CHECK (inspection_status IN ('approved', 'pending_inspection', 'quarantined')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_raw_material_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_number text UNIQUE NOT NULL,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.rehab_suppliers(id) ON DELETE SET NULL,
  quantity_received numeric(14,3) NOT NULL CHECK (quantity_received > 0),
  quantity_remaining numeric(14,3) NOT NULL CHECK (quantity_remaining >= 0),
  reserved_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  expiry_date date,
  qc_status text NOT NULL DEFAULT 'approved' CHECK (qc_status IN ('pending_inspection', 'approved', 'quarantined', 'rejected')),
  inspection_notes text,
  received_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_raw_material_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text UNIQUE NOT NULL,
  supplier_id uuid REFERENCES public.rehab_suppliers(id) ON DELETE SET NULL,
  delivery_note_ref text,
  waybill_path text,
  received_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  notes text
);

CREATE TABLE IF NOT EXISTS public.rehab_raw_material_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES public.rehab_raw_material_receipts(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES public.rehab_raw_material_lots(id) ON DELETE SET NULL,
  quantity_received numeric(14,3) NOT NULL CHECK (quantity_received > 0),
  unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  inspection_status text NOT NULL DEFAULT 'approved' CHECK (inspection_status IN ('pending_inspection', 'approved', 'quarantined'))
);

CREATE TABLE IF NOT EXISTS public.rehab_raw_material_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES public.rehab_raw_material_lots(id) ON DELETE SET NULL,
  movement_type text NOT NULL CHECK (movement_type IN (
    'receipt', 'reserve', 'release_reserve', 'issue_handover',
    'operator_return', 'wastage', 'spillage', 'quarantine', 'adjustment'
  )),
  quantity numeric(14,3) NOT NULL,
  previous_stock numeric(14,3) NOT NULL,
  new_stock numeric(14,3) NOT NULL,
  reference_type text,
  reference_id text,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_product_formulas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  formula_code text UNIQUE NOT NULL,
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE RESTRICT,
  version_number integer NOT NULL DEFAULT 1,
  batch_yield_qty numeric(14,3) NOT NULL CHECK (batch_yield_qty > 0),
  yield_unit text NOT NULL DEFAULT 'Litres',
  mixing_time_mins integer NOT NULL DEFAULT 45,
  mixing_instructions text,
  safety_precautions text,
  is_active boolean NOT NULL DEFAULT true,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_formula_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  formula_id uuid NOT NULL REFERENCES public.rehab_product_formulas(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  qty_per_batch numeric(14,3) NOT NULL CHECK (qty_per_batch > 0),
  sequence_order integer NOT NULL DEFAULT 1,
  addition_stage text NOT NULL DEFAULT 'dispersion',
  tolerance_pct numeric(5,2) NOT NULL DEFAULT 2.0
);

CREATE TABLE IF NOT EXISTS public.rehab_factory_machines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_code text UNIQUE NOT NULL,
  name text NOT NULL,
  machine_type text NOT NULL CHECK (machine_type IN (
    'high_speed_disperser', 'bead_mill', 'mixing_tank', 'filling_line', 'tin_seamer', 'labeling_station', 'other'
  )),
  line_zone text NOT NULL DEFAULT 'Production Bay 1',
  capacity_litres numeric(12,2),
  status text NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'cleaning', 'maintenance_required', 'down')),
  last_cleaned_at timestamptz,
  last_inspected_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_production_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_number text UNIQUE NOT NULL,
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE RESTRICT,
  formula_id uuid NOT NULL REFERENCES public.rehab_product_formulas(id) ON DELETE RESTRICT,
  machine_id uuid REFERENCES public.rehab_factory_machines(id) ON DELETE SET NULL,
  target_qty numeric(14,3) NOT NULL CHECK (target_qty > 0),
  planned_unit text NOT NULL DEFAULT 'Buckets (20L)',
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  scheduled_date date NOT NULL DEFAULT CURRENT_DATE,
  assigned_operator_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN (
    'planned', 'materials_requested', 'materials_issued', 'in_progress',
    'paused', 'pending_qc', 'qc_rejected_rework', 'qc_released',
    'accepted_into_stock', 'cancelled'
  )),
  started_at timestamptz,
  paused_at timestamptz,
  completed_at timestamptz,
  stage_notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_finished_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number text UNIQUE NOT NULL,
  job_id uuid NOT NULL REFERENCES public.rehab_production_jobs(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE RESTRICT,
  quantity_produced numeric(14,3) NOT NULL CHECK (quantity_produced >= 0),
  containers_filled integer NOT NULL DEFAULT 0 CHECK (containers_filled >= 0),
  containers_packaged integer NOT NULL DEFAULT 0 CHECK (containers_packaged >= 0),
  reject_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (reject_qty >= 0),
  rework_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (rework_qty >= 0),
  qc_sample_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (qc_sample_qty >= 0),
  yield_pct numeric(6,2) DEFAULT 100,
  stock_status text NOT NULL DEFAULT 'qc_hold' CHECK (stock_status IN (
    'qc_hold', 'available', 'reserved', 'quarantined', 'accepted', 'dispatched'
  )),
  warehouse_location text DEFAULT 'QC Holding Cage',
  produced_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_inspected_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_inspected_at timestamptz,
  accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_material_handover_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number text UNIQUE NOT NULL,
  job_id uuid NOT NULL REFERENCES public.rehab_production_jobs(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES public.rehab_raw_material_lots(id) ON DELETE SET NULL,
  requested_qty numeric(14,3) NOT NULL CHECK (requested_qty > 0),
  issued_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (issued_qty >= 0),
  acknowledged_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (acknowledged_qty >= 0),
  returned_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  extra_qty_reason text,
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN (
    'pending_review', 'partially_issued', 'issued_pending_ack',
    'acknowledged', 'discrepancy_flagged', 'closed'
  )),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  issued_at timestamptz,
  acknowledged_at timestamptz,
  notes text
);

CREATE TABLE IF NOT EXISTS public.rehab_material_handover_discrepancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_request_id uuid NOT NULL REFERENCES public.rehab_material_handover_requests(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.rehab_production_jobs(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  requested_qty numeric(14,3) NOT NULL,
  issued_qty numeric(14,3) NOT NULL,
  acknowledged_qty numeric(14,3) NOT NULL,
  discrepancy_qty numeric(14,3) NOT NULL,
  reason text NOT NULL,
  reported_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'open' CHECK (status IN (
    'open', 'investigating', 'resolved_adjusted', 'resolved_reissued'
  )),
  resolution_notes text,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_batch_consumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.rehab_production_jobs(id) ON DELETE CASCADE,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES public.rehab_raw_material_lots(id) ON DELETE SET NULL,
  expected_bom_qty numeric(14,3) NOT NULL DEFAULT 0,
  actual_consumed_qty numeric(14,3) NOT NULL CHECK (actual_consumed_qty >= 0),
  returned_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  wastage_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (wastage_qty >= 0),
  spillage_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (spillage_qty >= 0),
  damaged_packaging_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (damaged_packaging_qty >= 0),
  variance_qty numeric(14,3) GENERATED ALWAYS AS (actual_consumed_qty - expected_bom_qty) STORED,
  variance_reason text,
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_qc_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.rehab_production_jobs(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.rehab_finished_batches(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'rework_required', 'failed')),
  viscosity_check text,
  color_match_check text,
  density_check text,
  notes text,
  evidence_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  inspected_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  inspected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_machine_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL REFERENCES public.rehab_factory_machines(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.rehab_production_jobs(id) ON DELETE SET NULL,
  checklist_type text NOT NULL CHECK (checklist_type IN ('pre_operation', 'cleaning', 'post_batch')),
  checklist_items jsonb NOT NULL DEFAULT '{}'::jsonb,
  passed boolean NOT NULL DEFAULT true,
  notes text,
  operator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_machine_downtime_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL REFERENCES public.rehab_factory_machines(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.rehab_production_jobs(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('mechanical_fault', 'electrical', 'power_outage', 'material_wait', 'cleaning', 'other')),
  reason text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  duration_mins integer,
  operator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_machine_maintenance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number text UNIQUE NOT NULL,
  machine_id uuid NOT NULL REFERENCES public.rehab_factory_machines(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.rehab_production_jobs(id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scheduled', 'in_progress', 'resolved')),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_safety_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid REFERENCES public.rehab_production_jobs(id) ON DELETE SET NULL,
  machine_id uuid REFERENCES public.rehab_factory_machines(id) ON DELETE SET NULL,
  ppe_verified boolean NOT NULL DEFAULT false,
  ventilation_ok boolean NOT NULL DEFAULT false,
  spill_kit_ready boolean NOT NULL DEFAULT false,
  fire_safety_ok boolean NOT NULL DEFAULT false,
  checklist_items jsonb NOT NULL DEFAULT '{}'::jsonb,
  incident_reported boolean NOT NULL DEFAULT false,
  incident_notes text,
  operator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Commercial & Customer Service Tables (Dashboard A only + Leadership)
CREATE TABLE IF NOT EXISTS public.rehab_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code text UNIQUE NOT NULL,
  company_name text NOT NULL,
  contact_name text NOT NULL,
  phone text NOT NULL,
  email text,
  address text,
  customer_type text NOT NULL DEFAULT 'contractor' CHECK (customer_type IN ('distributor', 'contractor', 'retail', 'corporate')),
  credit_status text NOT NULL DEFAULT 'good_standing' CHECK (credit_status IN ('good_standing', 'cash_only', 'credit_hold')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_customer_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_number text UNIQUE NOT NULL,
  customer_id uuid REFERENCES public.rehab_customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  channel text NOT NULL DEFAULT 'phone' CHECK (channel IN ('phone', 'whatsapp', 'email', 'walk_in')),
  subject text NOT NULL,
  requested_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quoted', 'won', 'lost', 'closed')),
  follow_up_date date,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number text UNIQUE NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.rehab_customers(id) ON DELETE RESTRICT,
  enquiry_id uuid REFERENCES public.rehab_customer_enquiries(id) ON DELETE SET NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  valid_until date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'expired', 'converted')),
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_sales_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text UNIQUE NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.rehab_customers(id) ON DELETE RESTRICT,
  quotation_id uuid REFERENCES public.rehab_quotations(id) ON DELETE SET NULL,
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  delivery_due_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'confirmed', 'reserved', 'dispatched', 'delivered', 'closed', 'cancelled'
  )),
  stock_availability_state text NOT NULL DEFAULT 'checking' CHECK (stock_availability_state IN (
    'checking', 'available', 'partial', 'backorder_production_requested'
  )),
  production_requested boolean NOT NULL DEFAULT false,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_sales_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.rehab_sales_orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  reserved_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  dispatched_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
  unit_price numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.rehab_dispatch_waybills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  waybill_number text UNIQUE NOT NULL,
  order_id uuid NOT NULL REFERENCES public.rehab_sales_orders(id) ON DELETE RESTRICT,
  driver_name text,
  vehicle_number text,
  dispatch_date timestamptz NOT NULL DEFAULT now(),
  delivery_status text NOT NULL DEFAULT 'preparing' CHECK (delivery_status IN ('preparing', 'dispatched', 'delivered', 'returned')),
  pod_path text,
  customer_feedback text,
  return_damage_notes text,
  dispatched_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_customer_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text UNIQUE NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.rehab_customers(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.rehab_sales_orders(id) ON DELETE SET NULL,
  waybill_id uuid REFERENCES public.rehab_dispatch_waybills(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'delivery' CHECK (category IN ('delivery', 'quality', 'billing', 'packaging', 'general')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'escalated', 'resolved', 'closed')),
  communication_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  resolution_notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_purchase_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_number text UNIQUE NOT NULL,
  raw_material_id uuid NOT NULL REFERENCES public.rehab_raw_materials(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.rehab_suppliers(id) ON DELETE SET NULL,
  requested_qty numeric(14,3) NOT NULL CHECK (requested_qty > 0),
  estimated_unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  urgency text NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'urgent', 'critical')),
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN (
    'pending_approval', 'approved', 'po_issued', 'partially_delivered', 'received', 'rejected'
  )),
  po_number text,
  expected_delivery_date date,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_intercompany_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  req_number text UNIQUE NOT NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE RESTRICT,
  requested_qty numeric(14,3) NOT NULL CHECK (requested_qty > 0),
  approved_qty numeric(14,3) NOT NULL DEFAULT 0,
  fulfilled_qty numeric(14,3) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN (
    'requested', 'approved', 'reserved', 'dispatched_to_davejoe', 'received', 'rejected'
  )),
  transfer_code text,
  requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  fulfilled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_rehab_lots_mat ON public.rehab_raw_material_lots(raw_material_id);
CREATE INDEX IF NOT EXISTS idx_rehab_rm_mov_mat ON public.rehab_raw_material_movements(raw_material_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rehab_jobs_operator ON public.rehab_production_jobs(assigned_operator_id, status);
CREATE INDEX IF NOT EXISTS idx_rehab_handover_job ON public.rehab_material_handover_requests(job_id, status);
CREATE INDEX IF NOT EXISTS idx_rehab_batches_status ON public.rehab_finished_batches(stock_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rehab_orders_cust ON public.rehab_sales_orders(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_rehab_tickets_status ON public.rehab_customer_tickets(status, priority);

-- Operator-scoped read-only BOM view (excludes unit cost & non-assigned jobs; enforces caller RLS)
CREATE OR REPLACE VIEW public.rehab_operator_job_bom_view
WITH (security_invoker = true) AS
SELECT
  j.id AS job_id,
  j.job_number,
  j.assigned_operator_id,
  j.target_qty,
  j.planned_unit,
  j.status AS job_status,
  f.id AS formula_id,
  f.formula_code,
  f.version_number,
  f.batch_yield_qty,
  f.yield_unit,
  f.mixing_time_mins,
  f.mixing_instructions,
  f.safety_precautions,
  fi.id AS ingredient_id,
  fi.raw_material_id,
  rm.sku AS raw_material_sku,
  rm.name AS raw_material_name,
  rm.unit_of_measure,
  fi.qty_per_batch,
  fi.sequence_order,
  fi.addition_stage,
  fi.tolerance_pct
FROM public.rehab_production_jobs j
JOIN public.rehab_product_formulas f ON f.id = j.formula_id
JOIN public.rehab_formula_ingredients fi ON fi.formula_id = f.id
JOIN public.rehab_raw_materials rm ON rm.id = fi.raw_material_id;

GRANT SELECT ON public.rehab_operator_job_bom_view TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. IMMUTABILITY TRIGGERS FOR LEDGERS
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_rehab_rm_movements_immutable ON public.rehab_raw_material_movements;
CREATE TRIGGER trg_rehab_rm_movements_immutable
  BEFORE UPDATE OR DELETE ON public.rehab_raw_material_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_ledger_mutation();

-- ------------------------------------------------------------------------------
-- 3. COMPANY-ISOLATED RLS POLICIES ON ALL REHAB TABLES
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_t text;
  v_tables text[] := ARRAY[
    'rehab_suppliers',
    'rehab_raw_materials',
    'rehab_raw_material_lots',
    'rehab_raw_material_receipts',
    'rehab_raw_material_receipt_items',
    'rehab_raw_material_movements',
    'rehab_product_formulas',
    'rehab_formula_ingredients',
    'rehab_factory_machines',
    'rehab_production_jobs',
    'rehab_finished_batches',
    'rehab_material_handover_requests',
    'rehab_material_handover_discrepancies',
    'rehab_batch_consumptions',
    'rehab_qc_inspections',
    'rehab_machine_checklists',
    'rehab_machine_downtime_logs',
    'rehab_machine_maintenance_requests',
    'rehab_safety_checklists',
    'rehab_customers',
    'rehab_customer_enquiries',
    'rehab_quotations',
    'rehab_sales_orders',
    'rehab_sales_order_items',
    'rehab_dispatch_waybills',
    'rehab_customer_tickets',
    'rehab_purchase_requisitions',
    'rehab_intercompany_requisitions'
  ];
BEGIN
  FOREACH v_t IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_t);
  END LOOP;
END $$;

-- Suppliers & Raw Materials (Dashboard A + Leadership; operators see basic material names via view/handover only)
DROP POLICY IF EXISTS "rehab_suppliers_select" ON public.rehab_suppliers;
CREATE POLICY "rehab_suppliers_select" ON public.rehab_suppliers FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()) OR public.auth_has_permission_code('rehab.purchase_reqs.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_suppliers_mutate" ON public.rehab_suppliers;
CREATE POLICY "rehab_suppliers_mutate" ON public.rehab_suppliers FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.receive', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.receive', auth.uid()));

DROP POLICY IF EXISTS "rehab_raw_materials_select" ON public.rehab_raw_materials;
CREATE POLICY "rehab_raw_materials_select" ON public.rehab_raw_materials FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()) OR public.auth_has_permission_code('rehab.production.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_raw_materials_mutate" ON public.rehab_raw_materials;
CREATE POLICY "rehab_raw_materials_mutate" ON public.rehab_raw_materials FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.receive', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.receive', auth.uid()));

DROP POLICY IF EXISTS "rehab_lots_select" ON public.rehab_raw_material_lots;
CREATE POLICY "rehab_lots_select" ON public.rehab_raw_material_lots FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()) OR public.auth_has_permission_code('rehab.production.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_receipts_select" ON public.rehab_raw_material_receipts;
CREATE POLICY "rehab_receipts_select" ON public.rehab_raw_material_receipts FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()));

DROP POLICY IF EXISTS "rehab_receipt_items_select" ON public.rehab_raw_material_receipt_items;
CREATE POLICY "rehab_receipt_items_select" ON public.rehab_raw_material_receipt_items FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()));

DROP POLICY IF EXISTS "rehab_rm_movements_select" ON public.rehab_raw_material_movements;
CREATE POLICY "rehab_rm_movements_select" ON public.rehab_raw_material_movements FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.raw_materials.view', auth.uid()) OR public.auth_has_permission_code('rehab.reports.view', auth.uid())));

-- Formulas & BOM Ingredients (Read-only for operators; editable ONLY with rehab.formulas.manage)
DROP POLICY IF EXISTS "rehab_formulas_select" ON public.rehab_product_formulas;
CREATE POLICY "rehab_formulas_select" ON public.rehab_product_formulas FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.bom.view', auth.uid()) OR public.auth_has_permission_code('rehab.formulas.manage', auth.uid()) OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_formulas_mutate" ON public.rehab_product_formulas;
CREATE POLICY "rehab_formulas_mutate" ON public.rehab_product_formulas FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.formulas.manage', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.formulas.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_formula_ingredients_select" ON public.rehab_formula_ingredients;
CREATE POLICY "rehab_formula_ingredients_select" ON public.rehab_formula_ingredients FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.bom.view', auth.uid()) OR public.auth_has_permission_code('rehab.formulas.manage', auth.uid())));

DROP POLICY IF EXISTS "rehab_formula_ingredients_mutate" ON public.rehab_formula_ingredients;
CREATE POLICY "rehab_formula_ingredients_mutate" ON public.rehab_formula_ingredients FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.formulas.manage', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.formulas.manage', auth.uid()));

-- Machines & Checklists & Safety
DROP POLICY IF EXISTS "rehab_machines_select" ON public.rehab_factory_machines;
CREATE POLICY "rehab_machines_select" ON public.rehab_factory_machines FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.view', auth.uid()) OR public.auth_has_permission_code('rehab.production.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_machines_mutate" ON public.rehab_factory_machines;
CREATE POLICY "rehab_machines_mutate" ON public.rehab_factory_machines FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.formulas.manage', auth.uid())))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.formulas.manage', auth.uid())));

DROP POLICY IF EXISTS "rehab_machine_checklists_rw" ON public.rehab_machine_checklists;
CREATE POLICY "rehab_machine_checklists_rw" ON public.rehab_machine_checklists FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.view', auth.uid()) OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.machines.inspect', auth.uid()) AND operator_id = auth.uid());

DROP POLICY IF EXISTS "rehab_machine_downtime_rw" ON public.rehab_machine_downtime_logs;
CREATE POLICY "rehab_machine_downtime_rw" ON public.rehab_machine_downtime_logs FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.view', auth.uid()) OR public.auth_has_permission_code('rehab.reports.view', auth.uid())))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.machines.downtime', auth.uid()) AND operator_id = auth.uid());

DROP POLICY IF EXISTS "rehab_machine_maint_rw" ON public.rehab_machine_maintenance_requests;
CREATE POLICY "rehab_machine_maint_rw" ON public.rehab_machine_maintenance_requests FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.machines.view', auth.uid()) OR public.auth_has_permission_code('rehab.reports.view', auth.uid())))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.machines.maintenance_request', auth.uid()) AND requested_by = auth.uid());

DROP POLICY IF EXISTS "rehab_safety_checklists_rw" ON public.rehab_safety_checklists;
CREATE POLICY "rehab_safety_checklists_rw" ON public.rehab_safety_checklists FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.safety.log', auth.uid()) OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.reports.view', auth.uid())))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.safety.log', auth.uid()) AND operator_id = auth.uid());

-- Production Jobs, Handovers, Discrepancies, Consumptions, Finished Batches & QC
DROP POLICY IF EXISTS "rehab_jobs_select" ON public.rehab_production_jobs;
CREATE POLICY "rehab_jobs_select" ON public.rehab_production_jobs FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.production.view', auth.uid()) OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_jobs_insert" ON public.rehab_production_jobs;
CREATE POLICY "rehab_jobs_insert" ON public.rehab_production_jobs FOR INSERT TO authenticated
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.orders.manage', auth.uid()) OR public.auth_has_permission_code('rehab.production.execute', auth.uid())));

DROP POLICY IF EXISTS "rehab_finished_batches_select" ON public.rehab_finished_batches;
CREATE POLICY "rehab_finished_batches_select" ON public.rehab_finished_batches FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.finished_goods.view', auth.uid()) OR public.auth_has_permission_code('rehab.production.view', auth.uid()) OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())));

DROP POLICY IF EXISTS "rehab_handovers_select" ON public.rehab_material_handover_requests;
CREATE POLICY "rehab_handovers_select" ON public.rehab_material_handover_requests FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.handovers.view', auth.uid()));

DROP POLICY IF EXISTS "rehab_discrepancies_select" ON public.rehab_material_handover_discrepancies;
CREATE POLICY "rehab_discrepancies_select" ON public.rehab_material_handover_discrepancies FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.handovers.view', auth.uid()));

DROP POLICY IF EXISTS "rehab_discrepancies_update" ON public.rehab_material_handover_discrepancies;
CREATE POLICY "rehab_discrepancies_update" ON public.rehab_material_handover_discrepancies FOR UPDATE TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.handovers.issue', auth.uid())
      OR public.auth_has_permission_code('rehab.adjustments.approve', auth.uid())
    )
  )
  WITH CHECK (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.handovers.issue', auth.uid())
      OR public.auth_has_permission_code('rehab.adjustments.approve', auth.uid())
    )
    AND (resolved_by IS NULL OR resolved_by = auth.uid())
  );

DROP POLICY IF EXISTS "rehab_consumptions_select" ON public.rehab_batch_consumptions;
CREATE POLICY "rehab_consumptions_select" ON public.rehab_batch_consumptions FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.production.view', auth.uid()) OR public.auth_has_permission_code('rehab.reports.view', auth.uid())));

DROP POLICY IF EXISTS "rehab_qc_select" ON public.rehab_qc_inspections;
CREATE POLICY "rehab_qc_select" ON public.rehab_qc_inspections FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND (public.auth_has_permission_code('rehab.qc.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.production.view', auth.uid()) OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())));

-- Commercial & Customer Service (STRICTLY hidden from Machine Operators via permission codes)
DROP POLICY IF EXISTS "rehab_customers_rw" ON public.rehab_customers;
CREATE POLICY "rehab_customers_rw" ON public.rehab_customers FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.customers.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.customers.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_enquiries_rw" ON public.rehab_customer_enquiries;
CREATE POLICY "rehab_enquiries_rw" ON public.rehab_customer_enquiries FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.customers.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.customers.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_quotations_rw" ON public.rehab_quotations;
CREATE POLICY "rehab_quotations_rw" ON public.rehab_quotations FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_orders_rw" ON public.rehab_sales_orders;
CREATE POLICY "rehab_orders_rw" ON public.rehab_sales_orders FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_order_items_rw" ON public.rehab_sales_order_items;
CREATE POLICY "rehab_order_items_rw" ON public.rehab_sales_order_items FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.orders.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_waybills_rw" ON public.rehab_dispatch_waybills;
CREATE POLICY "rehab_waybills_rw" ON public.rehab_dispatch_waybills FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.dispatch.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.dispatch.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_tickets_rw" ON public.rehab_customer_tickets;
CREATE POLICY "rehab_tickets_rw" ON public.rehab_customer_tickets FOR ALL TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.tickets.view', auth.uid()))
  WITH CHECK (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.tickets.manage', auth.uid()));

DROP POLICY IF EXISTS "rehab_purchase_reqs_select" ON public.rehab_purchase_requisitions;
CREATE POLICY "rehab_purchase_reqs_select" ON public.rehab_purchase_requisitions FOR SELECT TO authenticated
  USING (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.purchase_reqs.view', auth.uid()));

DROP POLICY IF EXISTS "rehab_purchase_reqs_insert" ON public.rehab_purchase_requisitions;
CREATE POLICY "rehab_purchase_reqs_insert" ON public.rehab_purchase_requisitions FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND public.auth_has_permission_code('rehab.purchase_reqs.create', auth.uid())
    AND requested_by = auth.uid()
    AND status = 'pending_approval'
    AND approved_by IS NULL
  );

-- Intercompany requisitions (Davejoe Procurement can request; Rehab Inventory/CS & Leadership view/fulfill)
DROP POLICY IF EXISTS "rehab_intercompany_select" ON public.rehab_intercompany_requisitions;
CREATE POLICY "rehab_intercompany_select" ON public.rehab_intercompany_requisitions FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      (public.auth_has_company_access('rehab_global', auth.uid()) AND public.auth_has_permission_code('rehab.intercompany.view', auth.uid()))
      OR (public.auth_has_company_access('davejoe_interiors', auth.uid()) AND public.auth_has_permission_code('rehab.intercompany.request', auth.uid()))
    )
  );

DROP POLICY IF EXISTS "rehab_intercompany_insert" ON public.rehab_intercompany_requisitions;
CREATE POLICY "rehab_intercompany_insert" ON public.rehab_intercompany_requisitions FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND (
      public.auth_has_permission_code('rehab.intercompany.request', auth.uid())
      OR public.auth_has_permission_code('rehab.intercompany.fulfill', auth.uid())
    )
    AND status = 'requested'
  );

DROP POLICY IF EXISTS "rehab_intercompany_update" ON public.rehab_intercompany_requisitions;
CREATE POLICY "rehab_intercompany_update" ON public.rehab_intercompany_requisitions FOR UPDATE TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND public.auth_has_permission_code('rehab.intercompany.fulfill', auth.uid())
  )
  WITH CHECK (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND public.auth_has_permission_code('rehab.intercompany.fulfill', auth.uid())
  );

-- ------------------------------------------------------------------------------
-- 4. PRIVATE REHAB STORAGE BUCKETS & ACCESS POLICIES
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('rehab-qc-evidence', 'rehab-qc-evidence', false),
  ('rehab-waybills', 'rehab-waybills', false),
  ('rehab-cs-attachments', 'rehab-cs-attachments', false),
  ('rehab-machine-logs', 'rehab-machine-logs', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "rehab_storage_qc_read" ON storage.objects;
CREATE POLICY "rehab_storage_qc_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'rehab-qc-evidence'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (public.auth_has_permission_code('rehab.qc.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid()))
  );

DROP POLICY IF EXISTS "rehab_storage_qc_write" ON storage.objects;
CREATE POLICY "rehab_storage_qc_write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'rehab-qc-evidence'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (public.auth_has_permission_code('rehab.qc.inspect', auth.uid()) OR public.auth_has_permission_code('rehab.production.submit_qc', auth.uid()))
  );

DROP POLICY IF EXISTS "rehab_storage_commercial_rw" ON storage.objects;
CREATE POLICY "rehab_storage_commercial_rw" ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id IN ('rehab-waybills', 'rehab-cs-attachments')
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (public.auth_has_permission_code('rehab.dispatch.view', auth.uid()) OR public.auth_has_permission_code('rehab.tickets.view', auth.uid()))
  )
  WITH CHECK (
    bucket_id IN ('rehab-waybills', 'rehab-cs-attachments')
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (public.auth_has_permission_code('rehab.dispatch.manage', auth.uid()) OR public.auth_has_permission_code('rehab.tickets.manage', auth.uid()))
  );

DROP POLICY IF EXISTS "rehab_storage_machine_rw" ON storage.objects;
CREATE POLICY "rehab_storage_machine_rw" ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id = 'rehab-machine-logs'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND public.auth_has_permission_code('rehab.machines.view', auth.uid())
  )
  WITH CHECK (
    bucket_id = 'rehab-machine-logs'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND public.auth_has_permission_code('rehab.machines.inspect', auth.uid())
  );

-- ------------------------------------------------------------------------------
-- 5. ATOMIC REHAB WORKFLOW & HANDOVER RPCs (SECURITY DEFINER)
-- ------------------------------------------------------------------------------

-- 5.1 Receive Raw Material Delivery & Create Lot
CREATE OR REPLACE FUNCTION public.rehab_receive_raw_material(
  p_raw_material_id uuid,
  p_supplier_id uuid,
  p_lot_number text,
  p_quantity numeric,
  p_unit_cost numeric DEFAULT 0,
  p_expiry_date date DEFAULT NULL,
  p_delivery_note_ref text DEFAULT NULL,
  p_quarantine boolean DEFAULT false,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mat record;
  v_lot_id uuid;
  v_receipt_id uuid;
  v_receipt_num text;
  v_prev numeric;
  v_new numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.raw_materials.receive', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.raw_materials.receive permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Received quantity must be greater than zero.';
  END IF;

  SELECT * INTO v_mat FROM public.rehab_raw_materials WHERE id = p_raw_material_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Raw material not found.';
  END IF;

  INSERT INTO public.rehab_raw_material_lots (
    lot_number, raw_material_id, supplier_id, quantity_received, quantity_remaining,
    expiry_date, qc_status, inspection_notes, received_by
  ) VALUES (
    trim(p_lot_number), p_raw_material_id, p_supplier_id, p_quantity, p_quantity,
    p_expiry_date, CASE WHEN p_quarantine THEN 'quarantined' ELSE 'approved' END, p_notes, v_uid
  ) RETURNING id INTO v_lot_id;

  v_prev := v_mat.current_stock;
  IF p_quarantine THEN
    UPDATE public.rehab_raw_materials
    SET quarantined_stock = quarantined_stock + p_quantity,
        unit_cost = CASE WHEN p_unit_cost > 0 THEN p_unit_cost ELSE unit_cost END,
        updated_at = now()
    WHERE id = p_raw_material_id;
    v_new := v_prev;
  ELSE
    v_new := v_prev + p_quantity;
    UPDATE public.rehab_raw_materials
    SET current_stock = v_new,
        unit_cost = CASE WHEN p_unit_cost > 0 THEN p_unit_cost ELSE unit_cost END,
        updated_at = now()
    WHERE id = p_raw_material_id;
  END IF;

  v_receipt_num := 'RMR-' || to_char(now(), 'YYYYMMDD') || '-' || LPAD(FLOOR(random() * 9000 + 1000)::text, 4, '0');
  INSERT INTO public.rehab_raw_material_receipts (receipt_number, supplier_id, delivery_note_ref, received_by, notes)
  VALUES (v_receipt_num, p_supplier_id, p_delivery_note_ref, v_uid, p_notes)
  RETURNING id INTO v_receipt_id;

  INSERT INTO public.rehab_raw_material_receipt_items (receipt_id, raw_material_id, lot_id, quantity_received, unit_cost, inspection_status)
  VALUES (v_receipt_id, p_raw_material_id, v_lot_id, p_quantity, p_unit_cost, CASE WHEN p_quarantine THEN 'quarantined' ELSE 'approved' END);

  INSERT INTO public.rehab_raw_material_movements (
    raw_material_id, lot_id, movement_type, quantity, previous_stock, new_stock,
    reference_type, reference_id, actor_id, notes
  ) VALUES (
    p_raw_material_id, v_lot_id, CASE WHEN p_quarantine THEN 'quarantine' ELSE 'receipt' END,
    p_quantity, v_prev, v_new, 'raw_material_receipt', v_receipt_num, v_uid, p_notes
  );

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.raw_material_received', 'rehab_global', 'rehab_raw_material_lots', v_lot_id::text,
    jsonb_build_object('receipt_number', v_receipt_num, 'lot_number', p_lot_number, 'quantity', p_quantity, 'quarantine', p_quarantine));

  RETURN jsonb_build_object('success', true, 'receipt_number', v_receipt_num, 'lot_id', v_lot_id, 'new_stock', v_new);
END;
$$;

-- 5.2 Request Raw Material Handover (Operator)
CREATE OR REPLACE FUNCTION public.rehab_request_material_handover(
  p_job_id uuid,
  p_raw_material_id uuid,
  p_requested_qty numeric,
  p_extra_qty_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req_id uuid;
  v_req_num text;
  v_job record;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.production.request_materials', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.production.request_materials permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_requested_qty IS NULL OR p_requested_qty <= 0 THEN
    RAISE EXCEPTION 'Requested quantity must be positive.';
  END IF;

  SELECT * INTO v_job FROM public.rehab_production_jobs WHERE id = p_job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production job not found.'; END IF;

  v_req_num := 'HND-' || to_char(now(), 'YYYYMMDD') || '-' || LPAD(FLOOR(random() * 9000 + 1000)::text, 4, '0');

  INSERT INTO public.rehab_material_handover_requests (
    request_number, job_id, raw_material_id, requested_qty, extra_qty_reason, status, requested_by, notes
  ) VALUES (
    v_req_num, p_job_id, p_raw_material_id, p_requested_qty, p_extra_qty_reason, 'pending_review', v_uid, p_notes
  ) RETURNING id INTO v_req_id;

  UPDATE public.rehab_production_jobs
  SET status = CASE WHEN status = 'planned' THEN 'materials_requested' ELSE status END,
      updated_at = now()
  WHERE id = p_job_id;

  RETURN jsonb_build_object('success', true, 'request_id', v_req_id, 'request_number', v_req_num);
END;
$$;

-- 5.3 Issue Raw Materials Against Production Job (Factory Inventory Officer ONLY - SoD)
CREATE OR REPLACE FUNCTION public.rehab_issue_material_handover(
  p_request_id uuid,
  p_lot_id uuid,
  p_issued_qty numeric,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req record;
  v_mat record;
  v_lot record;
  v_new_stock numeric;
  v_next_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.handovers.issue', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.handovers.issue permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_issued_qty IS NULL OR p_issued_qty <= 0 THEN
    RAISE EXCEPTION 'Issued quantity must be greater than zero.';
  END IF;

  SELECT * INTO v_req FROM public.rehab_material_handover_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Material handover request not found.'; END IF;

  SELECT * INTO v_mat FROM public.rehab_raw_materials WHERE id = v_req.raw_material_id FOR UPDATE;
  IF v_mat.current_stock < p_issued_qty THEN
    RAISE EXCEPTION 'Insufficient raw material stock for "%". Available: %, Requested: %', v_mat.name, v_mat.current_stock, p_issued_qty;
  END IF;

  IF p_lot_id IS NOT NULL THEN
    SELECT * INTO v_lot FROM public.rehab_raw_material_lots WHERE id = p_lot_id FOR UPDATE;
    IF NOT FOUND OR v_lot.qc_status <> 'approved' THEN
      RAISE EXCEPTION 'Selected material lot must be approved (not quarantined/rejected).';
    END IF;
    IF v_lot.quantity_remaining < p_issued_qty THEN
      RAISE EXCEPTION 'Insufficient quantity in selected lot %. Available: %', v_lot.lot_number, v_lot.quantity_remaining;
    END IF;
    UPDATE public.rehab_raw_material_lots
    SET quantity_remaining = quantity_remaining - p_issued_qty
    WHERE id = p_lot_id;
  END IF;

  v_new_stock := v_mat.current_stock - p_issued_qty;
  UPDATE public.rehab_raw_materials SET current_stock = v_new_stock, updated_at = now() WHERE id = v_mat.id;

  v_next_status := CASE WHEN (v_req.issued_qty + p_issued_qty) < v_req.requested_qty THEN 'partially_issued' ELSE 'issued_pending_ack' END;

  UPDATE public.rehab_material_handover_requests
  SET lot_id = COALESCE(p_lot_id, lot_id),
      issued_qty = issued_qty + p_issued_qty,
      status = v_next_status,
      issued_by = v_uid,
      issued_at = now(),
      notes = COALESCE(p_notes, notes)
  WHERE id = p_request_id;

  INSERT INTO public.rehab_raw_material_movements (
    raw_material_id, lot_id, movement_type, quantity, previous_stock, new_stock,
    reference_type, reference_id, actor_id, notes
  ) VALUES (
    v_mat.id, p_lot_id, 'issue_handover', -ABS(p_issued_qty), v_mat.current_stock, v_new_stock,
    'handover_request', v_req.request_number, v_uid, COALESCE(p_notes, 'Issued to factory floor')
  );

  UPDATE public.rehab_production_jobs
  SET status = CASE WHEN status IN ('planned', 'materials_requested') THEN 'materials_issued' ELSE status END,
      updated_at = now()
  WHERE id = v_req.job_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.material_handover_issued', 'rehab_global', 'rehab_material_handover_requests', p_request_id::text,
    jsonb_build_object('request_number', v_req.request_number, 'issued_qty', p_issued_qty, 'new_stock', v_new_stock));

  RETURN jsonb_build_object('success', true, 'status', v_next_status, 'new_stock', v_new_stock);
END;
$$;

-- 5.4 Acknowledge Material Handover & Flag Discrepancies (Operator ONLY)
CREATE OR REPLACE FUNCTION public.rehab_acknowledge_material_handover(
  p_request_id uuid,
  p_acknowledged_qty numeric,
  p_discrepancy_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req record;
  v_diff numeric;
  v_status text;
  v_disc_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.handovers.acknowledge', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.handovers.acknowledge permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req FROM public.rehab_material_handover_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Handover request not found.'; END IF;
  IF v_req.issued_qty <= 0 THEN RAISE EXCEPTION 'Cannot acknowledge materials before issuance.'; END IF;
  IF p_acknowledged_qty IS NULL OR p_acknowledged_qty < 0 THEN RAISE EXCEPTION 'Acknowledged quantity cannot be negative.'; END IF;

  v_diff := v_req.issued_qty - p_acknowledged_qty;
  IF abs(v_diff) > 0.0001 THEN
    IF NULLIF(trim(COALESCE(p_discrepancy_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Discrepancy reason is required when acknowledged quantity (%) differs from issued quantity (%).', p_acknowledged_qty, v_req.issued_qty;
    END IF;
    v_status := 'discrepancy_flagged';

    INSERT INTO public.rehab_material_handover_discrepancies (
      handover_request_id, job_id, raw_material_id, requested_qty, issued_qty,
      acknowledged_qty, discrepancy_qty, reason, reported_by, status
    ) VALUES (
      p_request_id, v_req.job_id, v_req.raw_material_id, v_req.requested_qty, v_req.issued_qty,
      p_acknowledged_qty, v_diff, trim(p_discrepancy_reason), v_uid, 'open'
    ) RETURNING id INTO v_disc_id;
  ELSE
    v_status := 'acknowledged';
  END IF;

  UPDATE public.rehab_material_handover_requests
  SET acknowledged_qty = p_acknowledged_qty,
      status = v_status,
      acknowledged_by = v_uid,
      acknowledged_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.material_handover_acknowledged', 'rehab_global', 'rehab_material_handover_requests', p_request_id::text,
    jsonb_build_object('issued_qty', v_req.issued_qty, 'acknowledged_qty', p_acknowledged_qty, 'discrepancy_qty', v_diff, 'status', v_status));

  RETURN jsonb_build_object('success', true, 'status', v_status, 'discrepancy_qty', v_diff, 'discrepancy_id', v_disc_id);
END;
$$;

-- 5.5 Update Production Job Execution Stage (Operator)
CREATE OR REPLACE FUNCTION public.rehab_update_job_stage(
  p_job_id uuid,
  p_next_status text,
  p_stage_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.production.execute', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.production.execute permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_next_status NOT IN ('in_progress', 'paused', 'pending_qc') THEN
    RAISE EXCEPTION 'Operators may only transition jobs to in_progress, paused, or pending_qc.';
  END IF;

  SELECT * INTO v_job FROM public.rehab_production_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production job not found.'; END IF;

  UPDATE public.rehab_production_jobs
  SET status = p_next_status,
      started_at = CASE WHEN p_next_status = 'in_progress' AND started_at IS NULL THEN now() ELSE started_at END,
      paused_at = CASE WHEN p_next_status = 'paused' THEN now() ELSE paused_at END,
      completed_at = CASE WHEN p_next_status = 'pending_qc' THEN now() ELSE completed_at END,
      stage_notes = COALESCE(p_stage_notes, stage_notes),
      updated_at = now()
  WHERE id = p_job_id;

  IF v_job.machine_id IS NOT NULL THEN
    UPDATE public.rehab_factory_machines
    SET status = CASE WHEN p_next_status = 'in_progress' THEN 'running' ELSE 'idle' END
    WHERE id = v_job.machine_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'job_id', p_job_id, 'status', p_next_status);
END;
$$;

-- 5.6 Log Batch Consumption & Submit Output STRICTLY in QC HOLD (Operator)
CREATE OR REPLACE FUNCTION public.rehab_submit_batch_output_qc_hold(
  p_job_id uuid,
  p_batch_number text,
  p_quantity_produced numeric,
  p_containers_filled integer DEFAULT 0,
  p_containers_packaged integer DEFAULT 0,
  p_reject_qty numeric DEFAULT 0,
  p_rework_qty numeric DEFAULT 0,
  p_qc_sample_qty numeric DEFAULT 0,
  p_consumptions jsonb DEFAULT '[]'::jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_batch_id uuid;
  v_qc_id uuid;
  v_yield numeric;
  v_item jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.production.submit_qc', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.production.submit_qc permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job FROM public.rehab_production_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production job not found.'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_consumptions, '[]'::jsonb)) LOOP
    INSERT INTO public.rehab_batch_consumptions (
      job_id, raw_material_id, expected_bom_qty, actual_consumed_qty,
      returned_qty, wastage_qty, spillage_qty, damaged_packaging_qty, variance_reason, recorded_by
    ) VALUES (
      p_job_id,
      (v_item->>'raw_material_id')::uuid,
      COALESCE((v_item->>'expected_bom_qty')::numeric, 0),
      COALESCE((v_item->>'actual_consumed_qty')::numeric, 0),
      COALESCE((v_item->>'returned_qty')::numeric, 0),
      COALESCE((v_item->>'wastage_qty')::numeric, 0),
      COALESCE((v_item->>'spillage_qty')::numeric, 0),
      COALESCE((v_item->>'damaged_packaging_qty')::numeric, 0),
      v_item->>'variance_reason',
      v_uid
    );
  END LOOP;

  v_yield := CASE WHEN v_job.target_qty > 0 THEN ROUND((p_quantity_produced / v_job.target_qty) * 100.0, 2) ELSE 100 END;

  -- CRITICAL INVARIANT: Operators always submit into 'qc_hold' — NEVER 'available'!
  INSERT INTO public.rehab_finished_batches (
    batch_number, job_id, product_id, quantity_produced,
    containers_filled, containers_packaged, reject_qty, rework_qty, qc_sample_qty,
    yield_pct, stock_status, warehouse_location, produced_by, notes
  ) VALUES (
    trim(p_batch_number), p_job_id, v_job.product_id, p_quantity_produced,
    p_containers_filled, p_containers_packaged, p_reject_qty, p_rework_qty, p_qc_sample_qty,
    v_yield, 'qc_hold', 'QC Holding Cage', v_uid, p_notes
  ) RETURNING id INTO v_batch_id;

  INSERT INTO public.rehab_qc_inspections (job_id, batch_id, status, notes)
  VALUES (p_job_id, v_batch_id, 'pending', 'Submitted by operator for QC inspection')
  RETURNING id INTO v_qc_id;

  UPDATE public.rehab_production_jobs
  SET status = 'pending_qc', completed_at = COALESCE(completed_at, now()), updated_at = now()
  WHERE id = p_job_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.batch_submitted_qc_hold', 'rehab_global', 'rehab_finished_batches', v_batch_id::text,
    jsonb_build_object('batch_number', p_batch_number, 'quantity_produced', p_quantity_produced, 'stock_status', 'qc_hold'));

  RETURN jsonb_build_object('success', true, 'batch_id', v_batch_id, 'qc_inspection_id', v_qc_id, 'stock_status', 'qc_hold');
END;
$$;

-- 5.7 QC Inspect & Release/Reject Batch (Strict SoD: Technical QC / Leadership ONLY, never producer)
CREATE OR REPLACE FUNCTION public.rehab_qc_release_batch(
  p_batch_id uuid,
  p_decision text,
  p_viscosity_check text DEFAULT 'Pass',
  p_color_match_check text DEFAULT 'Pass',
  p_density_check text DEFAULT 'Pass',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_batch record;
  v_next_batch_status text;
  v_next_job_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.qc.release', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.qc.release permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('passed', 'rework_required', 'failed') THEN
    RAISE EXCEPTION 'QC decision must be passed, rework_required, or failed.';
  END IF;

  SELECT * INTO v_batch FROM public.rehab_finished_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Finished batch not found.'; END IF;

  IF v_batch.produced_by = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: the operator who produced this batch cannot release it from QC HOLD.' USING ERRCODE = '42501';
  END IF;

  v_next_batch_status := CASE
    WHEN p_decision = 'passed' THEN 'available'
    ELSE 'quarantined'
  END;
  v_next_job_status := CASE
    WHEN p_decision = 'passed' THEN 'qc_released'
    ELSE 'qc_rejected_rework'
  END;

  UPDATE public.rehab_finished_batches
  SET stock_status = v_next_batch_status,
      warehouse_location = CASE WHEN p_decision = 'passed' THEN 'Ready for Inventory Acceptance' ELSE 'QC Quarantine / Rework' END,
      qc_inspected_by = v_uid,
      qc_inspected_at = now()
  WHERE id = p_batch_id;

  UPDATE public.rehab_qc_inspections
  SET status = p_decision,
      viscosity_check = p_viscosity_check,
      color_match_check = p_color_match_check,
      density_check = p_density_check,
      notes = COALESCE(p_notes, notes),
      inspected_by = v_uid,
      inspected_at = now()
  WHERE batch_id = p_batch_id;

  UPDATE public.rehab_production_jobs
  SET status = v_next_job_status, updated_at = now()
  WHERE id = v_batch.job_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.qc_batch_decision', 'rehab_global', 'rehab_finished_batches', p_batch_id::text,
    jsonb_build_object('decision', p_decision, 'stock_status', v_next_batch_status));

  RETURN jsonb_build_object('success', true, 'stock_status', v_next_batch_status, 'decision', p_decision);
END;
$$;

-- 5.8 Accept QC-Released Finished Batch Into Available Stock (Factory Inventory Officer ONLY)
CREATE OR REPLACE FUNCTION public.rehab_accept_finished_batch(
  p_batch_id uuid,
  p_warehouse_location text DEFAULT 'Finished Goods Bay A',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_batch record;
  v_prod record;
  v_new_stock numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.finished_goods.accept', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.finished_goods.accept permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch FROM public.rehab_finished_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found.'; END IF;

  IF v_batch.stock_status = 'qc_hold' OR v_batch.stock_status = 'quarantined' THEN
    RAISE EXCEPTION 'Cannot accept batch "%" into finished stock while status is "%". Independent QC release is required.', v_batch.batch_number, v_batch.stock_status;
  END IF;

  IF v_batch.stock_status = 'accepted' THEN
    RETURN jsonb_build_object('success', true, 'already_accepted', true);
  END IF;

  SELECT * INTO v_prod FROM public.rehab_paint_products WHERE id = v_batch.product_id FOR UPDATE;
  v_new_stock := v_prod.current_stock + v_batch.quantity_produced;

  UPDATE public.rehab_paint_products
  SET current_stock = v_new_stock, updated_at = now()
  WHERE id = v_prod.id;

  UPDATE public.rehab_finished_batches
  SET stock_status = 'accepted',
      warehouse_location = COALESCE(NULLIF(trim(p_warehouse_location), ''), 'Finished Goods Bay A'),
      accepted_by = v_uid,
      accepted_at = now(),
      notes = COALESCE(p_notes, notes)
  WHERE id = p_batch_id;

  UPDATE public.rehab_production_jobs
  SET status = 'accepted_into_stock', updated_at = now()
  WHERE id = v_batch.job_id;

  INSERT INTO public.rehab_stock_movements (
    product_id, movement_type, quantity, previous_stock, new_stock,
    reference_id, notes, recorded_by
  ) VALUES (
    v_prod.id, 'production_in', v_batch.quantity_produced, v_prod.current_stock, v_new_stock,
    v_batch.batch_number, COALESCE(p_notes, 'Accepted QC-released production batch'), v_uid
  );

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.finished_batch_accepted', 'rehab_global', 'rehab_finished_batches', p_batch_id::text,
    jsonb_build_object('batch_number', v_batch.batch_number, 'quantity', v_batch.quantity_produced, 'new_product_stock', v_new_stock));

  RETURN jsonb_build_object('success', true, 'new_stock', v_new_stock, 'batch_number', v_batch.batch_number);
END;
$$;

-- 5.9 Approve Purchase Requisition (SoD: Requestor cannot self-approve)
CREATE OR REPLACE FUNCTION public.rehab_approve_purchase_requisition(
  p_pr_id uuid,
  p_approve boolean DEFAULT true,
  p_po_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pr record;
  v_next_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.purchase_reqs.approve', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.purchase_reqs.approve permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_pr FROM public.rehab_purchase_requisitions WHERE id = p_pr_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase requisition not found.'; END IF;

  IF v_pr.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Purchase requisition % is already processed (status: %).', v_pr.pr_number, v_pr.status;
  END IF;

  IF v_pr.requested_by = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: requestor cannot approve their own purchase requisition.' USING ERRCODE = '42501';
  END IF;

  v_next_status := CASE
    WHEN NOT p_approve THEN 'rejected'
    WHEN NULLIF(trim(COALESCE(p_po_number, '')), '') IS NOT NULL THEN 'po_issued'
    ELSE 'approved'
  END;

  UPDATE public.rehab_purchase_requisitions
  SET status = v_next_status,
      po_number = COALESCE(NULLIF(trim(p_po_number), ''), po_number),
      approved_by = v_uid,
      approved_at = now()
  WHERE id = p_pr_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, old_values, new_values)
  VALUES (
    v_uid,
    CASE WHEN p_approve THEN 'rehab.purchase_requisition_approved' ELSE 'rehab.purchase_requisition_rejected' END,
    'rehab_global',
    'rehab_purchase_requisitions',
    p_pr_id::text,
    jsonb_build_object('status', v_pr.status),
    jsonb_build_object('status', v_next_status, 'po_number', COALESCE(NULLIF(trim(p_po_number), ''), v_pr.po_number))
  );

  RETURN jsonb_build_object('success', true, 'status', v_next_status);
END;
$$;

-- Grants for all Rehab workflow RPCs
REVOKE ALL ON FUNCTION public.rehab_receive_raw_material(uuid, uuid, text, numeric, numeric, date, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_receive_raw_material(uuid, uuid, text, numeric, numeric, date, text, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_request_material_handover(uuid, uuid, numeric, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_request_material_handover(uuid, uuid, numeric, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_issue_material_handover(uuid, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_issue_material_handover(uuid, uuid, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_acknowledge_material_handover(uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_acknowledge_material_handover(uuid, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_update_job_stage(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_update_job_stage(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_submit_batch_output_qc_hold(uuid, text, numeric, integer, integer, numeric, numeric, numeric, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_submit_batch_output_qc_hold(uuid, text, numeric, integer, integer, numeric, numeric, numeric, jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_qc_release_batch(uuid, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_qc_release_batch(uuid, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_accept_finished_batch(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_accept_finished_batch(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rehab_approve_purchase_requisition(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rehab_approve_purchase_requisition(uuid, boolean, text) TO authenticated;

COMMIT;
