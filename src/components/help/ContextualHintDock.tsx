import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  HelpCircle,
  KeyRound,
  Lightbulb,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getRouteForRole, StandardRoleKey } from '../../services/authService';

interface ScopedItem {
  text: string;
  requiredPermissions?: string[];
  allowedRoles?: StandardRoleKey[];
}

interface NextStepLink {
  label: string;
  to: string;
  requiredPermissions?: string[];
  allowedRoles?: StandardRoleKey[];
}

interface ContextHint {
  id: string;
  eyebrow: string;
  title: string;
  whatItIsFor: string;
  whoShouldUseIt: string;
  whatYouCanDoHere: ScopedItem[];
  steps: ScopedItem[];
  requiredInfo: string[];
  permissionsNeeded: string;
  whatHappensAfter: string;
  troubleshooting: string[];
  whereToGoNext: NextStepLink[];
}

const LEADERSHIP_AND_ADMIN_ROLES: StandardRoleKey[] = [
  'management',
  'executive_director',
  'admin',
];

const HINTS: Array<{ match: (path: string) => boolean; hint: ContextHint }> = [
  {
    match: (path) => path.startsWith('/access-denied'),
    hint: {
      id: 'access-denied',
      eyebrow: 'Access & Authentication',
      title: 'Resolve a blocked or restricted workspace',
      whatItIsFor:
        'Explains why a route was blocked and guides you back to the workspace authorized for your active role and company membership.',
      whoShouldUseIt:
        'Any signed-in user redirected from a restricted module or missing company access.',
      whatYouCanDoHere: [
        { text: 'Confirm your signed-in account, active profile status, and current primary role.' },
        { text: 'Return safely to your authorized home dashboard.' },
      ],
      steps: [
        { text: 'Review which company (Davejoe Interiors vs Rehab Global) and role the blocked route requires.' },
        { text: 'If you have multiple roles, sign out and select the matching role on the sign-in screen.' },
        { text: 'If your role or Davejoe Interiors company membership is missing, ask Administration or Leadership to update User & Role Access.' },
      ],
      requiredInfo: [
        'Active staff profile (`status = active`)',
        'Active `davejoe_interiors` company membership',
        'Required database role and permission code',
      ],
      permissionsNeeded: 'Active authenticated account with the matching role and company membership.',
      whatHappensAfter:
        'Once Administration grants the missing role, permission, or company access, refreshing or signing back in opens the workspace immediately.',
      troubleshooting: [
        'A missing project assignment will block project-scoped actions even if your role allows the module.',
        'Rehab Global and Client Partner accounts cannot access Davejoe internal staff routes.',
      ],
      whereToGoNext: [
        { label: 'Return to My Dashboard', to: '/' },
      ],
    },
  },
  {
    match: (path) =>
      path === '/attendance' ||
      path.startsWith('/attendance/') ||
      path.includes('/workforce/attendance') ||
      path.includes('/staff/attendance') ||
      path.startsWith('/supervisor/attendance'),
    hint: {
      id: 'attendance',
      eyebrow: 'Daily Attendance & Timekeeping',
      title: 'Record shifts accurately on active projects',
      whatItIsFor:
        'Tracks daily shift check-ins, server-verified timestamps, site GPS evidence, worked hours, and shift history in Africa/Lagos time.',
      whoShouldUseIt:
        'All 10 Davejoe internal staff roles clocking in/out for themselves, plus Site Supervisors, Admin, Management, and Executive Director monitoring attendance.',
      whatYouCanDoHere: [
        { text: 'View today’s real-time shift state, selected project site, and elapsed duty timer.' },
        { text: 'Clock in once per Africa/Lagos calendar day on an active, started project assigned to you.', requiredPermissions: ['attendance.create'] },
        { text: 'Clock out cleanly to lock actual hours worked from explicit clock-in and clock-out timestamps.' },
        { text: 'Review personal attendance history or supervise project workforce attendance logs.', requiredPermissions: ['attendance.view'] },
      ],
      steps: [
        { text: 'Confirm you hold an active assignment on the project before attempting to clock in.' },
        { text: 'Select the correct project site in the Daily Attendance card when assigned to multiple sites.' },
        { text: 'Click Clock In for Today on arrival; allow GPS when prompted or record manual check-in if unavailable.' },
        { text: 'Click Clock Out of Duty at shift close so server hours calculate accurately.' },
        { text: 'Site Supervisors can also record team attendance for active, non-expired site workers.', allowedRoles: ['supervisor', 'admin', 'management', 'executive_director'] },
      ],
      requiredInfo: [
        'Active Davejoe profile + linked Workforce Directory identity (`profile_id`)',
        'Active, non-expired project assignment whose start date is today or earlier',
        'Project status must not be closed, cancelled, or completed',
      ],
      permissionsNeeded:
        '`attendance.create` for personal clock-in; `attendance.view` / `attendance.update` (scoped to assigned projects for supervisors) to view or record site rosters.',
      whatHappensAfter:
        'The server stamps `clock_in_at`, `clock_out_at`, `actual_hours`, and `expected_hours` from your project assignment and updates personal and management attendance registers.',
      troubleshooting: [
        'If you see "No active project is assigned to your account. Ask Administration or the Project Manager to add you to the correct project.", ask Admin or your supervisor to assign you with an active date range.',
        'If a project shows "Starts [date]", wait until the effective start date to clock in.',
        'Expired assignments or closed projects are automatically blocked from new clock-ins.',
      ],
      whereToGoNext: [
        { label: 'Staff & Workforce Directory', to: '/management/workforce', allowedRoles: ['management'] },
        { label: 'Staff & Workforce Directory', to: '/executive/workforce', allowedRoles: ['executive_director'] },
        { label: 'Staff & Workforce Directory', to: '/admin', allowedRoles: ['admin'] },
        { label: 'Supervisor Projects', to: '/supervisor/projects', allowedRoles: ['supervisor'] },
      ],
    },
  },
  {
    match: (path) =>
      /\/(management|executive)\/(workforce|staff)\/[0-9a-f-]+/i.test(path),
    hint: {
      id: 'staff-control-centre',
      eyebrow: 'Staff Control Centre',
      title: 'Inspect an individual staff member’s readiness and history',
      whatItIsFor:
        'Shows a single staff member’s linked Workforce Identity, project assignments, attendance history, overtime, productivity, and conduct records.',
      whoShouldUseIt:
        'Management / CEO, Executive Director, and Administration Coordinator.',
      whatYouCanDoHere: [
        { text: 'Verify profile linkage (`profile_id`), workforce code, trade, and permanent/temporary status.' },
        { text: 'Review active, future-dated, and expired project assignments plus expected daily hours.' },
        { text: 'Deactivate expired assignments or assign the staff member to a new project.', requiredPermissions: ['workforce.assign'] },
      ],
      steps: [
        { text: 'Check the header badge to verify the Workforce Identity status is Active.' },
        { text: 'Inspect Current & Past Assignments to confirm dates (`start_date` / `end_date`) and `role_on_project`.' },
        { text: 'Review Recent Attendance to confirm explicit `clock_in_at` and `clock_out_at` timestamps.' },
      ],
      requiredInfo: [
        'Valid `workforce_members.id` record',
        'Active `start_date` / `end_date` and `expected_daily_hours` for project assignments',
      ],
      permissionsNeeded:
        '`workforce.view` to inspect; `workforce.assign` / `workforce.update` to modify assignments or worker status.',
      whatHappensAfter:
        'Status updates or assignment changes immediately recalculate project access and attendance eligibility across the platform.',
      troubleshooting: [
        'If a staff user could not open their Control Centre previously, provision their Permanent or Temporary Workforce Identity from Staff Directory.',
        'Do not leave expired assignments marked active; update or deactivate outdated dates.',
      ],
      whereToGoNext: [
        { label: 'Back to Staff Directory', to: '/management/workforce', allowedRoles: ['management'] },
        { label: 'Back to Staff Directory', to: '/executive/workforce', allowedRoles: ['executive_director'] },
        { label: 'Back to Admin Workforce', to: '/admin', allowedRoles: ['admin'] },
      ],
    },
  },
  {
    match: (path) =>
      path.includes('/workforce') ||
      path.startsWith('/staff') ||
      path.includes('roles-permissions') ||
      path.includes('/users'),
    hint: {
      id: 'staff-workforce',
      eyebrow: 'Staff, Roles & Workforce Integrity',
      title: 'Onboard staff, enforce RBAC, and deploy to projects',
      whatItIsFor:
        'Manages Davejoe staff accounts, system roles, granular permissions, Workforce Identity provisioning (`permanent` | `temporary`), and the live Staff Readiness & Data Integrity Report.',
      whoShouldUseIt:
        'Admin Coordinators, Management / CEO, and Executive Director.',
      whatYouCanDoHere: [
        { text: 'Review all 10 Davejoe internal roles, search personnel, and open any Staff Control Centre.' },
        { text: 'Provision Workforce Directory identities (`permanent` or `temporary`) strictly linked via `profile_id`.' },
        { text: 'Assign staff to projects with `role_on_project`, `expected_daily_hours`, and start/end dates.', requiredPermissions: ['workforce.assign'] },
        { text: 'Audit missing identities, unassigned staff, inactive records, and expired active assignments in the Staff Readiness & Data Integrity Report.' },
      ],
      steps: [
        { text: 'Ensure the staff profile is Active with Davejoe Interiors company access and the correct system role.' },
        { text: 'Check the Staff Readiness & Data Integrity Report card to spot anyone missing a Workforce Identity or active project.' },
        { text: 'Click Assign Project directly on any staff row — if they need a Workforce Identity, choose Permanent or Temporary in the modal to provision and assign atomically.' },
        { text: 'Set Role on Project, Expected Daily Hours (default 8), and exact Start/End dates before saving.' },
      ],
      requiredInfo: [
        'Staff Engagement Type (`Permanent` or `Temporary`) for unlinked staff',
        'Target active Project, Role on Project, Expected Daily Hours (0.5–24), and Start Date',
      ],
      permissionsNeeded:
        '`workforce.view` / `users.view` to audit; `workforce.create` & `workforce.assign` to onboard and deploy; `roles.manage` for role permissions.',
      whatHappensAfter:
        'The atomic assignment RPC provisions the Workforce Identity (if needed), creates the unique active project assignment, syncs `project_members`, and unlocks project access and clock-in.',
      troubleshooting: [
        'A duplicate active assignment for the same staff member on the same project is rejected automatically.',
        'Rehab Global and Client Partner accounts are excluded from Davejoe Staff Directory by design.',
      ],
      whereToGoNext: [
        { label: 'Attendance Register', to: '/management/workforce/attendance', allowedRoles: ['management'] },
        { label: 'Attendance Register', to: '/executive/workforce/attendance', allowedRoles: ['executive_director'] },
        { label: 'Project Control List', to: '/management/projects', allowedRoles: ['management'] },
        { label: 'Project Control List', to: '/executive/projects', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/supervisor'),
    hint: {
      id: 'supervisor',
      eyebrow: 'Site Supervisor Workspace',
      title: 'Coordinate assigned site teams, attendance, and progress',
      whatItIsFor:
        'Central field operations workspace to manage assigned projects, supervise daily workforce attendance, log productivity, track materials, and submit site reports.',
      whoShouldUseIt:
        'Site Supervisors actively assigned to one or more Davejoe Interiors projects.',
      whatYouCanDoHere: [
        { text: 'Clock in/out for your own daily shift on an assigned project.', requiredPermissions: ['attendance.create'] },
        { text: 'View assigned projects, work packages, site teams, and material requests.', requiredPermissions: ['projects.view'] },
        { text: 'Record attendance for active, non-expired site workers on your assigned projects.', requiredPermissions: ['attendance.update'] },
        { text: 'Submit daily site reports, productivity logs, inspections, and site issues.' },
      ],
      steps: [
        { text: 'Clock in on your own Daily Attendance card at the start of site operations.' },
        { text: 'Open an assigned project under My Projects to inspect work packages and assigned workers.' },
        { text: 'Use Record Attendance to clock in active team members scheduled for today.' },
        { text: 'Submit Daily Site Reports and flag material shortages or safety issues promptly.' },
      ],
      requiredInfo: [
        'Active project assignment for both yourself and any worker you clock in',
        'Work date, completion notes, quantities, and site photos/evidence where applicable',
      ],
      permissionsNeeded:
        'Supervisor actions are strictly project-scoped; you can view and manage attendance/tasks only on projects where your assignment is active.',
      whatHappensAfter:
        'Site reports, attendance logs, and productivity entries feed Management KPIs and project progress updates immediately.',
      troubleshooting: [
        'Workers with expired end dates or inactive workforce status are filtered out of supervisor clock-in lists.',
        'If a project does not appear, confirm with Administration that your assignment is active and within date bounds.',
      ],
      whereToGoNext: [
        { label: 'My Projects', to: '/supervisor/projects' },
        { label: 'Site Attendance', to: '/supervisor/attendance' },
        { label: 'Daily Reports', to: '/supervisor/reports' },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/artisan'),
    hint: {
      id: 'artisan',
      eyebrow: 'Artisan / Field Workforce Portal',
      title: 'Clock in for your shift and execute assigned tasks',
      whatItIsFor:
        'Field execution portal showing today’s shift clock-in/out, assigned projects, technical task instructions, material remnants, and overtime requests.',
      whoShouldUseIt:
        'Artisans and site trades personnel with an active Davejoe profile and Workforce Identity.',
      whatYouCanDoHere: [
        { text: 'Clock in when arriving on an active, started project site and clock out at shift end.' },
        { text: 'Inspect assigned project details, BOQ materials, and site team contacts.' },
        { text: 'Acknowledge task instructions, update progress, and report leftover material remnants.' },
        { text: 'Submit overtime requests tied to an active project assignment.' },
      ],
      steps: [
        { text: 'Select your active project site in Today’s Shift and click CLOCK IN TODAY.' },
        { text: 'Open My Task Instructions to read safety notes, PPE requirements, and deliverables before starting work.' },
        { text: 'Log material remnants in Report Material Remnants if surplus materials remain on site.' },
        { text: 'Click CLOCK OUT (END SHIFT) when finishing your workday.' },
      ],
      requiredInfo: [
        'Active project assignment (not expired or future-dated)',
        'Reason for overtime when submitting an overtime request',
      ],
      permissionsNeeded:
        '`projects.view` and `attendance.create` scoped to actively assigned projects.',
      whatHappensAfter:
        'Your shift hours update your attendance history, task progress notifies supervisors/QC, and overtime requests enter the supervisor/management approval queue.',
      troubleshooting: [
        'If you see "No active project is assigned to your account. Ask Administration or the Project Manager to add you to the correct project.", ask Administration or your Site Supervisor to assign you first.',
        'Overtime requests cannot be submitted without an active project assignment.',
      ],
      whereToGoNext: [
        { label: 'Open Artisan Portal', to: '/artisan' },
      ],
    },
  },
  {
    match: (path) =>
      path.startsWith('/technical') ||
      path.includes('/qc-verification') ||
      path.includes('/evidence-register'),
    hint: {
      id: 'technical-qc',
      eyebrow: 'Technical Inspection & QC',
      title: 'Inspect deliverables and verify site evidence',
      whatItIsFor:
        'Quality assurance workspace for reviewing technical specifications, recording inspection findings, and verifying completion evidence before client release.',
      whoShouldUseIt:
        'Technical / QC Officers, Management / CEO, and Executive Director.',
      whatYouCanDoHere: [
        { text: 'Record your daily shift attendance against your assigned project.', requiredPermissions: ['attendance.create'] },
        { text: 'Review assigned project tasks, drawings, and technical specifications.', requiredPermissions: ['projects.view'] },
        { text: 'Record pass/fail QC checks, snag lists, and photographic inspection evidence.' },
      ],
      steps: [
        { text: 'Clock in on Today’s Attendance using an active assigned project.' },
        { text: 'Select an assigned project and open the work package or inspection item.' },
        { text: 'Verify work against specifications, attach inspection evidence, and mark pass or return for rework.' },
      ],
      requiredInfo: [
        'Inspection checklist result, site observations, and supporting photos/documents',
      ],
      permissionsNeeded:
        'Active project assignment plus `projects.view` / QC verification permissions.',
      whatHappensAfter:
        'Verified evidence becomes eligible for client release review; rejected items return to the site team with corrective actions.',
      troubleshooting: [
        'Technical QC sign-off is internal verification and stays separate from formal Client Partner approvals.',
      ],
      whereToGoNext: [
        { label: 'Technical Dashboard', to: '/technical', allowedRoles: ['technical'] },
        { label: 'Evidence Register', to: '/management/evidence-register', allowedRoles: ['management'] },
        { label: 'QC Verification Queue', to: '/executive/qc-verification', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) =>
      path.startsWith('/procurement') ||
      path.includes('/materials/procurement') ||
      path.includes('/materials/deliveries'),
    hint: {
      id: 'procurement',
      eyebrow: 'Procurement & Logistics',
      title: 'Source approved materials and confirm site deliveries',
      whatItIsFor:
        'Manages approved material requests, vendor sourcing, purchase orders, site deliveries, and procurement records.',
      whoShouldUseIt:
        'Procurement & Logistics officers, Management / CEO, and Executive Director.',
      whatYouCanDoHere: [
        { text: 'Clock in/out for your daily shift on an active assigned project.', requiredPermissions: ['attendance.create'] },
        { text: 'Review approved project material requirements and issue purchase orders.', requiredPermissions: ['projects.view'] },
        { text: 'Track supplier deliveries, quantities received, and delivery variances.' },
      ],
      steps: [
        { text: 'Clock in at the start of the workday via the Daily Attendance card.' },
        { text: 'Verify the project and approved material requirement quantity before raising a purchase order.' },
        { text: 'Record supplier pricing, expected delivery date, and actual delivered quantities upon arrival.' },
      ],
      requiredInfo: [
        'Approved project material request, supplier details, unit prices, and delivery note evidence',
      ],
      permissionsNeeded:
        'Baseline `dashboard.view`, `projects.view`, `attendance.create` plus procurement/material permissions.',
      whatHappensAfter:
        'Recorded purchase orders and deliveries update project material balances and notify Accounts & Site Supervisors.',
      troubleshooting: [
        'Always link procurements to the exact project rather than informal notes so project cost controls remain accurate.',
      ],
      whereToGoNext: [
        { label: 'Procurement Workspace', to: '/procurement', allowedRoles: ['procurement'] },
        { label: 'Materials Directory', to: '/management/materials', allowedRoles: ['management'] },
        { label: 'Procurement Orders', to: '/executive/materials/procurement', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) =>
      path.startsWith('/accounts') || path.includes('/financial-control'),
    hint: {
      id: 'accounts',
      eyebrow: 'Accounts & Financial Control',
      title: 'Maintain traceable project financial records and approvals',
      whatItIsFor:
        'Tracks project budgets, payment approvals, procurement reconciliations, disbursements, and financial audit trails.',
      whoShouldUseIt:
        'Accounts / Finance officers, Management / CEO, and Executive Director.',
      whatYouCanDoHere: [
        { text: 'Clock in/out for your daily shift via the Daily Attendance card.', requiredPermissions: ['attendance.create'] },
        { text: 'Review payment requests, invoices, and project budget variances.' },
        { text: 'Reconcile disbursements and flag missing receipts or discrepancies.' },
      ],
      steps: [
        { text: 'Confirm the project, vendor, or staff beneficiary on every financial transaction.' },
        { text: 'Verify supporting invoices, POs, or approved requests before releasing payment.' },
        { text: 'Update disbursement status and archive transaction references.' },
      ],
      requiredInfo: [
        'Project ID, supplier/staff payee, supporting invoice/receipt, and approval authorization',
      ],
      permissionsNeeded:
        'Accounts or Financial Control permissions under active Davejoe Interiors access.',
      whatHappensAfter:
        'Reconciled transactions update project financial control summaries and executive budget reports.',
      troubleshooting: [
        'Respect separation of duties: do not approve requests you originated where two-person approval applies.',
      ],
      whereToGoNext: [
        { label: 'Accounts Dashboard', to: '/accounts', allowedRoles: ['accounts'] },
        { label: 'Financial Control', to: '/management/financial-control', allowedRoles: ['management'] },
        { label: 'Financial Control', to: '/executive/financial-control', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/social-media'),
    hint: {
      id: 'social-media',
      eyebrow: 'Social Media & Communications',
      title: 'Plan, approve, and publish brand campaigns',
      whatItIsFor:
        'Manages content pipelines, campaign approvals, publishing schedules, and performance tracking for Davejoe Interiors.',
      whoShouldUseIt:
        'Social Media Managers and Leadership oversight.',
      whatYouCanDoHere: [
        { text: 'Clock in/out for daily attendance against your assigned operational project.', requiredPermissions: ['attendance.create'] },
        { text: 'Draft campaign posts, attach approved visual assets, and track publishing milestones.' },
        { text: 'Log published post URLs and engagement performance metrics.' },
      ],
      steps: [
        { text: 'Clock in on Today’s Attendance when beginning your shift.' },
        { text: 'Select the active campaign or content brief and verify brand guidelines.' },
        { text: 'Submit creatives for approval, schedule publication, and log results afterward.' },
      ],
      requiredInfo: [
        'Campaign brief, copy/creative assets, target channel, and published link',
      ],
      permissionsNeeded:
        'Baseline `dashboard.view`, `projects.view`, `attendance.create` plus communications workflow access.',
      whatHappensAfter:
        'Approved content moves to scheduled/published status and links to campaign analytics.',
      troubleshooting: [
        'Ask Administration to assign your account to your active communications/operations project before clocking in.',
      ],
      whereToGoNext: [
        { label: 'Social Media Workspace', to: '/social-media', allowedRoles: ['social_media_manager'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/crm/operations'),
    hint: {
      id: 'crm-operations',
      eyebrow: 'CRM Operations & Attribution Console',
      title: 'Govern lead attribution, duplicates, and pipeline scorecards',
      whatItIsFor:
        'Management control center for CRM duplicate reviews, originator attribution corrections, visit evidence review, and verified revenue scorecards.',
      whoShouldUseIt:
        'Management / CEO, Executive Director, Admin, and managers holding `crm.operations.manage`.',
      whatYouCanDoHere: [
        { text: 'Inspect Customer 360° timelines across leads, visits, referrals, and after-care.' },
        { text: 'Resolve duplicate account candidates and lock verified originator attribution.' },
        { text: 'Export filtered CRM performance and revenue CSV scorecards.', requiredPermissions: ['crm.reports.view'] },
      ],
      steps: [
        { text: 'Review pending duplicate matches and inspect originator timestamps before confirming.' },
        { text: 'Apply attribution corrections only with an explicit audit reason.' },
        { text: 'Review overdue follow-up escalations and export filtered reports.' },
      ],
      requiredInfo: [
        'Audit justification for any attribution change; verified match type for duplicate resolution',
      ],
      permissionsNeeded:
        '`crm.operations.manage` (and `crm.attribution.correct` / `crm.reports.view` where applicable) with active `davejoe_interiors` access.',
      whatHappensAfter:
        'Changes write to the immutable attribution audit log and update company-wide CRM scorecards.',
      troubleshooting: [
        'Rehab Global sales records stay excluded from Davejoe Interiors scorecards.',
      ],
      whereToGoNext: [
        { label: 'CRM Sales Workspace', to: '/crm', requiredPermissions: ['crm.view'] },
        { label: 'My Marketing Field Capture', to: '/my-marketing', requiredPermissions: ['crm.view'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/my-marketing'),
    hint: {
      id: 'my-marketing',
      eyebrow: 'My Marketing Field Capture',
      title: 'Capture leads, log field visits, and track referrals',
      whatItIsFor:
        'Mobile-first workspace for logging field prospecting visits, capturing new leads, uploading visit evidence, and tracking personal conversion scorecards.',
      whoShouldUseIt:
        'CRM Sales staff and any authorized Davejoe staff member capturing field leads or client referrals.',
      whatYouCanDoHere: [
        { text: 'Register new customer prospects with duplicate phone/email checks.' },
        { text: 'Log site/client visits with location context and visit evidence uploads.' },
        { text: 'Track personal follow-up tasks and My Performance commission/conversion metrics.' },
      ],
      steps: [
        { text: 'Search existing accounts first to avoid creating duplicate customer records.' },
        { text: 'Log your field visit or lead with contact phone, source, and next follow-up date.' },
        { text: 'Complete scheduled follow-up tasks on time to prevent overdue escalations.' },
      ],
      requiredInfo: [
        'Customer/organization name, valid phone/email, interaction notes, and next follow-up date',
      ],
      permissionsNeeded:
        '`crm.view` / field capture permissions with active `davejoe_interiors` company membership.',
      whatHappensAfter:
        'Your originator attribution is stamped automatically by the database and visible in both My Performance and CRM Operations.',
      troubleshooting: [
        'If a duplicate warning appears, link the interaction to the existing customer record instead of creating a second record.',
      ],
      whereToGoNext: [
        { label: 'CRM Sales Workspace', to: '/crm', requiredPermissions: ['crm.view'] },
        { label: 'CRM Operations', to: '/crm/operations', requiredPermissions: ['crm.operations.manage'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/crm'),
    hint: {
      id: 'crm-sales',
      eyebrow: 'CRM Sales & Business Development',
      title: 'Manage customer pipeline, attendance, and closed-won deals',
      whatItIsFor:
        'Primary workspace for `crm_sales` and commercial teams to track assigned leads, quotes, follow-ups, daily attendance, and revenue pipeline.',
      whoShouldUseIt:
        'CRM Sales & Business Development staff (`crm_sales`), Admin, Management / CEO, and Executive Director.',
      whatYouCanDoHere: [
        { text: 'Clock in/out for your daily shift via the embedded Daily Attendance card.', requiredPermissions: ['attendance.create'] },
        { text: 'View and progress assigned leads, opportunities, and follow-up tasks.' },
        { text: 'Log client calls/meetings and transition qualified deals toward closed-won.' },
        { text: 'Open My Marketing field capture or CRM Operations (if permitted).', requiredPermissions: ['crm.operations.manage'] },
      ],
      steps: [
        { text: 'Clock in on your Daily Attendance card when starting work.' },
        { text: 'Open your active pipeline leads and schedule concrete next actions.' },
        { text: 'Record every commercial update and update opportunity stage only on verified progress.' },
      ],
      requiredInfo: [
        'Lead/contact details, opportunity value, stage, and scheduled next follow-up date',
      ],
      permissionsNeeded:
        '`crm.view` with active `davejoe_interiors` membership (`crm_sales` also holds `attendance.create` and `projects.view`).',
      whatHappensAfter:
        'Lead stages, revenue metrics, and follow-ups sync with Management CRM dashboards immediately.',
      troubleshooting: [
        'If `/crm` redirects to Access Denied, confirm `davejoe_interiors` membership and `crm.view` are active on your account.',
        'If clock-in is disabled, ask Administration to assign your account to an active project.',
      ],
      whereToGoNext: [
        { label: 'My Marketing Field Capture', to: '/my-marketing' },
        { label: 'CRM Operations', to: '/crm/operations', requiredPermissions: ['crm.operations.manage'] },
      ],
    },
  },
  {
    match: (path) =>
      path.includes('/client-portal') ||
      path.includes('/client-release') ||
      path.includes('/client-submissions') ||
      path.includes('/client-partners') ||
      path.startsWith('/client'),
    hint: {
      id: 'client-portal',
      eyebrow: 'Client Portal & Release Governance',
      title: 'Share verified updates and collect structured client decisions',
      whatItIsFor:
        'Manages controlled release of verified progress updates and evidence to authorized Client Partners, and presents released items inside the Client Portal.',
      whoShouldUseIt:
        'Client Partners viewing their projects; Management, Executive Director, and Admin managing releases.',
      whatYouCanDoHere: [
        { text: 'View items released to your client project, post comments, and acknowledge receipt.' },
        { text: 'Submit formal approvals or variation feedback where requested.' },
        { text: 'Queue verified updates/evidence for release and inspect client acknowledgements.', allowedRoles: LEADERSHIP_AND_ADMIN_ROLES },
      ],
      steps: [
        { text: 'Open Shared With You or the release queue to review documents, photos, and milestones.' },
        { text: 'Check that all internal QC evidence is verified before publishing externally.', allowedRoles: LEADERSHIP_AND_ADMIN_ROLES },
        { text: 'Record receipt acknowledgements or formal approvals using the dedicated decision controls.' },
      ],
      requiredInfo: [
        'Verified update or evidence item, release note, and authorized client partner invitation',
      ],
      permissionsNeeded:
        'Client Partner membership scoped to their invited project; staff release roles require leadership/publishing permissions.',
      whatHappensAfter:
        'Released items appear in the Client Portal immediately; client acknowledgements and comments log back to the project team.',
      troubleshooting: [
        'A receipt acknowledgement is not a formal variation or completion approval.',
        'Client Partner accounts are isolated from internal Davejoe staff workspaces.',
      ],
      whereToGoNext: [
        { label: 'Client Release Queue', to: '/management/client-release', allowedRoles: ['management'] },
        { label: 'Client Release Queue', to: '/executive/client-release', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/rehab/inventory-service') || path.startsWith('/rehab/operator'),
    hint: {
      id: 'rehab-isolation',
      eyebrow: 'Rehab Global Isolation Boundary',
      title: 'Operate strictly within Rehab Global factory workflows',
      whatItIsFor:
        'Dedicated manufacturing, factory stock, customer service, and machine operation workflows for Rehab Global Resources Ltd.',
      whoShouldUseIt:
        'Rehab Inventory & Customer Service and Rehab Machine Operator accounts with `rehab_global` membership.',
      whatYouCanDoHere: [
        { text: 'Manage Rehab factory stock, customer orders, or machine production logs.' },
      ],
      steps: [
        { text: 'Select the assigned machine job, inventory item, or customer service order.' },
        { text: 'Complete safety/stock checks and record verified output or movement.' },
      ],
      requiredInfo: ['Rehab factory order, batch/item SKU, or machine job reference'],
      permissionsNeeded: 'Active `rehab_global` company access and Rehab operational role.',
      whatHappensAfter:
        'Factory stock and production records update strictly inside Rehab Global tables without touching Davejoe Interiors projects.',
      troubleshooting: [
        'Rehab Global accounts cannot enter Davejoe project attendance or Davejoe staff directories.',
      ],
      whereToGoNext: [],
    },
  },
  {
    match: (path) =>
      path.includes('/projects') ||
      path.includes('/project/') ||
      path.includes('/work-packages') ||
      path.includes('/planning'),
    hint: {
      id: 'projects',
      eyebrow: 'Projects & Control Centre',
      title: 'Coordinate team assignments, work packages, and site delivery',
      whatItIsFor:
        'Full project control hub uniting assigned staff, work packages, BOQ materials, daily attendance, progress updates, and budget status.',
      whoShouldUseIt:
        'Management / CEO, Executive Director, Admin, and assigned project staff.',
      whatYouCanDoHere: [
        { text: 'Inspect project timeline, client summary, team roster, and work packages.', requiredPermissions: ['projects.view'] },
        { text: 'Assign personnel with Workforce Identity checks, role on project, expected hours, and dates.', requiredPermissions: ['workforce.assign'] },
        { text: 'Assign materials, create tasks, and monitor attendance or progress reports.' },
      ],
      steps: [
        { text: 'Confirm project status is active (`in_progress` / `planning`) and verify start/completion dates.' },
        { text: 'Use Assign Workforce to search by name, code, trade, or role and deploy staff with explicit hours & dates.' },
        { text: 'Review Work Packages, Materials, and Daily Attendance tabs to resolve site blockers early.' },
      ],
      requiredInfo: [
        'Project start/end dates, assigned team roles, expected daily hours, and BOQ material quantities',
      ],
      permissionsNeeded:
        '`projects.view` (project-scoped for non-leadership staff); `workforce.assign` to add or update project staff.',
      whatHappensAfter:
        'Assigned staff immediately see the project in their My Projects tab and can clock in once the project start date arrives.',
      troubleshooting: [
        'Closed, cancelled, or completed projects reject new workforce assignments and new attendance clock-ins.',
        'If a staff member cannot clock in, verify their assignment is active, not expired, and has started.',
      ],
      whereToGoNext: [
        { label: 'Workforce Directory', to: '/management/workforce', allowedRoles: ['management'] },
        { label: 'Workforce Directory', to: '/executive/workforce', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) =>
      path.startsWith('/inventory') ||
      path.startsWith('/materials') ||
      path.includes('/materials') ||
      path.includes('/remnants') ||
      path.includes('/tools') ||
      path.startsWith('/service-requests') ||
      path.includes('/service-requests'),
    hint: {
      id: 'materials-inventory',
      eyebrow: 'Materials, Inventory & Service Requests',
      title: 'Track stock movements, remnants, and operational requests',
      whatItIsFor:
        'Controls store inventory, project material requisitions, site deliveries, material remnants, tools, and operational service tickets.',
      whoShouldUseIt:
        'Procurement, Site Supervisors, Artisans (remnants), Admin, and Leadership.',
      whatYouCanDoHere: [
        { text: 'Review project material requirements, store stock levels, and delivery logs.' },
        { text: 'Log material remnants, losses, returns, or service requests with clear owners.' },
      ],
      steps: [
        { text: 'Select the correct project before requesting, releasing, or returning materials.' },
        { text: 'Enter exact unit quantities and attach delivery or remnant evidence.' },
        { text: 'Assign a named owner and target date for every open service request.' },
      ],
      requiredInfo: ['Project ID, material SKU/unit, quantity moved, and supporting evidence'],
      permissionsNeeded: 'Role and project access matching materials, inventory, or service request workflows.',
      whatHappensAfter:
        'Inventory balances update automatically and notify procurement/accounts of variances.',
      troubleshooting: [
        'Never mark materials received or closed without physical confirmation on site.',
      ],
      whereToGoNext: [
        { label: 'Projects Overview', to: '/management/projects', allowedRoles: ['management'] },
        { label: 'Projects Overview', to: '/executive/projects', allowedRoles: ['executive_director'] },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/admin'),
    hint: {
      id: 'admin',
      eyebrow: 'Administration Command Centre',
      title: 'Control staff onboarding, permissions, and project deployment',
      whatItIsFor:
        'Primary workspace for Administration to manage staff profiles, 10 internal roles, Workforce Directory identities, project assignments, and personal attendance.',
      whoShouldUseIt:
        'Admin Coordinators (`admin`).',
      whatYouCanDoHere: [
        { text: 'Clock in/out on your own assigned project via the Daily Attendance card.' },
        { text: 'Create or update staff accounts, assign roles/permissions, and inspect the Staff Readiness & Data Integrity Report.' },
        { text: 'Provision Permanent/Temporary Workforce Identities and deploy staff to active projects.' },
      ],
      steps: [
        { text: 'Clock in on Daily Attendance if working on an assigned operational project.' },
        { text: 'Open Staff Directory to review the Staff Readiness & Data Integrity Report for any missing identities or unassigned staff.' },
        { text: 'Use Assign Project to provision Workforce Identity (if needed) and set role on project, daily hours, and dates.' },
        { text: 'Verify Roles & Permissions follow least-privilege rules for each department.' },
      ],
      requiredInfo: [
        'Staff email/phone, system role, engagement type (`permanent` | `temporary`), and project dates',
      ],
      permissionsNeeded: 'Admin role with `users.view`, `workforce.assign`, and `roles.manage`.',
      whatHappensAfter:
        'New staff logins, role permissions, and project assignments enforce immediately across RLS and client navigation.',
      troubleshooting: [
        'Admin Staff Directory excludes Management/CEO and Executive Director profiles intentionally.',
        'Never grant broader leadership roles as a workaround for a missing project assignment.',
      ],
      whereToGoNext: [
        { label: 'Daily Attendance View', to: '/attendance' },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/executive'),
    hint: {
      id: 'executive',
      eyebrow: 'Executive Director Command Centre',
      title: 'Monitor enterprise delivery, readiness, and strategic KPIs',
      whatItIsFor:
        'Executive governance dashboard spanning projects, staff readiness, attendance, financial control, CRM operations, and client releases.',
      whoShouldUseIt:
        'Executive Director (`executive_director`).',
      whatYouCanDoHere: [
        { text: 'Clock in/out on your assigned operational/oversight project.' },
        { text: 'Inspect all active Davejoe projects, budgets, and field progress updates.' },
        { text: 'Review Staff Directory, Readiness Integrity Report, and CRM Operations scorecards.' },
        { text: 'Approve client releases, budgets, and overdue escalations.' },
      ],
      steps: [
        { text: 'Review executive KPI summary cards and active project alerts.' },
        { text: 'Open Staff Directory to check staff readiness and clear unassigned or expired-assignment bottlenecks.' },
        { text: 'Review QC Verification & Client Release queues before publishing updates to Client Partners.' },
      ],
      requiredInfo: ['Project evidence, budget approvals, and named action owners'],
      permissionsNeeded: 'Executive Director role with `davejoe_interiors` access.',
      whatHappensAfter:
        'Executive approvals, assignments, and governance actions log directly to audit trails and notify module owners.',
      troubleshooting: [
        'Executive Director and Management share full functional parity while preserving strict Rehab Global isolation.',
      ],
      whereToGoNext: [
        { label: 'Staff & Readiness Report', to: '/executive/workforce' },
        { label: 'All Projects', to: '/executive/projects' },
        { label: 'Attendance Register', to: '/executive/attendance' },
        { label: 'CRM Operations', to: '/crm/operations' },
      ],
    },
  },
  {
    match: (path) => path.startsWith('/management'),
    hint: {
      id: 'management',
      eyebrow: 'Management / CEO Command Centre',
      title: 'Direct enterprise projects, workforce readiness, and approvals',
      whatItIsFor:
        'Top-level operational control center covering all Davejoe projects, staff readiness, attendance, financial control, procurement, and client publishing.',
      whoShouldUseIt:
        'Management / CEO (`management`).',
      whatYouCanDoHere: [
        { text: 'Clock in/out for your daily shift on an assigned project.' },
        { text: 'Monitor all projects, site reports, material spend, and attendance across teams.' },
        { text: 'Audit Staff Directory & Staff Readiness Integrity Report and deploy staff to projects.' },
        { text: 'Approve overtime, financial disbursements, and client release queues.' },
      ],
      steps: [
        { text: 'Review operational KPIs and open exceptions on the overview.' },
        { text: 'Inspect Staff Directory to ensure active staff have Workforce Identities and active project assignments.' },
        { text: 'Review pending approvals across Financial Control, QC Verification, and Client Release.' },
      ],
      requiredInfo: ['Project targets, approved budgets, and assignment schedules'],
      permissionsNeeded: 'Management role with active `davejoe_interiors` company access.',
      whatHappensAfter:
        'Every assignment, approval, and release takes effect immediately across field and office dashboards.',
      troubleshooting: [
        'If personal clock-in says no project is assigned, assign yourself to an active operational project in Staff Directory.',
      ],
      whereToGoNext: [
        { label: 'Staff & Readiness Report', to: '/management/workforce' },
        { label: 'All Projects', to: '/management/projects' },
        { label: 'Attendance Register', to: '/management/workforce/attendance' },
        { label: 'CRM Operations', to: '/crm/operations' },
      ],
    },
  },
];

function resolveHint(pathname: string, overrideHintId?: string | null): ContextHint {
  if (overrideHintId) {
    const byId = HINTS.find((item) => item.hint.id === overrideHintId);
    if (byId) return byId.hint;
  }

  const match = HINTS.find((item) => item.match(pathname));
  if (match) return match.hint;

  return {
    id: 'workspace-general',
    eyebrow: 'Davejoe Operating System',
    title: 'Navigate your assigned workspace safely',
    whatItIsFor:
      'Provides real-time guidance tailored to your current route, active role, and granted permissions.',
    whoShouldUseIt:
      'Any active Davejoe staff member or authorized portal user.',
    whatYouCanDoHere: [
      { text: 'Confirm your active workspace, assigned projects, and role permissions.' },
      { text: 'Save operational records with immediate server validation.' },
    ],
    steps: [
      { text: 'Verify you are in the right project and module before submitting changes.' },
      { text: 'Fill all required fields marked with an asterisk and watch for confirmation banners.' },
      { text: 'If an action is blocked, review the exact message and contact Administration or your Project Manager.' },
    ],
    requiredInfo: ['Active profile, active role, and assigned project (for project-scoped modules)'],
    permissionsNeeded: 'Available actions reflect your database role, permissions, and project assignments.',
    whatHappensAfter:
      'Submitted actions persist in PostgreSQL with full Row-Level Security and audit logging.',
    troubleshooting: [
      'Never use a different project as a substitute when your intended project is missing from a dropdown.',
    ],
    whereToGoNext: [{ label: 'Go to My Home Dashboard', to: '/' }],
  };
}

export interface ContextualQuestionHintProps {
  hintId?: string;
  variant?: 'header' | 'icon' | 'inline';
  label?: string;
  title?: string;
  className?: string;
}

/**
 * A self-contained question-mark hint attached to its own section.
 * It deliberately does not open the global page-guide drawer.
 */
export const ContextualQuestionHint: React.FC<ContextualQuestionHintProps> = ({
  hintId,
  variant = 'icon',
  title = 'Explain this section',
  className = '',
}) => {
  const { pathname } = useLocation();
  const { currentRoleKey, hasAnyPermission } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const hint = resolveHint(pathname, hintId);

  const isAllowedByScope = (
    requiredPermissions?: string[],
    allowedRoles?: StandardRoleKey[]
  ) => {
    if (allowedRoles?.length && (!currentRoleKey || !allowedRoles.includes(currentRoleKey))) {
      return false;
    }
    if (requiredPermissions?.length && !hasAnyPermission(requiredPermissions)) {
      return false;
    }
    return true;
  };

  const capabilities = hint.whatYouCanDoHere
    .filter((item) => isAllowedByScope(item.requiredPermissions, item.allowedRoles))
    .slice(0, 2);
  const steps = hint.steps
    .filter((item) => isAllowedByScope(item.requiredPermissions, item.allowedRoles))
    .slice(0, 2);

  const isCompact = variant !== 'header';

  return (
    <span className={`group relative inline-flex shrink-0 align-middle ${className}`}>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen((open) => !open);
        }}
        title={title}
        aria-label={title}
        aria-expanded={isOpen}
        className={`inline-flex items-center justify-center rounded-full border border-emerald-200 bg-emerald-50/80 text-emerald-700 transition hover:bg-emerald-100 hover:border-emerald-300 hover:text-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-300 cursor-pointer ${isCompact ? 'h-6 w-6' : 'h-7 w-7'}`}
      >
        <HelpCircle className={`${isCompact ? 'h-3.5 w-3.5' : 'h-4 w-4'} text-[#18b892]`} />
      </button>

      {isOpen && (
        <div
          role="tooltip"
          className="absolute left-0 top-full z-[90] mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-xl sm:w-80"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-2 flex items-start justify-between gap-3">
            <p className="text-xs font-bold leading-snug text-slate-900">{hint.title}</p>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close this hint"
              className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-600">{hint.whatItIsFor}</p>

          {capabilities.length > 0 && (
            <div className="mt-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">What this section supports</p>
              <ul className="mt-1 space-y-1">
                {capabilities.map((item) => (
                  <li key={item.text} className="flex gap-1.5 text-[11px] leading-relaxed text-slate-600">
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#18b892]" />
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {steps.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">How to use it</p>
              <ol className="mt-1 space-y-1">
                {steps.map((step, index) => (
                  <li key={step.text} className="flex gap-2 text-[11px] leading-relaxed text-slate-600">
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[9px] font-bold text-emerald-800">{index + 1}</span>
                    <span>{step.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <p className="mt-3 border-t border-slate-100 pt-2 text-[10px] leading-relaxed text-slate-500">
            {hint.permissionsNeeded}
          </p>
        </div>
      )}
    </span>
  );
};

const OPEN_CONTEXTUAL_HINT_EVENT = 'davejoe:open-contextual-hint';

export const ContextualHintDock: React.FC = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, profile, currentRoleKey, hasAnyPermission } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [overrideHintId, setOverrideHintId] = useState<string | null>(null);

  const hint = useMemo(() => resolveHint(pathname, overrideHintId), [pathname, overrideHintId]);

  const closeGuide = () => {
    setIsOpen(false);
    setOverrideHintId(null);
  };

  useEffect(() => {
    setIsOpen(false);
    setOverrideHintId(null);
  }, [pathname]);

  useEffect(() => {
    const onOpenHint = (event: Event) => {
      const detail = (event as CustomEvent<{ hintId?: string | null }>).detail;
      setOverrideHintId(detail?.hintId || null);
      setIsOpen(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setOverrideHintId(null);
      }
    };
    window.addEventListener(OPEN_CONTEXTUAL_HINT_EVENT, onOpenHint);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(OPEN_CONTEXTUAL_HINT_EVENT, onOpenHint);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const isAllowedByScope = (
    requiredPermissions?: string[],
    allowedRoles?: StandardRoleKey[]
  ): boolean => {
    if (allowedRoles && allowedRoles.length > 0) {
      if (!currentRoleKey || !allowedRoles.includes(currentRoleKey)) {
        return false;
      }
    }
    if (requiredPermissions && requiredPermissions.length > 0) {
      if (!hasAnyPermission(requiredPermissions)) {
        return false;
      }
    }
    return true;
  };

  const visibleCapabilities = useMemo(
    () =>
      hint.whatYouCanDoHere.filter((item) =>
        isAllowedByScope(item.requiredPermissions, item.allowedRoles)
      ),
    [hint, currentRoleKey, hasAnyPermission]
  );

  const visibleSteps = useMemo(
    () =>
      hint.steps.filter((item) =>
        isAllowedByScope(item.requiredPermissions, item.allowedRoles)
      ),
    [hint, currentRoleKey, hasAnyPermission]
  );

  const visibleNextLinks = useMemo(() => {
    const resolvedFallbackRoute = currentRoleKey ? getRouteForRole(currentRoleKey) : '/';
    return hint.whereToGoNext
      .filter((link) => isAllowedByScope(link.requiredPermissions, link.allowedRoles))
      .map((link) => ({
        ...link,
        to: link.to === '/' ? resolvedFallbackRoute : link.to,
      }));
  }, [hint, currentRoleKey, hasAnyPermission]);

  const isAuthorizedAccessDeniedView = Boolean(user && pathname.startsWith('/access-denied'));
  if (!user || (!isAuthorizedAccessDeniedView && profile?.status?.toLowerCase().trim() !== 'active')) {
    return null;
  }

  return (
    <>
      {isOpen ? (
        <section
          role="dialog"
          aria-label="Contextual page guide"
          className="fixed bottom-20 right-4 sm:bottom-22 sm:right-6 z-[80] w-[min(26rem,calc(100vw-2rem))] max-h-[78vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl print:hidden"
        >
          <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <HelpCircle className="h-3.5 w-3.5 text-[#18b892] shrink-0" />
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-700">
                  {hint.eyebrow}
                </p>
                {currentRoleKey && (
                  <span className="rounded bg-emerald-100/70 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                    {currentRoleKey.replace(/_/g, ' ')}
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-sm font-bold leading-snug text-slate-900">
                {hint.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeGuide}
              aria-label="Close page guide"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="space-y-3.5 px-4 py-3.5 overflow-y-auto text-xs">
            {/* 1. What it is for */}
            <div>
              <p className="text-[11px] font-bold text-slate-800">What it is for</p>
              <p className="mt-1 leading-relaxed text-slate-600">{hint.whatItIsFor}</p>
            </div>

            {/* 2. Who should use it */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <Users className="h-3.5 w-3.5 text-[#18b892]" />
                Who should use it
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">{hint.whoShouldUseIt}</p>
            </div>

            {/* 3. What you can do here */}
            {visibleCapabilities.length > 0 && (
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#18b892]" />
                  What you can do here
                </p>
                <ul className="space-y-1.5">
                  {visibleCapabilities.map((item) => (
                    <li key={item.text} className="flex items-start gap-2 leading-relaxed text-slate-600">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#18b892]" />
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 4. Step-by-step instructions */}
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                What to do here (Step-by-step)
              </p>
              <ol className="space-y-2">
                {visibleSteps.map((step, index) => (
                  <li key={step.text} className="flex gap-2 leading-relaxed text-slate-600">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[10px] font-bold text-emerald-800">
                      {index + 1}
                    </span>
                    <span>{step.text}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* 5. Required information / inputs */}
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <ClipboardList className="h-3.5 w-3.5 text-slate-500" />
                Required info
              </p>
              <ul className="space-y-1">
                {hint.requiredInfo.map((req) => (
                  <li key={req} className="text-[11px] leading-relaxed text-slate-600">
                    &bull; {req}
                  </li>
                ))}
              </ul>
            </div>

            {/* 6. Permissions / approvals needed */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                Permissions &amp; approvals needed
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                {hint.permissionsNeeded}
              </p>
            </div>

            {/* 7. What happens after submission */}
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-900">
                <ShieldCheck className="h-3.5 w-3.5 text-[#18b892]" />
                What happens after submission
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-emerald-900/80">
                {hint.whatHappensAfter}
              </p>
            </div>

            {/* 8. Troubleshooting & common errors */}
            <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Troubleshooting &amp; common errors
              </p>
              <ul className="mt-1 space-y-1">
                {hint.troubleshooting.map((item) => (
                  <li key={item} className="text-[11px] leading-relaxed text-amber-900/85">
                    &bull; {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* 9. Where to go next */}
            {visibleNextLinks.length > 0 && (
              <div>
                <p className="mb-1.5 text-[11px] font-bold text-slate-800">Where to go next</p>
                <div className="flex flex-wrap gap-1.5">
                  {visibleNextLinks.map((link) => (
                    <button
                      key={`${link.label}-${link.to}`}
                      type="button"
                      onClick={() => {
                        closeGuide();
                        navigate(link.to);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 transition-colors cursor-pointer"
                    >
                      <span>{link.label}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 shrink-0 bg-white">
            <span className="text-[10px] text-slate-400">Role-filtered contextual guide</span>
            <button
              type="button"
              onClick={closeGuide}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Got it <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </footer>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => {
          if (isOpen) closeGuide();
          else {
            setOverrideHintId(null);
            setIsOpen(true);
          }
        }}
        aria-expanded={isOpen}
        aria-label="Open contextual page guide"
        title="Contextual Question Guide (?)"
        className="fixed bottom-5 right-20 sm:bottom-6 sm:right-32 z-[80] print:hidden inline-flex h-12 sm:h-13 items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 sm:px-4 text-xs font-semibold text-slate-800 shadow-lg transition hover:-translate-y-0.5 hover:border-emerald-400 hover:text-emerald-800 cursor-pointer"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-[#18b892]">
          {isOpen ? <ChevronDown className="h-4 w-4" /> : <HelpCircle className="h-4 w-4" />}
        </span>
        <span className="hidden sm:inline">Page guide</span>
      </button>
    </>
  );
};
