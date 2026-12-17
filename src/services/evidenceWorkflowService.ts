import { supabase } from '../lib/supabase';
import { AuditLogger } from '../lib/audit';
import { sanitizeClientPortalError } from '../lib/portalSecurity';
import { MediaEvidenceItem } from './clientPortalService';

// ==============================================================================
// STORAGE BUCKETS (STRICT PHYSICAL ISOLATION)
// ==============================================================================
export const INTERNAL_EVIDENCE_BUCKET = 'internal-site-evidence';
export const RELEASED_EVIDENCE_BUCKET = 'released-client-evidence';
export const CLIENT_PORTAL_EVIDENCE_BUCKET = 'client-portal-evidence';
export const CONFIDENTIAL_CASE_EVIDENCE_BUCKET = 'confidential-case-evidence';

export type AnyEvidenceBucketId =
  | typeof INTERNAL_EVIDENCE_BUCKET
  | typeof RELEASED_EVIDENCE_BUCKET
  | typeof CLIENT_PORTAL_EVIDENCE_BUCKET
  | typeof CONFIDENTIAL_CASE_EVIDENCE_BUCKET;

// ==============================================================================
// WORKFLOW TYPES
// ==============================================================================
export type EvidenceCategory =
  | 'site_progress'
  | 'prework_substrate'
  | 'surface_preparation'
  | 'installation_finish'
  | 'quality_checkpoint'
  | 'snag_rectification'
  | 'completion_handover'
  | 'material_delivery'
  | 'site_condition';

export type EvidenceWorkflowStatus =
  | 'internal_pending_verification'
  | 'qc_verified'
  | 'qc_rejected'
  | 'additional_evidence_requested'
  | 'corrective_work_requested'
  | 'released_to_client'
  | 'withdrawn_from_client'
  | 'archived';

export type EvidenceVerificationDecision =
  | 'verified'
  | 'rejected'
  | 'additional_evidence_requested'
  | 'corrective_work_requested';

export type ClientReleaseStatus =
  | 'released'
  | 'corrected'
  | 'withdrawn'
  | 'returned_for_clarification'
  | 'rejected_for_release';

export type ClientReleaseAudienceScope =
  | 'all_authorized_clients'
  | 'client_and_partner'
  | 'primary_client_only'
  | 'selected_contacts';

export type ClientSubmissionCategory =
  | 'site_concern'
  | 'workmanship_issue'
  | 'material_issue'
  | 'defect_snag'
  | 'damage_report'
  | 'clarification_request'
  | 'confidential_complaint'
  | 'supporting_evidence';

export type ClientSubmissionStatus =
  | 'client_submitted'
  | 'received'
  | 'under_internal_review'
  | 'technical_review'
  | 'clarification_requested'
  | 'action_required'
  | 'resolved'
  | 'closed';

export const CONSTRUCTION_STAGE_OPTIONS = [
  'Project Preparation',
  'Mobilisation',
  'Demolition and Structural Work',
  'Blockwork and Masonry',
  'Roofing',
  'Plumbing and Electrical',
  'Plastering and Screeding',
  'Ceiling Installation',
  'Tiling and Flooring',
  'Painting and Finishing',
  'Doors and Windows',
  'Fittings and Fixtures',
  'Quality Inspection',
  'Final Finishing',
  'Handover',
] as const;

export type ConstructionStage = (typeof CONSTRUCTION_STAGE_OPTIONS)[number];

export function inferConstructionStage(
  category?: EvidenceCategory | string | null,
  milestoneLabel?: string | null
): string {
  const milestone = String(milestoneLabel || '').trim();
  if (milestone) {
    const exact = CONSTRUCTION_STAGE_OPTIONS.find(
      (stage) => stage.toLowerCase() === milestone.toLowerCase()
    );
    if (exact) return exact;
    const lower = milestone.toLowerCase();
    if (lower.includes('mobilis') || lower.includes('mobiliz')) return 'Mobilisation';
    if (lower.includes('demolition') || lower.includes('structural')) return 'Demolition and Structural Work';
    if (lower.includes('block') || lower.includes('masonry')) return 'Blockwork and Masonry';
    if (lower.includes('roof')) return 'Roofing';
    if (lower.includes('plumb') || lower.includes('electric') || lower.includes('mep')) return 'Plumbing and Electrical';
    if (lower.includes('plaster') || lower.includes('screed') || lower.includes('substrate')) return 'Plastering and Screeding';
    if (lower.includes('ceiling') || lower.includes('gypsum')) return 'Ceiling Installation';
    if (lower.includes('til') || lower.includes('floor')) return 'Tiling and Flooring';
    if (lower.includes('paint')) return 'Painting and Finishing';
    if (lower.includes('door') || lower.includes('window')) return 'Doors and Windows';
    if (lower.includes('fitting') || lower.includes('fixture') || lower.includes('joinery') || lower.includes('cabinet')) return 'Fittings and Fixtures';
    if (lower.includes('inspect') || lower.includes('qc') || lower.includes('quality')) return 'Quality Inspection';
    if (lower.includes('handover') || lower.includes('aftercare')) return 'Handover';
  }
  switch (category) {
    case 'prework_substrate':
      return 'Project Preparation';
    case 'material_delivery':
      return 'Mobilisation';
    case 'surface_preparation':
      return 'Plastering and Screeding';
    case 'installation_finish':
      return 'Fittings and Fixtures';
    case 'quality_checkpoint':
      return 'Quality Inspection';
    case 'snag_rectification':
      return 'Final Finishing';
    case 'completion_handover':
      return 'Handover';
    case 'site_condition':
      return 'Project Preparation';
    case 'site_progress':
    default:
      return 'Demolition and Structural Work';
  }
}

export interface ProjectSummaryWithClient {
  id: string;
  project_code: string;
  name: string;
  client_id?: string | null;
  client?: {
    id: string;
    name: string;
    company_name?: string | null;
  } | null;
}

export function resolveProjectClientName(project?: ProjectSummaryWithClient | null): string | null {
  if (!project?.client) return null;
  const company = project.client.company_name?.trim();
  const name = project.client.name?.trim();
  if (company && name && company.toLowerCase() !== name.toLowerCase()) {
    return `${company} (${name})`;
  }
  return company || name || null;
}

export function hasLinkedClient(
  project?: ProjectSummaryWithClient | null,
  activeContactsCount: number = 0
): boolean {
  return Boolean(project?.client_id || project?.client?.id || activeContactsCount > 0);
}

export interface QcChecklist {
  workmanship_meets_standard: boolean;
  matches_approved_spec: boolean;
  substrate_prepared_properly: boolean;
  area_clean_and_safe: boolean;
  media_clear_and_unambiguous: boolean;
}

export interface StoredMediaAsset extends Omit<MediaEvidenceItem, 'bucket_id'> {
  bucket_id: string;
  file_size_bytes?: number;
  source_type?: 'promoted_internal_evidence' | 'curated_release_upload' | 'corrected_prior_release';
  source_bucket_id?: string;
  source_storage_path?: string;
  source_evidence_id?: string;
}

export interface ProjectEvidenceRecord {
  id: string;
  evidence_ref: string;
  project_id: string;
  work_package_id?: string | null;
  area_completion_id?: string | null;
  progress_update_id?: string | null;
  area_label: string;
  floor_level?: string | null;
  milestone_label?: string | null;
  work_activity?: string | null;
  evidence_category: EvidenceCategory;
  construction_stage?: string | null;
  title: string;
  internal_notes?: string | null;
  captured_at: string;
  media_items: StoredMediaAsset[];
  submitted_by: string;
  submitted_by_name?: string | null;
  submitted_by_role?: string | null;
  workflow_status: EvidenceWorkflowStatus;
  current_version: number;
  latest_verification_id?: string | null;
  latest_release_id?: string | null;
  resubmission_notes?: string | null;
  resubmitted_at?: string | null;
  created_at: string;
  updated_at: string;
  project?: ProjectSummaryWithClient | null;
}

export interface EvidenceVerificationRecord {
  id: string;
  verification_ref: string;
  evidence_id: string;
  project_id: string;
  evidence_version: number;
  decision: EvidenceVerificationDecision;
  reviewer_id: string;
  reviewer_name?: string | null;
  reviewer_role?: string | null;
  qc_checklist: Partial<QcChecklist>;
  findings_summary: string;
  corrective_instructions?: string | null;
  linked_inspection_id?: string | null;
  inspection_reference?: string | null;
  supporting_attachments: StoredMediaAsset[];
  reviewed_at: string;
  created_at: string;
}

export interface EvidenceClientReleaseRecord {
  id: string;
  release_ref: string;
  project_id: string;
  evidence_id: string;
  verification_id?: string | null;
  work_package_id?: string | null;
  evidence_version: number;
  release_version: number;
  parent_release_id?: string | null;
  superseded_by_release_id?: string | null;
  superseded_at?: string | null;
  release_status: ClientReleaseStatus;
  is_active_release: boolean;
  audience_scope: ClientReleaseAudienceScope;
  target_contact_ids: string[];
  area_label: string;
  floor_level?: string | null;
  milestone_label?: string | null;
  work_package_label?: string | null;
  construction_stage?: string | null;
  work_date?: string | null;
  additional_evidence_ids?: string[];
  client_facing_title: string;
  client_facing_description: string;
  client_media_items: StoredMediaAsset[];
  released_by: string;
  released_by_name?: string | null;
  released_by_role?: string | null;
  released_at: string;
  release_reason_note?: string | null;
  client_acknowledged: boolean;
  client_acknowledged_by?: string | null;
  client_acknowledged_by_name?: string | null;
  client_acknowledged_at?: string | null;
  client_acknowledgement_note?: string | null;
  created_at: string;
  project?: ProjectSummaryWithClient | null;
}

export interface ClientSubmittedEvidenceRecord {
  id: string;
  submission_ref: string;
  project_id: string;
  client_id: string;
  work_package_id?: string | null;
  area_label: string;
  floor_level?: string | null;
  category: ClientSubmissionCategory;
  title: string;
  description: string;
  urgency: 'low' | 'normal' | 'high' | 'urgent';
  attachments: StoredMediaAsset[];
  is_confidential: boolean;
  subject_user_id?: string | null;
  subject_description?: string | null;
  submitted_by: string;
  submitted_by_contact_id?: string | null;
  submitted_by_name?: string | null;
  workflow_status: ClientSubmissionStatus;
  assigned_reviewer_id?: string | null;
  assigned_reviewer_name?: string | null;
  internal_review_notes?: string | null;
  client_response_note?: string | null;
  resolution_summary?: string | null;
  related_request_id?: string | null;
  related_incident_id?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
  project?: ProjectSummaryWithClient | null;
}

export interface ProjectAudienceContact {
  contact_id: string;
  full_name: string;
  email: string;
  party_role: string;
  is_primary_contact: boolean;
}

// ==============================================================================
// LABELS & STATUS CONFIG
// ==============================================================================
export const EVIDENCE_CATEGORY_LABELS: Record<EvidenceCategory, string> = {
  site_progress: 'Site Progress',
  prework_substrate: 'Pre-Work Substrate Condition',
  surface_preparation: 'Surface Preparation',
  installation_finish: 'Installation & Finish',
  quality_checkpoint: 'Quality Checkpoint',
  snag_rectification: 'Snag & Rectification',
  completion_handover: 'Completion & Handover',
  material_delivery: 'Material Delivery Check',
  site_condition: 'General Site Condition',
};

export const WORKFLOW_STATUS_META: Record<
  EvidenceWorkflowStatus,
  { label: string; tone: 'amber' | 'emerald' | 'rose' | 'sky' | 'slate' }
> = {
  internal_pending_verification: { label: 'Internal · Pending QC Verification', tone: 'amber' },
  qc_verified: { label: 'QC Verified · Ready for Release Review', tone: 'sky' },
  qc_rejected: { label: 'QC Rejected · Internal Only', tone: 'rose' },
  additional_evidence_requested: { label: 'Additional Evidence Requested', tone: 'amber' },
  corrective_work_requested: { label: 'Corrective Work Required', tone: 'rose' },
  released_to_client: { label: 'Released to Client Portal', tone: 'emerald' },
  withdrawn_from_client: { label: 'Withdrawn from Client View', tone: 'slate' },
  archived: { label: 'Archived Internal Record', tone: 'slate' },
};

export const QC_DECISION_META: Record<
  EvidenceVerificationDecision,
  { label: string; tone: 'emerald' | 'rose' | 'amber' }
> = {
  verified: { label: 'Verified (Pass)', tone: 'emerald' },
  rejected: { label: 'Rejected', tone: 'rose' },
  additional_evidence_requested: { label: 'Request Additional Evidence', tone: 'amber' },
  corrective_work_requested: { label: 'Request Corrective Work', tone: 'rose' },
};

export const RELEASE_STATUS_META: Record<
  ClientReleaseStatus,
  { label: string; tone: 'emerald' | 'sky' | 'slate' | 'amber' | 'rose' }
> = {
  released: { label: 'Released to Client', tone: 'emerald' },
  corrected: { label: 'Corrected & Re-Released', tone: 'sky' },
  withdrawn: { label: 'Withdrawn (Hidden from Client)', tone: 'slate' },
  returned_for_clarification: { label: 'Returned for Clarification', tone: 'amber' },
  rejected_for_release: { label: 'Rejected for Client Release', tone: 'rose' },
};

export const AUDIENCE_SCOPE_LABELS: Record<ClientReleaseAudienceScope, string> = {
  all_authorized_clients: 'All Authorized Project Client Contacts',
  client_and_partner: 'Client & Main Contractor / Partner Contacts',
  primary_client_only: 'Primary Client / Authorized Signatories Only',
  selected_contacts: 'Specific Selected Project Contacts',
};

export const CLIENT_SUBMISSION_CATEGORY_LABELS: Record<ClientSubmissionCategory, string> = {
  site_concern: 'Site Observation / Concern',
  workmanship_issue: 'Workmanship Quality Issue',
  material_issue: 'Material or Finish Discrepancy',
  defect_snag: 'Defect / Snag Report',
  damage_report: 'Damage Incident Report',
  clarification_request: 'Technical Clarification Request',
  confidential_complaint: 'Confidential Management Complaint',
  supporting_evidence: 'Supporting Client Evidence',
};

export const CLIENT_SUBMISSION_STATUS_META: Record<
  ClientSubmissionStatus,
  { label: string; tone: 'amber' | 'sky' | 'emerald' | 'rose' | 'slate' }
> = {
  client_submitted: { label: 'Submitted by Client', tone: 'sky' },
  received: { label: 'Received by Davejoe', tone: 'sky' },
  under_internal_review: { label: 'Under Internal Review', tone: 'amber' },
  technical_review: { label: 'Technical / QC Review', tone: 'amber' },
  clarification_requested: { label: 'Clarification Requested', tone: 'rose' },
  action_required: { label: 'Action Required', tone: 'rose' },
  resolved: { label: 'Resolved', tone: 'emerald' },
  closed: { label: 'Closed', tone: 'slate' },
};

// ==============================================================================
// PURE SECURITY & WORKFLOW VALIDATION HELPERS (ALSO VERIFIED IN TESTS)
// ==============================================================================
const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTERNAL_URL_OR_SCHEME_RE = /^(?:https?:|data:|blob:|javascript:|file:)/i;
const PARTNER_ONLY_PARTY_ROLES = new Set(['main_contractor', 'subcontractor']);

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/pdf',
] as const;

export const MAX_EVIDENCE_FILE_BYTES = 52_428_800; // 50 MB

const GLOBAL_OVERSIGHT_ROLES = new Set(['management', 'executive_director', 'admin']);

function isActorProjectAssigned(params: {
  roleKey?: string | null;
  targetProjectId?: string | null;
  assignedProjectIds?: string[];
  isProjectAssigned?: boolean;
}): boolean {
  const normalizedRole = String(params.roleKey || '').toLowerCase();
  if (GLOBAL_OVERSIGHT_ROLES.has(normalizedRole)) {
    return true;
  }
  if (typeof params.isProjectAssigned === 'boolean') {
    return params.isProjectAssigned;
  }
  if (Array.isArray(params.assignedProjectIds)) {
    return Boolean(
      params.targetProjectId && params.assignedProjectIds.includes(params.targetProjectId)
    );
  }
  return false;
}

export function canActorVerifyEvidence(params: {
  roleKey?: string | null;
  hasVerifyPermission?: boolean;
  actorUserId?: string | null;
  submittedByUserId?: string | null;
  targetProjectId?: string | null;
  assignedProjectIds?: string[];
  isProjectAssigned?: boolean;
}): { allowed: boolean; reason?: string } {
  const {
    roleKey,
    hasVerifyPermission,
    actorUserId,
    submittedByUserId,
    targetProjectId,
    assignedProjectIds,
    isProjectAssigned,
  } = params;
  if (!actorUserId) {
    return { allowed: false, reason: 'Authentication required.' };
  }
  const normalizedRole = String(roleKey || '').toLowerCase();
  const roleEligible =
    hasVerifyPermission !== undefined
      ? Boolean(hasVerifyPermission)
      : normalizedRole === 'technical' ||
        normalizedRole === 'management' ||
        normalizedRole === 'executive_director';

  if (!roleEligible) {
    return {
      allowed: false,
      reason: 'You do not hold evidence QC verification permission.',
    };
  }
  if (
    !isActorProjectAssigned({
      roleKey: normalizedRole,
      targetProjectId,
      assignedProjectIds,
      isProjectAssigned,
    })
  ) {
    return {
      allowed: false,
      reason: 'Technical/QC personnel may only verify evidence for currently assigned projects.',
    };
  }
  // Admin, Management / CEO and Executive Director have explicit oversight authority.
  // They may approve evidence they uploaded themselves; all other reviewer roles
  // remain subject to the standard separation-of-duties restriction.
  if (
    !GLOBAL_OVERSIGHT_ROLES.has(normalizedRole) &&
    submittedByUserId &&
    actorUserId === submittedByUserId
  ) {
    return {
      allowed: false,
      reason: 'Separation of duties: You cannot verify evidence that you uploaded yourself.',
    };
  }
  return { allowed: true };
}

export function canActorReleaseEvidence(params: {
  roleKey?: string | null;
  hasReleasePermission?: boolean;
  evidenceStatus: EvidenceWorkflowStatus;
  actorUserId?: string | null;
  submittedByUserId?: string | null;
  targetProjectId?: string | null;
  assignedProjectIds?: string[];
  isProjectAssigned?: boolean;
}): { allowed: boolean; reason?: string } {
  const {
    roleKey,
    hasReleasePermission,
    evidenceStatus,
    actorUserId,
    submittedByUserId,
    targetProjectId,
    assignedProjectIds,
    isProjectAssigned,
  } = params;
  if (!actorUserId) {
    return { allowed: false, reason: 'Authentication required.' };
  }
  const normalizedRole = String(roleKey || '').toLowerCase();
  if (normalizedRole === 'supervisor' && !hasReleasePermission) {
    return {
      allowed: false,
      reason: 'Site Supervisors cannot release evidence to the Client Portal.',
    };
  }
  const roleEligible =
    hasReleasePermission !== undefined
      ? Boolean(hasReleasePermission)
      : GLOBAL_OVERSIGHT_ROLES.has(normalizedRole);

  if (!roleEligible) {
    return {
      allowed: false,
      reason: 'Only authorized client release personnel may publish evidence to clients.',
    };
  }
  if (
    !GLOBAL_OVERSIGHT_ROLES.has(normalizedRole) &&
    (isProjectAssigned === false ||
      (Array.isArray(assignedProjectIds) &&
        (!targetProjectId || !assignedProjectIds.includes(targetProjectId))))
  ) {
    return {
      allowed: false,
      reason: 'You are not assigned to this project to manage client releases.',
    };
  }
  if (submittedByUserId && actorUserId === submittedByUserId) {
    return {
      allowed: false,
      reason: 'Separation of duties: Uploaders cannot authorize release of their own evidence.',
    };
  }
  if (evidenceStatus !== 'qc_verified') {
    return {
      allowed: false,
      reason: 'Only QC-verified evidence may be released to the Client Portal.',
    };
  }
  return { allowed: true };
}

export function canActorManageClientRelease(params: {
  actorUserId?: string | null;
  submittedByUserId?: string | null;
  hasReleasePermission: boolean;
}): { allowed: boolean; reason?: string } {
  const { actorUserId, submittedByUserId, hasReleasePermission } = params;

  if (!actorUserId) {
    return { allowed: false, reason: 'Authentication required.' };
  }
  if (!hasReleasePermission) {
    return {
      allowed: false,
      reason: 'Only authorised client release personnel may modify client releases.',
    };
  }
  if (submittedByUserId && actorUserId === submittedByUserId) {
    return {
      allowed: false,
      reason:
        'Separation of duties: A different authorised release officer must correct or withdraw evidence you uploaded.',
    };
  }

  return { allowed: true };
}

export function canActorReviewClientSubmission(params: {
  roleKey?: string | null;
  hasReviewPermission?: boolean;
  hasVerifyPermission?: boolean;
  actorUserId?: string | null;
  subjectUserId?: string | null;
  assignedReviewerId?: string | null;
  isConfidential?: boolean;
  targetProjectId?: string | null;
  assignedProjectIds?: string[];
  isProjectAssigned?: boolean;
}): { allowed: boolean; reason?: string } {
  const {
    roleKey,
    hasReviewPermission,
    hasVerifyPermission,
    actorUserId,
    subjectUserId,
    assignedReviewerId,
    isConfidential,
    targetProjectId,
    assignedProjectIds,
    isProjectAssigned,
  } = params;
  if (!actorUserId) {
    return { allowed: false, reason: 'Authentication required.' };
  }
  if (subjectUserId && actorUserId === subjectUserId) {
    return {
      allowed: false,
      reason: 'Conflict of interest: You cannot review a concern or complaint naming yourself.',
    };
  }

  const normalizedRole = String(roleKey || '').toLowerCase();
  const isLeadership = normalizedRole === 'management' || normalizedRole === 'executive_director';

  if (isConfidential) {
    if (isLeadership || (assignedReviewerId && assignedReviewerId === actorUserId)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason:
        'Confidential submissions are restricted to Management Leadership or the assigned independent reviewer.',
    };
  }

  const hasExplicitPermissionInputs =
    hasReviewPermission !== undefined || hasVerifyPermission !== undefined;

  const roleEligible = hasExplicitPermissionInputs
    ? Boolean(hasReviewPermission) ||
      Boolean(hasVerifyPermission) ||
      Boolean(assignedReviewerId && assignedReviewerId === actorUserId)
    : GLOBAL_OVERSIGHT_ROLES.has(normalizedRole) ||
      normalizedRole === 'technical' ||
      Boolean(assignedReviewerId && assignedReviewerId === actorUserId);

  if (!roleEligible) {
    return {
      allowed: false,
      reason: 'You do not hold authority to review client submissions.',
    };
  }

  if (
    !isActorProjectAssigned({
      roleKey: normalizedRole,
      targetProjectId,
      assignedProjectIds,
      isProjectAssigned,
    })
  ) {
    return {
      allowed: false,
      reason:
        'Technical/QC personnel may only review client submissions for currently assigned projects.',
    };
  }

  return { allowed: true };
}

export function isClientVisibleRelease(
  release: Pick<
    EvidenceClientReleaseRecord,
    'project_id' | 'is_active_release' | 'release_status' | 'audience_scope' | 'target_contact_ids'
  >,
  viewer: {
    authorizedProjectIds: string[];
    contactId?: string | null;
    isPrimaryContact?: boolean;
    authorityLevel?: number;
    partyRole?: string | null;
  }
): boolean {
  if (!release.is_active_release) return false;
  if (release.release_status !== 'released' && release.release_status !== 'corrected') return false;
  if (!viewer.authorizedProjectIds.includes(release.project_id)) return false;

  const normalizedPartyRole = String(viewer.partyRole || 'owner').toLowerCase();

  if (release.audience_scope === 'client_and_partner') {
    return true;
  }
  if (release.audience_scope === 'all_authorized_clients') {
    return !PARTNER_ONLY_PARTY_ROLES.has(normalizedPartyRole);
  }
  if (release.audience_scope === 'primary_client_only') {
    return Boolean(
      viewer.isPrimaryContact ||
        (viewer.authorityLevel ?? 1) >= 3 ||
        normalizedPartyRole === 'owner' ||
        normalizedPartyRole === 'diaspora_owner' ||
        normalizedPartyRole === 'corporate_client'
    );
  }
  if (release.audience_scope === 'selected_contacts') {
    return Boolean(
      viewer.contactId && (release.target_contact_ids || []).includes(viewer.contactId)
    );
  }
  return false;
}

export function validateEvidenceStoragePath(params: {
  bucketId: AnyEvidenceBucketId;
  storagePath: string;
  projectId: string;
  secondSegmentUuid?: string;
}): boolean {
  const { bucketId, storagePath, projectId, secondSegmentUuid } = params;
  if (
    !storagePath ||
    storagePath.startsWith('/') ||
    storagePath.includes('..') ||
    EXTERNAL_URL_OR_SCHEME_RE.test(storagePath)
  ) {
    return false;
  }
  if (!UUID_SEGMENT_RE.test(projectId)) return false;
  const parts = storagePath.split('/');
  if (parts.length < 3) return false;
  if (parts[0] !== projectId) return false;

  if (bucketId === INTERNAL_EVIDENCE_BUCKET || bucketId === CONFIDENTIAL_CASE_EVIDENCE_BUCKET) {
    if (!secondSegmentUuid || !UUID_SEGMENT_RE.test(secondSegmentUuid)) return false;
    return parts[1] === secondSegmentUuid && parts.length >= (bucketId === CONFIDENTIAL_CASE_EVIDENCE_BUCKET ? 4 : 3);
  }
  if (bucketId === RELEASED_EVIDENCE_BUCKET) {
    if (!secondSegmentUuid || !UUID_SEGMENT_RE.test(secondSegmentUuid)) return false;
    return parts[1] === secondSegmentUuid;
  }
  return bucketId === CLIENT_PORTAL_EVIDENCE_BUCKET;
}

function validateCuratedUploadFile(file: File): void {
  if (!file || typeof file.size !== 'number' || file.size <= 0 || file.size > MAX_EVIDENCE_FILE_BYTES) {
    throw new Error(
      `Curated file "${file?.name || 'attachment'}" must be between 1 byte and 50 MB.`
    );
  }
  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_EVIDENCE_MIME_TYPES.includes(mime as (typeof ALLOWED_EVIDENCE_MIME_TYPES)[number])) {
    throw new Error(
      `Unsupported file type "${mime || 'unknown'}" for "${file.name}". Only approved photo, video, and PDF formats are allowed.`
    );
  }
}

export function generateUuidClientSide(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC-4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'evidence_file';
}

function formatUploadActorPathError(err: unknown, fallback: string): Error {
  return new Error(sanitizeClientPortalError(err, fallback));
}

const SIGNED_URL_CACHE = new Map<string, { url: string; expiresAt: number }>();

// ==============================================================================
// SERVICE LAYER
// ==============================================================================
export const EvidenceWorkflowService = {
  // ----------------------------------------------------------------------------
  // PRIVATE STORAGE UPLOADERS & SIGNED URL ACCESS
  // ----------------------------------------------------------------------------
  async uploadInternalEvidenceFiles(
    projectId: string,
    userId: string,
    files: File[],
    actorName?: string
  ): Promise<StoredMediaAsset[]> {
    const uploaded: StoredMediaAsset[] = [];
    for (const file of files) {
      const safeName = sanitizeFilename(file.name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = `${projectId}/${userId}/${unique}_${safeName}`;
      const { error } = await supabase.storage
        .from(INTERNAL_EVIDENCE_BUCKET)
        .upload(storagePath, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        });
      if (error) {
        throw formatUploadActorPathError(
          error,
          `Unable to upload "${file.name}" to the internal evidence vault.`
        );
      }
      uploaded.push({
        bucket_id: INTERNAL_EVIDENCE_BUCKET,
        storage_path: storagePath,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        file_size_bytes: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
      });
    }
    return uploaded;
  },

  async uploadClientSubmissionFiles(
    projectId: string,
    userId: string,
    files: File[],
    isConfidential: boolean,
    actorName?: string
  ): Promise<StoredMediaAsset[]> {
    const bucketId = isConfidential ? CONFIDENTIAL_CASE_EVIDENCE_BUCKET : CLIENT_PORTAL_EVIDENCE_BUCKET;
    const uploaded: StoredMediaAsset[] = [];

    for (const file of files) {
      const safeName = sanitizeFilename(file.name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = isConfidential
        ? `${projectId}/${userId}/client-concerns/${unique}_${safeName}`
        : `${projectId}/client-submissions/${userId}_${unique}_${safeName}`;

      const { error } = await supabase.storage.from(bucketId).upload(storagePath, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });
      if (error) {
        throw formatUploadActorPathError(
          error,
          `Unable to upload "${file.name}" to secure project storage.`
        );
      }
      uploaded.push({
        bucket_id: bucketId,
        storage_path: storagePath,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        file_size_bytes: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
      });
    }
    return uploaded;
  },

  async promoteMediaToReleasedBucket(params: {
    projectId: string;
    releaseId: string;
    evidence: Pick<ProjectEvidenceRecord, 'id' | 'project_id' | 'media_items'> & {
      workflow_status?: EvidenceWorkflowStatus;
      submitted_by?: string;
    };
    additionalEvidenceRecords?: (Pick<ProjectEvidenceRecord, 'id' | 'project_id' | 'media_items'> & {
      workflow_status?: EvidenceWorkflowStatus;
      submitted_by?: string;
    })[];
    selectedAssets: StoredMediaAsset[];
    extraFiles?: File[];
    actorName?: string;
    actorUserId?: string | null;
  }): Promise<StoredMediaAsset[]> {
    const {
      projectId,
      releaseId,
      evidence,
      additionalEvidenceRecords = [],
      selectedAssets,
      extraFiles = [],
      actorName,
      actorUserId,
    } = params;

    if (!evidence || evidence.project_id !== projectId) {
      throw new Error('Selected internal evidence record does not match the target project.');
    }
    if (!UUID_SEGMENT_RE.test(projectId) || !UUID_SEGMENT_RE.test(releaseId)) {
      throw new Error('Invalid project or release identifier for media promotion.');
    }
    if (selectedAssets.length === 0 && extraFiles.length === 0) {
      throw new Error('At least one verified internal asset or curated file is required for release.');
    }

    const candidateRecords = [evidence, ...additionalEvidenceRecords];
    const allowedPathToRecordId = new Map<string, string>();

    for (const rec of candidateRecords) {
      if (!rec || rec.project_id !== projectId) {
        throw new Error('All bundled evidence records must belong strictly to the target project.');
      }
      if (
        rec.workflow_status &&
        rec.workflow_status !== 'qc_verified' &&
        rec.workflow_status !== 'released_to_client'
      ) {
        throw new Error('Only QC-verified project evidence may be promoted to the Client Portal.');
      }
      if (actorUserId && rec.submitted_by && rec.submitted_by === actorUserId) {
        throw new Error(
          'Separation of duties: You cannot release media from evidence records that you uploaded yourself.'
        );
      }
      for (const item of rec.media_items || []) {
        if (
          item.bucket_id === INTERNAL_EVIDENCE_BUCKET &&
          typeof item.storage_path === 'string' &&
          item.storage_path.trim() !== ''
        ) {
          allowedPathToRecordId.set(item.storage_path, rec.id);
        }
      }
    }

    // Pre-validate every asset & curated file synchronously BEFORE touching storage
    for (const asset of selectedAssets) {
      const sourcePath = String(asset?.storage_path || '').trim();
      const sourceBucket = String(asset?.bucket_id || '').trim();
      if (
        !sourcePath ||
        sourcePath.startsWith('/') ||
        sourcePath.includes('..') ||
        EXTERNAL_URL_OR_SCHEME_RE.test(sourcePath)
      ) {
        throw new Error(
          `Rejected release media "${asset?.file_name || 'asset'}": invalid or external storage path.`
        );
      }
      if (sourceBucket !== INTERNAL_EVIDENCE_BUCKET) {
        throw new Error(
          `Rejected release media "${asset?.file_name || 'asset'}": only internal-site-evidence assets can be promoted during release.`
        );
      }
      const pathParts = sourcePath.split('/');
      if (
        pathParts.length < 3 ||
        pathParts[0] !== projectId ||
        !UUID_SEGMENT_RE.test(pathParts[1] || '')
      ) {
        throw new Error(
          `Rejected release media "${asset?.file_name || 'asset'}": storage path must be scoped to project ${projectId}.`
        );
      }
      if (!allowedPathToRecordId.has(sourcePath)) {
        throw new Error(
          `Rejected release media "${asset?.file_name || 'asset'}": asset does not belong to the selected verified project_evidence record(s).`
        );
      }
    }

    for (const file of extraFiles) {
      validateCuratedUploadFile(file);
    }

    const releasedItems: StoredMediaAsset[] = [];

    for (const asset of selectedAssets) {
      const matchedSourceEvidenceId =
        allowedPathToRecordId.get(asset.storage_path) || asset.source_evidence_id || evidence.id;

      const { data: blob, error: dlErr } = await supabase.storage
        .from(INTERNAL_EVIDENCE_BUCKET)
        .download(asset.storage_path);
      if (dlErr || !blob) {
        throw formatUploadActorPathError(
          dlErr,
          `Unable to prepare "${asset.file_name}" for client release.`
        );
      }
      const safeName = sanitizeFilename(asset.file_name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const destPath = `${projectId}/${releaseId}/${unique}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from(RELEASED_EVIDENCE_BUCKET)
        .upload(destPath, blob, {
          contentType: asset.mime_type || blob.type || 'application/octet-stream',
          upsert: false,
        });
      if (upErr) {
        throw formatUploadActorPathError(
          upErr,
          `Unable to store curated release asset "${asset.file_name}".`
        );
      }
      releasedItems.push({
        bucket_id: RELEASED_EVIDENCE_BUCKET,
        storage_path: destPath,
        file_name: asset.file_name,
        mime_type: asset.mime_type || blob.type || 'application/octet-stream',
        file_size_bytes: asset.file_size_bytes ?? blob.size,
        caption: asset.caption,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
        source_type: 'promoted_internal_evidence',
        source_bucket_id: INTERNAL_EVIDENCE_BUCKET,
        source_storage_path: asset.storage_path,
        source_evidence_id: matchedSourceEvidenceId,
      });
    }

    for (const file of extraFiles) {
      const safeName = sanitizeFilename(file.name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const destPath = `${projectId}/${releaseId}/${unique}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from(RELEASED_EVIDENCE_BUCKET)
        .upload(destPath, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        });
      if (upErr) {
        throw formatUploadActorPathError(
          upErr,
          `Unable to upload curated release file "${file.name}".`
        );
      }
      releasedItems.push({
        bucket_id: RELEASED_EVIDENCE_BUCKET,
        storage_path: destPath,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        file_size_bytes: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
        source_type: 'curated_release_upload',
        source_bucket_id: RELEASED_EVIDENCE_BUCKET,
        source_evidence_id: evidence.id,
      });
    }

    return releasedItems;
  },

  async copyPriorReleasedMediaForCorrection(params: {
    projectId: string;
    newReleaseId: string;
    priorRelease: Pick<
      EvidenceClientReleaseRecord,
      'id' | 'project_id' | 'evidence_id' | 'client_media_items'
    >;
    keptReleasedMedia: StoredMediaAsset[];
    extraFiles?: File[];
    actorName?: string;
  }): Promise<StoredMediaAsset[]> {
    const {
      projectId,
      newReleaseId,
      priorRelease,
      keptReleasedMedia,
      extraFiles = [],
      actorName,
    } = params;

    if (!priorRelease || priorRelease.project_id !== projectId) {
      throw new Error('Prior release record does not belong to this project.');
    }
    if (!UUID_SEGMENT_RE.test(projectId) || !UUID_SEGMENT_RE.test(newReleaseId)) {
      throw new Error('Invalid project or release identifier for release correction.');
    }
    if (keptReleasedMedia.length === 0 && extraFiles.length === 0) {
      throw new Error('At least one curated media file is required for a corrected release.');
    }

    const allowedPriorPaths = new Set(
      (priorRelease.client_media_items || [])
        .filter(
          (item) =>
            item.bucket_id === RELEASED_EVIDENCE_BUCKET &&
            typeof item.storage_path === 'string' &&
            item.storage_path.trim() !== ''
        )
        .map((item) => item.storage_path)
    );

    for (const asset of keptReleasedMedia) {
      const sourcePath = String(asset?.storage_path || '').trim();
      const sourceBucket = String(asset?.bucket_id || '').trim();
      if (
        !sourcePath ||
        sourcePath.startsWith('/') ||
        sourcePath.includes('..') ||
        EXTERNAL_URL_OR_SCHEME_RE.test(sourcePath)
      ) {
        throw new Error(
          `Rejected correction media "${asset?.file_name || 'asset'}": invalid or external storage path.`
        );
      }
      if (sourceBucket !== RELEASED_EVIDENCE_BUCKET) {
        throw new Error(
          `Rejected correction media "${asset?.file_name || 'asset'}": carried-over assets must come from released-client-evidence.`
        );
      }
      if (
        !validateEvidenceStoragePath({
          bucketId: RELEASED_EVIDENCE_BUCKET,
          storagePath: sourcePath,
          projectId,
          secondSegmentUuid: priorRelease.id,
        }) ||
        !allowedPriorPaths.has(sourcePath)
      ) {
        throw new Error(
          `Rejected correction media "${asset?.file_name || 'asset'}": asset does not belong to the superseded prior release.`
        );
      }
    }

    for (const file of extraFiles) {
      validateCuratedUploadFile(file);
    }

    const updatedItems: StoredMediaAsset[] = [];

    for (const asset of keptReleasedMedia) {
      const { data: blob, error: dlErr } = await supabase.storage
        .from(RELEASED_EVIDENCE_BUCKET)
        .download(asset.storage_path);
      if (dlErr || !blob) {
        throw formatUploadActorPathError(
          dlErr,
          `Unable to carry over "${asset.file_name}" into the corrected release.`
        );
      }
      const safeName = sanitizeFilename(asset.file_name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const destPath = `${projectId}/${newReleaseId}/${unique}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from(RELEASED_EVIDENCE_BUCKET)
        .upload(destPath, blob, {
          contentType: asset.mime_type || blob.type || 'application/octet-stream',
          upsert: false,
        });
      if (upErr) {
        throw formatUploadActorPathError(
          upErr,
          `Unable to store corrected release asset "${asset.file_name}".`
        );
      }
      updatedItems.push({
        bucket_id: RELEASED_EVIDENCE_BUCKET,
        storage_path: destPath,
        file_name: asset.file_name,
        mime_type: asset.mime_type || blob.type || 'application/octet-stream',
        file_size_bytes: asset.file_size_bytes ?? blob.size,
        caption: asset.caption,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
        source_type: 'corrected_prior_release',
        source_bucket_id: RELEASED_EVIDENCE_BUCKET,
        source_storage_path: asset.storage_path,
        source_evidence_id: priorRelease.evidence_id,
      });
    }

    for (const file of extraFiles) {
      const safeName = sanitizeFilename(file.name);
      const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const destPath = `${projectId}/${newReleaseId}/${unique}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from(RELEASED_EVIDENCE_BUCKET)
        .upload(destPath, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        });
      if (upErr) {
        throw formatUploadActorPathError(
          upErr,
          `Unable to upload corrected release file "${file.name}".`
        );
      }
      updatedItems.push({
        bucket_id: RELEASED_EVIDENCE_BUCKET,
        storage_path: destPath,
        file_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        file_size_bytes: file.size,
        uploaded_at: new Date().toISOString(),
        uploaded_by_name: actorName,
        source_type: 'curated_release_upload',
        source_bucket_id: RELEASED_EVIDENCE_BUCKET,
        source_evidence_id: priorRelease.evidence_id,
      });
    }

    return updatedItems;
  },

  async getSignedMediaUrl(
    bucketId: string | undefined,
    storagePath: string,
    expiresInSeconds: number = 3600
  ): Promise<string | null> {
    if (!storagePath) return null;
    const bucket = bucketId || CLIENT_PORTAL_EVIDENCE_BUCKET;
    const cacheKey = `${bucket}:${storagePath}`;
    const cached = SIGNED_URL_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      return cached.url;
    }

    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) return null;

    if (SIGNED_URL_CACHE.size >= 500) {
      const firstKey = SIGNED_URL_CACHE.keys().next().value;
      if (firstKey) SIGNED_URL_CACHE.delete(firstKey);
    }
    SIGNED_URL_CACHE.set(cacheKey, {
      url: data.signedUrl,
      expiresAt: Date.now() + expiresInSeconds * 1000,
    });
    return data.signedUrl;
  },

  // ----------------------------------------------------------------------------
  // INTERNAL QUERIES
  // ----------------------------------------------------------------------------
  async fetchProjectEvidenceRegister(projectId?: string): Promise<ProjectEvidenceRecord[]> {
    let q = supabase
      .from('project_evidence')
      .select('*, project:projects(id, project_code, name, client_id, client:clients(id, name, company_name))')
      .order('created_at', { ascending: false });
    if (projectId) q = q.eq('project_id', projectId);

    const { data, error } = await q;
    if (error) throw new Error(sanitizeClientPortalError(error, 'Unable to load internal evidence register.'));
    return (data || []) as ProjectEvidenceRecord[];
  },

  async fetchProjectVerificationRecords(projectId?: string): Promise<EvidenceVerificationRecord[]> {
    let q = supabase
      .from('evidence_verification_records')
      .select('*')
      .order('reviewed_at', { ascending: false });
    if (projectId) q = q.eq('project_id', projectId);

    const { data, error } = await q;
    if (error) throw new Error(sanitizeClientPortalError(error, 'Unable to load QC verification records.'));
    return (data || []) as EvidenceVerificationRecord[];
  },

  async fetchClientReleasesInternal(projectId?: string): Promise<EvidenceClientReleaseRecord[]> {
    let q = supabase
      .from('evidence_client_releases')
      .select('*, project:projects(id, project_code, name, client_id, client:clients(id, name, company_name))')
      .order('released_at', { ascending: false });
    if (projectId) q = q.eq('project_id', projectId);

    const { data, error } = await q;
    if (error) throw new Error(sanitizeClientPortalError(error, 'Unable to load client release log.'));
    return (data || []) as EvidenceClientReleaseRecord[];
  },

  async fetchClientSubmissionsInternal(projectId?: string): Promise<ClientSubmittedEvidenceRecord[]> {
    let q = supabase
      .from('client_submitted_evidence')
      .select('*, project:projects(id, project_code, name, client_id, client:clients(id, name, company_name))')
      .order('created_at', { ascending: false });
    if (projectId) q = q.eq('project_id', projectId);

    const { data, error } = await q;
    if (error) throw new Error(sanitizeClientPortalError(error, 'Unable to load client submissions.'));
    return (data || []) as ClientSubmittedEvidenceRecord[];
  },

  async fetchProjectContactsForAudience(projectId: string): Promise<ProjectAudienceContact[]> {
    const { data, error } = await supabase
      .from('client_project_access')
      .select(
        'client_contact_id, party_role, client:clients(portal_enabled), contact:client_contacts(id, full_name, email, party_role, is_primary_contact, is_active)'
      )
      .eq('project_id', projectId)
      .eq('is_active', true)
      .is('revoked_at', null);

    if (error) return [];
    const out: ProjectAudienceContact[] = [];
    for (const row of data || []) {
      const c = (row as any).contact;
      const clientRow = (row as any).client;
      if (!c || c.is_active === false || clientRow?.portal_enabled === false) continue;
      out.push({
        contact_id: c.id,
        full_name: c.full_name,
        email: c.email,
        party_role: (row as any).party_role || c.party_role || 'owner',
        is_primary_contact: Boolean(c.is_primary_contact),
      });
    }
    return out;
  },

  async fetchProjectWorkPackagesLight(
    projectId: string
  ): Promise<{ id: string; package_code: string; title: string; floor_level?: string | null }[]> {
    const { data } = await supabase
      .from('project_work_packages')
      .select('id, package_code, title, floor_level')
      .eq('project_id', projectId)
      .order('package_code', { ascending: true });
    return (data || []) as { id: string; package_code: string; title: string; floor_level?: string | null }[];
  },

  async fetchWorkPackagesDirectory(
    projectId?: string
  ): Promise<{ id: string; project_id: string; package_code: string; title: string; floor_level?: string | null }[]> {
    let q = supabase
      .from('project_work_packages')
      .select('id, project_id, package_code, title, floor_level')
      .order('package_code', { ascending: true });
    if (projectId) q = q.eq('project_id', projectId);
    const { data } = await q;
    return (data || []) as {
      id: string;
      project_id: string;
      package_code: string;
      title: string;
      floor_level?: string | null;
    }[];
  },

  async fetchProjectTechnicalInspectionsLight(
    projectId: string
  ): Promise<{ id: string; inspection_type: string; status: string; scheduled_date?: string | null }[]> {
    const { data } = await supabase
      .from('technical_inspections')
      .select('id, inspection_type, status, scheduled_date')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(40);
    return (data || []) as { id: string; inspection_type: string; status: string; scheduled_date?: string | null }[];
  },

  async fetchInternalStaffForSubjectSelection(
    projectId?: string
  ): Promise<{ id: string; display_name: string; role_label: string }[]> {
    // Minimal profile directory for naming a staff subject in confidential complaints
    if (projectId) {
      const { data: members } = await supabase
        .from('project_members')
        .select('user_id, role_on_project, profile:profiles(id, display_name, first_name, last_name)')
        .eq('project_id', projectId);
      if (members && members.length > 0) {
        return members
          .map((m: any) => {
            const p = m.profile;
            if (!p?.id) return null;
            const name =
              p.display_name || [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Site Staff';
            return { id: p.id, display_name: name, role_label: m.role_on_project || 'Assigned Staff' };
          })
          .filter(Boolean) as { id: string; display_name: string; role_label: string }[];
      }
    }
    return [];
  },

  // ----------------------------------------------------------------------------
  // CLIENT PORTAL QUERIES (FAIL-CLOSED, STRICTLY RELEASED OR OWN SUBMISSIONS)
  // ----------------------------------------------------------------------------
  async fetchReleasedEvidenceForClient(projectId: string): Promise<EvidenceClientReleaseRecord[]> {
    const { data, error } = await supabase
      .from('evidence_client_releases')
      .select('*')
      .eq('project_id', projectId)
      .eq('is_active_release', true)
      .in('release_status', ['released', 'corrected'])
      .order('released_at', { ascending: false });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to load released project evidence.'));
    }
    return (data || []) as EvidenceClientReleaseRecord[];
  },

  async fetchClientSubmissionsForPortal(projectId: string): Promise<ClientSubmittedEvidenceRecord[]> {
    const { data, error } = await supabase
      .from('client_submitted_evidence')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to load your submitted concerns.'));
    }
    return (data || []) as ClientSubmittedEvidenceRecord[];
  },

  // ----------------------------------------------------------------------------
  // INTERNAL WORKFLOW MUTATIONS (RPC + AUDIT LOG)
  // ----------------------------------------------------------------------------
  async submitInternalEvidence(params: {
    projectId: string;
    areaLabel: string;
    title: string;
    mediaItems: StoredMediaAsset[];
    evidenceCategory: EvidenceCategory;
    constructionStage?: string | null;
    workPackageId?: string | null;
    areaCompletionId?: string | null;
    progressUpdateId?: string | null;
    floorLevel?: string | null;
    milestoneLabel?: string | null;
    workActivity?: string | null;
    internalNotes?: string | null;
    capturedAt?: string | null;
  }): Promise<ProjectEvidenceRecord> {
    const { data, error } = await supabase.rpc('submit_internal_evidence', {
      p_project_id: params.projectId,
      p_area_label: params.areaLabel,
      p_title: params.title,
      p_media_items: params.mediaItems,
      p_evidence_category: params.evidenceCategory,
      p_work_package_id: params.workPackageId || null,
      p_area_completion_id: params.areaCompletionId || null,
      p_progress_update_id: params.progressUpdateId || null,
      p_floor_level: params.floorLevel || null,
      p_milestone_label: params.milestoneLabel || null,
      p_work_activity: params.workActivity || null,
      p_internal_notes: params.internalNotes || null,
      p_captured_at: params.capturedAt || new Date().toISOString(),
      p_construction_stage: params.constructionStage || null,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit internal site evidence.'));
    }

    const row = data as ProjectEvidenceRecord;
    await AuditLogger.log({
      action: 'SUBMIT_INTERNAL_EVIDENCE',
      module: 'evidence_workflow',
      tableName: 'project_evidence',
      recordId: row?.id,
      newValues: {
        evidence_ref: row?.evidence_ref,
        project_id: params.projectId,
        construction_stage: params.constructionStage || row?.construction_stage || null,
        workflow_status: row?.workflow_status,
        media_count: params.mediaItems.length,
      },
    });
    return row;
  },

  async resubmitInternalEvidence(params: {
    evidenceId: string;
    newMediaItems: StoredMediaAsset[];
    resubmissionNotes: string;
  }): Promise<ProjectEvidenceRecord> {
    const { data, error } = await supabase.rpc('resubmit_internal_evidence', {
      p_evidence_id: params.evidenceId,
      p_new_media_items: params.newMediaItems,
      p_resubmission_notes: params.resubmissionNotes,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to resubmit corrective evidence.'));
    }

    const row = data as ProjectEvidenceRecord;
    await AuditLogger.log({
      action: 'RESUBMIT_INTERNAL_EVIDENCE',
      module: 'evidence_workflow',
      tableName: 'project_evidence',
      recordId: row?.id,
      newValues: {
        evidence_ref: row?.evidence_ref,
        current_version: row?.current_version,
        workflow_status: row?.workflow_status,
      },
    });
    return row;
  },

  async submitQcVerification(params: {
    evidenceId: string;
    decision: EvidenceVerificationDecision;
    findingsSummary: string;
    correctiveInstructions?: string;
    qcChecklist: QcChecklist;
    linkedInspectionId?: string | null;
    inspectionReference?: string | null;
    supportingAttachments?: StoredMediaAsset[];
  }): Promise<EvidenceVerificationRecord> {
    const { data, error } = await supabase.rpc('review_project_evidence_qc', {
      p_evidence_id: params.evidenceId,
      p_decision: params.decision,
      p_findings_summary: params.findingsSummary,
      p_corrective_instructions: params.correctiveInstructions || null,
      p_qc_checklist: params.qcChecklist,
      p_linked_inspection_id: params.linkedInspectionId || null,
      p_inspection_reference: params.inspectionReference || null,
      p_supporting_attachments: params.supportingAttachments || [],
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to record QC verification decision.'));
    }

    const row = data as EvidenceVerificationRecord;
    await AuditLogger.log({
      action: `QC_DECISION_${params.decision.toUpperCase()}`,
      module: 'evidence_workflow',
      tableName: 'evidence_verification_records',
      recordId: row?.id,
      newValues: {
        evidence_id: params.evidenceId,
        verification_ref: row?.verification_ref,
        decision: params.decision,
      },
    });
    return row;
  },

  async releaseVerifiedEvidenceToClient(params: {
    evidence: ProjectEvidenceRecord;
    additionalEvidenceRecords?: ProjectEvidenceRecord[];
    selectedInternalMedia: StoredMediaAsset[];
    extraCuratedFiles?: File[];
    clientFacingTitle: string;
    clientFacingDescription: string;
    audienceScope: ClientReleaseAudienceScope;
    targetContactIds?: string[];
    areaLabel?: string;
    floorLevel?: string;
    milestoneLabel?: string;
    workPackageLabel?: string;
    constructionStage?: string;
    workDate?: string;
    actorName?: string;
    actorUserId?: string | null;
  }): Promise<EvidenceClientReleaseRecord> {
    const releaseId = generateUuidClientSide();
    const clientMediaItems = await this.promoteMediaToReleasedBucket({
      projectId: params.evidence.project_id,
      releaseId,
      evidence: params.evidence,
      additionalEvidenceRecords: params.additionalEvidenceRecords || [],
      selectedAssets: params.selectedInternalMedia,
      extraFiles: params.extraCuratedFiles || [],
      actorName: params.actorName,
      actorUserId: params.actorUserId,
    });

    const additionalEvidenceIds = Array.from(
      new Set(
        clientMediaItems
          .map((item) => item.source_evidence_id)
          .filter((id): id is string => Boolean(id && id !== params.evidence.id))
      )
    );

    const effectiveStage =
      params.constructionStage?.trim() ||
      params.evidence.construction_stage ||
      inferConstructionStage(params.evidence.evidence_category, params.milestoneLabel || params.evidence.milestone_label);

    const effectiveWorkDate =
      params.workDate?.trim() ||
      (params.evidence.captured_at ? params.evidence.captured_at.slice(0, 10) : new Date().toISOString().slice(0, 10));

    const { data, error } = await supabase.rpc('release_verified_evidence_to_client', {
      p_release_id: releaseId,
      p_evidence_id: params.evidence.id,
      p_client_facing_title: params.clientFacingTitle,
      p_client_facing_description: params.clientFacingDescription,
      p_client_media_items: clientMediaItems,
      p_audience_scope: params.audienceScope,
      p_target_contact_ids:
        params.audienceScope === 'selected_contacts' ? params.targetContactIds || [] : [],
      p_area_label: params.areaLabel || params.evidence.area_label,
      p_floor_level: params.floorLevel || params.evidence.floor_level || null,
      p_milestone_label: params.milestoneLabel || params.evidence.milestone_label || null,
      p_work_package_label: params.workPackageLabel || null,
      p_construction_stage: effectiveStage || null,
      p_work_date: effectiveWorkDate || null,
      p_additional_evidence_ids: additionalEvidenceIds,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to release evidence to the Client Portal.'));
    }

    const row = data as EvidenceClientReleaseRecord;
    await AuditLogger.log({
      action: 'RELEASE_VERIFIED_EVIDENCE_TO_CLIENT',
      module: 'evidence_workflow',
      tableName: 'evidence_client_releases',
      recordId: row?.id,
      newValues: {
        release_ref: row?.release_ref,
        evidence_id: params.evidence.id,
        additional_evidence_ids: additionalEvidenceIds,
        construction_stage: effectiveStage,
        work_date: effectiveWorkDate,
        audience_scope: params.audienceScope,
        media_count: clientMediaItems.length,
      },
    });
    return row;
  },

  async returnOrRejectVerifiedEvidence(params: {
    evidenceId: string;
    action: 'returned_for_clarification' | 'rejected_for_release';
    reasonNote: string;
  }): Promise<EvidenceClientReleaseRecord> {
    const { data, error } = await supabase.rpc('reject_or_return_verified_evidence', {
      p_evidence_id: params.evidenceId,
      p_action: params.action,
      p_reason_note: params.reasonNote,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to process release return/rejection.'));
    }

    const row = data as EvidenceClientReleaseRecord;
    await AuditLogger.log({
      action: `RELEASE_${params.action.toUpperCase()}`,
      module: 'evidence_workflow',
      tableName: 'evidence_client_releases',
      recordId: row?.id,
      newValues: { evidence_id: params.evidenceId, reason: params.reasonNote },
    });
    return row;
  },

  async correctReleasedEvidence(params: {
    priorRelease: EvidenceClientReleaseRecord;
    reasonNote: string;
    clientFacingTitle: string;
    clientFacingDescription: string;
    keptReleasedMedia: StoredMediaAsset[];
    extraFiles?: File[];
    audienceScope?: ClientReleaseAudienceScope;
    targetContactIds?: string[];
    constructionStage?: string;
    workDate?: string;
    actorName?: string;
  }): Promise<EvidenceClientReleaseRecord> {
    const newReleaseId = generateUuidClientSide();
    const newMedia = await this.copyPriorReleasedMediaForCorrection({
      projectId: params.priorRelease.project_id,
      newReleaseId,
      priorRelease: params.priorRelease,
      keptReleasedMedia: params.keptReleasedMedia,
      extraFiles: params.extraFiles || [],
      actorName: params.actorName,
    });

    const nextScope = params.audienceScope || params.priorRelease.audience_scope;
    const { data, error } = await supabase.rpc('correct_or_withdraw_evidence_release', {
      p_prior_release_id: params.priorRelease.id,
      p_action: 'corrected',
      p_reason_note: params.reasonNote,
      p_new_release_id: newReleaseId,
      p_client_facing_title: params.clientFacingTitle,
      p_client_facing_description: params.clientFacingDescription,
      p_client_media_items: newMedia,
      p_audience_scope: nextScope,
      p_target_contact_ids:
        nextScope === 'selected_contacts'
          ? params.targetContactIds || params.priorRelease.target_contact_ids || []
          : [],
      p_construction_stage: params.constructionStage || params.priorRelease.construction_stage || null,
      p_work_date: params.workDate || params.priorRelease.work_date || null,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to publish corrected evidence release.'));
    }

    const row = data as EvidenceClientReleaseRecord;
    await AuditLogger.log({
      action: 'CORRECT_CLIENT_EVIDENCE_RELEASE',
      module: 'evidence_workflow',
      tableName: 'evidence_client_releases',
      recordId: row?.id,
      oldValues: { prior_release_id: params.priorRelease.id },
      newValues: { release_ref: row?.release_ref, reason_note: params.reasonNote },
    });
    return row;
  },

  async withdrawReleasedEvidence(params: {
    priorReleaseId: string;
    reasonNote: string;
  }): Promise<EvidenceClientReleaseRecord> {
    const { data, error } = await supabase.rpc('correct_or_withdraw_evidence_release', {
      p_prior_release_id: params.priorReleaseId,
      p_action: 'withdrawn',
      p_reason_note: params.reasonNote,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to withdraw client evidence release.'));
    }

    const row = data as EvidenceClientReleaseRecord;
    await AuditLogger.log({
      action: 'WITHDRAW_CLIENT_EVIDENCE_RELEASE',
      module: 'evidence_workflow',
      tableName: 'evidence_client_releases',
      recordId: row?.id,
      oldValues: { prior_release_id: params.priorReleaseId },
      newValues: { release_ref: row?.release_ref, reason_note: params.reasonNote },
    });
    return row;
  },

  // ----------------------------------------------------------------------------
  // CLIENT PORTAL & SUBMISSION TRIAGE MUTATIONS
  // ----------------------------------------------------------------------------
  async acknowledgeReleasedEvidence(releaseId: string, note?: string): Promise<void> {
    const { error } = await supabase
      .from('evidence_client_releases')
      .update({
        client_acknowledged: true,
        client_acknowledgement_note: note?.trim() || null,
      })
      .eq('id', releaseId);

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to acknowledge this project update.'));
    }

    await AuditLogger.log({
      action: 'CLIENT_ACKNOWLEDGE_RELEASED_EVIDENCE',
      module: 'evidence_workflow',
      tableName: 'evidence_client_releases',
      recordId: releaseId,
      newValues: { note: note?.trim() || null },
    });
  },

  async submitClientConcernEvidence(params: {
    projectId: string;
    areaLabel: string;
    category: ClientSubmissionCategory;
    title: string;
    description: string;
    urgency: 'low' | 'normal' | 'high' | 'urgent';
    attachments: StoredMediaAsset[];
    workPackageId?: string | null;
    floorLevel?: string | null;
    isConfidential?: boolean;
    subjectUserId?: string | null;
    subjectDescription?: string | null;
  }): Promise<ClientSubmittedEvidenceRecord> {
    const { data, error } = await supabase.rpc('submit_client_concern_evidence', {
      p_project_id: params.projectId,
      p_area_label: params.areaLabel,
      p_category: params.category,
      p_title: params.title,
      p_description: params.description,
      p_urgency: params.urgency,
      p_attachments: params.attachments,
      p_work_package_id: params.workPackageId || null,
      p_floor_level: params.floorLevel || null,
      p_is_confidential: Boolean(params.isConfidential || params.category === 'confidential_complaint'),
      p_subject_user_id: params.subjectUserId || null,
      p_subject_description: params.subjectDescription || null,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit your concern or evidence.'));
    }

    const row = data as ClientSubmittedEvidenceRecord;
    await AuditLogger.log({
      action: 'CLIENT_SUBMIT_CONCERN_EVIDENCE',
      module: 'evidence_workflow',
      tableName: 'client_submitted_evidence',
      recordId: row?.id,
      newValues: {
        submission_ref: row?.submission_ref,
        category: params.category,
        is_confidential: row?.is_confidential,
      },
    });
    return row;
  },

  async updateClientSubmissionStatus(params: {
    submissionId: string;
    workflowStatus: Exclude<ClientSubmissionStatus, 'client_submitted'>;
    internalReviewNotes?: string;
    clientResponseNote?: string;
    resolutionSummary?: string;
    assignedReviewerId?: string | null;
    relatedIncidentId?: string | null;
  }): Promise<ClientSubmittedEvidenceRecord> {
    const { data, error } = await supabase.rpc('update_client_submission_status', {
      p_submission_id: params.submissionId,
      p_workflow_status: params.workflowStatus,
      p_internal_review_notes: params.internalReviewNotes || null,
      p_client_response_note: params.clientResponseNote || null,
      p_resolution_summary: params.resolutionSummary || null,
      p_assigned_reviewer_id: params.assignedReviewerId || null,
      p_related_incident_id: params.relatedIncidentId || null,
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to update client submission status.'));
    }

    const row = data as ClientSubmittedEvidenceRecord;
    await AuditLogger.log({
      action: `CLIENT_SUBMISSION_${params.workflowStatus.toUpperCase()}`,
      module: 'evidence_workflow',
      tableName: 'client_submitted_evidence',
      recordId: row?.id,
      newValues: { workflow_status: params.workflowStatus },
    });
    return row;
  },

  async replyClientSubmission(params: {
    submissionId: string;
    replyText: string;
    additionalAttachments?: StoredMediaAsset[];
  }): Promise<ClientSubmittedEvidenceRecord> {
    const trimmedReply = params.replyText?.trim();
    if (!trimmedReply) {
      throw new Error('Clarification reply text is required.');
    }

    const { data, error } = await supabase.rpc('reply_client_evidence_submission', {
      p_submission_id: params.submissionId,
      p_client_reply: trimmedReply,
      p_additional_attachments: params.additionalAttachments || [],
    });

    if (error) {
      throw new Error(sanitizeClientPortalError(error, 'Unable to submit your clarification reply.'));
    }

    return data as ClientSubmittedEvidenceRecord;
  },
};
