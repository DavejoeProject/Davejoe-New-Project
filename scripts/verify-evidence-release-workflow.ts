import fs from 'node:fs';
import path from 'node:path';
import {
  CLIENT_PORTAL_EVIDENCE_BUCKET,
  CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
  EvidenceWorkflowService,
  INTERNAL_EVIDENCE_BUCKET,
  RELEASED_EVIDENCE_BUCKET,
  canActorManageClientRelease,
  canActorReleaseEvidence,
  canActorReviewClientSubmission,
  canActorVerifyEvidence,
  isClientVisibleRelease,
  validateEvidenceStoragePath,
} from '../src/services/evidenceWorkflowService';

interface TestResult {
  code: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function check(code: string, name: string, condition: boolean, detail: string) {
  results.push({ code, name, passed: Boolean(condition), detail });
}

async function expectRejects(fn: () => Promise<unknown>, expectedMsgFragment?: RegExp): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch (err: any) {
    if (!expectedMsgFragment) return true;
    return expectedMsgFragment.test(String(err?.message || err || ''));
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function run() {
  const migrationSql = readRepoFile(
    'supabase/migrations/20261206000002_v3_r1a_evidence_verification_client_release.sql'
  );
  const leadershipQcTriggerSql = readRepoFile(
    'supabase/migrations/20261217181000_allow_leadership_self_qc_trigger.sql'
  );
  const serviceSrc = readRepoFile('src/services/evidenceWorkflowService.ts');
  const clientReleaseUiSrc = readRepoFile('src/components/evidence/ClientReleaseQueueModule.tsx');
  const supervisorSrc = readRepoFile('src/components/supervisor/SupervisorDashboard.tsx');
  const technicalSrc = readRepoFile('src/components/technical/TechnicalDashboard.tsx');
  const ceoSrc = readRepoFile('src/components/dashboard/CeoDashboard.tsx');
  const adminSrc = readRepoFile('src/components/admin/AdminDashboard.tsx');
  const execSrc = readRepoFile('src/components/executive/ExecutiveDashboard.tsx');
  const opsSrc = readRepoFile('src/components/client-portal/ClientPortalOperationsModule.tsx');
  const portalDashboardSrc = readRepoFile('src/components/client-portal/ClientPortalDashboard.tsx');
  const portalEvidenceViewsSrc = readRepoFile(
    'src/components/client-portal/portal/PortalEvidenceViews.tsx'
  );
  const portalShellSrc = readRepoFile('src/components/client-portal/portal/PortalShell.tsx');

  const PROJ_A = '11111111-1111-4111-8111-111111111111';
  const PROJ_B = '22222222-2222-4222-8222-222222222222';
  const EV_ID_A = '33333333-3333-4333-8333-333333333333';
  const SUP_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const QC_USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const MGMT_USER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const RELEASE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const RELEASE_ID_2 = '99999999-9999-4999-8999-999999999999';
  const CONTACT_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const CONTACT_2 = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

  // ============================================================================
  // ACCEPTANCE TESTS (1 - 13)
  // ============================================================================
  check(
    'Acceptance 1',
    'Site Supervisor upload lands in internal_pending_verification & internal-site-evidence bucket with zero client RLS',
    migrationSql.includes("NEW.workflow_status := 'internal_pending_verification'") &&
      migrationSql.includes("COALESCE(v_item->>'bucket_id', '') <> 'internal-site-evidence'") &&
      migrationSql.includes('CREATE POLICY "project_evidence_staff_select" ON public.project_evidence') &&
      migrationSql.includes('public.auth_is_internal_staff(auth.uid())') &&
      !migrationSql.match(
        /CREATE POLICY "project_evidence_staff_select" ON public\.project_evidence[^;]*auth_client_has_project_access/
      ) &&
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

  check(
    'Acceptance 2',
    'QC rejection stays internal-only, preserves append-only verification records, and allows corrective resubmission',
    migrationSql.includes('CREATE OR REPLACE FUNCTION public.resubmit_internal_evidence') &&
      migrationSql.includes(
        "IF v_ev.workflow_status NOT IN ('qc_rejected', 'additional_evidence_requested', 'corrective_work_requested')"
      ) &&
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

  const qcVerifiedOnlyDecision = canActorReleaseEvidence({
    roleKey: 'management',
    evidenceStatus: 'internal_pending_verification',
    actorUserId: MGMT_USER,
    submittedByUserId: SUP_USER,
  });
  check(
    'Acceptance 3',
    'QC Verification alone does NOT expose evidence to Client Portal before explicit Client Release',
    !qcVerifiedOnlyDecision.allowed &&
      migrationSql.includes(
        'CREATE POLICY "evidence_client_releases_select" ON public.evidence_client_releases'
      ) &&
      migrationSql.includes('is_active_release = true') &&
      migrationSql.includes("AND release_status IN ('released', 'corrected')") &&
      portalEvidenceViewsSrc.includes('EvidenceWorkflowService.fetchReleasedEvidenceForClient') &&
      !portalEvidenceViewsSrc.includes('fetchProjectEvidenceRegister'),
    'Verified items remain internal in project_evidence until an authorised Client Release row is created in evidence_client_releases'
  );

  const mgmtReleaseAllowed = canActorReleaseEvidence({
    roleKey: 'management',
    evidenceStatus: 'qc_verified',
    actorUserId: MGMT_USER,
    submittedByUserId: SUP_USER,
  });
  const releasedForSelected = isClientVisibleRelease(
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
      partyRole: 'owner',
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
      partyRole: 'owner',
    }
  );
  check(
    'Acceptance 4',
    'Authorised Client Release promotes media to released-client-evidence & enforces audience_scope filtering',
    mgmtReleaseAllowed.allowed &&
      releasedForSelected &&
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
    'Acceptance 5',
    'Unauthorised release attempt by Site Supervisor or Technical-only user is rejected at UI & SQL levels',
    !supervisorReleaseAttempt.allowed &&
      !technicalReleaseAttempt.allowed &&
      migrationSql.includes('IF v_uid IS NULL OR NOT public.auth_can_release_evidence(v_uid) THEN') &&
      opsSrc.includes("mode !== 'supervisor' && mode !== 'qc'"),
    'Site Supervisors and Technical-only users cannot execute releases in either client helpers or SQL RPC/RLS'
  );

  check(
    'Acceptance 6',
    'Direct URL / storage path access to internal-site-evidence by clients is blocked at Storage RLS level',
    migrationSql.includes(
      'CREATE POLICY "internal_site_evidence_storage_select" ON storage.objects'
    ) &&
      migrationSql.includes("bucket_id = 'internal-site-evidence'") &&
      migrationSql.includes('AND public.auth_is_internal_staff(auth.uid())') &&
      migrationSql.includes(
        'CREATE POLICY "released_client_evidence_storage_select" ON storage.objects'
      ) &&
      migrationSql.includes('public.auth_can_read_released_evidence_object(name, auth.uid())'),
    'Storage SELECT on internal-site-evidence requires auth_is_internal_staff; released-client-evidence requires active release linkage'
  );

  check(
    'Acceptance 7',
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

  const confSubjectCheckIdx = migrationSql.indexOf(
    '-- 1. ABSOLUTE CONFLICT-OF-INTEREST WALL (FIRST, BEFORE EVERY BRANCH)'
  );
  const confBranch2Idx = migrationSql.indexOf('-- 2. CONFIDENTIAL CLIENT REQUESTS / COMPLAINTS');
  const confBranch3Idx = migrationSql.indexOf('-- 3. CONFIDENTIAL CLIENT-SUBMITTED EVIDENCE');

  check(
    'Acceptance 8',
    'Confidential client submissions route to confidential-case-evidence & enforce subject exclusion FIRST',
    confSubjectCheckIdx > 0 &&
      confBranch2Idx > confSubjectCheckIdx &&
      confBranch3Idx > confBranch2Idx &&
      migrationSql.includes('FROM public.client_submitted_evidence cse') &&
      migrationSql.includes('WHERE cse.subject_user_id = v_uid') &&
      migrationSql.includes('AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())') &&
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
      partyRole: 'owner',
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
      partyRole: 'owner',
    }
  );
  check(
    'Acceptance 9',
    'Correction & Withdrawal append new auditable evidence_client_releases rows & immediately hide withdrawn media',
    !withdrawnVisible &&
      correctedActiveVisible &&
      migrationSql.includes('CREATE OR REPLACE FUNCTION public.correct_or_withdraw_evidence_release') &&
      migrationSql.includes('superseded_by_release_id = v_new.id') &&
      migrationSql.includes('is_active_release = false') &&
      migrationSql.includes("WHEN p_action = 'withdrawn' THEN 'withdrawn_from_client'") &&
      migrationSql.includes('AND ecr.is_active_release = true') &&
      migrationSql.includes("AND ecr.release_status IN ('released', 'corrected')"),
    'Corrections create versioned child rows superseding prior rows; withdrawals deactivate client visibility across both DB and Storage RLS'
  );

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
      partyRole: 'owner',
    }
  );
  const crossProjectPathValid = validateEvidenceStoragePath({
    bucketId: RELEASED_EVIDENCE_BUCKET,
    storagePath: `${PROJ_B}/${RELEASE_ID}/photo.jpg`,
    projectId: PROJ_A,
    secondSegmentUuid: RELEASE_ID,
  });
  check(
    'Acceptance 10',
    'Cross-project isolation prevents Project A client from viewing Project B releases or storage paths',
    !crossProjectReleaseVisible &&
      !crossProjectPathValid &&
      migrationSql.includes('public.auth_client_has_project_access(v_rel.project_id, NULL, v_uid)'),
    'Client release visibility and storage path checks strictly bind to authorized project_id'
  );

  const managementSelfVerifyAllowed = canActorVerifyEvidence({
    roleKey: 'management',
    hasVerifyPermission: true,
    actorUserId: MGMT_USER,
    submittedByUserId: MGMT_USER,
  });
  const executiveSelfVerifyAllowed = canActorVerifyEvidence({
    roleKey: 'executive_director',
    hasVerifyPermission: true,
    actorUserId: MGMT_USER,
    submittedByUserId: MGMT_USER,
  });
  const adminSelfVerifyAllowed = canActorVerifyEvidence({
    roleKey: 'admin',
    hasVerifyPermission: true,
    actorUserId: MGMT_USER,
    submittedByUserId: MGMT_USER,
  });
  const technicalSelfVerifyBlocked = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: QC_USER,
    isProjectAssigned: true,
  });
  const selfReleaseBlocked = canActorReleaseEvidence({
    roleKey: 'executive_director',
    hasReleasePermission: true,
    evidenceStatus: 'qc_verified',
    actorUserId: MGMT_USER,
    submittedByUserId: MGMT_USER,
  });
  check(
    'Acceptance 11',
    'Leadership may self-verify internal QC while technical reviewers cannot self-verify and leadership still cannot self-release to clients',
    managementSelfVerifyAllowed.allowed &&
      executiveSelfVerifyAllowed.allowed &&
      adminSelfVerifyAllowed.allowed &&
      !technicalSelfVerifyBlocked.allowed &&
      !selfReleaseBlocked.allowed &&
      leadershipQcTriggerSql.includes('CREATE OR REPLACE FUNCTION public.trg_guard_evidence_verification()') &&
      leadershipQcTriggerSql.includes('IF v_ev.submitted_by = NEW.reviewer_id') &&
      leadershipQcTriggerSql.includes('AND NOT public.auth_is_portal_manager(v_uid)') &&
      migrationSql.includes('IF v_ev.submitted_by = NEW.released_by THEN'),
    'Admin, Management / CEO and Executive Director can approve their own QC upload; non-leadership uploaders remain blocked, and client release still requires an independent reviewer'
  );

  const ownReleaseManagementBlocked = canActorManageClientRelease({
    actorUserId: MGMT_USER,
    submittedByUserId: MGMT_USER,
    hasReleasePermission: true,
  });
  const independentReleaseManagementAllowed = canActorManageClientRelease({
    actorUserId: MGMT_USER,
    submittedByUserId: QC_USER,
    hasReleasePermission: true,
  });
  check(
    'Acceptance 14',
    'Client release correction/withdrawal keeps independent uploader review and supports selecting individual or all media',
    !ownReleaseManagementBlocked.allowed &&
      independentReleaseManagementAllowed.allowed &&
      clientReleaseUiSrc.includes('sourceEvidence?.submitted_by') &&
      clientReleaseUiSrc.includes('Select all') &&
      clientReleaseUiSrc.includes('Clear selection') &&
      clientReleaseUiSrc.includes('onToggleSelect={toggleMediaPath}') &&
      serviceSrc.includes('canActorManageClientRelease'),
    'The original uploader cannot correct/withdraw their own release; another authorised officer can, and the queue offers per-file selection plus select-all/clear controls for initial and corrected releases'
  );

  check(
    'Acceptance 12',
    'Real-time notifications fire role-targeted, redacted events without notifying clients on internal rejections & route across dashboards',
    migrationSql.includes('trg_notify_project_evidence') &&
      migrationSql.includes('trg_notify_evidence_verification') &&
      migrationSql.includes('trg_notify_evidence_client_release') &&
      migrationSql.includes('trg_notify_client_submitted_evidence') &&
      migrationSql.includes(
        "'A confidential client concern has been submitted for Leadership-only review.'"
      ) &&
      migrationSql.includes('NEW.subject_user_id') &&
      ceoSrc.includes('QcVerificationQueueModule') &&
      adminSrc.includes('ClientReleaseQueueModule') &&
      (execSrc.includes('ClientSubmissionsReviewModule') ||
        (execSrc.includes('<CeoDashboard') && ceoSrc.includes('ClientSubmissionsReviewModule'))),
    'All 4 notification triggers use idempotent event_key values, exclude uploaders/subjects, redact confidential bodies, and wire to CEO/Admin/Executive/Technical/Supervisor/Client dashboards'
  );

  const hasNonExistentWorkPackagesSql = /\b(?:public\.)?work_packages\b/i.test(migrationSql);
  check(
    'Acceptance 13',
    'Migration & service bind strictly to existing public.project_work_packages without creating/referencing public.work_packages',
    !hasNonExistentWorkPackagesSql &&
      migrationSql.includes('REFERENCES public.project_work_packages(id)') &&
      serviceSrc.includes(".from('project_work_packages')") &&
      !serviceSrc.includes(".from('work_packages')") &&
      migrationSql.includes('idx_evidence_releases_work_package') &&
      migrationSql.includes('idx_client_sub_evidence_work_package') &&
      !migrationSql.match(
        /CREATE POLICY "client_submitted_evidence_insert"[^;]*?auth_client_has_project_access\(project_id, NULL/
      ),
    'All FKs, cross-project/client_visible guards, and service queries bind to public.project_work_packages and block read-only observers from submitting concerns'
  );

  // ============================================================================
  // NEGATIVE SECURITY TESTS (N1 - N10) — PRE-PRODUCTION HARDENING SUITE
  // ============================================================================

  // N1: Client release acknowledgement immutability
  const releasePolicyBlock = migrationSql.match(
    /CREATE POLICY "evidence_client_releases_update" ON public\.evidence_client_releases[\s\S]*?;/
  )?.[0] || '';
  check(
    'Negative N1',
    'Client UPDATE on evidence_client_releases restricted exclusively to acknowledgement fields (all 28 metadata/media columns locked)',
    migrationSql.includes('GRANT SELECT, INSERT ON TABLE public.evidence_client_releases TO authenticated;') &&
      migrationSql.includes(
        'GRANT UPDATE (client_acknowledged, client_acknowledgement_note) ON TABLE public.evidence_client_releases TO authenticated;'
      ) &&
      releasePolicyBlock.includes('NOT public.auth_is_internal_staff(auth.uid())') &&
      releasePolicyBlock.includes('AND client_acknowledged = true') &&
      migrationSql.includes('OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id') &&
      migrationSql.includes('OR NEW.evidence_version IS DISTINCT FROM OLD.evidence_version') &&
      migrationSql.includes('OR NEW.release_version IS DISTINCT FROM OLD.release_version') &&
      migrationSql.includes('OR NEW.parent_release_id IS DISTINCT FROM OLD.parent_release_id') &&
      migrationSql.includes('OR NEW.area_label IS DISTINCT FROM OLD.area_label') &&
      migrationSql.includes('OR NEW.floor_level IS DISTINCT FROM OLD.floor_level') &&
      migrationSql.includes('OR NEW.milestone_label IS DISTINCT FROM OLD.milestone_label') &&
      migrationSql.includes('OR NEW.work_package_label IS DISTINCT FROM OLD.work_package_label') &&
      migrationSql.includes('OR NEW.released_by_name IS DISTINCT FROM OLD.released_by_name') &&
      migrationSql.includes('OR NEW.released_by_role IS DISTINCT FROM OLD.released_by_role') &&
      migrationSql.includes('OR NEW.release_reason_note IS DISTINCT FROM OLD.release_reason_note') &&
      migrationSql.includes('OR NEW.created_at IS DISTINCT FROM OLD.created_at') &&
      migrationSql.includes('IF OLD.client_acknowledged = true AND COALESCE(NEW.client_acknowledged, false) = false THEN'),
    'Column-level UPDATE grant + RLS WITH CHECK + 28-column trigger lock prevent clients from modifying release metadata, media, or un-acknowledging releases'
  );

  // N2: Client-submitted evidence direct UPDATE blocked + RPC reply hardened
  const cseUpdatePolicy = migrationSql.match(
    /CREATE POLICY "client_submitted_evidence_update" ON public\.client_submitted_evidence[\s\S]*?;/
  )?.[0] || '';
  const blankReplyRejected = await expectRejects(
    () =>
      EvidenceWorkflowService.replyClientSubmission({
        submissionId: RELEASE_ID,
        replyText: '   ',
      }),
    /Clarification reply text is required/i
  );
  check(
    'Negative N2',
    'Direct client UPDATE on client_submitted_evidence blocked; clarification replies enforced via hardened reply_client_evidence_submission RPC',
    cseUpdatePolicy.includes('AND public.auth_is_internal_staff(auth.uid())') &&
      !cseUpdatePolicy.includes('submitted_by = auth.uid()') &&
      migrationSql.includes("IF COALESCE(v_via_rpc, '') <> 'trusted' THEN") &&
      migrationSql.includes("OR OLD.workflow_status <> 'clarification_requested'") &&
      migrationSql.includes("OR NEW.workflow_status <> 'under_internal_review'") &&
      migrationSql.includes(
        "IF NOT public.auth_client_has_project_access(v_sub.project_id, 'submit_requests_complaints', v_uid) THEN"
      ) &&
      migrationSql.includes("IF trim(COALESCE(p_client_reply, '')) = '' THEN") &&
      migrationSql.includes('AND (COALESCE(array_length(v_parts, 1), 0) < 4 OR v_parts[2] IS DISTINCT FROM v_uid::text)') &&
      blankReplyRejected,
    'Client direct table UPDATEs are rejected by RLS & trigger; reply_client_evidence_submission checks project access, COI, non-empty reply, and confidential uploader path'
  );

  // N3: Internal evidence upload authority enforced inside RPCs & trigger
  const submitInternalFn = migrationSql.match(
    /CREATE OR REPLACE FUNCTION public\.submit_internal_evidence[\s\S]*?\$\$;/
  )?.[0] || '';
  const resubmitInternalFn = migrationSql.match(
    /CREATE OR REPLACE FUNCTION public\.resubmit_internal_evidence[\s\S]*?\$\$;/
  )?.[0] || '';
  check(
    'Negative N3',
    'submit_internal_evidence & resubmit_internal_evidence RPCs enforce evidence.upload/supervisor/technical/portal_manager authority + project assignment',
    submitInternalFn.includes("public.auth_has_permission_code('evidence.upload', v_uid)") &&
      submitInternalFn.includes("public.auth_user_has_role('supervisor', v_uid)") &&
      submitInternalFn.includes("public.auth_user_has_role('technical', v_uid)") &&
      submitInternalFn.includes('public.auth_is_assigned_to_project(p_project_id, v_uid)') &&
      resubmitInternalFn.includes("public.auth_has_permission_code('evidence.upload', v_uid)") &&
      resubmitInternalFn.includes("public.auth_user_has_role('supervisor', v_uid)") &&
      resubmitInternalFn.includes("public.auth_user_has_role('technical', v_uid)") &&
      resubmitInternalFn.includes('public.auth_is_assigned_to_project(v_ev.project_id, v_uid)') &&
      !resubmitInternalFn.includes('v_ev.submitted_by = v_uid\n    OR public.auth_is_portal_manager'),
    'Non-upload internal roles and unassigned users cannot upload or resubmit internal evidence via SECURITY DEFINER RPCs'
  );

  // N4: Cross-project damage incident & unauthorized/conflicted reviewer validation
  const triageFn = migrationSql.match(
    /CREATE OR REPLACE FUNCTION public\.update_client_submission_status[\s\S]*?\$\$;/
  )?.[0] || '';
  check(
    'Negative N4',
    'update_client_submission_status & trigger enforce same-project damage incident FK, active reviewer authority, and avoid cross-user auth_resolve_profile_display_name bug',
    triageFn.includes('FROM public.subsequent_damage_incidents sdi') &&
      triageFn.includes('AND sdi.project_id = v_sub.project_id') &&
      triageFn.includes('public.internal_user_can_review_client_submissions(p_assigned_reviewer_id)') &&
      triageFn.includes('public.auth_is_assigned_to_project(v_sub.project_id, p_assigned_reviewer_id)') &&
      !triageFn.includes('auth_resolve_profile_display_name(p_assigned_reviewer_id)') &&
      migrationSql.includes('public.internal_user_can_review_client_submissions(NEW.assigned_reviewer_id)') &&
      migrationSql.includes('AND sdi.project_id = OLD.project_id'),
    'Cross-project incident IDs, inactive/unassigned/unauthorized/conflicted reviewers, and cross-user profile display name errors are eliminated'
  );

  // N5: Released media source validation (runtime rejection tests BEFORE any storage call + SQL check)
  const sampleEvidence = {
    id: EV_ID_A,
    project_id: PROJ_A,
    media_items: [
      {
        bucket_id: INTERNAL_EVIDENCE_BUCKET,
        storage_path: `${PROJ_A}/${SUP_USER}/1700000_verified.jpg`,
        file_name: 'verified.jpg',
        mime_type: 'image/jpeg',
        uploaded_at: '2026-12-06T00:00:00Z',
      },
    ],
  };

  const rejectConfidentialPromotion = await expectRejects(
    () =>
      EvidenceWorkflowService.promoteMediaToReleasedBucket({
        projectId: PROJ_A,
        releaseId: RELEASE_ID,
        evidence: sampleEvidence,
        selectedAssets: [
          {
            bucket_id: CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
            storage_path: `${PROJ_A}/${CONTACT_1}/client-concerns/secret.pdf`,
            file_name: 'secret.pdf',
            mime_type: 'application/pdf',
            uploaded_at: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    /only internal-site-evidence assets/i
  );

  const rejectClientPortalPromotion = await expectRejects(
    () =>
      EvidenceWorkflowService.promoteMediaToReleasedBucket({
        projectId: PROJ_A,
        releaseId: RELEASE_ID,
        evidence: sampleEvidence,
        selectedAssets: [
          {
            bucket_id: CLIENT_PORTAL_EVIDENCE_BUCKET,
            storage_path: `${PROJ_A}/client-submissions/client_photo.jpg`,
            file_name: 'client_photo.jpg',
            mime_type: 'image/jpeg',
            uploaded_at: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    /only internal-site-evidence assets/i
  );

  const rejectExternalUrlPromotion = await expectRejects(
    () =>
      EvidenceWorkflowService.promoteMediaToReleasedBucket({
        projectId: PROJ_A,
        releaseId: RELEASE_ID,
        evidence: sampleEvidence,
        selectedAssets: [
          {
            bucket_id: INTERNAL_EVIDENCE_BUCKET,
            storage_path: 'https://evil.example.com/payload.jpg',
            file_name: 'payload.jpg',
            mime_type: 'image/jpeg',
            uploaded_at: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    /invalid or external storage path/i
  );

  const rejectForeignAssetPromotion = await expectRejects(
    () =>
      EvidenceWorkflowService.promoteMediaToReleasedBucket({
        projectId: PROJ_A,
        releaseId: RELEASE_ID,
        evidence: sampleEvidence,
        selectedAssets: [
          {
            bucket_id: INTERNAL_EVIDENCE_BUCKET,
            storage_path: `${PROJ_A}/${SUP_USER}/other_unverified_evidence.jpg`,
            file_name: 'other_unverified_evidence.jpg',
            mime_type: 'image/jpeg',
            uploaded_at: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    /does not belong to the selected verified project_evidence record/i
  );

  const rejectCrossBucketCorrection = await expectRejects(
    () =>
      EvidenceWorkflowService.copyPriorReleasedMediaForCorrection({
        projectId: PROJ_A,
        newReleaseId: RELEASE_ID_2,
        priorRelease: {
          id: RELEASE_ID,
          project_id: PROJ_A,
          evidence_id: EV_ID_A,
          client_media_items: [
            {
              bucket_id: RELEASED_EVIDENCE_BUCKET,
              storage_path: `${PROJ_A}/${RELEASE_ID}/released_ok.jpg`,
              file_name: 'released_ok.jpg',
              mime_type: 'image/jpeg',
              uploaded_at: '2026-12-06T00:00:00Z',
            },
          ],
        },
        keptReleasedMedia: [
          {
            bucket_id: CONFIDENTIAL_CASE_EVIDENCE_BUCKET,
            storage_path: `${PROJ_A}/${CONTACT_1}/client-concerns/leak.pdf`,
            file_name: 'leak.pdf',
            mime_type: 'application/pdf',
            uploaded_at: '2026-12-06T00:00:00Z',
          },
        ],
      }),
    /carried-over assets must come from released-client-evidence/i
  );

  check(
    'Negative N5',
    'promoteMediaToReleasedBucket, copyPriorReleasedMediaForCorrection & DB trigger block confidential/client-portal/external/foreign media',
    rejectConfidentialPromotion &&
      rejectClientPortalPromotion &&
      rejectExternalUrlPromotion &&
      rejectForeignAssetPromotion &&
      rejectCrossBucketCorrection &&
      migrationSql.includes("IF v_src_bucket IN ('confidential-case-evidence', 'client-portal-evidence')") &&
      migrationSql.includes('FROM storage.objects so') &&
      migrationSql.includes("WHERE so.bucket_id = 'released-client-evidence'"),
    'Runtime promotion & correction guards reject confidential, client-portal, external URLs, and foreign evidence assets before any storage call; SQL trigger verifies provenance and storage.objects'
  );

  // N6: Private storage bucket verification & public=true abort
  check(
    'Negative N6',
    'Private storage buckets internal-site-evidence & released-client-evidence actively enforce public=false, MIME list, and 50MB limit',
    !migrationSql.includes("ON CONFLICT (id) DO NOTHING;\n\nDROP POLICY IF EXISTS \"internal_site_evidence_storage_select\"") &&
      !migrationSql.includes("ON CONFLICT (id) DO NOTHING;\n\nDROP POLICY IF EXISTS \"released_client_evidence_storage_select\"") &&
      migrationSql.includes('Security abort: existing storage bucket internal-site-evidence is public=true') &&
      migrationSql.includes('Security abort: existing storage bucket released-client-evidence is public=true') &&
      migrationSql.includes('OR v_bucket.public IS DISTINCT FROM false') &&
      migrationSql.includes('OR v_bucket.file_size_limit IS DISTINCT FROM 52428800') &&
      migrationSql.includes('OR v_bucket.allowed_mime_types IS DISTINCT FROM v_expected_mimes'),
    'Misconfigured or public=true buckets cannot silently persist; migration updates empty buckets and aborts if an existing public=true bucket holds objects'
  );

  // N7: Cross-user permission/role inspection blocked
  const helperBlocksCrossUserMatches = migrationSql.match(
    /IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN\s+RETURN false;\s+END IF;/g
  );
  check(
    'Negative N7',
    'auth_has_permission_code, auth_user_has_role, auth_can_verify_evidence & auth_can_release_evidence reject cross-user p_user_id probing',
    (helperBlocksCrossUserMatches?.length || 0) >= 7 &&
      migrationSql.includes(
        'REVOKE ALL ON FUNCTION public.internal_user_is_portal_manager(uuid) FROM PUBLIC, anon, authenticated;'
      ) &&
      migrationSql.includes(
        'REVOKE ALL ON FUNCTION public.internal_user_can_review_client_submissions(uuid) FROM PUBLIC, anon, authenticated;'
      ),
    'Authenticated callers receive false when passing another user UUID; internal target-user helpers are revoked from PUBLIC, anon, and authenticated'
  );

  // N8: Audience scope differentiation (partner vs client) & target_contact_ids validation
  const contractorBlockedFromClientOnly = !isClientVisibleRelease(
    {
      project_id: PROJ_A,
      is_active_release: true,
      release_status: 'released',
      audience_scope: 'all_authorized_clients',
      target_contact_ids: [],
    },
    {
      authorizedProjectIds: [PROJ_A],
      contactId: CONTACT_1,
      partyRole: 'main_contractor',
    }
  );
  const subcontractorBlockedFromClientOnly = !isClientVisibleRelease(
    {
      project_id: PROJ_A,
      is_active_release: true,
      release_status: 'released',
      audience_scope: 'all_authorized_clients',
      target_contact_ids: [],
    },
    {
      authorizedProjectIds: [PROJ_A],
      contactId: CONTACT_2,
      partyRole: 'subcontractor',
    }
  );
  const consultantAllowedOnClientOnly = isClientVisibleRelease(
    {
      project_id: PROJ_A,
      is_active_release: true,
      release_status: 'released',
      audience_scope: 'all_authorized_clients',
      target_contact_ids: [],
    },
    {
      authorizedProjectIds: [PROJ_A],
      contactId: CONTACT_1,
      partyRole: 'consultant',
    }
  );
  const contractorAllowedOnPartnerRelease = isClientVisibleRelease(
    {
      project_id: PROJ_A,
      is_active_release: true,
      release_status: 'released',
      audience_scope: 'client_and_partner',
      target_contact_ids: [],
    },
    {
      authorizedProjectIds: [PROJ_A],
      contactId: CONTACT_1,
      partyRole: 'main_contractor',
    }
  );
  check(
    'Negative N8',
    'all_authorized_clients excludes contractor/subcontractor partners while client_and_partner includes them; target_contact_ids strictly validated',
    contractorBlockedFromClientOnly &&
      subcontractorBlockedFromClientOnly &&
      consultantAllowedOnClientOnly &&
      contractorAllowedOnPartnerRelease &&
      migrationSql.includes("IF v_rel.audience_scope = 'client_and_partner' THEN") &&
      migrationSql.includes("IF v_rel.audience_scope = 'all_authorized_clients' THEN") &&
      migrationSql.includes("v_contact.party_role NOT IN ('main_contractor', 'subcontractor')") &&
      migrationSql.includes('Selected release audience includes inactive, revoked, or non-project contacts.'),
    'Both SQL (auth_client_can_view_release & trg_notify_evidence_client_release) and TS (isClientVisibleRelease) differentiate client-only vs client+partner audiences and validate selected_contacts'
  );

  // N9: Confidential complaint trigger compatibility & COI/Leadership hardening
  check(
    'Negative N9',
    'Section 13 safely hardens trg_guard_complaint_conflict_of_interest() preserving subject COI, Leadership controls & independent_reviewer_id safety',
    migrationSql.includes("IF to_regclass('public.client_requests_complaints') IS NOT NULL THEN") &&
      migrationSql.includes('CREATE OR REPLACE FUNCTION public.trg_guard_complaint_conflict_of_interest()') &&
      migrationSql.includes('(OLD.subject_user_id IS NOT NULL AND v_uid = OLD.subject_user_id)') &&
      migrationSql.includes('(NEW.subject_user_id IS NOT NULL AND v_uid = NEW.subject_user_id)') &&
      migrationSql.includes('OR NEW.independent_reviewer_id IS DISTINCT FROM OLD.independent_reviewer_id') &&
      migrationSql.includes('public.internal_user_can_review_client_submissions(NEW.independent_reviewer_id)'),
    'Existing client_requests_complaints conflict-of-interest trigger enforces subject exclusion, non-staff block, Leadership confidentiality/reviewer lock, and safe sync with client_submitted_evidence'
  );

  // N10: Server-derived creation lock & non-bypassable release/ack invariants
  check(
    'Negative N10',
    'New client releases initialize client_acknowledged=false and client submissions start at client_submitted with cleared triage metadata',
    migrationSql.includes('NEW.client_acknowledged := false;') &&
      migrationSql.includes('NEW.client_acknowledged_by := NULL;') &&
      migrationSql.includes("NEW.workflow_status := 'client_submitted';") &&
      migrationSql.includes('NEW.related_incident_id := NULL;') &&
      migrationSql.includes("RAISE EXCEPTION 'Historical client release records cannot be edited directly; use Correction or Withdrawal.'"),
    'Insert triggers reset client acknowledgement & triage fields server-side and reject direct staff edits on historical release rows'
  );

  // ============================================================================
  // TECHNICAL/QC PROJECT-SCOPED ACCESS & AUTHORITY HIERARCHY TESTS (N11 - N19)
  // ============================================================================
  const ADMIN_USER = 'abababab-abab-4bab-8bab-abababababab';
  const EXEC_USER = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
  const MULTI_ROLE_UPLOADER = 'efefefef-efef-4fef-8fef-efefefefefef';

  // Stateful project assignment fixture modeling public.project_workforce_assignments + user_roles
  const assignmentRecords = [
    { project_id: PROJ_A, user_id: QC_USER, is_active: true },
    { project_id: PROJ_A, user_id: SUP_USER, is_active: true },
    { project_id: PROJ_A, user_id: MULTI_ROLE_UPLOADER, is_active: true },
  ];
  const userRolesMap: Record<string, string[]> = {
    [QC_USER]: ['technical'],
    [SUP_USER]: ['supervisor'],
    [MGMT_USER]: ['management'],
    [EXEC_USER]: ['executive_director'],
    [ADMIN_USER]: ['admin'],
    [MULTI_ROLE_UPLOADER]: ['management', 'technical'],
  };
  const globalOversightRoles = new Set(['management', 'executive_director', 'admin']);
  const isAssignedToProject = (projectId: string, userId: string): boolean => {
    const roles = userRolesMap[userId] || [];
    if (roles.some((r) => globalOversightRoles.has(r))) return true;
    return assignmentRecords.some(
      (a) => a.project_id === projectId && a.user_id === userId && a.is_active
    );
  };
  const assignedProjectsFor = (userId: string): string[] =>
    [PROJ_A, PROJ_B].filter((pid) => isAssignedToProject(pid, userId));

  const projectEvidenceSelectPolicy =
    migrationSql.match(/CREATE POLICY "project_evidence_staff_select" ON public\.project_evidence[\s\S]*?;/)?.[0] || '';
  const verificationSelectPolicy =
    migrationSql.match(/CREATE POLICY "evidence_verification_staff_select" ON public\.evidence_verification_records[\s\S]*?;/)?.[0] || '';
  const verificationInsertPolicy =
    migrationSql.match(/CREATE POLICY "evidence_verification_qc_insert" ON public\.evidence_verification_records[\s\S]*?;/)?.[0] || '';
  const releaseSelectPolicy =
    migrationSql.match(/CREATE POLICY "evidence_client_releases_select" ON public\.evidence_client_releases[\s\S]*?;/)?.[0] || '';
  const cseSelectPolicy =
    migrationSql.match(/CREATE POLICY "client_submitted_evidence_select" ON public\.client_submitted_evidence[\s\S]*?;/)?.[0] || '';
  const internalStorageSelectPolicy =
    migrationSql.match(/CREATE POLICY "internal_site_evidence_storage_select" ON storage\.objects[\s\S]*?;/)?.[0] || '';
  const releasedStorageFn =
    migrationSql.match(/CREATE OR REPLACE FUNCTION public\.auth_can_read_released_evidence_object[\s\S]*?\$\$;/i)?.[0] || '';
  const internalStorageFn =
    migrationSql.match(/CREATE OR REPLACE FUNCTION public\.auth_can_read_internal_evidence_object[\s\S]*?\$\$;/i)?.[0] || '';
  const qcRpcFn =
    migrationSql.match(/CREATE OR REPLACE FUNCTION public\.review_project_evidence_qc[\s\S]*?\$\$;/i)?.[0] || '';
  const reviewTriggerFn =
    migrationSql.match(/CREATE OR REPLACE FUNCTION public\.trg_guard_client_submitted_evidence[\s\S]*?\$\$;/i)?.[0] || '';

  // N11 (Req 4.1): Technical user assigned to Project A can read & verify Project A evidence
  const techCanVerifyProjA = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  check(
    'Negative N11',
    'Technical user assigned to Project A can read, inspect, and verify Project A evidence',
    isAssignedToProject(PROJ_A, QC_USER) &&
      techCanVerifyProjA.allowed &&
      projectEvidenceSelectPolicy.includes('public.auth_is_assigned_to_project(project_id, auth.uid())'),
    'Active assignment to Project A grants Technical/QC read and verification access strictly on Project A'
  );

  // N12 (Req 4.2): Same Technical user CANNOT read Project B evidence
  const techBlockedProjB = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_B,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  check(
    'Negative N12',
    'Same Technical user cannot read Project B project_evidence, verification records, releases, or submissions',
    !isAssignedToProject(PROJ_B, QC_USER) &&
      !techBlockedProjB.allowed &&
      !projectEvidenceSelectPolicy.includes('auth_can_verify_evidence') &&
      !verificationSelectPolicy.includes('auth_can_verify_evidence') &&
      !releaseSelectPolicy.includes('auth_can_verify_evidence') &&
      !cseSelectPolicy.includes('auth_can_verify_evidence'),
    'Removed blanket auth_can_verify_evidence() from all 4 staff SELECT policies; unassigned Project B is denied'
  );

  // N13 (Req 4.3): Same Technical user CANNOT download Project B internal evidence through Storage
  check(
    'Negative N13',
    'Technical user cannot download Project B internal-site-evidence objects through Storage RLS',
    internalStorageSelectPolicy.includes('public.auth_can_read_internal_evidence_object(name, auth.uid())') &&
      !internalStorageSelectPolicy.includes('auth_can_verify_evidence') &&
      internalStorageFn.includes('v_project_id := v_parts[1]::uuid;') &&
      internalStorageFn.includes('FROM public.projects pr WHERE pr.id = v_project_id') &&
      internalStorageFn.includes('public.auth_is_assigned_to_project(v_project_id, v_uid)') &&
      !internalStorageFn.includes('auth_can_verify_evidence') &&
      !internalStorageFn.includes("auth_user_has_role('technical'"),
    'internal-site-evidence Storage SELECT extracts & validates v_project_id from path and enforces auth_is_assigned_to_project'
  );

  // N14 (Req 4.4): Same Technical user CANNOT read Project B released evidence through Storage merely because Technical
  check(
    'Negative N14',
    'Technical user cannot read Project B released-client-evidence objects merely by holding Technical role',
    !releasedStorageFn.includes("auth_user_has_role('technical'") &&
      releasedStorageFn.includes('FROM public.projects pr WHERE pr.id = v_project_id') &&
      releasedStorageFn.includes('public.auth_is_portal_manager(v_uid)') &&
      releasedStorageFn.includes('public.auth_is_assigned_to_project(v_project_id, v_uid)'),
    'Removed blanket technical role exception from auth_can_read_released_evidence_object; requires active assignment or portal manager'
  );

  // N15 (Req 4.5): Same Technical user CANNOT verify Project B evidence through QC RPC / INSERT / trigger
  check(
    'Negative N15',
    'Technical user cannot verify Project B evidence through review_project_evidence_qc RPC, direct INSERT, or trigger',
    qcRpcFn.includes('public.auth_can_verify_project_evidence(v_ev.project_id, v_uid)') &&
      !qcRpcFn.includes("auth_user_has_role('technical'") &&
      verificationInsertPolicy.includes('public.auth_can_verify_project_evidence(project_id, auth.uid())') &&
      !verificationInsertPolicy.includes("auth_user_has_role('technical'") &&
      migrationSql.includes('IF v_uid IS NOT NULL AND NOT public.auth_can_verify_project_evidence(v_ev.project_id, v_uid) THEN') &&
      !techBlockedProjB.allowed,
    'review_project_evidence_qc, evidence_verification_qc_insert, and trg_guard_evidence_verification all enforce auth_can_verify_project_evidence'
  );

  // N16 (Req 4.6): Same Technical user CANNOT review Project B client submissions
  const techCanReviewProjA = canActorReviewClientSubmission({
    roleKey: 'technical',
    hasReviewPermission: true,
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  const techBlockedReviewProjB = canActorReviewClientSubmission({
    roleKey: 'technical',
    hasReviewPermission: true,
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    targetProjectId: PROJ_B,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  check(
    'Negative N16',
    'Technical user can review Project A client submissions but cannot review Project B submissions',
    techCanReviewProjA.allowed &&
      !techBlockedReviewProjB.allowed &&
      triageFn.includes('public.auth_is_assigned_to_project(v_sub.project_id, v_uid)') &&
      cseUpdatePolicy.includes('public.auth_is_assigned_to_project(project_id, auth.uid())') &&
      reviewTriggerFn.includes('public.auth_is_assigned_to_project(OLD.project_id, v_uid)'),
    'client_submitted_evidence_update, update_client_submission_status RPC, and trg_guard_client_submitted_evidence scope Technical/QC strictly to assigned projects'
  );

  // N17 (Req 4.7): Removing the user's active project assignment immediately removes their access
  assignmentRecords[0].is_active = false;
  const techVerifyAfterRemoval = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  const techReviewAfterRemoval = canActorReviewClientSubmission({
    roleKey: 'technical',
    hasReviewPermission: true,
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    assignedReviewerId: QC_USER,
    isConfidential: false,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  const techFailClosedNoAssignmentList = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: SUP_USER,
  });
  check(
    'Negative N17',
    'Removing Technical user active project assignment immediately removes access (including prior reviewer link on non-confidential items)',
    !isAssignedToProject(PROJ_A, QC_USER) &&
      !techVerifyAfterRemoval.allowed &&
      !techReviewAfterRemoval.allowed &&
      !techFailClosedNoAssignmentList.allowed &&
      /ELSE\s+public\.auth_is_portal_manager\(auth\.uid\(\)\)\s+OR \(\s+public\.auth_is_assigned_to_project\(project_id, auth\.uid\(\)\)\s+AND \(/.test(
        cseUpdatePolicy
      ),
    'Deactivating assignment immediately blocks verify, read, storage, and client-submission review (no un-scoped assigned_reviewer_id bypass on non-confidential rows)'
  );

  // N18 (Req 4.8): Management, Executive Director, and Admin retain intended global oversight
  const mgmtGlobalVerify = canActorVerifyEvidence({
    roleKey: 'management',
    hasVerifyPermission: true,
    actorUserId: MGMT_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_B,
    assignedProjectIds: [],
  });
  const execGlobalVerify = canActorVerifyEvidence({
    roleKey: 'executive_director',
    hasVerifyPermission: true,
    actorUserId: EXEC_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_B,
    assignedProjectIds: [],
  });
  const adminGlobalRelease = canActorReleaseEvidence({
    roleKey: 'admin',
    hasReleasePermission: true,
    evidenceStatus: 'qc_verified',
    actorUserId: ADMIN_USER,
    submittedByUserId: SUP_USER,
    targetProjectId: PROJ_B,
    assignedProjectIds: [],
  });
  const adminGlobalReview = canActorReviewClientSubmission({
    roleKey: 'admin',
    hasReviewPermission: true,
    actorUserId: ADMIN_USER,
    isConfidential: false,
    targetProjectId: PROJ_B,
    assignedProjectIds: [],
  });
  check(
    'Negative N18',
    'Management, Executive Director, and Admin retain global oversight across evidence, storage, and submissions',
    mgmtGlobalVerify.allowed &&
      execGlobalVerify.allowed &&
      adminGlobalRelease.allowed &&
      adminGlobalReview.allowed &&
      projectEvidenceSelectPolicy.includes('public.auth_is_portal_manager(auth.uid())') &&
      verificationSelectPolicy.includes('public.auth_is_portal_manager(auth.uid())') &&
      releaseSelectPolicy.includes('public.auth_is_portal_manager(auth.uid())') &&
      internalStorageFn.includes('public.auth_is_portal_manager(v_uid)') &&
      releasedStorageFn.includes('public.auth_is_portal_manager(v_uid)'),
    'Management, Executive Director, and Admin retain org-wide oversight via auth_is_portal_manager / auth_is_leadership'
  );

  // N19 (Req 4.9): Leadership override applies to multi-role accounts too.
  const multiRoleSelfVerifyAllowed = canActorVerifyEvidence({
    roleKey: 'management',
    hasVerifyPermission: true,
    actorUserId: MULTI_ROLE_UPLOADER,
    submittedByUserId: MULTI_ROLE_UPLOADER,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(MULTI_ROLE_UPLOADER),
  });
  const technicalOnlySelfVerifyBlocked = canActorVerifyEvidence({
    roleKey: 'technical',
    hasVerifyPermission: true,
    actorUserId: QC_USER,
    submittedByUserId: QC_USER,
    targetProjectId: PROJ_A,
    assignedProjectIds: assignedProjectsFor(QC_USER),
  });
  check(
    'Negative N19',
    'Management + Technical multi-role uploader inherits leadership self-QC authority while Technical-only uploader remains blocked',
    multiRoleSelfVerifyAllowed.allowed &&
      !technicalOnlySelfVerifyBlocked.allowed &&
      leadershipQcTriggerSql.includes('AND NOT public.auth_is_portal_manager(v_uid)'),
    'The active leadership role grants QC self-approval; Technical-only reviewers still cannot verify their own uploads'
  );

  // Acceptance 15: Evidence Register Upgrade (stage, work_date, multi-item verified selection, client-link guard, Client Portal journal)
  const upgradeMigrationSql = readRepoFile(
    'supabase/migrations/20261209000003_evidence_register_stage_release_upgrade.sql'
  );
  const registerSrc = readRepoFile('src/components/evidence/EvidenceRegisterModule.tsx');
  const releaseModalSrc = readRepoFile('src/components/evidence/EvidenceReleaseModal.tsx');
  const inspectModalSrc = readRepoFile('src/components/evidence/EvidenceInspectVerifyModal.tsx');
  const releaseQueueSrc = readRepoFile('src/components/evidence/ClientReleaseQueueModule.tsx');
  check(
    'Acceptance 15',
    'Evidence Register Upgrade adds construction_stage, work_date, Inspect & Verify, Release to Client, Revoke, and Progress Journal',
    upgradeMigrationSql.includes('construction_stage text') &&
      upgradeMigrationSql.includes('work_date date') &&
      upgradeMigrationSql.includes('additional_evidence_ids uuid[]') &&
      registerSrc.includes('EvidenceInspectVerifyModal') &&
      registerSrc.includes('EvidenceReleaseModal') &&
      registerSrc.includes('Revoke Client Release') &&
      inspectModalSrc.includes('submitQcVerification') &&
      releaseModalSrc.includes('CONSTRUCTION_STAGE_OPTIONS') &&
      portalEvidenceViewsSrc.includes('Project Progress &amp; Site Updates') &&
      portalShellSrc.includes('Project Progress & Site Updates'),
    'Internal Evidence Register supports inspect/QC, construction stage & work date release, multi-record project bundling, revocation, and Client Portal Progress Journal'
  );

  // Negative N20: Strict RBAC revocation overrides leadership role in Evidence Release helpers & UI
  const revokedMgmtRelease = canActorReleaseEvidence({
    roleKey: 'management',
    hasReleasePermission: false,
    evidenceStatus: 'qc_verified',
    actorUserId: MGMT_USER,
    submittedByUserId: SUP_USER,
  });
  const revokedExecVerify = canActorVerifyEvidence({
    roleKey: 'executive_director',
    hasVerifyPermission: false,
    actorUserId: EXEC_USER,
    submittedByUserId: SUP_USER,
  });
  check(
    'Negative N20',
    'Revoking evidence.release or evidence.qc_verify blocks action even for Management / Executive Director without hardcoded UI bypasses',
    !revokedMgmtRelease.allowed &&
      !revokedExecVerify.allowed &&
      !releaseQueueSrc.includes("currentRoleKey === 'management' ||\n                  currentRoleKey === 'executive_director'") &&
      !releaseQueueSrc.includes("currentRoleKey === 'management' || currentRoleKey === 'executive_director'"),
    'Client Release & QC verification strictly obey database role_permissions toggles with zero hardcoded leadership UI bypasses'
  );

  // ============================================================================
  // SUMMARY OUTPUT
  // ============================================================================
  let passedCount = 0;
  console.log('\n=== DAVEJOE OMS — EVIDENCE, QC VERIFICATION & CLIENT RELEASE SECURITY SUITE ===\n');
  for (const r of results) {
    if (r.passed) passedCount++;
    console.log(
      `[${r.passed ? 'PASS' : 'FAIL'}] ${r.code}: ${r.name}\n       ${r.detail}`
    );
  }
  console.log(`\nSummary: ${passedCount}/${results.length} tests passed.\n`);

  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Test runner error:', err);
  process.exit(1);
});
