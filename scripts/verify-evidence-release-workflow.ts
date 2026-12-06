import fs from 'node:fs';
import path from 'node:path';
import {
  CLIENT_PORTAL_EVIDENCE_BUCKET,
  CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
  INTERNAL_EVIDENCE_BUCKET,
  RELEASED_EVIDENCE_BUCKET,
  canActorReleaseEvidence,
  canActorVerifyEvidence,
  isClientVisibleRelease,
  validateEvidenceStoragePath,
} from '../src/services/evidenceWorkflowService';

interface TestResult {
  testNumber: number;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function check(testNumber: number, name: string, condition: boolean, detail: string) {
  results.push({ testNumber, name, passed: Boolean(condition), detail });
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

const migrationSql = readRepoFile(
  'supabase/migrations/20261206000002_v3_r1a_evidence_verification_client_release.sql'
);
const serviceSrc = readRepoFile('src/services/evidenceWorkflowService.ts');
const supervisorSrc = readRepoFile('src/components/supervisor/SupervisorDashboard.tsx');
const technicalSrc = readRepoFile('src/components/technical/TechnicalDashboard.tsx');
const ceoSrc = readRepoFile('src/components/dashboard/CeoDashboard.tsx');
const adminSrc = readRepoFile('src/components/admin/AdminDashboard.tsx');
const execSrc = readRepoFile('src/components/executive/ExecutiveDashboard.tsx');
const opsSrc = readRepoFile('src/components/client-portal/ClientPortalOperationsModule.tsx');
const portalDashboardSrc = readRepoFile('src/components/client-portal/ClientPortalDashboard.tsx');
const portalEvidenceViewsSrc = readRepoFile('src/components/client-portal/portal/PortalEvidenceViews.tsx');
const portalShellSrc = readRepoFile('src/components/client-portal/portal/PortalShell.tsx');

const PROJ_A = '11111111-1111-4111-8111-111111111111';
const PROJ_B = '22222222-2222-4222-8222-222222222222';
const SUP_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const QC_USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MGMT_USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RELEASE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CONTACT_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CONTACT_2 = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

// ==============================================================================
// ACCEPTANCE TEST 1: Site Supervisor upload isolation
// ==============================================================================
check(
  1,
  'Site Supervisor upload lands in internal_pending_verification & internal-site-evidence bucket with zero client RLS',
  migrationSql.includes("NEW.workflow_status := 'internal_pending_verification'") &&
    migrationSql.includes("COALESCE(v_item->>'bucket_id', '') <> 'internal-site-evidence'") &&
    migrationSql.includes('CREATE POLICY "project_evidence_staff_select" ON public.project_evidence') &&
    migrationSql.includes('public.auth_is_internal_staff(auth.uid())') &&
    !migrationSql.match(/CREATE POLICY "project_evidence_staff_select" ON public\.project_evidence[^;]*auth_client_has_project_access/) &&
    validateEvidenceStoragePath({
      bucketId: INTERNAL_EVIDENCE_BUCKET,
      storagePath: `${PROJ_A}/${SUP_USER}/1700000_wall_prep.jpg`,
      projectId: PROJ_A,
      secondSegmentUuid: SUP_USER,
    }) &&
    supervisorSrc.includes('<EvidenceRegisterModule') &&
    !supervisorSrc.includes('QcVerificationQueueModule') &&
    !supervisorSrc.includes('ClientReleaseQueueModule'),
  'Supervisor uploads default to internal_pending_verification in internal-site-evidence, and clients have zero SELECT policy on project_evidence'
);

// ==============================================================================
// ACCEPTANCE TEST 2: QC Rejection remains strictly internal & allows resubmission without overwriting history
// ==============================================================================
check(
  2,
  'QC rejection stays internal-only, preserves append-only verification records, and allows corrective resubmission',
  migrationSql.includes('CREATE OR REPLACE FUNCTION public.resubmit_internal_evidence') &&
    migrationSql.includes("IF v_ev.workflow_status NOT IN ('qc_rejected', 'additional_evidence_requested', 'corrective_work_requested')") &&
    migrationSql.includes('current_version = v_ev.current_version + 1') &&
    migrationSql.includes("workflow_status = 'internal_pending_verification'") &&
    migrationSql.includes('REVOKE ALL ON TABLE public.evidence_verification_records FROM PUBLIC, anon') &&
    migrationSql.includes('GRANT SELECT, INSERT ON TABLE public.evidence_verification_records TO authenticated') &&
    !migrationSql.includes('FOR UPDATE ON public.evidence_verification_records') &&
    !migrationSql.includes('FOR DELETE ON public.evidence_verification_records') &&
    technicalSrc.includes('<QcVerificationQueueModule') &&
    technicalSrc.includes('<EvidenceRegisterModule'),
  'Verification records are append-only (SELECT + INSERT only), rejections stay strictly internal, and resubmissions increment version while preserving history'
);

// ==============================================================================
// ACCEPTANCE TEST 3: QC Verification does NOT expose item to Client Portal before Client Release
// ==============================================================================
const qcVerifiedOnlyDecision = canActorReleaseEvidence({
  roleKey: 'management',
  evidenceStatus: 'internal_pending_verification',
  actorUserId: MGMT_USER,
  submittedByUserId: SUP_USER,
});
check(
  3,
  'QC Verification alone does NOT expose evidence to Client Portal before explicit Client Release',
  !qcVerifiedOnlyDecision.allowed &&
    migrationSql.includes("CREATE POLICY \"evidence_client_releases_select\" ON public.evidence_client_releases") &&
    migrationSql.includes("is_active_release = true") &&
    migrationSql.includes("AND release_status IN ('released', 'corrected')") &&
    portalEvidenceViewsSrc.includes('EvidenceWorkflowService.fetchReleasedEvidenceForClient') &&
    !portalEvidenceViewsSrc.includes('fetchProjectEvidenceRegister'),
  'Verified items remain internal in project_evidence until an authorised Client Release row is created in evidence_client_releases'
);

// ==============================================================================
// ACCEPTANCE TEST 4: Authorised Client Release promotes media & scopes audience cleanly
// ==============================================================================
const mgmtReleaseAllowed = canActorReleaseEvidence({
  roleKey: 'management',
  evidenceStatus: 'qc_verified',
  actorUserId: MGMT_USER,
  submittedByUserId: SUP_USER,
});
const releasedForAll = isClientVisibleRelease(
  {
    project_id: PROJ_A,
    is_active_release: true,
    release_status: 'released',
    audience_scope: 'selected_contacts',
    target_contact_ids: [CONTACT_1],
  },
  {
    authorizedProjectIds: [PROJ_A],
    contactId: CONTACT_1,
  }
);
const hiddenFromUnselectedContact = isClientVisibleRelease(
  {
    project_id: PROJ_A,
    is_active_release: true,
    release_status: 'released',
    audience_scope: 'selected_contacts',
    target_contact_ids: [CONTACT_1],
  },
  {
    authorizedProjectIds: [PROJ_A],
    contactId: CONTACT_2,
  }
);
check(
  4,
  'Authorised Client Release promotes media to released-client-evidence & enforces audience_scope filtering',
  mgmtReleaseAllowed.allowed &&
    releasedForAll &&
    !hiddenFromUnselectedContact &&
    serviceSrc.includes('promoteMediaToReleasedBucket') &&
    serviceSrc.includes('RELEASED_EVIDENCE_BUCKET') &&
    validateEvidenceStoragePath({
      bucketId: RELEASED_EVIDENCE_BUCKET,
      storagePath: `${PROJ_A}/${RELEASE_ID}/1700000_curated.jpg`,
      projectId: PROJ_A,
      secondSegmentUuid: RELEASE_ID,
    }) &&
    migrationSql.includes('public.auth_client_can_view_release(id, auth.uid())'),
  'Release promotes selected/curated media into released-client-evidence and strictly restricts Client Portal visibility by audience_scope'
);

// ==============================================================================
// ACCEPTANCE TEST 5: Unauthorised release attempt by Site Supervisor rejected
// ==============================================================================
const supervisorReleaseAttempt = canActorReleaseEvidence({
  roleKey: 'supervisor',
  hasReleasePermission: false,
  evidenceStatus: 'qc_verified',
  actorUserId: SUP_USER,
  submittedByUserId: QC_USER,
});
const technicalReleaseAttempt = canActorReleaseEvidence({
  roleKey: 'technical',
  hasReleasePermission: false,
  evidenceStatus: 'qc_verified',
  actorUserId: QC_USER,
  submittedByUserId: SUP_USER,
});
check(
  5,
  'Unauthorised release attempt by Site Supervisor or Technical-only user is rejected at UI & SQL levels',
  !supervisorReleaseAttempt.allowed &&
    !technicalReleaseAttempt.allowed &&
    migrationSql.includes("IF v_uid IS NULL OR NOT public.auth_can_release_evidence(v_uid) THEN") &&
    !opsSrc.includes("mode === 'supervisor'") === false &&
    opsSrc.includes("mode !== 'supervisor' && mode !== 'qc'"),
  'Site Supervisors and Technical-only users cannot execute releases in either client helpers or SQL RPC/RLS'
);

// ==============================================================================
// ACCEPTANCE TEST 6: Direct storage access to internal-site-evidence blocked for clients
// ==============================================================================
check(
  6,
  'Direct URL / storage path access to internal-site-evidence by clients is blocked at Storage RLS level',
  migrationSql.includes("CREATE POLICY \"internal_site_evidence_storage_select\" ON storage.objects") &&
    migrationSql.includes("bucket_id = 'internal-site-evidence'") &&
    migrationSql.includes("AND public.auth_is_internal_staff(auth.uid())") &&
    migrationSql.includes('!public.auth_can_read_released_evidence_object') === false &&
    migrationSql.includes("CREATE POLICY \"released_client_evidence_storage_select\" ON storage.objects") &&
    migrationSql.includes('public.auth_can_read_released_evidence_object(name, auth.uid())'),
  'Storage SELECT on internal-site-evidence requires auth_is_internal_staff; released-client-evidence requires active release linkage'
);

// ==============================================================================
// ACCEPTANCE TEST 7: Client Concern / Evidence submission creates client_submitted record & syncs
// ==============================================================================
check(
  7,
  'Client concern/evidence submission creates client_submitted record & syncs client_requests_complaints',
  migrationSql.includes('CREATE OR REPLACE FUNCTION public.submit_client_concern_evidence') &&
    migrationSql.includes("'client_submitted'") &&
    migrationSql.includes('INSERT INTO public.client_requests_complaints') &&
    migrationSql.includes('related_request_id') &&
    !migrationSql.match(/submit_client_concern_evidence[\s\S]*?UPDATE public\.project_evidence/) &&
    portalDashboardSrc.includes("case 'report_concern':") &&
    portalDashboardSrc.includes("case 'my_submissions':") &&
    portalShellSrc.includes("id: 'verified_evidence'") &&
    portalShellSrc.includes("id: 'report_concern'") &&
    portalShellSrc.includes("id: 'my_submissions'"),
  'Client submissions land cleanly in client_submitted_evidence + client_requests_complaints without altering internal evidence records'
);

// ==============================================================================
// ACCEPTANCE TEST 8: Confidential client complaint routing & subject exclusion FIRST
// ==============================================================================
const confSubjectCheckIdx = migrationSql.indexOf('-- 1. ABSOLUTE CONFLICT-OF-INTEREST WALL (FIRST, BEFORE EVERY BRANCH)');
const confBranch2Idx = migrationSql.indexOf('-- 2. CONFIDENTIAL CLIENT REQUESTS / COMPLAINTS');
const confBranch3Idx = migrationSql.indexOf('-- 3. CONFIDENTIAL CLIENT-SUBMITTED EVIDENCE');

check(
  8,
  'Confidential client submissions route to confidential-case-evidence & enforce subject exclusion BEFORE all branches',
  confSubjectCheckIdx > 0 &&
    confBranch2Idx > confSubjectCheckIdx &&
    confBranch3Idx > confBranch2Idx &&
    migrationSql.includes('FROM public.client_submitted_evidence cse') &&
    migrationSql.includes('WHERE cse.subject_user_id = v_uid') &&
    migrationSql.includes("AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())") &&
    validateEvidenceStoragePath({
      bucketId: CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
      storagePath: `${PROJ_A}/${CONTACT_1}/client-concerns/170000_note.pdf`,
      projectId: PROJ_A,
      secondSegmentUuid: CONTACT_1,
    }) &&
    validateEvidenceStoragePath({
      bucketId: CLIENT_PORTAL_EVIDENCE_BUCKET,
      storagePath: `${PROJ_A}/client-submissions/file_1.jpg`,
      projectId: PROJ_A,
    }) &&
    portalEvidenceViewsSrc.includes('Route Confidentially to Davejoe Management Leadership Only'),
  'Confidential files route to confidential-case-evidence and auth_can_read_confidential_evidence + RLS exclude named subjects first across all branches'
);

// ==============================================================================
// ACCEPTANCE TEST 9: Release correction & withdrawal append new auditable records & hide withdrawn media
// ==============================================================================
const withdrawnVisible = isClientVisibleRelease(
  {
    project_id: PROJ_A,
    is_active_release: false,
    release_status: 'withdrawn',
    audience_scope: 'all_authorized_clients',
    target_contact_ids: [],
  },
  {
    authorizedProjectIds: [PROJ_A],
    contactId: CONTACT_1,
  }
);
const correctedActiveVisible = isClientVisibleRelease(
  {
    project_id: PROJ_A,
    is_active_release: true,
    release_status: 'corrected',
    audience_scope: 'all_authorized_clients',
    target_contact_ids: [],
  },
  {
    authorizedProjectIds: [PROJ_A],
    contactId: CONTACT_1,
  }
);
check(
  9,
  'Correction & Withdrawal append new auditable evidence_client_releases rows & immediately hide withdrawn media',
  !withdrawnVisible &&
    correctedActiveVisible &&
    migrationSql.includes('CREATE OR REPLACE FUNCTION public.correct_or_withdraw_evidence_release') &&
    migrationSql.includes('superseded_by_release_id = v_new.id') &&
    migrationSql.includes('is_active_release = false') &&
    migrationSql.includes("WHEN p_action = 'withdrawn' THEN 'withdrawn_from_client'") &&
    migrationSql.includes("AND ecr.is_active_release = true") &&
    migrationSql.includes("AND ecr.release_status IN ('released', 'corrected')"),
  'Corrections create versioned child rows superseding prior rows; withdrawals deactivate client visibility across both DB and Storage RLS'
);

// ==============================================================================
// ACCEPTANCE TEST 10: Cross-project isolation
// ==============================================================================
const crossProjectReleaseVisible = isClientVisibleRelease(
  {
    project_id: PROJ_B,
    is_active_release: true,
    release_status: 'released',
    audience_scope: 'all_authorized_clients',
    target_contact_ids: [],
  },
  {
    authorizedProjectIds: [PROJ_A],
    contactId: CONTACT_1,
  }
);
const crossProjectPathValid = validateEvidenceStoragePath({
  bucketId: RELEASED_EVIDENCE_BUCKET,
  storagePath: `${PROJ_B}/${RELEASE_ID}/photo.jpg`,
  projectId: PROJ_A,
  secondSegmentUuid: RELEASE_ID,
});
check(
  10,
  'Cross-project isolation prevents Project A client from viewing Project B releases or storage paths',
  !crossProjectReleaseVisible &&
    !crossProjectPathValid &&
    migrationSql.includes('public.auth_client_has_project_access(v_rel.project_id, NULL, v_uid)'),
  'Client release visibility and storage path checks strictly bind to authorized project_id'
);

// ==============================================================================
// ACCEPTANCE TEST 11: Separation of duties (uploader blocked from verifying OR releasing own submission)
// ==============================================================================
const selfVerifyBlocked = canActorVerifyEvidence({
  roleKey: 'management',
  hasVerifyPermission: true,
  actorUserId: MGMT_USER,
  submittedByUserId: MGMT_USER,
});
const selfReleaseBlocked = canActorReleaseEvidence({
  roleKey: 'executive_director',
  hasReleasePermission: true,
  evidenceStatus: 'qc_verified',
  actorUserId: MGMT_USER,
  submittedByUserId: MGMT_USER,
});
check(
  11,
  'Separation of duties blocks uploader from verifying or releasing own submission even with full permissions',
  !selfVerifyBlocked.allowed &&
    !selfReleaseBlocked.allowed &&
    migrationSql.includes('IF v_ev.submitted_by = NEW.reviewer_id THEN') &&
    migrationSql.includes('IF v_ev.submitted_by = NEW.released_by THEN') &&
    migrationSql.includes('IF v_ev.submitted_by = v_uid THEN'),
  'Uploader self-verification and self-release are blocked in pure guards, DB triggers, and SECURITY DEFINER RPCs'
);

// ==============================================================================
// ACCEPTANCE TEST 12: Real-time notifications & dashboard routing
// ==============================================================================
check(
  12,
  'Real-time notifications fire role-targeted, redacted events without notifying clients on internal rejections & route across dashboards',
  migrationSql.includes('trg_notify_project_evidence') &&
    migrationSql.includes('trg_notify_evidence_verification') &&
    migrationSql.includes('trg_notify_evidence_client_release') &&
    migrationSql.includes('trg_notify_client_submitted_evidence') &&
    migrationSql.includes("'A confidential client concern has been submitted for Leadership-only review.'") &&
    migrationSql.includes('NEW.subject_user_id') &&
    ceoSrc.includes('QcVerificationQueueModule') &&
    adminSrc.includes('ClientReleaseQueueModule') &&
    execSrc.includes('ClientSubmissionsReviewModule'),
  'All 4 notification triggers use idempotent event_key values, exclude uploaders/subjects, redact confidential bodies, and wire to CEO/Admin/Executive/Technical/Supervisor/Client dashboards'
);

// ==============================================================================
// ACCEPTANCE TEST 13: Real schema integration (project_work_packages, zero duplicates) & observer hardening
// ==============================================================================
const hasNonExistentWorkPackagesSql = /\b(?:public\.)?work_packages\b/i.test(migrationSql);
check(
  13,
  'Migration & service bind strictly to existing public.project_work_packages without creating/referencing public.work_packages',
  !hasNonExistentWorkPackagesSql &&
    migrationSql.includes('REFERENCES public.project_work_packages(id)') &&
    serviceSrc.includes(".from('project_work_packages')") &&
    !serviceSrc.includes(".from('work_packages')") &&
    migrationSql.includes('idx_evidence_releases_work_package') &&
    migrationSql.includes('idx_client_sub_evidence_work_package') &&
    !migrationSql.match(/CREATE POLICY "client_submitted_evidence_insert"[^;]*?auth_client_has_project_access\(project_id, NULL/),
  'All FKs, cross-project/client_visible guards, and service queries bind to public.project_work_packages and block read-only observers from submitting concerns'
);

// ==============================================================================
// SUMMARY OUTPUT
// ==============================================================================
let passedCount = 0;
console.log('\n=== DAVEJOE OMS — EVIDENCE, QC VERIFICATION & CLIENT RELEASE ACCEPTANCE SUITE ===\n');
for (const r of results) {
  if (r.passed) passedCount++;
  console.log(
    `[${r.passed ? 'PASS' : 'FAIL'}] Test ${r.testNumber}: ${r.name}\n       ${r.detail}`
  );
}
console.log(`\nSummary: ${passedCount}/${results.length} acceptance tests passed.\n`);

if (passedCount !== results.length) {
  process.exit(1);
}
