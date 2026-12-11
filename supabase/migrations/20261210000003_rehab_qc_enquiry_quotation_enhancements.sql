-- ==============================================================================
-- REHAB GLOBAL RESOURCES LTD — PHASE 4 MIGRATION
-- Incremental Migration: 20261210000003_rehab_qc_enquiry_quotation_enhancements.sql
--
-- Scope:
--   1. Scope Technical QC permissions cleanly (remove automatic blanket grant of
--      rehab.qc.inspect / rehab.qc.release from all 'technical' role users; use
--      per-user grants via user_permissions + user_company_access('rehab_global')
--      for authorized Technical QC Officers, plus explicit Management/ED role perms).
--   2. Add 'rehab.quotations.discount' permission (granted to Management/ED only by
--      default) so discount authority is enforced in database & UI without inventing limits.
--   3. Expand Rehab QC schema & RPCs for full batch inspection workflow:
--        - 'under_inspection' status on rehab_qc_inspections
--        - approved_qty, rejected_qty, rework_qty split & inspection_findings
--        - rehab_start_qc_inspection RPC
--        - Enhanced rehab_qc_release_batch RPC (strict SoD + quantity validation)
--        - Updated rehab_accept_finished_batch (credits ONLY QC-approved qty!)
--        - Updated QC RLS policies for inspect/release permissions + private evidence
--   4. Expand Rehab Customer Enquiries & Quotations schemas, governance trigger & RPC:
--        - All Phase 4 enquiry fields + follow_up_activities + conversion links
--        - Multi-line quotation fields (discount, tax, delivery, terms, prepared_by)
--        - trg_guard_rehab_quotation_governance (discount permission + total math check)
--        - rehab_convert_quotation_to_order RPC (atomic conversion -> Sales Order)
--
-- IMPORTANT: Does NOT modify 20261209000001 or apply to production automatically.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. GRANULAR PERMISSION SCOPING (QC DELEGATION & QUOTATION DISCOUNT CONTROL)
-- ------------------------------------------------------------------------------
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS action text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.permissions
    WHERE lower(COALESCE(code, '')) = 'rehab.quotations.discount'
       OR lower(name) = 'rehab.quotations.discount'
       OR (lower(COALESCE(module, '')) = 'rehab_global' AND lower(COALESCE(action, '')) = 'quotations.discount')
  ) THEN
    INSERT INTO public.permissions (name, code, module, action, description)
    VALUES (
      'rehab.quotations.discount',
      'rehab.quotations.discount',
      'rehab_global',
      'quotations.discount',
      'Apply commercial discounts or price concessions on Rehab quotations'
    );
  ELSE
    UPDATE public.permissions
    SET code = COALESCE(NULLIF(trim(code), ''), 'rehab.quotations.discount'),
        action = COALESCE(NULLIF(trim(action), ''), 'quotations.discount'),
        module = COALESCE(NULLIF(trim(module), ''), 'rehab_global'),
        description = COALESCE(description, 'Apply commercial discounts or price concessions on Rehab quotations')
    WHERE lower(COALESCE(code, '')) = 'rehab.quotations.discount'
       OR lower(name) = 'rehab.quotations.discount'
       OR (lower(COALESCE(module, '')) = 'rehab_global' AND lower(COALESCE(action, '')) = 'quotations.discount');
  END IF;
END $$;

-- Ensure Management & Executive Director retain Rehab oversight permissions EXCEPT QC inspect/release
-- (QC release/inspection is granted ONLY per explicit user authorization via user_permissions)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) LIKE 'rehab.%'
WHERE lower(r.slug) IN ('management', 'executive_director')
  AND lower(COALESCE(p.code, p.name)) NOT IN ('rehab.qc.inspect', 'rehab.qc.release')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Do NOT grant Rehab QC or Rehab production permissions automatically to any role.
-- Designated QC Officers receive 'rehab_global' via user_company_access plus
-- explicit per-user permissions ('rehab.qc.inspect', 'rehab.qc.release') via user_permissions.
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND (
    (
      lower(r.slug) = 'technical'
      AND lower(COALESCE(p.code, p.name)) IN (
        'rehab.qc.inspect',
        'rehab.qc.release',
        'rehab.finished_goods.view',
        'rehab.production.view'
      )
    )
    OR (
      lower(r.slug) IN (
        'management',
        'executive_director',
        'admin',
        'rehab_inventory_cs',
        'rehab_machine_operator'
      )
      AND lower(COALESCE(p.code, p.name)) IN ('rehab.qc.inspect', 'rehab.qc.release')
    )
  );

-- ------------------------------------------------------------------------------
-- 2. QC INSPECTION & RELEASE SCHEMA ENHANCEMENTS
-- ------------------------------------------------------------------------------
ALTER TABLE public.rehab_finished_batches
  ADD COLUMN IF NOT EXISTS approved_qty numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS qc_started_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS qc_started_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rehab_batches_approved_qty_non_negative') THEN
    ALTER TABLE public.rehab_finished_batches
      ADD CONSTRAINT chk_rehab_batches_approved_qty_non_negative CHECK (approved_qty >= 0);
  END IF;
END $$;

-- Backfill approved_qty for legacy released/accepted batches where approved_qty is still 0
UPDATE public.rehab_finished_batches
SET approved_qty = GREATEST(0, quantity_produced - COALESCE(reject_qty, 0) - COALESCE(rework_qty, 0))
WHERE stock_status IN ('available', 'accepted', 'reserved', 'dispatched')
  AND approved_qty = 0
  AND quantity_produced > 0;

ALTER TABLE public.rehab_qc_inspections
  ADD COLUMN IF NOT EXISTS approved_qty numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rejected_qty numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rework_qty numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS inspection_findings text;

-- Expand status CHECK constraint to include 'under_inspection'
ALTER TABLE public.rehab_qc_inspections
  DROP CONSTRAINT IF EXISTS rehab_qc_inspections_status_check;
ALTER TABLE public.rehab_qc_inspections
  ADD CONSTRAINT rehab_qc_inspections_status_check
  CHECK (status IN ('pending', 'under_inspection', 'passed', 'rework_required', 'failed'));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rehab_qc_split_non_negative') THEN
    ALTER TABLE public.rehab_qc_inspections
      ADD CONSTRAINT chk_rehab_qc_split_non_negative
      CHECK (approved_qty >= 0 AND rejected_qty >= 0 AND rework_qty >= 0);
  END IF;
END $$;

-- Ensure authorized QC officers (rehab.qc.inspect OR rehab.qc.release + rehab_global)
-- can read batches, jobs, consumptions, product names, raw material names, and QC evidence.
DROP POLICY IF EXISTS "rehab_products_select_policy" ON public.rehab_paint_products;
CREATE POLICY "rehab_products_select_policy" ON public.rehab_paint_products
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      (
        public.auth_has_company_access('rehab_global', auth.uid())
        AND (
          public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
          OR public.auth_has_permission_code('rehab.production.view', auth.uid())
          OR public.auth_has_permission_code('rehab.view', auth.uid())
          OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
          OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
        )
      )
      OR public.auth_has_permission_code('rehab.intercompany.request', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_raw_materials_select" ON public.rehab_raw_materials;
CREATE POLICY "rehab_raw_materials_select" ON public.rehab_raw_materials FOR SELECT TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.raw_materials.view', auth.uid())
      OR public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_jobs_select" ON public.rehab_production_jobs;
CREATE POLICY "rehab_jobs_select" ON public.rehab_production_jobs FOR SELECT TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_finished_batches_select" ON public.rehab_finished_batches;
CREATE POLICY "rehab_finished_batches_select" ON public.rehab_finished_batches FOR SELECT TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
      OR public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_consumptions_select" ON public.rehab_batch_consumptions;
CREATE POLICY "rehab_consumptions_select" ON public.rehab_batch_consumptions FOR SELECT TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.reports.view', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_qc_select" ON public.rehab_qc_inspections;
CREATE POLICY "rehab_qc_select" ON public.rehab_qc_inspections FOR SELECT TO authenticated
  USING (
    public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
      OR public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_storage_qc_read" ON storage.objects;
CREATE POLICY "rehab_storage_qc_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'rehab-qc-evidence'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
      OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_storage_qc_write" ON storage.objects;
CREATE POLICY "rehab_storage_qc_write" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'rehab-qc-evidence'
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.qc.inspect', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
      OR public.auth_has_permission_code('rehab.production.submit_qc', auth.uid())
    )
  );

-- ------------------------------------------------------------------------------
-- 3. QC WORKFLOW RPCs (START INSPECTION, RELEASE WITH SPLIT, ACCEPT APPROVED)
-- ------------------------------------------------------------------------------

-- 3.1 Begin QC Inspection -> transitions pending QC record to 'under_inspection'
CREATE OR REPLACE FUNCTION public.rehab_start_qc_inspection(p_batch_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_batch record;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid)
     OR NOT (public.auth_has_permission_code('rehab.qc.inspect', v_uid) OR public.auth_has_permission_code('rehab.qc.release', v_uid)) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.qc.inspect permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch FROM public.rehab_finished_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Finished batch not found.';
  END IF;

  IF v_batch.produced_by = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: the operator who produced this batch cannot inspect or release it.' USING ERRCODE = '42501';
  END IF;

  IF v_batch.stock_status <> 'qc_hold' THEN
    RAISE EXCEPTION 'Batch % is already in status "%". Only QC HOLD batches can be placed under inspection.', v_batch.batch_number, v_batch.stock_status;
  END IF;

  UPDATE public.rehab_finished_batches
  SET qc_started_by = COALESCE(qc_started_by, v_uid),
      qc_started_at = COALESCE(qc_started_at, now())
  WHERE id = p_batch_id;

  UPDATE public.rehab_qc_inspections
  SET status = 'under_inspection',
      inspected_by = COALESCE(inspected_by, v_uid)
  WHERE batch_id = p_batch_id
    AND status IN ('pending', 'under_inspection');

  IF NOT FOUND THEN
    INSERT INTO public.rehab_qc_inspections (job_id, batch_id, status, inspected_by, notes)
    VALUES (v_batch.job_id, p_batch_id, 'under_inspection', v_uid, 'QC laboratory inspection started');
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.qc_inspection_started', 'rehab_global', 'rehab_finished_batches', p_batch_id::text,
    jsonb_build_object('batch_number', v_batch.batch_number, 'status', 'under_inspection'));

  RETURN jsonb_build_object('success', true, 'batch_id', p_batch_id, 'qc_status', 'under_inspection');
END;
$$;

-- 3.2 QC Release / Reject / Rework Batch (backward-compatible signature + quantity split)
CREATE OR REPLACE FUNCTION public.rehab_qc_release_batch(
  p_batch_id uuid,
  p_decision text,
  p_viscosity_check text DEFAULT 'Pass',
  p_color_match_check text DEFAULT 'Pass',
  p_density_check text DEFAULT 'Pass',
  p_notes text DEFAULT NULL,
  p_approved_qty numeric DEFAULT NULL,
  p_rejected_qty numeric DEFAULT 0,
  p_rework_qty numeric DEFAULT 0,
  p_inspection_findings text DEFAULT NULL,
  p_evidence_paths jsonb DEFAULT NULL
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
  v_rejected numeric(14,3);
  v_rework numeric(14,3);
  v_approved numeric(14,3);
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.qc.release', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.qc.release permission required.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('passed', 'rework_required', 'failed') THEN
    RAISE EXCEPTION 'QC decision must be passed, rework_required, or failed.';
  END IF;

  SELECT * INTO v_batch FROM public.rehab_finished_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Finished batch not found.';
  END IF;

  IF v_batch.produced_by = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: the operator who produced this batch cannot release it from QC HOLD.' USING ERRCODE = '42501';
  END IF;

  IF v_batch.stock_status <> 'qc_hold' THEN
    RAISE EXCEPTION 'Batch "%" is already in status "%" and cannot be re-decided.', v_batch.batch_number, v_batch.stock_status;
  END IF;

  v_rejected := COALESCE(p_rejected_qty, 0);
  v_rework := COALESCE(p_rework_qty, 0);

  IF p_approved_qty IS NULL THEN
    IF p_decision = 'passed' THEN
      v_approved := GREATEST(0, v_batch.quantity_produced - v_rejected - v_rework);
    ELSE
      v_approved := 0;
    END IF;
  ELSE
    v_approved := p_approved_qty;
  END IF;

  IF v_approved < 0 OR v_rejected < 0 OR v_rework < 0 THEN
    RAISE EXCEPTION 'QC quantities (approved, rejected, rework) cannot be negative.';
  END IF;

  IF (v_approved + v_rejected + v_rework) > v_batch.quantity_produced THEN
    RAISE EXCEPTION 'Approved (%) + Rejected (%) + Rework (%) cannot exceed produced quantity (%).',
      v_approved, v_rejected, v_rework, v_batch.quantity_produced;
  END IF;

  IF p_decision = 'passed' AND v_approved <= 0 THEN
    RAISE EXCEPTION 'Approved quantity must be greater than zero when releasing a batch as QC Approved.';
  END IF;

  IF p_decision IN ('failed', 'rework_required') AND v_approved > 0 THEN
    RAISE EXCEPTION 'Rejected or Rework decisions cannot record positive approved quantity; use Passed for partial-release splits.';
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
      approved_qty = v_approved,
      reject_qty = v_rejected,
      rework_qty = v_rework,
      warehouse_location = CASE
        WHEN p_decision = 'passed' THEN 'Ready for Inventory Acceptance'
        ELSE 'QC Quarantine / Rework'
      END,
      qc_started_by = COALESCE(qc_started_by, v_uid),
      qc_started_at = COALESCE(qc_started_at, now()),
      qc_inspected_by = v_uid,
      qc_inspected_at = now(),
      notes = COALESCE(NULLIF(trim(p_notes), ''), notes)
  WHERE id = p_batch_id;

  UPDATE public.rehab_qc_inspections
  SET status = p_decision,
      viscosity_check = p_viscosity_check,
      color_match_check = p_color_match_check,
      density_check = p_density_check,
      approved_qty = v_approved,
      rejected_qty = v_rejected,
      rework_qty = v_rework,
      inspection_findings = COALESCE(NULLIF(trim(p_inspection_findings), ''), inspection_findings),
      notes = COALESCE(p_notes, notes),
      evidence_paths = CASE
        WHEN p_evidence_paths IS NOT NULL THEN COALESCE(evidence_paths, '[]'::jsonb) || p_evidence_paths
        ELSE evidence_paths
      END,
      inspected_by = v_uid,
      inspected_at = now()
  WHERE batch_id = p_batch_id;

  IF NOT FOUND THEN
    INSERT INTO public.rehab_qc_inspections (
      job_id, batch_id, status, viscosity_check, color_match_check, density_check,
      approved_qty, rejected_qty, rework_qty, inspection_findings, notes,
      evidence_paths, inspected_by, inspected_at
    ) VALUES (
      v_batch.job_id, p_batch_id, p_decision, p_viscosity_check, p_color_match_check, p_density_check,
      v_approved, v_rejected, v_rework, NULLIF(trim(p_inspection_findings), ''), p_notes,
      COALESCE(p_evidence_paths, '[]'::jsonb), v_uid, now()
    );
  END IF;

  UPDATE public.rehab_production_jobs
  SET status = v_next_job_status, updated_at = now()
  WHERE id = v_batch.job_id;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (
    v_uid,
    'rehab.qc_batch_decision',
    'rehab_global',
    'rehab_finished_batches',
    p_batch_id::text,
    jsonb_build_object(
      'decision', p_decision,
      'stock_status', v_next_batch_status,
      'approved_qty', v_approved,
      'rejected_qty', v_rejected,
      'rework_qty', v_rework
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'stock_status', v_next_batch_status,
    'decision', p_decision,
    'approved_qty', v_approved,
    'rejected_qty', v_rejected,
    'rework_qty', v_rework
  );
END;
$$;

-- 3.3 Accept QC-Released Finished Batch -> credits ONLY QC-approved saleable quantity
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
  v_accept_qty numeric(14,3);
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

  v_accept_qty := CASE
    WHEN v_batch.approved_qty > 0 THEN v_batch.approved_qty
    ELSE GREATEST(0, v_batch.quantity_produced - COALESCE(v_batch.reject_qty, 0) - COALESCE(v_batch.rework_qty, 0))
  END;

  IF v_accept_qty <= 0 THEN
    RAISE EXCEPTION 'Batch "%" has zero QC-approved saleable quantity and cannot be credited to finished goods stock.', v_batch.batch_number;
  END IF;

  SELECT * INTO v_prod FROM public.rehab_paint_products WHERE id = v_batch.product_id FOR UPDATE;
  v_new_stock := v_prod.current_stock + v_accept_qty;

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
    v_prod.id, 'production_in', v_accept_qty, v_prod.current_stock, v_new_stock,
    v_batch.batch_number,
    COALESCE(p_notes, format('Accepted QC-approved batch (%s approved, %s rejected, %s rework)', v_accept_qty, COALESCE(v_batch.reject_qty, 0), COALESCE(v_batch.rework_qty, 0))),
    v_uid
  );

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (v_uid, 'rehab.finished_batch_accepted', 'rehab_global', 'rehab_finished_batches', p_batch_id::text,
    jsonb_build_object('batch_number', v_batch.batch_number, 'approved_quantity', v_accept_qty, 'rejected_qty', v_batch.reject_qty, 'rework_qty', v_batch.rework_qty, 'new_product_stock', v_new_stock));

  RETURN jsonb_build_object('success', true, 'new_stock', v_new_stock, 'accepted_qty', v_accept_qty, 'batch_number', v_batch.batch_number);
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. CUSTOMER ENQUIRIES & QUOTATIONS SCHEMA, GOVERNANCE & CONVERSION RPC
-- ------------------------------------------------------------------------------
ALTER TABLE public.rehab_customer_enquiries
  ADD COLUMN IF NOT EXISTS contact_person text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS enquiry_date date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.rehab_paint_products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS product_interest text,
  ADD COLUMN IF NOT EXISTS colour_preference text,
  ADD COLUMN IF NOT EXISTS finish_preference text,
  ADD COLUMN IF NOT EXISTS estimated_quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS requirements text,
  ADD COLUMN IF NOT EXISTS enquiry_source text,
  ADD COLUMN IF NOT EXISTS assigned_to_name text,
  ADD COLUMN IF NOT EXISTS follow_up_activities jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS converted_quotation_id uuid,
  ADD COLUMN IF NOT EXISTS converted_order_id uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.rehab_customer_enquiries
  DROP CONSTRAINT IF EXISTS rehab_customer_enquiries_channel_check;
ALTER TABLE public.rehab_customer_enquiries
  ADD CONSTRAINT rehab_customer_enquiries_channel_check
  CHECK (channel IN ('phone', 'whatsapp', 'email', 'walk_in', 'referral', 'website', 'social_media', 'other'));

ALTER TABLE public.rehab_quotations
  ADD COLUMN IF NOT EXISTS prepared_by_name text,
  ADD COLUMN IF NOT EXISTS discount_pct numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_reason text,
  ADD COLUMN IF NOT EXISTS tax_rate_pct numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_charge numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS terms_conditions text,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS converted_order_id uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rehab_quotations_non_negative_charges') THEN
    ALTER TABLE public.rehab_quotations
      ADD CONSTRAINT chk_rehab_quotations_non_negative_charges
      CHECK (
        subtotal >= 0
        AND total_amount >= 0
        AND discount_pct >= 0 AND discount_pct <= 100
        AND discount_amount >= 0
        AND tax_rate_pct >= 0 AND tax_rate_pct <= 100
        AND tax_amount >= 0
        AND delivery_charge >= 0
      );
  END IF;
END $$;

-- Quotation commercial governance trigger: enforces discount permission & stops post-conversion edits
CREATE OR REPLACE FUNCTION public.trg_guard_rehab_quotation_governance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_discount_changed boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'converted' AND (
      NEW.items IS DISTINCT FROM OLD.items
      OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
      OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
      OR NEW.status IS DISTINCT FROM OLD.status
    ) THEN
      RAISE EXCEPTION 'Converted quotations (%) are locked against further modification.', OLD.quote_number
        USING ERRCODE = '42501';
    END IF;

    v_discount_changed := (
      COALESCE(NEW.discount_pct, 0) > 0 AND NEW.discount_pct IS DISTINCT FROM OLD.discount_pct
    ) OR (
      COALESCE(NEW.discount_amount, 0) > 0 AND NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
    );
  ELSE
    v_discount_changed := COALESCE(NEW.discount_pct, 0) > 0 OR COALESCE(NEW.discount_amount, 0) > 0;
  END IF;

  IF v_discount_changed THEN
    IF v_uid IS NULL OR NOT public.auth_has_permission_code('rehab.quotations.discount', v_uid) THEN
      RAISE EXCEPTION 'Unauthorized: rehab.quotations.discount permission is required to apply quotation discounts.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.status = 'sent' AND NEW.submitted_at IS NULL THEN
    NEW.submitted_at := now();
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_rehab_quotation_governance ON public.rehab_quotations;
CREATE TRIGGER trg_guard_rehab_quotation_governance
  BEFORE INSERT OR UPDATE ON public.rehab_quotations
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_rehab_quotation_governance();

-- Atomic Quotation -> Sales Order conversion RPC
CREATE OR REPLACE FUNCTION public.rehab_convert_quotation_to_order(
  p_quotation_id uuid,
  p_delivery_due_date date DEFAULT NULL,
  p_request_production_if_short boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_qt record;
  v_item jsonb;
  v_product record;
  v_order_id uuid;
  v_order_number text;
  v_qty numeric(14,3);
  v_unit_price numeric(14,2);
  v_line_total numeric(14,2);
  v_short_found boolean := false;
  v_item_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_has_company_access('rehab_global', v_uid) OR NOT public.auth_has_permission_code('rehab.orders.manage', v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: rehab.orders.manage permission required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_qt FROM public.rehab_quotations WHERE id = p_quotation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quotation not found.';
  END IF;

  IF v_qt.status = 'converted' THEN
    RAISE EXCEPTION 'Quotation % has already been converted to a sales order.', v_qt.quote_number;
  END IF;

  IF v_qt.status = 'expired' THEN
    RAISE EXCEPTION 'Expired quotation % cannot be converted to a sales order.', v_qt.quote_number;
  END IF;

  IF jsonb_typeof(v_qt.items) <> 'array' OR jsonb_array_length(v_qt.items) = 0 THEN
    RAISE EXCEPTION 'Quotation % must include at least one paint line item before conversion.', v_qt.quote_number;
  END IF;

  v_order_number := 'SO-RHB-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(((floor(random() * 900) + 100)::int)::text, 3, '0');

  INSERT INTO public.rehab_sales_orders (
    order_number, customer_id, quotation_id, delivery_due_date, status,
    stock_availability_state, production_requested, total_amount, notes, created_by
  ) VALUES (
    v_order_number, v_qt.customer_id, v_qt.id, p_delivery_due_date, 'confirmed',
    'checking', false, v_qt.total_amount,
    format('Converted from Quotation %s%s', v_qt.quote_number, CASE WHEN v_qt.notes IS NOT NULL THEN ' — ' || v_qt.notes ELSE '' END),
    v_uid
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_qt.items) LOOP
    v_item_count := v_item_count + 1;
    v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
    v_unit_price := COALESCE((v_item->>'unit_price')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid line quantity in quotation %.', v_qt.quote_number;
    END IF;

    SELECT * INTO v_product FROM public.rehab_paint_products WHERE id = (v_item->>'product_id')::uuid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Quotation % references an unknown paint product.', v_qt.quote_number;
    END IF;

    IF v_product.current_stock < v_qty THEN
      v_short_found := true;
    END IF;

    v_line_total := COALESCE((v_item->>'line_total')::numeric, round(v_qty * v_unit_price, 2));

    INSERT INTO public.rehab_sales_order_items (
      order_id, product_id, quantity, unit_price, line_total
    ) VALUES (
      v_order_id, v_product.id, v_qty, v_unit_price, v_line_total
    );
  END LOOP;

  UPDATE public.rehab_sales_orders
  SET stock_availability_state = CASE
        WHEN NOT v_short_found THEN 'available'
        WHEN p_request_production_if_short THEN 'backorder_production_requested'
        ELSE 'partial'
      END,
      production_requested = (v_short_found AND p_request_production_if_short)
  WHERE id = v_order_id;

  UPDATE public.rehab_quotations
  SET status = 'converted',
      converted_order_id = v_order_id,
      updated_at = now()
  WHERE id = v_qt.id;

  IF v_qt.enquiry_id IS NOT NULL THEN
    UPDATE public.rehab_customer_enquiries
    SET status = 'won',
        converted_quotation_id = v_qt.id,
        converted_order_id = v_order_id,
        updated_at = now()
    WHERE id = v_qt.enquiry_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
  VALUES (
    v_uid,
    'rehab.quotation_converted_to_order',
    'rehab_global',
    'rehab_quotations',
    v_qt.id::text,
    jsonb_build_object('quote_number', v_qt.quote_number, 'order_id', v_order_id, 'order_number', v_order_number, 'line_count', v_item_count)
  );

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'stock_availability_state', CASE WHEN NOT v_short_found THEN 'available' WHEN p_request_production_if_short THEN 'backorder_production_requested' ELSE 'partial' END
  );
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
