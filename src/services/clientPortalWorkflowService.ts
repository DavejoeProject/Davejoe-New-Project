import { supabase } from '../lib/supabase';
import { AuditLogger } from '../lib/audit';
import { canContactViewProjectFinancials, sanitizeClientPortalError } from '../lib/portalSecurity';
import {
  ClientPortalService,
  ClientProjectAccess,
  MediaEvidenceItem,
  generateReferenceCode,
} from './clientPortalService';

// ==============================================================================
// UNIFIED CLIENT PORTAL EXTENDED WORKFLOW TYPES & SERVICES
// (Additive integration layer — preserves all Phase 1 & Section C guarantees)
// ==============================================================================

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
}

export interface ProjectGovernanceState {
  project_id: string;
  mobilisation_status: 'awaiting_agreement' | 'awaiting_mobilisation' | 'approved' | 'unknown';
  mobilisation_deposit_rate: number;
  mobilisation_required_amount: number | null;
  mobilisation_approved_by_name?: string | null;
  mobilisation_approved_at?: string | null;
  mobilisation_notes?: string | null;
  eligible_for_approval?: boolean;
  outstanding_conditions?: string[];
  has_accepted_agreement?: boolean;
  verified_paid_total?: number | null;
  governance_unverified?: boolean;
  handover_pack_status: 'preparing' | 'issued' | 'signed';
  handover_pack_issued_by_name?: string | null;
  handover_pack_issued_at?: string | null;
  handover_pack_issued_notes?: string | null;
  handover_pack_signed_by_name?: string | null;
  handover_pack_signed_at?: string | null;
  handover_pack_signed_notes?: string | null;
  final_account_status?: 'not_opened' | 'interim_account' | 'final_account_closed' | null;
  final_account_notes?: string | null;
  final_account_updated_at?: string | null;
}

export interface ProjectMobilisationReadiness {
  project_id: string;
  project_code: string;
  project_name: string;
  client_id: string | null;
  client_name: string | null;
  project_delivery_model: string | null;
  currency: string;
  mobilisation_status: 'awaiting_agreement' | 'awaiting_mobilisation' | 'approved';
  mobilisation_deposit_rate: number;
  mobilisation_required_amount: number | null;
  contract_value: number | null;
  has_accepted_agreement: boolean;
  accepted_quotation_ref?: string | null;
  accepted_quotation_version?: number | null;
  accepted_quotation_title?: string | null;
  accepted_quotation_at?: string | null;
  accepted_quotation_by_name?: string | null;
  issued_invoices_count: number;
  draft_invoices_count: number;
  issued_invoices_total: number | null;
  verified_paid_total: number | null;
  pending_verification_total: number | null;
  pending_verification_count: number;
  rejected_payments_count: number;
  outstanding_balance: number | null;
  has_work_packages: boolean;
  deposit_satisfied: boolean;
  eligible_for_approval: boolean;
  outstanding_conditions: string[];
  mobilisation_approved_by_name?: string | null;
  mobilisation_approved_at?: string | null;
  mobilisation_notes?: string | null;
}

export interface ClientInvoiceRecord {
  id: string;
  invoice_ref: string;
  project_id: string;
  client_id: string;
  variation_id?: string | null;
  stage_label: string;
  title: string;
  description?: string | null;
  line_items?: InvoiceLineItem[];
  status?: 'draft' | 'issued' | 'voided';
  currency: string;
  amount: number;
  due_date?: string | null;
  is_subcontract_confidential: boolean;
  notes?: string | null;
  issued_by?: string | null;
  issued_by_name?: string | null;
  issued_at?: string | null;
  voided_by_name?: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface ClientPaymentSubmission {
  id: string;
  payment_ref: string;
  invoice_id: string;
  project_id: string;
  client_id: string;
  currency: string;
  amount: number;
  transfer_reference: string;
  payment_method: string;
  payment_date?: string | null;
  evidence_media: MediaEvidenceItem[];
  status: 'pending_verification' | 'verified' | 'rejected' | 'clarification_requested';
  submitted_by_user_id?: string | null;
  submitted_by_name?: string | null;
  submitted_at: string;
  reviewed_by_user_id?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  receipt_no?: string | null;
}

export interface ProjectProgressClaim {
  id: string;
  claim_ref: string;
  project_id: string;
  work_package_id?: string | null;
  area_label: string;
  title: string;
  currency: string;
  claimed_amount: number;
  certified_amount?: number | null;
  retention_amount?: number | null;
  deductions_amount?: number | null;
  certification_notes?: string | null;
  status: 'submitted' | 'certified' | 'queried';
  is_subcontract_confidential: boolean;
  submitted_by_name?: string | null;
  certified_by_name?: string | null;
  certified_at?: string | null;
  created_at: string;
}

export interface ClientProjectMessage {
  id: string;
  message_ref: string;
  project_id: string;
  sender_user_id?: string | null;
  sender_name: string;
  sender_role_title?: string | null;
  channel: 'Portal' | 'Official WhatsApp' | 'Official email' | 'Company phone';
  body: string;
  attachments: MediaEvidenceItem[];
  is_official_staff_message: boolean;
  created_at: string;
}

export interface ClientWalkthroughRequest {
  id: string;
  visit_ref: string;
  project_id: string;
  requested_by_name?: string | null;
  scheduled_for: string;
  client_timezone: string;
  agenda: string;
  recording_consent: boolean;
  status: 'requested' | 'confirmed' | 'completed' | 'cancelled';
  confirmed_by_name?: string | null;
  confirmed_at?: string | null;
  confirmation_notes?: string | null;
  created_at: string;
}

export interface ProjectRfiRecord {
  id: string;
  rfi_ref: string;
  project_id: string;
  work_package_id?: string | null;
  area_label: string;
  title: string;
  question: string;
  drawing_ref?: string | null;
  recipient_role: string;
  schedule_impact?: string | null;
  attachments: MediaEvidenceItem[];
  status: 'open' | 'answered' | 'closed';
  raised_by_name?: string | null;
  response_notes?: string | null;
  responded_by_name?: string | null;
  responded_at?: string | null;
  created_at: string;
}

export interface ProjectSiteInstructionRecord {
  id: string;
  instruction_ref: string;
  project_id: string;
  work_package_id?: string | null;
  area_label: string;
  instruction_type:
    | 'Approved variation'
    | 'Main-contractor instruction'
    | 'Site clarification'
    | 'Client instruction';
  title: string;
  body: string;
  source_variation_id?: string | null;
  issuer_name: string;
  logged_by_name?: string | null;
  status: 'logged_for_review' | 'released_for_work' | 'superseded';
  attachments: MediaEvidenceItem[];
  created_at: string;
}

export interface ClientPostHandoverFeedback {
  id: string;
  feedback_ref: string;
  project_id: string;
  client_id: string;
  rating: number;
  comments: string;
  publish_consent: boolean;
  attachments: MediaEvidenceItem[];
  submitted_by_name?: string | null;
  created_at: string;
}

export interface ClientReferralRecord {
  id: string;
  referral_ref: string;
  project_id?: string | null;
  client_id: string;
  referred_name: string;
  service_interest: string;
  notes?: string | null;
  status: 'recorded' | 'contacted' | 'converted' | 'archived';
  submitted_by_name?: string | null;
  created_at: string;
}

export interface ExtendedPortalWorkflowBundle {
  governance: ProjectGovernanceState | null;
  invoices: ClientInvoiceRecord[];
  payments: ClientPaymentSubmission[];
  progressClaims: ProjectProgressClaim[];
  messages: ClientProjectMessage[];
  walkthroughs: ClientWalkthroughRequest[];
  rfis: ProjectRfiRecord[];
  siteInstructions: ProjectSiteInstructionRecord[];
  feedback: ClientPostHandoverFeedback[];
  referrals: ClientReferralRecord[];
  migrationPending: boolean;
  governanceError?: string | null;
  financialError?: string | null;
}

export interface StaffProjectFinancialSummary {
  id: string;
  project_code: string;
  name: string;
  status: string;
  client_id: string | null;
  client_name: string | null;
  currency: string;
  contract_value: number | null;
  project_delivery_model: string | null;
  mobilisation_status: 'awaiting_agreement' | 'awaiting_mobilisation' | 'approved';
  mobilisation_deposit_rate: number;
  mobilisation_required_amount: number | null;
  mobilisation_approved_by_name?: string | null;
  mobilisation_approved_at?: string | null;
  has_accepted_agreement: boolean;
  accepted_contract_total: number;
}

export interface StaffClientFinancialWorkspace {
  projects: StaffProjectFinancialSummary[];
  invoices: ClientInvoiceRecord[];
  payments: ClientPaymentSubmission[];
  clientsById: Record<string, { id: string; name: string; company_name?: string | null }>;
}

const MISSING_RELATION_CODES = new Set(['42P01', 'PGRST205', '42883', '42703']);

function isSchemaNotAppliedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code || '');
  const msg = String((error as { message?: unknown }).message || '').toLowerCase();
  return (
    MISSING_RELATION_CODES.has(code) ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function')
  );
}

export class ClientPortalWorkflowService {
  static async loadExtendedBundle(
    projectId: string,
    clientId: string | null | undefined,
    access: ClientProjectAccess | null | undefined,
    deliveryModel: string | null | undefined
  ): Promise<ExtendedPortalWorkflowBundle> {
    const canViewFinancials = canContactViewProjectFinancials(access, deliveryModel);
    const hideSubcontract = access?.hide_subcontract_pricing !== false;
    const isSubcontractModel =
      deliveryModel === 'main_contractor_subcontract' ||
      deliveryModel === 'multi_party_commercial';

    const emptyBundle: ExtendedPortalWorkflowBundle = {
      governance: null,
      invoices: [],
      payments: [],
      progressClaims: [],
      messages: [],
      walkthroughs: [],
      rfis: [],
      siteInstructions: [],
      feedback: [],
      referrals: [],
      migrationPending: false,
    };

    try {
      const [
        govRes,
        invRes,
        payRes,
        claimsRes,
        msgRes,
        walkRes,
        rfiRes,
        instRes,
        fbRes,
        refRes,
      ] = await Promise.all([
        supabase.rpc('get_client_project_governance_state', { p_project_id: projectId }),
        canViewFinancials
          ? supabase
              .from('client_invoices')
              .select('*')
              .eq('project_id', projectId)
              .order('due_date', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        canViewFinancials
          ? supabase
              .from('client_payment_submissions')
              .select('*')
              .eq('project_id', projectId)
              .order('submitted_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        canViewFinancials
          ? supabase
              .from('project_progress_claims')
              .select('*')
              .eq('project_id', projectId)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from('client_project_messages')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: false }),
        supabase
          .from('client_walkthrough_requests')
          .select('*')
          .eq('project_id', projectId)
          .order('scheduled_for', { ascending: true }),
        supabase
          .from('project_rfis')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: false }),
        supabase
          .from('project_site_instructions')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: false }),
        supabase
          .from('client_post_handover_feedback')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: false }),
        clientId
          ? supabase
              .from('client_referrals')
              .select('*')
              .eq('client_id', clientId)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      const anySchemaMissing = [
        govRes.error,
        invRes.error,
        payRes.error,
        claimsRes.error,
        msgRes.error,
        walkRes.error,
        rfiRes.error,
        instRes.error,
        fbRes.error,
        refRes.error,
      ].some(isSchemaNotAppliedError);

      let invoices = ((invRes.error ? [] : invRes.data) || []) as ClientInvoiceRecord[];
      let progressClaims = ((claimsRes.error ? [] : claimsRes.data) || []) as ProjectProgressClaim[];

      if (isSubcontractModel && hideSubcontract) {
        invoices = invoices.filter((i) => !i.is_subcontract_confidential);
        progressClaims = progressClaims.filter((c) => !c.is_subcontract_confidential);
      }

      return {
        governance: !govRes.error && govRes.data ? (govRes.data as ProjectGovernanceState) : null,
        invoices: canViewFinancials ? invoices : [],
        payments: canViewFinancials
          ? (((payRes.error ? [] : payRes.data) || []) as ClientPaymentSubmission[])
          : [],
        progressClaims: canViewFinancials ? progressClaims : [],
        messages: ((msgRes.error ? [] : msgRes.data) || []) as ClientProjectMessage[],
        walkthroughs: ((walkRes.error ? [] : walkRes.data) || []) as ClientWalkthroughRequest[],
        rfis: ((rfiRes.error ? [] : rfiRes.data) || []) as ProjectRfiRecord[],
        siteInstructions: ((instRes.error ? [] : instRes.data) || []) as ProjectSiteInstructionRecord[],
        feedback: ((fbRes.error ? [] : fbRes.data) || []) as ClientPostHandoverFeedback[],
        referrals: ((refRes.error ? [] : refRes.data) || []) as ClientReferralRecord[],
        migrationPending: anySchemaMissing,
        governanceError: govRes.error
          ? sanitizeClientPortalError(
              govRes.error,
              'Unable to verify live mobilisation governance state.'
            )
          : null,
        financialError:
          canViewFinancials && (invRes.error || payRes.error)
            ? sanitizeClientPortalError(
                invRes.error || payRes.error,
                'Unable to load client invoice or payment records.'
              )
            : null,
      };
    } catch (err) {
      return {
        ...emptyBundle,
        governanceError: sanitizeClientPortalError(
          err,
          'Unable to verify live mobilisation governance state.'
        ),
      };
    }
  }

  static async submitPaymentEvidence(params: {
    invoiceId: string;
    projectId: string;
    clientId: string;
    currency: string;
    amount: number;
    transferReference: string;
    paymentMethod?: string;
    paymentDate?: string;
    evidenceMedia: MediaEvidenceItem[];
  }): Promise<void> {
    if (!params.evidenceMedia.length) {
      throw new Error('Attach your bank transfer slip or payment evidence before submitting.');
    }
    if (!params.transferReference.trim()) {
      throw new Error('Enter the transfer reference from your bank receipt.');
    }
    if (!(params.amount > 0)) {
      throw new Error('Enter a valid payment amount.');
    }

    const { error } = await supabase.from('client_payment_submissions').insert({
      payment_ref: generateReferenceCode('PAY'),
      invoice_id: params.invoiceId,
      project_id: params.projectId,
      client_id: params.clientId,
      currency: params.currency || 'NGN',
      amount: Number(params.amount),
      transfer_reference: params.transferReference.trim(),
      payment_method: params.paymentMethod || 'bank_transfer',
      payment_date: params.paymentDate || new Date().toISOString().slice(0, 10),
      evidence_media: params.evidenceMedia,
      status: 'pending_verification',
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Payment reconciliation tables are pending live database migration execution.'
        );
      }
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit payment evidence.'));
    }

    await AuditLogger.log({
      action: 'client_portal.payment_evidence_submitted',
      module: 'client_portal',
      tableName: 'client_payment_submissions',
      recordId: params.invoiceId,
      newValues: {
        amount: params.amount,
        transfer_reference: params.transferReference.trim(),
        payment_date: params.paymentDate || new Date().toISOString().slice(0, 10),
      },
    });
  }

  // ============================================================================
  // RELEASE 1: INTERNAL ACCOUNTS & MOBILISATION GOVERNANCE METHODS
  // ============================================================================

  static async loadStaffClientFinancialWorkspace(
    projectId?: string
  ): Promise<StaffClientFinancialWorkspace> {
    let projQuery = supabase
      .from('projects')
      .select(
        'id, project_code, name, status, client_id, currency, contract_value, project_delivery_model, mobilisation_status, mobilisation_deposit_rate, mobilisation_required_amount, mobilisation_approved_by_name, mobilisation_approved_at'
      )
      .order('created_at', { ascending: false });

    if (projectId) {
      projQuery = projQuery.eq('id', projectId);
    }

    let invQuery = supabase
      .from('client_invoices')
      .select('*')
      .order('created_at', { ascending: false });
    if (projectId) invQuery = invQuery.eq('project_id', projectId);

    let payQuery = supabase
      .from('client_payment_submissions')
      .select('*')
      .order('submitted_at', { ascending: false });
    if (projectId) payQuery = payQuery.eq('project_id', projectId);

    let quoteQuery = supabase
      .from('client_quotations_contracts')
      .select('project_id, total_amount, status')
      .eq('status', 'accepted');
    if (projectId) quoteQuery = quoteQuery.eq('project_id', projectId);

    const [projRes, invRes, payRes, clientsRes, quoteRes] = await Promise.all([
      projQuery,
      invQuery,
      payQuery,
      supabase.from('clients').select('id, name, company_name'),
      quoteQuery,
    ]);

    if (projRes.error) {
      throw new Error(sanitizeClientPortalError(projRes.error, 'Unable to load authorized projects.'));
    }
    if (invRes.error) {
      throw new Error(sanitizeClientPortalError(invRes.error, 'Unable to load client invoices.'));
    }
    if (payRes.error) {
      throw new Error(
        sanitizeClientPortalError(payRes.error, 'Unable to load client payment submissions.')
      );
    }

    const clientsById: Record<string, { id: string; name: string; company_name?: string | null }> = {};
    for (const c of (clientsRes.data || []) as Array<{
      id: string;
      name: string;
      company_name?: string | null;
    }>) {
      clientsById[c.id] = c;
    }

    const quotesByProject: Record<string, number> = {};
    const hasAcceptedByProject: Record<string, boolean> = {};
    for (const q of (quoteRes.data || []) as Array<{
      project_id: string;
      total_amount: number | null;
      status: string;
    }>) {
      hasAcceptedByProject[q.project_id] = true;
      quotesByProject[q.project_id] =
        (quotesByProject[q.project_id] || 0) + Number(q.total_amount || 0);
    }

    const projects: StaffProjectFinancialSummary[] = (projRes.data || []).map((p: any) => {
      const clientRec = p.client_id ? clientsById[p.client_id] : undefined;
      const clientName = clientRec
        ? clientRec.company_name?.trim() || clientRec.name
        : null;
      const defaultRate =
        p.project_delivery_model === 'direct_corporate' ||
        p.project_delivery_model === 'main_contractor_subcontract' ||
        p.project_delivery_model === 'multi_party_commercial'
          ? 0.5
          : 0.6;
      const acceptedTotal = quotesByProject[p.id] || 0;
      const rate = p.mobilisation_deposit_rate != null ? Number(p.mobilisation_deposit_rate) : defaultRate;
      const baseContract = acceptedTotal > 0 ? acceptedTotal : Number(p.contract_value || 0);

      return {
        id: p.id,
        project_code: p.project_code,
        name: p.name,
        status: p.status,
        client_id: p.client_id || null,
        client_name: clientName,
        currency: p.currency || 'NGN',
        contract_value: p.contract_value != null ? Number(p.contract_value) : null,
        project_delivery_model: p.project_delivery_model || null,
        mobilisation_status: p.mobilisation_status || 'awaiting_agreement',
        mobilisation_deposit_rate: rate,
        mobilisation_required_amount:
          p.mobilisation_required_amount != null
            ? Number(p.mobilisation_required_amount)
            : baseContract > 0
              ? Math.round(baseContract * rate * 100) / 100
              : null,
        mobilisation_approved_by_name: p.mobilisation_approved_by_name || null,
        mobilisation_approved_at: p.mobilisation_approved_at || null,
        has_accepted_agreement: Boolean(hasAcceptedByProject[p.id]),
        accepted_contract_total: acceptedTotal,
      };
    });

    return {
      projects,
      invoices: (invRes.data || []) as ClientInvoiceRecord[],
      payments: (payRes.data || []) as ClientPaymentSubmission[],
      clientsById,
    };
  }

  static async saveClientInvoice(params: {
    invoiceId?: string | null;
    projectId: string;
    title: string;
    stageLabel: string;
    amount: number;
    dueDate?: string | null;
    currency?: string;
    description?: string | null;
    lineItems?: InvoiceLineItem[];
    variationId?: string | null;
    isSubcontractConfidential?: boolean;
    notes?: string | null;
    issueImmediately?: boolean;
  }): Promise<ClientInvoiceRecord> {
    const { data, error } = await supabase.rpc('save_client_invoice', {
      p_project_id: params.projectId,
      p_title: params.title.trim(),
      p_stage_label: params.stageLabel.trim(),
      p_amount: Number(params.amount),
      p_due_date: params.dueDate || null,
      p_currency: params.currency || 'NGN',
      p_description: params.description?.trim() || null,
      p_line_items: params.lineItems || [],
      p_variation_id: params.variationId || null,
      p_is_subcontract_confidential: Boolean(params.isSubcontractConfidential),
      p_notes: params.notes?.trim() || null,
      p_issue_immediately: Boolean(params.issueImmediately),
      p_invoice_id: params.invoiceId || null,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to save client invoice.'));
    }

    return data as ClientInvoiceRecord;
  }

  static async issueClientInvoice(invoiceId: string): Promise<ClientInvoiceRecord> {
    const { data, error } = await supabase.rpc('issue_client_invoice', {
      p_invoice_id: invoiceId,
    });
    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to issue invoice to client.'));
    }
    return data as ClientInvoiceRecord;
  }

  static async voidClientInvoice(invoiceId: string, reason: string): Promise<ClientInvoiceRecord> {
    if (!reason.trim()) {
      throw new Error('Provide a cancellation / void reason.');
    }
    const { data, error } = await supabase.rpc('void_client_invoice', {
      p_invoice_id: invoiceId,
      p_reason: reason.trim(),
    });
    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to void invoice.'));
    }
    return data as ClientInvoiceRecord;
  }

  static async reviewClientPaymentSubmission(params: {
    submissionId: string;
    decision: 'verified' | 'rejected' | 'clarification_requested';
    notes?: string;
    receiptNo?: string;
  }): Promise<{ submission: ClientPaymentSubmission; readiness: ProjectMobilisationReadiness }> {
    if (
      (params.decision === 'rejected' || params.decision === 'clarification_requested') &&
      !params.notes?.trim()
    ) {
      throw new Error('Provide a clear reason or note for the client before submitting.');
    }

    const { data, error } = await supabase.rpc('review_client_payment_submission', {
      p_submission_id: params.submissionId,
      p_decision: params.decision,
      p_notes: params.notes?.trim() || null,
      p_receipt_no: params.receiptNo?.trim() || null,
    });

    if (error) {
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to record payment verification decision.')
      );
    }

    return data as { submission: ClientPaymentSubmission; readiness: ProjectMobilisationReadiness };
  }

  static async getProjectMobilisationReadiness(
    projectId: string
  ): Promise<ProjectMobilisationReadiness> {
    const { data, error } = await supabase.rpc('get_project_mobilisation_readiness', {
      p_project_id: projectId,
    });
    if (error) {
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to evaluate project mobilisation readiness.')
      );
    }
    return data as ProjectMobilisationReadiness;
  }

  static async updateProjectMobilisationTerms(params: {
    projectId: string;
    depositRate: number;
    notes?: string;
  }): Promise<ProjectMobilisationReadiness> {
    const { data, error } = await supabase.rpc('update_project_mobilisation_terms', {
      p_project_id: params.projectId,
      p_deposit_rate: params.depositRate,
      p_notes: params.notes?.trim() || null,
    });
    if (error) {
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to update mobilisation deposit terms.')
      );
    }
    return data as ProjectMobilisationReadiness;
  }

  static async approveProjectMobilisation(params: {
    projectId: string;
    notes?: string;
  }): Promise<ProjectMobilisationReadiness> {
    const { data, error } = await supabase.rpc('approve_project_mobilisation', {
      p_project_id: params.projectId,
      p_notes: params.notes?.trim() || null,
    });
    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to approve project mobilisation.'));
    }
    return data as ProjectMobilisationReadiness;
  }

  static async certifyProgressClaim(params: {
    claimId: string;
    certifiedAmount: number;
    retentionAmount: number;
    deductionsAmount: number;
    notes: string;
    outcome?: 'certified' | 'queried';
  }): Promise<void> {
    const { error } = await supabase
      .from('project_progress_claims')
      .update({
        certified_amount: Number(params.certifiedAmount || 0),
        retention_amount: Number(params.retentionAmount || 0),
        deductions_amount: Number(params.deductionsAmount || 0),
        certification_notes: params.notes.trim(),
        status: params.outcome || 'certified',
      })
      .eq('id', params.claimId);

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to update progress claim.'));
    }

    await AuditLogger.log({
      action: 'client_portal.progress_claim_certified',
      module: 'client_portal',
      tableName: 'project_progress_claims',
      recordId: params.claimId,
      newValues: {
        certified_amount: params.certifiedAmount,
        status: params.outcome || 'certified',
      },
    });
  }

  static async sendOfficialMessage(params: {
    projectId: string;
    channel: ClientProjectMessage['channel'];
    body: string;
    roleTitle?: string;
    attachments?: MediaEvidenceItem[];
  }): Promise<void> {
    if (!params.body.trim()) {
      throw new Error('Enter a message before sending.');
    }

    const { error } = await supabase.from('client_project_messages').insert({
      message_ref: generateReferenceCode('MSG'),
      project_id: params.projectId,
      sender_name: 'Authorized Client Contact',
      sender_role_title: params.roleTitle || null,
      channel: params.channel,
      body: params.body.trim(),
      attachments: params.attachments || [],
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Project communication log table is pending live database migration execution.'
        );
      }
      throw new Error(sanitizeClientPortalError(error, 'Unable to record message.'));
    }

    await AuditLogger.log({
      action: 'client_portal.message_sent',
      module: 'client_portal',
      tableName: 'client_project_messages',
      recordId: params.projectId,
      newValues: { channel: params.channel },
    });
  }

  static async requestVirtualWalkthrough(params: {
    projectId: string;
    scheduledForIso: string;
    timezone: string;
    agenda: string;
    recordingConsent: boolean;
  }): Promise<void> {
    if (!params.scheduledForIso || Date.parse(params.scheduledForIso) <= Date.now()) {
      throw new Error('Select a future date and time for the virtual walkthrough.');
    }
    if (!params.agenda.trim()) {
      throw new Error('Describe the walkthrough agenda.');
    }

    const { error } = await supabase.from('client_walkthrough_requests').insert({
      visit_ref: generateReferenceCode('VIS'),
      project_id: params.projectId,
      scheduled_for: params.scheduledForIso,
      client_timezone: params.timezone || 'Africa/Lagos',
      agenda: params.agenda.trim(),
      recording_consent: Boolean(params.recordingConsent),
      status: 'requested',
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Virtual walkthrough scheduling table is pending live database migration execution.'
        );
      }
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to submit virtual walkthrough request.')
      );
    }
  }

  static async respondToRfi(params: {
    rfiId: string;
    responseNotes: string;
    respondedByName: string;
    userId: string;
  }): Promise<void> {
    if (!params.responseNotes.trim()) {
      throw new Error('Provide the technical clarification before submitting.');
    }
    const { error } = await supabase
      .from('project_rfis')
      .update({
        response_notes: params.responseNotes.trim(),
        responded_by: params.userId,
        responded_by_name: params.respondedByName,
        responded_at: new Date().toISOString(),
        status: 'answered',
      })
      .eq('id', params.rfiId);

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit RFI response.'));
    }
  }

  static async logSiteInstruction(params: {
    projectId: string;
    areaLabel: string;
    instructionType: ProjectSiteInstructionRecord['instruction_type'];
    title: string;
    body: string;
    issuerName: string;
    loggedByName: string;
    userId: string;
    attachments?: MediaEvidenceItem[];
  }): Promise<void> {
    const { error } = await supabase.from('project_site_instructions').insert({
      instruction_ref: generateReferenceCode('SI'),
      project_id: params.projectId,
      area_label: params.areaLabel.trim(),
      instruction_type: params.instructionType,
      title: params.title.trim(),
      body: params.body.trim(),
      issuer_name: params.issuerName.trim(),
      logged_by: params.userId,
      logged_by_name: params.loggedByName,
      status: 'logged_for_review',
      attachments: params.attachments || [],
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Site instructions table is pending live database migration execution.'
        );
      }
      throw new Error(sanitizeClientPortalError(error, 'Unable to log site instruction.'));
    }
  }

  static async acceptProjectHandoverPack(params: {
    projectId: string;
    notes?: string;
    confirmed: boolean;
  }): Promise<void> {
    if (!params.confirmed) {
      throw new Error(
        'Please tick the confirmation statement to accept contractual handover.'
      );
    }
    const { error } = await supabase.rpc('accept_project_handover_pack', {
      p_project_id: params.projectId,
      p_notes: params.notes?.trim() || null,
      p_confirmed: true,
    });
    if (error) {
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to complete contractual handover acceptance.')
      );
    }
  }

  static async submitPostHandoverFeedback(params: {
    projectId: string;
    clientId: string;
    rating: number;
    comments: string;
    publishConsent: boolean;
    attachments?: MediaEvidenceItem[];
  }): Promise<void> {
    if (!(params.rating >= 1 && params.rating <= 5)) {
      throw new Error('Select a rating from 1 to 5.');
    }
    if (!params.comments.trim()) {
      throw new Error('Share your feedback comments before submitting.');
    }

    const { error } = await supabase.from('client_post_handover_feedback').insert({
      feedback_ref: generateReferenceCode('FB'),
      project_id: params.projectId,
      client_id: params.clientId,
      rating: params.rating,
      comments: params.comments.trim(),
      publish_consent: Boolean(params.publishConsent),
      attachments: params.attachments || [],
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Post-handover feedback table is pending live database migration execution.'
        );
      }
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit feedback.'));
    }
  }

  static async submitReferral(params: {
    projectId: string;
    clientId: string;
    referredName: string;
    serviceInterest: string;
    notes?: string;
    userId: string;
    actorName: string;
  }): Promise<void> {
    const { error } = await supabase.from('client_referrals').insert({
      referral_ref: generateReferenceCode('REF'),
      project_id: params.projectId,
      client_id: params.clientId,
      referred_name: params.referredName.trim(),
      service_interest: params.serviceInterest.trim(),
      notes: params.notes?.trim() || null,
      submitted_by: params.userId,
      submitted_by_name: params.actorName,
    });

    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error('Client referrals table is pending live database migration execution.');
      }
      throw new Error(sanitizeClientPortalError(error, 'Unable to record referral.'));
    }
  }

  static async submitLinkedNewProjectEnquiry(params: {
    projectId: string;
    clientId: string;
    userId: string;
    contactId?: string | null;
    actorName: string;
    projectName: string;
    location: string;
    projectType: string;
    scopeSummary: string;
  }): Promise<void> {
    await ClientPortalService.createRequestOrComplaint({
      project_id: params.projectId,
      client_id: params.clientId,
      record_kind: 'request',
      category: 'additional_work',
      subject: `New Project Enquiry: ${params.projectName.trim()} (${params.projectType})`,
      description: `Location: ${params.location.trim()}\nType: ${params.projectType}\nScope summary: ${params.scopeSummary.trim()}`,
      priority: 'normal',
      is_confidential_management: false,
      submitted_by_user_id: params.userId,
      submitted_by_contact_id: params.contactId || null,
      submitted_by_name: params.actorName,
    });
  }

  static async updateMyCommunicationPreferences(params: {
    timezone: string;
    preferredChannel: 'Portal' | 'Official WhatsApp' | 'Official email' | 'Company phone';
    notifyTime: string;
    weeklySummaryOptIn: boolean;
    marketingOptIn: boolean;
  }): Promise<void> {
    const { error } = await supabase.rpc('update_my_client_contact_preferences', {
      p_timezone: params.timezone,
      p_preferred_channel: params.preferredChannel,
      p_preferred_notify_time: params.notifyTime,
      p_weekly_summary_opt_in: params.weeklySummaryOptIn,
      p_marketing_opt_in: params.marketingOptIn,
    });
    if (error) {
      if (isSchemaNotAppliedError(error)) {
        throw new Error(
          'Communication preferences RPC is pending live database migration execution.'
        );
      }
      throw new Error(
        sanitizeClientPortalError(error, 'Unable to save communication preferences.')
      );
    }
  }
}
