import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const read = (relativePath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');

const staff = read('src/components/client-portal/ClientProjectPublishingCenter.tsx');
const client = read('src/components/client-portal/portal/PortalSharedItemsView.tsx');
const service = read('src/services/clientProjectPublicationService.ts');
const dashboard = read('src/components/client-portal/ClientPortalDashboard.tsx');
const shell = read('src/components/client-portal/portal/PortalShell.tsx');
const designation = read('src/lib/clientDesignation.ts');
const migration = read('supabase/migrations/20261217153000_client_project_publishing.sql');

const checks: Array<{name: string; pass: boolean}> = [
  {
    name: 'Staff publishing panel calls the secured publication RPC and supports withdrawal',
    pass: staff.includes('ClientProjectPublicationService.publish(') &&
      staff.includes('ClientProjectPublicationService.withdraw(') &&
      staff.includes('audienceScope:audience') &&
      staff.includes('targetContactIds:audience ===') &&
      staff.includes('addStaffMinute'),
  },
  {
    name: 'Staff must author client-facing title and summary rather than auto-copy internal source notes',
    pass: staff.includes("setTitle('')") &&
      staff.includes("setSummary('')") &&
      staff.includes('Never copy an internal source title/summary'),
  },
  {
    name: 'Client Shared With You feed supports minutes, comments, clarification, actions and receipt acknowledgement',
    pass: client.includes("'minute'") &&
      client.includes("'comment'") &&
      client.includes("'request_clarification'") &&
      client.includes("'submit_requested_action'") &&
      client.includes("'acknowledge_receipt'") &&
      client.includes('Shared With You'),
  },
  {
    name: 'Client and staff threads refresh from publication and response realtime events',
    pass: client.includes("table: 'client_project_publications'") &&
      client.includes("table: 'client_project_publication_responses'") &&
      staff.includes('getResponses(publishedRows.map'),
  },
  {
    name: 'Client dashboard routes and exposes the shared items section',
    pass: dashboard.includes("case 'shared_items'") &&
      dashboard.includes('<PortalSharedItemsView ctx={commonCtx} />') &&
      shell.includes("id: 'shared_items'") &&
      designation.includes("| 'shared_items'"),
  },
  {
    name: 'Service uses secured server RPCs for mutations and RLS-backed reads',
    pass: service.includes("'publish_client_project_item'") &&
      service.includes("'withdraw_client_project_publication'") &&
      service.includes("'respond_to_client_project_publication'") &&
      service.includes(".from('client_project_publications')") &&
      service.includes(".from('client_project_publication_responses')"),
  },
  {
    name: 'Migration pins SECURITY DEFINER search paths and restricts privileged RPCs',
    pass: (migration.match(/security definer/gi) || []).length >= 4 &&
      (migration.match(/set search_path = public, pg_temp/gi) || []).length >= 4 &&
      migration.includes('revoke all on function public.publish_client_project_item') &&
      migration.includes('revoke all on function public.respond_to_client_project_publication'),
  },
  {
    name: 'Migration enforces audience scoping and append-only response history',
    pass: migration.includes('audience_scope = \'selected_contacts\'') &&
      migration.includes('client_project_publications_audience_check') &&
      migration.includes('prevent_client_publication_response_mutation') &&
      migration.includes('trg_publication_responses_immutable'),
  },
  {
    name: 'Migration preserves previous native client visibility and does not widen selected-contact releases',
    pass: migration.includes('source_was_client_visible') &&
      migration.includes("if p_audience_scope = 'all_authorized_clients'") &&
      migration.includes("and coalesce((v_source->>'client_visible')::boolean, false) then") &&
      migration.includes('drop policy if exists work_packages_select on public.project_work_packages'),
  },
  {
    name: 'Formal approval remains outside the generic conversation response types',
    pass: migration.includes('Formal approval is deliberately excluded') &&
      client.includes('is not a contract, quotation, specification, variation or completion approval'),
  },
];

let failed = false;
for (const check of checks) {
  console.log(`- ${check.name}: ${check.pass ? 'PASS' : 'FAIL'}`);
  if (!check.pass) failed = true;
}
if (failed) {
  console.error('Client project publishing validation failed.');
  process.exit(1);
}
console.log(`Client project publishing validation passed (${checks.length} checks).`);
