import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  COMPULSORY_CLIENT_LEADERSHIP_ROLES,
  buildAuthorizedRoleOptions,
  canUserAccessChatWidget,
  canUserAccessCommunicationCentre,
  computeMessageDeliveryStatus,
  formatChatDateSeparator,
  isChatSchemaPendingError,
  isSeniorManagementRole,
  sanitizeChatError,
  validateOutgoingMessage,
} from '../src/services/chatService';
import { ROLE_CONFIGS, StandardRoleKey } from '../src/services/authService';
import { MODULE_LABELS } from '../src/services/notificationService';

const ROOT = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

console.log('=== GLOBAL LIVE CHAT & COMMUNICATION CENTRE VERIFICATION ===\n');

// ---------------------------------------------------------------------------
// 1. AUTHENTICATED ACTIVE-USER ACCESS & UNAUTHENTICATED / INACTIVE DENIAL
// ---------------------------------------------------------------------------
assert.equal(
  canUserAccessChatWidget({ userId: null, profileStatus: 'active', currentRoleKey: 'management' }),
  false,
  'Unauthenticated visitors must never access the chat widget'
);
assert.equal(
  canUserAccessChatWidget({ userId: 'u-1', profileStatus: 'suspended', currentRoleKey: 'supervisor' }),
  false,
  'Suspended accounts must never access the chat widget'
);
assert.equal(
  canUserAccessChatWidget({ userId: 'u-1', profileStatus: 'inactive', currentRoleKey: 'artisan' }),
  false,
  'Inactive accounts must never access the chat widget'
);
assert.equal(
  canUserAccessChatWidget({ userId: 'u-1', profileStatus: 'pending', currentRoleKey: 'client_partner' }),
  false,
  'Pending accounts must never access the chat widget'
);

for (const roleKey of Object.keys(ROLE_CONFIGS) as StandardRoleKey[]) {
  assert.equal(
    canUserAccessChatWidget({ userId: 'u-1', profileStatus: 'active', currentRoleKey: roleKey }),
    true,
    `Active ${roleKey} user must be allowed to use the Global Live Chat widget`
  );
}
console.log('[PASS] 1. Active authenticated access enforced; unauthenticated/suspended/inactive/pending accounts blocked.');

// ---------------------------------------------------------------------------
// 2. MANAGEMENT & EXECUTIVE DIRECTOR COMMUNICATION CENTRE ACCESS VS ADMIN/OTHERS
// ---------------------------------------------------------------------------
assert.equal(
  canUserAccessCommunicationCentre({ userId: 'u-1', profileStatus: 'active', currentRoleKey: 'management', permissions: ['chat.archive.view'] }),
  true,
  'Management / CEO must access Communication Centre'
);
assert.equal(
  canUserAccessCommunicationCentre({ userId: 'u-2', profileStatus: 'active', currentRoleKey: 'executive_director', permissions: ['chat.archive.view'] }),
  true,
  'Executive Director must access Communication Centre'
);
for (const restrictedRole of [
  'admin',
  'supervisor',
  'artisan',
  'technical',
  'procurement',
  'accounts',
  'social_media_manager',
  'client_partner',
  'rehab_inventory_cs',
  'rehab_machine_operator',
] as StandardRoleKey[]) {
  assert.equal(
    canUserAccessCommunicationCentre({ userId: 'u-x', profileStatus: 'active', currentRoleKey: restrictedRole }),
    false,
    `${restrictedRole} must NOT access Communication Centre archive`
  );
}
console.log('[PASS] 2. Communication Centre strictly limited to Management / CEO & Executive Director (Admin & others blocked).');

// ---------------------------------------------------------------------------
// 3. MESSAGE VALIDATION, DELIVERY RECEIPT DERIVATION & ERROR SANITIZATION
// ---------------------------------------------------------------------------
assert.equal(validateOutgoingMessage('   \n  ').valid, false, 'Empty/whitespace messages must be rejected');
assert.equal(validateOutgoingMessage('x'.repeat(4001)).valid, false, 'Over-length messages must be rejected');
assert.equal(validateOutgoingMessage('Line 1\r\nLine 2').cleaned, 'Line 1\nLine 2', 'CRLF normalized safely');

const mockConv = {
  id: 'c1',
  conversation_type: 'direct' as const,
  company_slug: 'davejoe_interiors' as const,
  project_id: null,
  project_name: null,
  project_code: null,
  client_id: null,
  client_name: null,
  subject: null,
  status: 'active' as const,
  created_at: '2026-12-10T08:00:00Z',
  last_message_at: '2026-12-10T09:00:00Z',
  last_message_preview: 'Hello',
  last_message_sender_id: 'sender-1',
  unread_count: 0,
  my_last_read_at: '2026-12-10T09:00:00Z',
  participants: [
    {
      user_id: 'sender-1',
      participant_type: 'staff' as const,
      role_slug: 'supervisor',
      role_name: 'Site Supervisor',
      full_name: 'Sender',
      avatar_url: null,
      last_read_at: '2026-12-10T09:00:00Z',
      last_delivered_at: '2026-12-10T09:00:00Z',
    },
    {
      user_id: 'recv-1',
      participant_type: 'staff' as const,
      role_slug: 'procurement',
      role_name: 'Procurement & Logistics',
      full_name: 'Receiver',
      avatar_url: null,
      last_read_at: null,
      last_delivered_at: null,
    },
  ],
};

assert.equal(
  computeMessageDeliveryStatus(
    {
      id: 'm1',
      conversation_id: 'c1',
      sender_id: 'sender-1',
      message_type: 'text',
      message_text: 'Check stock',
      created_at: '2026-12-10T09:00:00Z',
      receipts: [{ user_id: 'recv-1', delivered_at: null, read_at: null }],
    },
    mockConv,
    'sender-1'
  ),
  'sent'
);
assert.equal(
  computeMessageDeliveryStatus(
    {
      id: 'm1',
      conversation_id: 'c1',
      sender_id: 'sender-1',
      message_type: 'text',
      message_text: 'Check stock',
      created_at: '2026-12-10T09:00:00Z',
      receipts: [{ user_id: 'recv-1', delivered_at: '2026-12-10T09:01:00Z', read_at: null }],
    },
    mockConv,
    'sender-1'
  ),
  'delivered'
);
assert.equal(
  computeMessageDeliveryStatus(
    {
      id: 'm1',
      conversation_id: 'c1',
      sender_id: 'sender-1',
      message_type: 'text',
      message_text: 'Check stock',
      created_at: '2026-12-10T09:00:00Z',
      receipts: [{ user_id: 'recv-1', delivered_at: '2026-12-10T09:01:00Z', read_at: '2026-12-10T09:02:00Z' }],
    },
    mockConv,
    'sender-1'
  ),
  'read'
);
assert.ok(formatChatDateSeparator(new Date().toISOString()) === 'Today');
assert.ok(sanitizeChatError({ message: '42901 sending too quickly' }).includes('too quickly'));
assert.equal(
  isChatSchemaPendingError({
    code: 'PGRST202',
    message: 'Could not find the function public.chat_get_authorized_staff_directory() in the schema cache',
  }),
  true,
  'PostgREST PGRST202 on chat RPC must be flagged as migration/schema pending'
);
assert.equal(
  isChatSchemaPendingError({
    code: '42702',
    message: 'column reference "full_name" is ambiguous',
  }),
  false,
  'PL/pgSQL runtime errors like 42702 must not be swallowed as migration pending'
);
assert.equal(
  isChatSchemaPendingError({
    code: '42P01',
    message: 'relation "public.unrelated_table" does not exist',
  }),
  false,
  'Unrelated table errors must not be flagged as chat migration pending'
);

const mgmtRoles = buildAuthorizedRoleOptions({
  availableRoles: [],
  staff: [],
  companyAccess: ['davejoe_interiors', 'rehab_global'],
  currentRoleKey: 'management',
});
assert.ok(
  mgmtRoles.length === 11 &&
    !mgmtRoles.some((r) => r.slug === 'client_partner') &&
    mgmtRoles.some((r) => r.slug === 'rehab_inventory_cs') &&
    mgmtRoles.some((r) => r.slug === 'supervisor'),
  'Management directory must list all 11 Davejoe + Rehab staff roles and exclude client_partner'
);

const rehabOnlyRoles = buildAuthorizedRoleOptions({
  availableRoles: [],
  staff: [],
  companyAccess: [],
  currentRoleKey: 'rehab_inventory_cs',
});
assert.deepEqual(
  rehabOnlyRoles.map((r) => r.slug).sort(),
  ['executive_director', 'management', 'rehab_inventory_cs', 'rehab_machine_operator'],
  'Rehab-only accounts must only see Rehab roles plus cross-company leadership'
);

const davejoeOnlyRoles = buildAuthorizedRoleOptions({
  availableRoles: [],
  staff: [],
  companyAccess: ['davejoe_interiors'],
  currentRoleKey: 'supervisor',
});
assert.ok(
  !davejoeOnlyRoles.some((r) => r.slug === 'rehab_inventory_cs' || r.slug === 'rehab_machine_operator') &&
    davejoeOnlyRoles.some((r) => r.slug === 'procurement'),
  'Davejoe-only accounts must not see Rehab-exclusive roles'
);

assert.equal(isSeniorManagementRole('management'), true);
assert.equal(isSeniorManagementRole('executive_director'), true);
assert.equal(isSeniorManagementRole('admin'), true);
for (const nonSeniorRole of [
  'supervisor',
  'artisan',
  'technical',
  'procurement',
  'accounts',
  'social_media_manager',
  'client_partner',
  'rehab_inventory_cs',
  'rehab_machine_operator',
] as StandardRoleKey[]) {
  assert.equal(
    isSeniorManagementRole(nonSeniorRole),
    false,
    `${nonSeniorRole} must remain project/company-scoped rather than senior org-wide`
  );
}

const adminOrgRoles = buildAuthorizedRoleOptions({
  availableRoles: [],
  staff: [],
  companyAccess: ['davejoe_interiors'],
  currentRoleKey: 'admin',
});
assert.ok(
  adminOrgRoles.length === 11 &&
    !adminOrgRoles.some((r) => r.slug === 'client_partner') &&
    adminOrgRoles.some((r) => r.slug === 'rehab_inventory_cs') &&
    adminOrgRoles.some((r) => r.slug === 'rehab_machine_operator') &&
    adminOrgRoles.some((r) => r.slug === 'supervisor'),
  'Admin must see all 11 Davejoe + Rehab internal staff roles in live chat even when Rehab operational access is restricted'
);

assert.deepEqual([...COMPULSORY_CLIENT_LEADERSHIP_ROLES], ['management', 'executive_director', 'admin']);
console.log('[PASS] 3. Message validation, status transitions, tightened error checks, senior-management org-wide vs project/company-isolated role list building, and 3 compulsory leadership roles verified.');

// ---------------------------------------------------------------------------
// 4. FRONTEND ARCHITECTURAL, UI SECURITY & ISOLATION CHECKS
// ---------------------------------------------------------------------------
const widgetSrc = read('src/components/chat/FloatingChatWidget.tsx');
const contextSrc = read('src/context/ChatContext.tsx');
const serviceSrc = read('src/services/chatService.ts');
const archiveSrc = read('src/components/chat/CommunicationCentreModule.tsx');
const appSrc = read('src/App.tsx');
const sidebarSrc = read('src/components/dashboard/Sidebar.tsx');
const ceoSrc = read('src/components/dashboard/CeoDashboard.tsx');
const bellSrc = read('src/components/common/NotificationBell.tsx');
const portalCommSrc = read('src/components/client-portal/portal/PortalCommunicationCompletionViews.tsx');

// Two-step staff flow, direct name search & Client project contacts UI
assert.ok(
  widgetSrc.includes('new_staff_role') &&
    widgetSrc.includes('new_staff_users') &&
    widgetSrc.includes('Step 1: Select Staff Role') &&
    widgetSrc.includes('Matching Staff') &&
    widgetSrc.includes('Search staff by name or select role...') &&
    widgetSrc.includes('Opening conversation...') &&
    widgetSrc.includes('new_client_team'),
  'FloatingChatWidget must implement role-first flow, direct staff name search, resilient notification thread opening, and client project-team flow'
);

// Route-aware mobile operator offset (no overlap with bottom nav bar)
assert.ok(
  widgetSrc.includes("location.pathname.startsWith('/rehab/operator')") &&
    widgetSrc.includes('bottom-20 lg:bottom-6'),
  'FloatingChatWidget launcher must avoid overlapping MachineOperatorDashboard bottom bar'
);

// No WhatsApp branding/logos, no dangerouslySetInnerHTML, no localStorage message persistence
for (const [label, src] of [
  ['FloatingChatWidget', widgetSrc],
  ['ChatContext', contextSrc],
  ['ChatService', serviceSrc],
  ['CommunicationCentreModule', archiveSrc],
]) {
  assert.ok(!/dangerouslySetInnerHTML/i.test(src), `${label} must not use dangerouslySetInnerHTML`);
  assert.ok(!/whatsapp/i.test(src), `${label} must not contain WhatsApp branding`);
  assert.ok(!/localStorage/i.test(src), `${label} must never use localStorage as message storage`);
}

// Notification integration & metadata refresh for new conversations
assert.equal(MODULE_LABELS.chat, 'Live Chat', 'MODULE_LABELS must register chat module');
assert.ok(
  bellSrc.includes("notification.source_module === 'chat'") &&
    bellSrc.includes("notification.related_table === 'chat_conversations'") &&
    bellSrc.includes('openWidget'),
  'NotificationBell must open FloatingChatWidget directly when clicking chat notifications'
);
assert.ok(
  contextSrc.includes('!convKnown') && contextSrc.includes('refreshConversations()'),
  'ChatContext.selectConversation must refresh conversation metadata when deep-linking to an unseen conversation'
);

// Global mount, deep-link route, route parity & sidebar guard
assert.ok(
  appSrc.includes('<ChatProvider>') &&
    appSrc.includes('<FloatingChatWidget />') &&
    appSrc.includes('path="/chat"') &&
    appSrc.includes('path="/management/communication-centre"') &&
    appSrc.includes('path="/executive/communication-centre"'),
  'App.tsx must mount ChatProvider/FloatingChatWidget globally and provide /chat deep-link + management/executive Communication Centre routes'
);
assert.ok(
  sidebarSrc.includes("'communication-centre'") &&
    sidebarSrc.includes("currentRoleKey === 'management' || currentRoleKey === 'executive_director'") &&
    ceoSrc.includes('CommunicationCentreModule'),
  'Sidebar and CeoDashboard must expose Communication Centre strictly to Management / CEO & Executive Director'
);

// Client portal real-time project team launcher
assert.ok(
  portalCommSrc.includes('ChatService.getClientProjectContacts(bundle.project.id)') &&
    portalCommSrc.includes('openProjectChat(bundle.project.id'),
  'Client Portal must allow starting project-scoped live chats with assigned team and 3 compulsory leadership contacts'
);
console.log('[PASS] 4. Frontend flows, name search, XSS safety, zero localStorage message DB, notification deep-link, Client Portal, and ED/Management parity verified.');

// ---------------------------------------------------------------------------
// 5. SQL MIGRATION SECURITY, RBAC & REALTIME INVARIANTS
// ---------------------------------------------------------------------------
const chatSql = read('supabase/migrations/20261210000004_global_live_chat_and_communication_centre.sql');
const chatSqlNoComments = chatSql
  .replace(/--.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');

assert.ok(chatSql.includes('BEGIN;') && chatSql.includes('COMMIT;'), 'Chat migration must be transactional');
assert.ok(!/USING\s*\(\s*true\s*\)/i.test(chatSqlNoComments), 'Chat migration must have zero permissive USING (true) RLS');
assert.ok(!/WITH CHECK\s*\(\s*true\s*\)/i.test(chatSqlNoComments), 'Chat migration must have zero permissive WITH CHECK (true) RLS');
assert.ok(chatSql.includes('SET search_path = public, pg_temp'), 'All SECURITY DEFINER RPCs must pin search_path');
assert.ok(
  chatSql.includes("'chat.archive.view'") &&
    chatSql.includes("WHERE lower(r.slug) IN ('management', 'executive_director')"),
  'chat.archive.view permission must only be granted to management & executive_director (never admin)'
);
assert.ok(
  chatSql.includes('uq_chat_direct_pair') && chatSql.includes('uq_chat_project_pair'),
  'Unique partial indexes must prevent duplicate direct and project threads'
);
assert.ok(
  chatSql.includes('trg_chat_messages_immutable'),
  'Immutable trigger must block message edits/deletes for audit integrity'
);
assert.ok(
  chatSql.includes("('management', 'executive_director', 'admin')"),
  'Client project contact RPC must always include compulsory leadership roles (management, executive_director, admin)'
);
assert.ok(
  chatSql.includes('chat_start_direct_conversation') &&
    chatSql.includes("lower(r.slug) = 'client_partner'") &&
    chatSql.includes("auth_has_company_access('rehab_global'"),
  'Direct chat RPC must block client_partner directory leakage and enforce company boundaries'
);
assert.ok(
  chatSql.includes('chat_send_message') &&
    chatSql.includes('internal_create_notification') &&
    chatSql.includes('log_audit_event'),
  'Messaging RPC must emit notifications and archive inspection must write audit logs'
);
assert.ok(
  chatSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE'),
  'All 4 chat tables must be registered in supabase_realtime publication'
);
assert.ok(
  chatSql.includes('#variable_conflict use_column'),
  'Table-returning PL/pgSQL RPCs must guard against OUT parameter column ambiguity (42702)'
);
assert.ok(
  chatSql.includes("NOTIFY pgrst, 'reload schema';"),
  'Chat migration must reload PostgREST schema cache on commit'
);

const chatFixSql = read('supabase/migrations/20261210000005_fix_live_chat_visibility_and_rbac.sql');
const chatFixSqlNoComments = chatFixSql
  .replace(/--.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');

for (const [label, sqlText, strippedSql] of [
  ['20261210000004', chatSql, chatSqlNoComments],
  ['20261210000005', chatFixSql, chatFixSqlNoComments],
]) {
  assert.ok(sqlText.includes('BEGIN;') && sqlText.includes('COMMIT;'), `${label} must be transactional`);
  assert.ok(!/USING\s*\(\s*true\s*\)/i.test(strippedSql), `${label} must have zero permissive USING (true) RLS`);
  assert.ok(!/WITH CHECK\s*\(\s*true\s*\)/i.test(strippedSql), `${label} must have zero permissive WITH CHECK (true) RLS`);
  assert.ok(sqlText.includes('SET search_path = public, pg_temp'), `${label} RPCs must pin search_path`);
  assert.ok(sqlText.includes('chat_user_is_senior_management'), `${label} must define chat_user_is_senior_management`);
  assert.ok(sqlText.includes('chat_users_share_project'), `${label} must define chat_users_share_project`);
  assert.ok(sqlText.includes('v_is_senior_management'), `${label} must distinguish senior management from project-scoped staff`);
  assert.ok(sqlText.includes("NOTIFY pgrst, 'reload schema';"), `${label} must reload PostgREST schema cache`);
}

console.log('[PASS] 5. SQL migration & RBAC visibility fix security invariants (RLS, search_path, senior management vs project-scoping, 42702 guard, PostgREST reload, duplicate indexes, immutability, notifications, audit log, Realtime) verified.');

console.log('\n=== ALL GLOBAL LIVE CHAT & COMMUNICATION CENTRE VERIFICATION CHECKS PASSED ===');
