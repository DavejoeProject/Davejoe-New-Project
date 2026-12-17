import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const read = (relativePath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');

const attendance = read('src/services/attendanceService.ts');
const assigned = read('src/services/assignedProjectsService.ts');
const auth = read('src/context/AuthContext.tsx');
const authService = read('src/services/authService.ts');
const adminService = read('src/services/adminService.ts');
const app = read('src/App.tsx');
const ceoDashboard = read('src/components/dashboard/CeoDashboard.tsx');
const widget = read('src/components/attendance/DailyAttendanceWidget.tsx');
const artisanDash = read('src/components/artisan/ArtisanDashboard.tsx');
const artisanSvc = read('src/services/artisanDashboardService.ts');
const workforceSvc = read('src/services/workforceService.ts');
const workforceMod = read('src/components/dashboard/WorkforceModule.tsx');
const projectControlSvc = read('src/services/projectControlService.ts');
const supervisorSvc = read('src/services/siteSupervisorService.ts');
const assignWorkforceModal = read('src/components/dashboard/AssignWorkforceModal.tsx');
const assignWorkerModal = read('src/components/dashboard/AssignWorkerModal.tsx');
const addWorkforceModal = read('src/components/dashboard/AddWorkforceModal.tsx');
const hint = read('src/components/help/ContextualHintDock.tsx');
const crm = read('src/components/crm/CrmWorkspace.tsx');
const evidence = read('src/components/evidence/EvidenceRegisterModule.tsx');
const qcQueue = read('src/components/evidence/QcVerificationQueueModule.tsx');
const helpTip = read('src/components/help/HelpTip.tsx');
const adminQcGrant = read('supabase/migrations/20261217172534_grant_admin_evidence_qc_verify.sql');
const adminQcScope = read('supabase/migrations/20261217172704_allow_admin_qc_verification.sql');
const evidenceWorkflow = read('src/services/evidenceWorkflowService.ts');
const leadershipSelfQc = read('supabase/migrations/20261217174938_allow_leadership_self_qc_approval.sql');
const migration = read('supabase/migrations/20261217170000_staff_access_attendance_reliability.sql');

const EXACT_UNASSIGNED_COPY =
  'No active project is assigned to your account. Ask Administration or the Project Manager to add you to the correct project.';

const checks: Array<[string, boolean]> = [
  [
    'Management / CEO and Executive Director do not load or render personal attendance and clock-in/out controls',
    widget.includes("const PERSONAL_ATTENDANCE_EXEMPT_ROLES = new Set(['management', 'executive_director'])") &&
      widget.includes("PERSONAL_ATTENDANCE_EXEMPT_ROLES.has(currentRoleKey || '')") &&
      widget.includes('if (!user || isLeadershipAttendanceExempt)') &&
      widget.includes('if (isLeadershipAttendanceExempt) return null;'),
  ],
  [
    'Clock-in and clock-out are server RPCs, not browser timestamp writes',
    attendance.includes("'clock_in_to_project'") &&
      attendance.includes("'clock_in_workforce_member'") &&
      attendance.includes("'clock_out_attendance'") &&
      !attendance.includes(".update({\n          updated_at: nowIso,\n          actual_hours: elapsedHours"),
  ],
  [
    'Attendance display reads explicit clock event timestamps and never guesses from updated_at',
    attendance.includes('clock_in_at') &&
      attendance.includes('clock_out_at') &&
      attendance.includes('is_clocked_out: Boolean(clockOutAt)') &&
      !attendance.includes('updatedMs - createdMs > 60000') &&
      !widget.includes('rec.created_at'),
  ],
  [
    'Attendance details and history include explicit clock fields',
    attendance.includes('clock_in_at,\n          clock_out_at,\n          actual_resumption_at') &&
      attendance.includes('clock_in_at,\n          clock_out_at,\n          actual_resumption_at,\n          evidence_reference'),
  ],
  [
    'Consistent unassigned attendance copy across DailyAttendanceWidget, ArtisanDashboard, and overtime guard',
    widget.includes(EXACT_UNASSIGNED_COPY) &&
      artisanDash.includes(EXACT_UNASSIGNED_COPY) &&
      artisanSvc.includes(EXACT_UNASSIGNED_COPY) &&
      !artisanSvc.includes("from('projects').select('id').limit(1)"),
  ],
  [
    'All 10 Davejoe role dashboards expose attendance without duplicate widgets',
    [
      'src/components/dashboard/CeoDashboard.tsx',
      'src/components/admin/AdminDashboard.tsx',
      'src/components/supervisor/SupervisorDashboard.tsx',
      'src/components/technical/TechnicalDashboard.tsx',
      'src/components/procurement/ProcurementDashboard.tsx',
      'src/components/accounts/AccountsDashboard.tsx',
      'src/components/social-media/SocialMediaDashboard.tsx',
      'src/components/crm/CrmWorkspace.tsx',
      'src/components/dashboard/AttendanceModule.tsx',
    ].every((p) => read(p).includes('<DailyAttendanceWidget')) &&
      ceoDashboard.includes("currentModule !== 'attendance'") &&
      artisanDash.includes("Today's Attendance Status"),
  ],
  [
    'Project list resolves direct assignment_role, ignores removed rows and expired workforce assignments',
    assigned.includes('assignment_role') &&
      assigned.includes(".is('removed_at', null)") &&
      assigned.includes('end_date.gte') &&
      !assigned.includes('wfByPhone') &&
      supervisorSvc.includes("workerStatus !== 'active'") &&
      supervisorSvc.includes('item.end_date && String(item.end_date) < todayLagos'),
  ],
  [
    'Project detail service verifies the current user is actively assigned before querying details',
    assigned.includes('Access denied. This project is not actively assigned to your account.'),
  ],
  [
    'Auth refresh cancels stale async loads after session and RBAC awaits, enforces membership_status active, and guards /crm',
    auth.includes('authLoadSequence') &&
      auth.includes('requestSequence !== authLoadSequence.current') &&
      auth.includes('currentSession.user.id !== authUser.id') &&
      auth.includes('setPermissions([])') &&
      auth.includes('setCurrentRoleKey(null)') &&
      authService.includes("'crm_sales'") &&
      authService.includes(".eq('membership_status', 'active')") &&
      adminService.includes("'crm_sales'") &&
      app.includes("hasCompanyAccess('davejoe_interiors')") &&
      app.includes("hasPermission('crm.view')"),
  ],
  [
    'Workforce onboarding, atomic project assignment RPCs, roleOnProject, expectedDailyHours, and Staff Readiness Integrity Report are wired',
    workforceSvc.includes("'assign_staff_to_project'") &&
      workforceSvc.includes("'admin_provision_workforce_identity'") &&
      workforceSvc.includes("'get_staff_readiness_integrity_report'") &&
      workforceSvc.includes("'crm_sales'") &&
      projectControlSvc.includes("'assign_staff_to_project'") &&
      assignWorkforceModal.includes('expectedDailyHours') &&
      assignWorkforceModal.includes('roleOnProject') &&
      assignWorkforceModal.includes('w.primaryRoleSlug') &&
      assignWorkforceModal.includes("(selectedWorkerId.startsWith('profile:') && !workforceType)") &&
      assignWorkerModal.includes('staffCandidate') &&
      assignWorkerModal.includes('expectedDailyHours') &&
      addWorkforceModal.includes('workforceType') &&
      workforceMod.includes('Staff Readiness &amp; Data Integrity Report'),
  ],
  [
    'Individual contextual question marks open local help popovers and the global page guide is not mounted',
    !app.includes('<ContextualHintDock />') &&
      !app.includes('<MyMarketingLauncher />') &&
      hint.includes('export const ContextualQuestionHint') &&
      hint.includes('setIsOpen((open) => !open)') &&
      hint.includes('hint.whatItIsFor') &&
      hint.includes('hint.permissionsNeeded') &&
      helpTip.includes('CircleHelp') &&
      evidence.includes('<HelpTip') &&
      qcQueue.includes('<HelpTip') &&
      [
        'src/components/dashboard/Header.tsx',
        'src/components/admin/AdminDashboard.tsx',
        'src/components/supervisor/SupervisorDashboard.tsx',
        'src/components/technical/TechnicalDashboard.tsx',
        'src/components/procurement/ProcurementDashboard.tsx',
        'src/components/accounts/AccountsDashboard.tsx',
        'src/components/social-media/SocialMediaDashboard.tsx',
        'src/components/artisan/ArtisanDashboard.tsx',
        'src/components/crm/CrmWorkspace.tsx',
        'src/components/crm/MyMarketingWorkspace.tsx',
        'src/components/crm/CrmOperationsWorkspace.tsx',
        'src/components/client-portal/portal/PortalShell.tsx',
        'src/components/rehab/inventory/FactoryInventoryCsDashboard.tsx',
        'src/components/rehab/operator/MachineOperatorDashboard.tsx',
        'src/components/attendance/DailyAttendanceWidget.tsx',
        'src/components/dashboard/WorkforceModule.tsx',
        'src/components/projects/AssignedProjectsSection.tsx',
      ].every((p) => read(p).includes('<ContextualQuestionHint')),
  ],
  [
    'My Marketing is a CRM menu item with a permission-gated route, not a floating widget',
    !app.includes('<MyMarketingLauncher />') &&
      crm.includes("{ id: 'my-marketing', label: 'My Marketing', icon: Megaphone }") &&
      crm.includes("navigate('/my-marketing')") &&
      crm.includes("item.id === 'my-marketing'") &&
      crm.includes("permissions.includes('crm.capture')"),
  ],
  [
    'Admin, Management and Executive Director may self-approve QC while other reviewers remain restricted',
    adminQcGrant.includes("p.code = 'evidence.qc_verify'") &&
      adminQcGrant.includes("lower(r.slug) = 'admin'") &&
      adminQcScope.includes('auth_is_portal_manager(v_uid)') &&
      evidenceWorkflow.includes("const GLOBAL_OVERSIGHT_ROLES = new Set(['management', 'executive_director', 'admin'])") &&
      evidenceWorkflow.includes(
        "!GLOBAL_OVERSIGHT_ROLES.has(normalizedRole) &&\n    submittedByUserId &&\n    actorUserId === submittedByUserId"
      ) &&
      leadershipSelfQc.includes('v_ev.submitted_by = v_uid') &&
      leadershipSelfQc.includes('AND NOT public.auth_is_portal_manager(v_uid)') &&
      leadershipSelfQc.includes('public.auth_can_verify_evidence(v_uid)') &&
      evidence.includes("hasPermission('evidence.upload')") &&
      evidence.includes('accept="image/*') &&
      qcQueue.includes('hasVerifyPermission'),
  ],
  [
    'Migration stores clock-in/out events, prevents dollar-quote syntax errors, and enforces single daily attendance & active project uniqueness',
    migration.includes('add column if not exists clock_in_at') &&
      migration.includes('add column if not exists clock_out_at') &&
      migration.includes('add column if not exists expected_daily_hours') &&
      migration.includes('attendance_records_one_daily_session_per_worker') &&
      migration.includes('project_workforce_assignments_one_active_per_project') &&
      !/as \$\r?\n/.test(migration) &&
      !/^\s*\$;/m.test(migration) &&
      migration.includes("notify pgrst, 'reload schema';"),
  ],
  [
    'Migration provisions only active Davejoe staff with profile_id RPCs and atomic assignment',
    migration.includes("replace(lower(c.slug), '_', '-') = 'davejoe-interiors'") &&
      migration.includes('Client and Rehab accounts cannot use Davejoe staff attendance') &&
      migration.includes('ensure_user_workforce_member') &&
      migration.includes('admin_provision_workforce_identity') &&
      migration.includes('assign_staff_to_project') &&
      migration.includes('get_staff_readiness_integrity_report'),
  ],
  [
    'Migration drops all legacy permissive policies and enforces company-scoped + project-assigned RLS',
    migration.includes('attendance_select_scoped') &&
      migration.includes('project_tasks_select_scoped') &&
      migration.includes('project_workforce_assignments_select_scoped') &&
      migration.includes('project_members_select_scoped') &&
      migration.includes('workforce_members_select_scoped') &&
      migration.includes('progress_updates_client_ack_scoped') &&
      migration.includes('drop policy if exists workforce_members_select_policy') &&
      migration.includes('drop policy if exists project_workforce_assignments_select_policy') &&
      migration.includes('auth_has_company_id_access(pr.company_id)'),
  ],
  [
    'Project full-detail SECURITY DEFINER RPC checks active assignment and company membership',
    migration.includes('CREATE OR REPLACE FUNCTION public.get_my_project_full_details(p_project_id uuid)') &&
      migration.includes('This project belongs to a company your account cannot access.'),
  ],
];

let failed = false;
for (const [name, pass] of checks) {
  console.log(`- ${name}: ${pass ? 'PASS' : 'FAIL'}`);
  if (!pass) failed = true;
}
assert.equal(failed, false, 'Staff access and attendance verification failed.');
console.log(`Staff access and attendance verification passed (${checks.length} checks).`);
