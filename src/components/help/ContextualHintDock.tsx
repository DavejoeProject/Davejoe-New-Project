import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Info, Lightbulb, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

interface ContextHint {
  eyebrow: string;
  title: string;
  purpose: string;
  steps: string[];
  note: string;
}

const HINTS: Array<{ match: (path: string) => boolean; hint: ContextHint }> = [
  {
    match: (path) => path.startsWith('/attendance'),
    hint: {
      eyebrow: 'Attendance',
      title: 'Record a shift accurately',
      purpose: 'This area tracks who is on site, when a shift begins and ends, and the hours worked.',
      steps: [
        'Choose the correct project before clocking in. You must be actively assigned to it.',
        'Clock in when you arrive. Allow location access when available; otherwise the system records a manual check-in.',
        'Clock out when leaving. The system calculates hours from the recorded clock-in and clock-out times.',
      ],
      note: 'A project assignment that has not started, has expired, or has been closed cannot be used for a new clock-in. If the wrong project is shown, ask the Project Manager to correct your assignment.',
    },
  },
  {
    match: (path) => path.startsWith('/staff') || path.includes('workforce') || path.includes('roles-permissions'),
    hint: {
      eyebrow: 'Staff & access',
      title: 'Set up the right person, role and project access',
      purpose: 'The Staff Directory holds the employee profile; role permissions determine which work areas and actions are available.',
      steps: [
        'Create or locate the correct staff profile and confirm that the account is active.',
        'Assign the person their real job role and the permissions needed for that role.',
        'Add them to each project they will work on, with a project role and start/end dates where appropriate.',
        'Confirm that the employee can open the project and see the work assigned to them.',
      ],
      note: 'Do not give a person a broader role simply to get around a blocked screen. A missing role, inactive profile or missing project assignment should be corrected at its source.',
    },
  },
  {
    match: (path) => path.startsWith('/supervisor'),
    hint: {
      eyebrow: 'Site supervisor',
      title: 'Coordinate the work happening on site',
      purpose: 'Use this workspace to manage assigned projects, workforce attendance, tasks, materials, site instructions and daily progress.',
      steps: [
        'Open a project assigned to you and confirm the current team and work packages.',
        'Brief the team, assign or confirm tasks, and check that workers understand the deliverable and safety requirements.',
        'Record attendance, site issues, material needs and progress as they happen.',
        'Escalate quality, cost or schedule risks early and keep the project record up to date.',
      ],
      note: 'Supervisory actions are project-scoped. You can manage attendance and work only on projects you are authorized to supervise.',
    },
  },
  {
    match: (path) => path.startsWith('/artisan'),
    hint: {
      eyebrow: 'Artisan / workforce',
      title: 'Complete the work assigned to you',
      purpose: 'Your project workspace should show the jobs, instructions and expected deliverables for the projects you have joined.',
      steps: [
        'Open the assigned project and review the task description, drawings or specifications.',
        'Check required materials, tools, PPE and safety instructions before starting.',
        'Acknowledge the instruction, request clarification where something is unclear, and update the task as you work.',
        'Submit the requested completion evidence for review.',
      ],
      note: 'Only mark a task complete after the stated deliverable is finished and the required evidence has been submitted.',
    },
  },
  {
    match: (path) => path.startsWith('/technical'),
    hint: {
      eyebrow: 'Technical inspection & QC',
      title: 'Verify quality against the project requirement',
      purpose: 'Use the technical workspace to inspect completed work, record findings and provide evidence-based quality decisions.',
      steps: [
        'Open a project to which you are assigned and review its approved specifications.',
        'Inspect the relevant work area or deliverable against the stated criteria.',
        'Record pass/fail findings, observations, photos or other required evidence.',
        'Return rejected work with clear corrective actions and verify the rework before closing the item.',
      ],
      note: 'A quality check is not a substitute for a client approval. Keep technical verification and formal client decisions distinct.',
    },
  },
  {
    match: (path) => path.startsWith('/procurement'),
    hint: {
      eyebrow: 'Procurement & logistics',
      title: 'Procure against approved project needs',
      purpose: 'This workspace supports material sourcing, purchase follow-up, delivery coordination and project procurement records.',
      steps: [
        'Confirm the project and approved material requirement before sourcing.',
        'Compare supplier options, cost, quantity and delivery timing.',
        'Record the purchase and expected delivery against the correct project.',
        'Confirm receipt, report shortages or damage and keep the delivery record current.',
      ],
      note: 'Do not commit a purchase based only on an informal request. Follow the approval and budget controls shown in the project workflow.',
    },
  },
  {
    match: (path) => path.startsWith('/accounts'),
    hint: {
      eyebrow: 'Accounts & finance',
      title: 'Keep project financial records traceable',
      purpose: 'Use this workspace to review project costs, payment requests, receipts, reconciliations and finance approvals assigned to your role.',
      steps: [
        'Confirm the project, supplier or staff member linked to the transaction.',
        'Check that supporting documents and approvals are present.',
        'Record the transaction in the correct financial workflow.',
        'Reconcile the amount and status, then flag discrepancies for resolution.',
      ],
      note: 'A financial record should always be traceable to its project and supporting evidence. Do not approve your own request where separation of duties applies.',
    },
  },
  {
    match: (path) => path.startsWith('/social-media'),
    hint: {
      eyebrow: 'Social media & communications',
      title: 'Plan, approve and publish brand communications',
      purpose: 'Use this workspace to manage assigned campaign work, content production, publishing schedules and performance follow-up.',
      steps: [
        'Confirm the brand, campaign objective and audience for the work.',
        'Prepare the content and attach the required creative or copy.',
        'Follow the approval path before scheduling or publishing.',
        'Record the published link and review results against the campaign objective.',
      ],
      note: 'Use verified brand information and approved claims. Keep campaign content and results attached to the correct work item.',
    },
  },
  {
    match: (path) => path.startsWith('/management') || path.startsWith('/executive'),
    hint: {
      eyebrow: 'Leadership workspace',
      title: 'Monitor delivery and resolve blockers',
      purpose: 'This workspace provides oversight of people, projects, governance, performance and management decisions.',
      steps: [
        'Review operational exceptions, overdue work and unresolved risks.',
        'Check project status against evidence and approved plans.',
        'Resolve decisions that are blocking delivery and assign a named owner.',
        'Track the decision through to completion rather than relying on verbal updates.',
      ],
      note: 'Use project-scoped permissions and the formal approval process. Leadership oversight does not replace the required project record or audit trail.',
    },
  },
  {
    match: (path) => path.startsWith('/admin'),
    hint: {
      eyebrow: 'Administration',
      title: 'Keep staff records and access accurate',
      purpose: 'Administration manages staff onboarding, role assignment, account status and operational records.',
      steps: [
        'Confirm each person’s identity and job function before activating access.',
        'Assign only the role and permissions needed for their duties.',
        'Add staff to the projects they will work on and set the project role and dates.',
        'Check that the profile, workforce identity and project assignments agree.',
      ],
      note: 'Do not treat every active profile as an employee. Client accounts and Rehab Global accounts belong to separate access boundaries.',
    },
  },
  {
    match: (path) => path.startsWith('/client-portal'),
    hint: {
      eyebrow: 'Client portal',
      title: 'Review project updates and take the requested action',
      purpose: 'The client portal shows information the project team has released to your authorized client contact.',
      steps: [
        'Open Shared With You to review documents, updates and requested actions.',
        'Add comments, meeting minutes or clarification requests to the relevant item.',
        'Acknowledge receipt when you have received the information.',
        'Use the formal quotation, specification, variation or completion section for official approvals.',
      ],
      note: 'A comment or receipt acknowledgement is not a formal contract or project approval.',
    },
  },
  {
    match: (path) => path.startsWith('/rehab/inventory-service'),
    hint: {
      eyebrow: 'Rehab Global · Inventory & customer service',
      title: 'Manage factory stock and service activity',
      purpose: 'This workspace is for Rehab Global inventory, customer service and related factory operations.',
      steps: [
        'Confirm the item, customer or service request before making a change.',
        'Record stock movement against the correct transaction.',
        'Update the customer/service status and attach relevant evidence.',
        'Escalate shortages, discrepancies or customer issues promptly.',
      ],
      note: 'Rehab Global access is separate from Davejoe project workforce access.',
    },
  },
  {
    match: (path) => path.startsWith('/rehab/operator'),
    hint: {
      eyebrow: 'Rehab Global · Machine operator',
      title: 'Follow the assigned machine operation procedure',
      purpose: 'This workspace supports the operator’s allocated production activity and machine records.',
      steps: [
        'Confirm the assigned production job and machine before starting.',
        'Complete the required safety and pre-start checks.',
        'Record production output, downtime and any abnormal condition accurately.',
        'Stop and escalate unsafe conditions or equipment faults.',
      ],
      note: 'Do not operate equipment outside your assigned authorization or bypass safety checks.',
    },
  },
  {
    match: (path) => path.startsWith('/crm') || path.startsWith('/marketing'),
    hint: {
      eyebrow: 'CRM & marketing',
      title: 'Keep customer follow-up connected to the source',
      purpose: 'Use this workspace to manage assigned leads, customer records, follow-up tasks and marketing activity.',
      steps: [
        'Open the customer or lead record before making contact.',
        'Log each call, visit, email or meaningful interaction.',
        'Set a clear next action, owner and follow-up date.',
        'Update the opportunity only when the customer or business status has changed.',
      ],
      note: 'Keep ownership and attribution accurate. Do not create duplicate customer records to get around an existing assignment.',
    },
  },
  {
    match: (path) => path.startsWith('/inventory') || path.startsWith('/materials'),
    hint: {
      eyebrow: 'Materials & inventory',
      title: 'Track materials from request to use',
      purpose: 'This area records material requirements, approvals, store movements, delivery and usage.',
      steps: [
        'Choose the project and verify its approved material requirement.',
        'Request or release stock through the correct approval path.',
        'Record delivered, returned, damaged or used quantities accurately.',
        'Reconcile the balance against the physical store record.',
      ],
      note: 'Do not mark materials as received or used until the movement is confirmed and recorded.',
    },
  },
  {
    match: (path) => path.startsWith('/service-requests'),
    hint: {
      eyebrow: 'Service requests',
      title: 'Move each request through a clear owner and status',
      purpose: 'Use this area to log, assign, monitor and close operational service requests.',
      steps: [
        'Confirm the request details and the project or department it belongs to.',
        'Assign an accountable owner and expected completion date.',
        'Record work performed and attach supporting evidence.',
        'Close the request only after the requester’s need has been addressed.',
      ],
      note: 'A request without an owner or next action is likely to stall. Keep both fields current.',
    },
  },
  {
    match: (path) => path.startsWith('/projects') || path.includes('/project/'),
    hint: {
      eyebrow: 'Project workspace',
      title: 'Work from the project record',
      purpose: 'A project brings together the team, tasks, work packages, materials, progress, quality records and client decisions.',
      steps: [
        'Confirm you are working in the correct project and that your assignment is active.',
        'Open your assigned tasks and read the instructions and expected deliverable.',
        'Record progress, evidence, issues and material use against the project.',
        'Use the relevant workflow for review, quality verification or approval.',
      ],
      note: 'If a project is missing, ask Administration or the Project Manager to add you. Do not use another project as a substitute.',
    },
  },
];

function resolveHint(pathname: string): ContextHint {
  const match = HINTS.find((item) => item.match(pathname));
  return match?.hint || {
    eyebrow: 'Workspace guide',
    title: 'Understand this page before taking action',
    purpose: 'This page is part of the Davejoe operating system. Use the navigation and visible status labels to locate the record or work item you need.',
    steps: [
      'Confirm that you are in the correct company, project and work area.',
      'Read the instructions, required fields and current status before changing a record.',
      'Save your work and check for a success message. If an action is blocked, read the message and ask the relevant manager to correct your access or assignment.',
    ],
    note: 'Your available actions depend on your active staff role, permissions and project assignment.',
  };
}

export const ContextualHintDock: React.FC = () => {
  const { pathname } = useLocation();
  const { user, profile } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const hint = useMemo(() => resolveHint(pathname), [pathname]);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  if (!user || profile?.status?.toLowerCase().trim() !== 'active') return null;

  return (
    <div className="fixed bottom-5 left-5 z-[80] print:hidden">
      {isOpen ? (
        <section
          role="dialog"
          aria-label="Contextual page guide"
          className="mb-3 w-[min(22rem,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-700">{hint.eyebrow}</p>
              <h2 className="mt-1 text-sm font-bold leading-snug text-slate-900">{hint.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close page guide"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="space-y-3 px-4 py-3.5">
            <p className="text-xs leading-relaxed text-slate-600">{hint.purpose}</p>
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                What to do here
              </p>
              <ol className="space-y-2">
                {hint.steps.map((step, index) => (
                  <li key={step} className="flex gap-2 text-xs leading-relaxed text-slate-600">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[10px] font-bold text-emerald-800">{index + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2.5">
              <p className="text-[11px] font-bold text-amber-900">Keep in mind</p>
              <p className="mt-1 text-[11px] leading-relaxed text-amber-900/80">{hint.note}</p>
            </div>
          </div>
          <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-[10px] text-slate-400">Page-specific guide</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
            >
              Got it <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </footer>
        </section>
      ) : null}
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-label="Open contextual page guide"
        className="inline-flex h-11 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 shadow-lg transition hover:-translate-y-0.5 hover:border-emerald-300 hover:text-emerald-800"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <BookOpen className="h-3.5 w-3.5" />}
        </span>
        Page guide
        <Info className="h-3.5 w-3.5 text-slate-400" />
      </button>
    </div>
  );
};
