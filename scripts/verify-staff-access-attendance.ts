import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const read = (relativePath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');

const attendance = read('src/services/attendanceService.ts');
const assigned = read('src/services/assignedProjectsService.ts');
const auth = read('src/context/AuthContext.tsx');
const app = read('src/App.tsx');
const crm = read('src/components/crm/CrmWorkspace.tsx');
const evidence = read('src/components/evidence/EvidenceRegisterModule.tsx');
const qcQueue = read('src/components/evidence/QcVerificationQueueModule.tsx');
const helpTip = read('src/components/help/HelpTip.tsx');
const adminQcGrant = read('supabase/migrations/20261217172534_grant_admin_evidence_qc_verify.sql');
const adminQcScope = read('supabase/migrations/20261217172704_allow_admin_qc_verification.sql');
const migration = read('supabase/migrations/20261217170000_staff_access_attendance_reliability.sql');

const checks: Array<[string, boolean]> = [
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
      !attendance.includes('updatedMs - createdMs > 60000'),
  ],
  [
    'Attendance details and history include explicit clock fields',
    attendance.includes('clock_in_at,\n          clock_out_at,\n          actual_resumption_at') &&
      attendance.includes('clock_in_at,\n          clock_out_at,\n          actual_resumption_at,\n          evidence_reference'),
  ],
  [
    'Project list resolves direct assignment_role, ignores removed rows and expired workforce assignments',
    assigned.includes('assignment_role') &&
      assigned.includes(".is('removed_at', null)") &&
      assigned.includes('end_date.gte') &&
      !assigned.includes('wfByPhone'),
  ],
  [
    'Project detail service verifies the current user is actively assigned before querying details',
    assigned.includes('Access denied. This project is not actively assigned to your account.'),
  ],
  [
    'Auth refresh rejects stale sessions and clears stale RBAC state after a failed load',
    auth.includes('authLoadSequence') &&
      auth.includes('currentSession.user.id !== authUser.id') &&
      auth.includes('setPermissions([])') &&
      auth.includes('setCurrentRoleKey(null)'),
  ],
  [
    'Field-level question-mark help is used and the global page guide is not mounted',
    !app.includes('<ContextualHintDock />') &&
      !app.includes('<MyMarketingLauncher />') &&
      helpTip.includes('CircleHelp') &&
      evidence.includes('<HelpTip') &&
      evidence.includes('Internal Site Notes (Never Shown to Client)') &&
      qcQueue.includes('<HelpTip') &&
      qcQueue.includes('QC Findings &amp; Technical Notes'),
  ],
  [
    'My Marketing is a CRM navigation item, not a floating global widget',
    !app.includes('<MyMarketingLauncher />') &&
      crm.includes("{ id: 'my-marketing', label: 'My Marketing', icon: Megaphone }") &&
      crm.includes("navigate('/my-marketing')"),
  ],
  [
    'Admin has evidence QC permission and global QC authorization while separation of duties remains enforced',
    adminQcGrant.includes("p.code = 'evidence.qc_verify'") &&
      adminQcGrant.includes("lower(r.slug) = 'admin'") &&
      adminQcScope.includes('auth_is_portal_manager(v_uid)') &&
      adminQcScope.includes('v_ev.submitted_by = v_uid') &&
      evidence.includes('hasPermission(\'evidence.upload\')') &&
      evidence.includes('accept="image/*'),
  ],
  [
    'Migration stores clock-in/out events and uses a single daily workforce attendance identity',
    migration.includes('add column if not exists clock_in_at') &&
      migration.includes('add column if not exists clock_out_at') &&
      migration.includes('attendance_records_one_daily_session_per_worker'),
  ],
  [
    'Migration provisions only active Davejoe staff with a company membership',
    migration.includes("replace(lower(c.slug), '_', '-') = 'davejoe-interiors'") &&
      migration.includes('Client and Rehab accounts cannot use Davejoe staff attendance') &&
      migration.includes('ensure_user_workforce_member'),
  ],
  [
    'Migration enforces company-scoped tasks, workforce assignments and attendance policies',
    migration.includes('attendance_select_scoped') &&
      migration.includes('project_tasks_select_scoped') &&
      migration.includes('project_workforce_assignments_select_scoped') &&
      migration.includes('project_members_select_scoped') &&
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
