import { supabase } from '../lib/supabase';
import { normalizeCompanySlug } from '../lib/company';
import { AuthService, ROLE_CONFIGS, StandardRoleKey, normalizeRoleKey } from './authService';

export type ChatConversationType = 'direct' | 'project';
export type ChatCompanySlug = 'davejoe_interiors' | 'rehab_global' | 'cross_company';
export type ChatParticipantType = 'staff' | 'leadership' | 'client';
export type ChatLocalDeliveryState = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface ChatParticipant {
  user_id: string;
  participant_type: ChatParticipantType;
  role_slug: string | null;
  role_name: string | null;
  full_name: string;
  avatar_url: string | null;
  last_read_at: string | null;
  last_delivered_at: string | null;
  is_active?: boolean;
}

export interface ChatConversation {
  id: string;
  conversation_type: ChatConversationType;
  company_slug: ChatCompanySlug;
  project_id: string | null;
  project_name: string | null;
  project_code: string | null;
  client_id: string | null;
  client_name: string | null;
  subject: string | null;
  status: 'active' | 'archived';
  created_at: string;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_sender_id: string | null;
  unread_count: number;
  my_last_read_at: string | null;
  participants: ChatParticipant[];
}

export interface ChatMessageReceipt {
  id?: string;
  message_id?: string;
  conversation_id?: string;
  user_id: string;
  recipient_name?: string;
  delivered_at: string | null;
  read_at: string | null;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name?: string;
  message_type: 'text' | 'system';
  message_text: string;
  reply_to_message_id?: string | null;
  metadata?: Record<string, any>;
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  receipts?: ChatMessageReceipt[];
  // Client-only transient optimistic/failed flags held strictly in React state
  client_temp_id?: string;
  local_state?: ChatLocalDeliveryState;
  local_error?: string;
}

export interface ChatStaffDirectoryEntry {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  job_title: string | null;
  role_slug: string;
  role_name: string;
  company_slugs: string[];
  primary_company: string;
}

export interface ChatRoleOption {
  slug: string;
  name: string;
  staffCount: number;
}

export interface ChatClientProjectContact {
  project_id: string;
  project_code: string | null;
  project_name: string;
  client_id: string;
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  role_slug: string;
  role_name: string;
  project_role: string;
  is_compulsory_leadership: boolean;
}

export interface ChatSearchMessageMatch {
  id: string;
  conversation_id: string;
  message_text: string;
  created_at: string;
  sender_id: string;
}

export interface CommunicationCentreFilters {
  search?: string;
  companySlug?: string;
  commType?: string;
  readStatus?: string;
  roleSlug?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface CommunicationCentreConversation {
  id: string;
  conversation_type: ChatConversationType;
  company_slug: ChatCompanySlug;
  project_id: string | null;
  project_name: string | null;
  project_code: string | null;
  client_id: string | null;
  client_name: string | null;
  created_at: string;
  last_message_at: string | null;
  last_message_preview: string | null;
  total_messages: number;
  unread_participants_count: number;
  has_client_participant: boolean;
  has_leadership_participant: boolean;
  participants: ChatParticipant[];
}

export interface CommunicationCentreMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  message_type: 'text' | 'system';
  message_text: string;
  created_at: string;
  receipts: ChatMessageReceipt[];
}

export const COMPULSORY_CLIENT_LEADERSHIP_ROLES = [
  'management',
  'executive_director',
  'admin',
] as const;

const CHAT_SCHEMA_IDENTIFIERS = [
  'chat_conversations',
  'chat_participants',
  'chat_messages',
  'chat_message_receipts',
  'chat_get_authorized_staff_directory',
  'chat_get_client_project_contacts',
  'chat_get_my_conversations',
  'chat_start_direct_conversation',
  'chat_start_project_conversation',
  'chat_send_message',
  'chat_mark_conversation_delivered',
  'chat_mark_conversation_read',
  'get_communication_centre_conversations',
  'get_communication_centre_messages',
];

export function isChatSchemaPendingError(error: any): boolean {
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || '').toLowerCase();
  const details = String(error?.details || '').toLowerCase();
  const hint = String(error?.hint || '').toLowerCase();
  const combined = `${msg} ${details} ${hint}`;

  const referencesChatObject = CHAT_SCHEMA_IDENTIFIERS.some((id) => combined.includes(id));

  if (code === 'PGRST202' || code === 'PGRST205') {
    return referencesChatObject || combined.includes('schema cache');
  }

  if (code === '42P01' || code === '42883') {
    return referencesChatObject;
  }

  return (
    referencesChatObject &&
    (combined.includes('does not exist') ||
      combined.includes('could not find the function') ||
      combined.includes('could not find the table'))
  );
}

export function sanitizeChatError(error: any, fallback = 'Unable to complete chat action.'): string {
  const raw = String(error?.message || error || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (lower.includes('42901') || lower.includes('sending too quickly')) {
    return 'You are sending messages too quickly. Pause briefly and retry.';
  }
  if (lower.includes('not an authorized participant')) {
    return 'You do not have access to this conversation.';
  }
  if (lower.includes('cross-company direct messaging')) {
    return 'This employee is outside your authorized company workspace.';
  }
  if (lower.includes('shared project assignment')) {
    return 'You can only start a direct chat with colleagues assigned to the same project or company leadership.';
  }
  if (lower.includes('project ownership verification failed')) {
    return 'Project access verification failed for this client thread.';
  }
  if (lower.includes('suspended, inactive') || lower.includes('not active')) {
    return 'This user account is currently inactive or suspended.';
  }
  if (lower.includes('exceeds maximum length')) {
    return 'Message cannot exceed 4,000 characters.';
  }
  if (lower.includes('empty')) {
    return 'Enter a message before sending.';
  }
  if (isChatSchemaPendingError(error)) {
    return 'Live Chat database setup is pending migration 20261210000004_global_live_chat_and_communication_centre.sql (or PostgREST schema cache reload).';
  }
  if (String(error?.code || '') === '42702' || lower.includes('ambiguous')) {
    return 'Live Chat database RPC needs the latest update from migration 20261210000004_global_live_chat_and_communication_centre.sql.';
  }
  if (lower.includes('jwt') || lower.includes('token') || lower.includes('auth')) {
    return 'Your session needs to be refreshed. Sign in again if this persists.';
  }
  return raw.length > 220 ? fallback : raw;
}

export function isSeniorManagementRole(roleKey?: StandardRoleKey | null): boolean {
  return (
    roleKey === 'management' ||
    roleKey === 'executive_director' ||
    roleKey === 'admin'
  );
}

export function canUserAccessChatWidget(params: {
  userId?: string | null;
  profileStatus?: string | null;
  currentRoleKey?: StandardRoleKey | null;
}): boolean {
  if (!params.userId) return false;
  if (!params.profileStatus || params.profileStatus.toLowerCase().trim() !== 'active') return false;
  if (!params.currentRoleKey) return false;
  return Boolean(ROLE_CONFIGS[params.currentRoleKey]);
}

export function canUserAccessCommunicationCentre(params: {
  userId?: string | null;
  profileStatus?: string | null;
  currentRoleKey?: StandardRoleKey | null;
  permissions?: string[];
}): boolean {
  if (!params.userId) return false;
  if (!params.profileStatus || params.profileStatus.toLowerCase().trim() !== 'active') return false;
  if (params.currentRoleKey !== 'management' && params.currentRoleKey !== 'executive_director') {
    return false;
  }
  // Allow either explicit permission from DB or leadership role pre-migration visibility (DB RPC enforces permission)
  if (Array.isArray(params.permissions) && params.permissions.length > 0) {
    const normalized = new Set(params.permissions.map((p) => p.toLowerCase().trim()));
    if (normalized.has('chat.archive.view')) return true;
    // Before 20261210000004 permission seed runs remotely, leadership roles still see the module notice
    return true;
  }
  return true;
}

export function validateOutgoingMessage(rawText: string): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const normalized = (rawText || '').replace(/\r\n/g, '\n');
  if (!normalized.trim()) {
    return { valid: false, cleaned: '', error: 'Message cannot be empty.' };
  }
  if (normalized.length > 4000) {
    return { valid: false, cleaned: normalized, error: 'Message cannot exceed 4,000 characters.' };
  }
  return { valid: true, cleaned: normalized };
}

export function getInitials(name: string | null | undefined): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatRoleLabel(roleSlug?: string | null, roleName?: string | null): string {
  if (roleName && roleName.trim()) return roleName.trim();
  const key = normalizeRoleKey(roleSlug);
  if (key && ROLE_CONFIGS[key]) return ROLE_CONFIGS[key].label;
  return roleSlug ? roleSlug.replace(/_/g, ' ') : 'Staff';
}

export function normalizeCompanyLabel(slug?: string | null): string {
  const canonical = normalizeCompanySlug(slug);
  if (canonical === 'rehab_global') return 'Rehab Global';
  if (canonical === 'cross_company') return 'Cross-Company';
  return 'Davejoe Interiors';
}

export function formatChatDateSeparator(isoString: string): string {
  try {
    const date = new Date(isoString);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    if (sameDay(date, today)) return 'Today';
    if (sameDay(date, yesterday)) return 'Yesterday';
    return date.toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    });
  } catch {
    return '';
  }
}

export function formatChatTime(isoString: string | null | undefined): string {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function computeMessageDeliveryStatus(
  message: ChatMessage,
  conversation: ChatConversation | undefined,
  currentUserId: string
): ChatLocalDeliveryState {
  if (message.local_state === 'sending' || message.local_state === 'failed') {
    return message.local_state;
  }
  if (message.sender_id !== currentUserId) {
    return 'read';
  }

  const others = (conversation?.participants || []).filter((p) => p.user_id !== currentUserId);
  if (others.length === 0) return 'sent';

  const msgTime = new Date(message.created_at).getTime();

  // Prefer per-message receipts when present
  const receipts = message.receipts || [];
  if (receipts.length > 0) {
    const anyRead = receipts.some((r) => r.user_id !== currentUserId && Boolean(r.read_at));
    if (anyRead) return 'read';
    const anyDelivered = receipts.some((r) => r.user_id !== currentUserId && Boolean(r.delivered_at));
    if (anyDelivered) return 'delivered';
  }

  // Fallback to participant-level timestamps
  const anyParticipantRead = others.some(
    (p) => p.last_read_at && new Date(p.last_read_at).getTime() >= msgTime
  );
  if (anyParticipantRead) return 'read';

  const anyParticipantDelivered = others.some(
    (p) => p.last_delivered_at && new Date(p.last_delivered_at).getTime() >= msgTime
  );
  if (anyParticipantDelivered) return 'delivered';

  return 'sent';
}

export function getConversationCounterpart(
  conversation: ChatConversation,
  currentUserId: string
): ChatParticipant | null {
  const others = (conversation.participants || []).filter((p) => p.user_id !== currentUserId);
  if (others.length > 0) return others[0];
  return conversation.participants?.[0] || null;
}

export function deriveEffectiveCompanyAccess(
  companyAccess: string[],
  currentRoleKey?: StandardRoleKey | null
): string[] {
  if (isSeniorManagementRole(currentRoleKey)) {
    return ['davejoe_interiors', 'rehab_global'];
  }

  const normalized = companyAccess
    .map((s) => normalizeCompanySlug(s))
    .filter((s) => s === 'davejoe_interiors' || s === 'rehab_global');

  if (normalized.length > 0) {
    return Array.from(new Set(normalized));
  }

  if (currentRoleKey === 'rehab_inventory_cs' || currentRoleKey === 'rehab_machine_operator') {
    return ['rehab_global'];
  }
  if (currentRoleKey && currentRoleKey !== 'client_partner') {
    return ['davejoe_interiors'];
  }
  return [];
}

export function buildAuthorizedRoleOptions(params: {
  availableRoles: Array<{ id?: string; name?: string | null; slug: string }>;
  staff: ChatStaffDirectoryEntry[];
  companyAccess: string[];
  currentRoleKey?: StandardRoleKey | null;
}): ChatRoleOption[] {
  const callerIsSeniorManagement = isSeniorManagementRole(params.currentRoleKey);
  const effectiveCompanies = deriveEffectiveCompanyAccess(
    params.companyAccess,
    params.currentRoleKey
  );
  const hasDavejoe = effectiveCompanies.includes('davejoe_interiors');
  const hasRehab = effectiveCompanies.includes('rehab_global');

  const countsBySlug = new Map<string, number>();
  for (const s of params.staff) {
    const slug = String(s.role_slug || '').toLowerCase().trim();
    if (!slug) continue;
    countsBySlug.set(slug, (countsBySlug.get(slug) || 0) + 1);
  }

  // Merge DB roles with canonical ROLE_CONFIGS so newly added/departmental roles always surface
  const mergedCandidates = new Map<string, { slug: string; name: string }>();
  for (const r of params.availableRoles || []) {
    const slug = String(r.slug || '').toLowerCase().trim();
    if (!slug || slug === 'client_partner') continue;
    mergedCandidates.set(slug, {
      slug,
      name: (r.name && r.name.trim()) || formatRoleLabel(slug, null),
    });
  }
  for (const cfg of Object.values(ROLE_CONFIGS)) {
    if (cfg.key === 'client_partner') continue;
    if (!mergedCandidates.has(cfg.key)) {
      mergedCandidates.set(cfg.key, {
        slug: cfg.key,
        name: cfg.label,
      });
    }
  }

  const roleMap = new Map<string, ChatRoleOption>();
  for (const candidate of mergedCandidates.values()) {
    const slug = candidate.slug;
    const isRehabOnlyRole = slug === 'rehab_inventory_cs' || slug === 'rehab_machine_operator';
    const isCrossCompanyLeadership = slug === 'management' || slug === 'executive_director';

    if (!callerIsSeniorManagement && effectiveCompanies.length > 0) {
      if (isRehabOnlyRole && !hasRehab) continue;
      if (!isRehabOnlyRole && !isCrossCompanyLeadership && !hasDavejoe) continue;
    }

    roleMap.set(slug, {
      slug,
      name: candidate.name,
      staffCount: countsBySlug.get(slug) || 0,
    });
  }

  for (const s of params.staff) {
    const slug = String(s.role_slug || '').toLowerCase().trim();
    if (!slug || slug === 'client_partner') continue;
    if (!roleMap.has(slug)) {
      roleMap.set(slug, {
        slug,
        name: s.role_name || formatRoleLabel(slug, null),
        staffCount: countsBySlug.get(slug) || 0,
      });
    }
  }

  return Array.from(roleMap.values()).sort((a, b) => {
    if (a.staffCount > 0 && b.staffCount === 0) return -1;
    if (a.staffCount === 0 && b.staffCount > 0) return 1;
    return a.name.localeCompare(b.name);
  });
}

export const ChatService = {
  async getAuthorizedStaffDirectory(params: {
    companyAccess: string[];
    currentRoleKey?: StandardRoleKey | null;
  }): Promise<{
    roles: ChatRoleOption[];
    staff: ChatStaffDirectoryEntry[];
    migrationPending: boolean;
    error: string | null;
  }> {
    let availableRoles: Array<{ id: string; name: string; slug: string }> = [];
    try {
      availableRoles = await AuthService.getAvailableRoles();
    } catch {
      availableRoles = [];
    }

    try {
      const dirRes = await supabase.rpc('chat_get_authorized_staff_directory');

      if (dirRes.error) {
        const fallbackRoles = buildAuthorizedRoleOptions({
          availableRoles,
          staff: [],
          companyAccess: params.companyAccess,
          currentRoleKey: params.currentRoleKey,
        });
        return {
          roles: fallbackRoles,
          staff: [],
          migrationPending: isChatSchemaPendingError(dirRes.error),
          error: sanitizeChatError(dirRes.error, 'Unable to load authorized staff directory.'),
        };
      }

      const staff = ((dirRes.data || []) as ChatStaffDirectoryEntry[]).map((row) => ({
        ...row,
        role_slug: String(row.role_slug || '').toLowerCase().trim(),
        company_slugs: Array.isArray(row.company_slugs) ? row.company_slugs : [],
      }));

      const roles = buildAuthorizedRoleOptions({
        availableRoles,
        staff,
        companyAccess: params.companyAccess,
        currentRoleKey: params.currentRoleKey,
      });

      return { roles, staff, migrationPending: false, error: null };
    } catch (err: any) {
      const fallbackRoles = buildAuthorizedRoleOptions({
        availableRoles,
        staff: [],
        companyAccess: params.companyAccess,
        currentRoleKey: params.currentRoleKey,
      });
      return {
        roles: fallbackRoles,
        staff: [],
        migrationPending: isChatSchemaPendingError(err),
        error: sanitizeChatError(err, 'Unable to load authorized staff directory.'),
      };
    }
  },

  async getClientProjectContacts(projectId?: string | null): Promise<{
    contacts: ChatClientProjectContact[];
    migrationPending: boolean;
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('chat_get_client_project_contacts', {
        p_project_id: projectId || null,
      });

      if (error) {
        return {
          contacts: [],
          migrationPending: isChatSchemaPendingError(error),
          error: sanitizeChatError(error, 'Unable to load project team contacts.'),
        };
      }

      return {
        contacts: (data || []) as ChatClientProjectContact[],
        migrationPending: false,
        error: null,
      };
    } catch (err: any) {
      return {
        contacts: [],
        migrationPending: isChatSchemaPendingError(err),
        error: sanitizeChatError(err, 'Unable to load project team contacts.'),
      };
    }
  },

  async getMyConversations(): Promise<{
    conversations: ChatConversation[];
    migrationPending: boolean;
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('chat_get_my_conversations');

      if (error) {
        return {
          conversations: [],
          migrationPending: isChatSchemaPendingError(error),
          error: sanitizeChatError(error, 'Unable to load conversations.'),
        };
      }

      const rows = Array.isArray(data) ? (data as ChatConversation[]) : [];
      return { conversations: rows, migrationPending: false, error: null };
    } catch (err: any) {
      return {
        conversations: [],
        migrationPending: isChatSchemaPendingError(err),
        error: sanitizeChatError(err, 'Unable to load conversations.'),
      };
    }
  },

  async startDirectConversation(recipientUserId: string): Promise<{
    conversationId: string | null;
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('chat_start_direct_conversation', {
        p_recipient_user_id: recipientUserId,
      });

      if (error) {
        return {
          conversationId: null,
          error: sanitizeChatError(error, 'Unable to start direct conversation.'),
        };
      }

      return { conversationId: String(data), error: null };
    } catch (err: any) {
      return {
        conversationId: null,
        error: sanitizeChatError(err, 'Unable to start direct conversation.'),
      };
    }
  },

  async startProjectConversation(projectId: string, targetUserId: string): Promise<{
    conversationId: string | null;
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('chat_start_project_conversation', {
        p_project_id: projectId,
        p_target_user_id: targetUserId,
      });

      if (error) {
        return {
          conversationId: null,
          error: sanitizeChatError(error, 'Unable to open project conversation.'),
        };
      }

      return { conversationId: String(data), error: null };
    } catch (err: any) {
      return {
        conversationId: null,
        error: sanitizeChatError(err, 'Unable to open project conversation.'),
      };
    }
  },

  async fetchMessages(
    conversationId: string,
    options: { limit?: number; beforeCreatedAt?: string | null } = {}
  ): Promise<{
    messages: ChatMessage[];
    hasMore: boolean;
    error: string | null;
  }> {
    const limit = Math.min(Math.max(options.limit || 40, 10), 100);
    try {
      let query = supabase
        .from('chat_messages')
        .select('id, conversation_id, sender_id, message_type, message_text, reply_to_message_id, metadata, created_at, chat_message_receipts(id, message_id, conversation_id, user_id, delivered_at, read_at)')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(limit + 1);

      if (options.beforeCreatedAt) {
        query = query.lt('created_at', options.beforeCreatedAt);
      }

      const { data, error } = await query;
      if (error) {
        return {
          messages: [],
          hasMore: false,
          error: sanitizeChatError(error, 'Unable to load conversation messages.'),
        };
      }

      const raw = (data || []) as any[];
      const hasMore = raw.length > limit;
      const sliced = hasMore ? raw.slice(0, limit) : raw;

      const chronological: ChatMessage[] = sliced
        .reverse()
        .map((row) => ({
          id: String(row.id),
          conversation_id: String(row.conversation_id),
          sender_id: String(row.sender_id),
          message_type: row.message_type === 'system' ? 'system' : 'text',
          message_text: String(row.message_text || ''),
          reply_to_message_id: row.reply_to_message_id || null,
          metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
          created_at: String(row.created_at),
          receipts: Array.isArray(row.chat_message_receipts) ? row.chat_message_receipts : [],
          local_state: 'sent',
        }));

      return { messages: chronological, hasMore, error: null };
    } catch (err: any) {
      return {
        messages: [],
        hasMore: false,
        error: sanitizeChatError(err, 'Unable to load conversation messages.'),
      };
    }
  },

  async searchMyMessages(queryText: string, limit = 30): Promise<ChatSearchMessageMatch[]> {
    const trimmed = queryText.trim();
    if (trimmed.length < 2) return [];
    try {
      const safePattern = `%${trimmed.replace(/[%_]/g, '')}%`;
      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, conversation_id, message_text, created_at, sender_id')
        .ilike('message_text', safePattern)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !data) return [];
      return data as ChatSearchMessageMatch[];
    } catch {
      return [];
    }
  },

  async sendMessage(
    conversationId: string,
    messageText: string,
    replyToMessageId?: string | null
  ): Promise<{ message: ChatMessage | null; error: string | null }> {
    const validation = validateOutgoingMessage(messageText);
    if (!validation.valid) {
      return { message: null, error: validation.error || 'Invalid message.' };
    }

    try {
      const { data, error } = await supabase.rpc('chat_send_message', {
        p_conversation_id: conversationId,
        p_message_text: validation.cleaned,
        p_reply_to_message_id: replyToMessageId || null,
      });

      if (error || !data) {
        return {
          message: null,
          error: sanitizeChatError(error, 'Failed to send message.'),
        };
      }

      const row = data as any;
      return {
        message: {
          id: String(row.id),
          conversation_id: String(row.conversation_id),
          sender_id: String(row.sender_id),
          message_type: row.message_type === 'system' ? 'system' : 'text',
          message_text: String(row.message_text),
          reply_to_message_id: row.reply_to_message_id || null,
          metadata: row.metadata || {},
          created_at: String(row.created_at),
          local_state: 'sent',
        },
        error: null,
      };
    } catch (err: any) {
      return {
        message: null,
        error: sanitizeChatError(err, 'Failed to send message.'),
      };
    }
  },

  async markDelivered(conversationId: string): Promise<void> {
    try {
      await supabase.rpc('chat_mark_conversation_delivered', {
        p_conversation_id: conversationId,
      });
    } catch {
      // Silent background sync
    }
  },

  async markRead(conversationId: string): Promise<void> {
    try {
      await supabase.rpc('chat_mark_conversation_read', {
        p_conversation_id: conversationId,
      });
    } catch {
      // Silent background sync
    }
  },

  async getCommunicationCentreConversations(
    filters: CommunicationCentreFilters = {}
  ): Promise<{
    conversations: CommunicationCentreConversation[];
    migrationPending: boolean;
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('get_communication_centre_conversations', {
        p_search: filters.search?.trim() || null,
        p_company_slug: filters.companySlug && filters.companySlug !== 'all' ? filters.companySlug : null,
        p_comm_type: filters.commType && filters.commType !== 'all' ? filters.commType : null,
        p_read_status: filters.readStatus && filters.readStatus !== 'all' ? filters.readStatus : null,
        p_role_slug: filters.roleSlug && filters.roleSlug !== 'all' ? filters.roleSlug : null,
        p_date_from: filters.dateFrom || null,
        p_date_to: filters.dateTo || null,
        p_limit: filters.limit || 60,
        p_offset: filters.offset || 0,
      });

      if (error) {
        return {
          conversations: [],
          migrationPending: isChatSchemaPendingError(error),
          error: sanitizeChatError(error, 'Unable to load Communication Centre archive.'),
        };
      }

      const rows = Array.isArray(data) ? (data as CommunicationCentreConversation[]) : [];
      return { conversations: rows, migrationPending: false, error: null };
    } catch (err: any) {
      return {
        conversations: [],
        migrationPending: isChatSchemaPendingError(err),
        error: sanitizeChatError(err, 'Unable to load Communication Centre archive.'),
      };
    }
  },

  async getCommunicationCentreMessages(
    conversationId: string,
    options: { limit?: number; beforeCreatedAt?: string | null } = {}
  ): Promise<{
    messages: CommunicationCentreMessage[];
    error: string | null;
  }> {
    try {
      const { data, error } = await supabase.rpc('get_communication_centre_messages', {
        p_conversation_id: conversationId,
        p_limit: options.limit || 80,
        p_before_created_at: options.beforeCreatedAt || null,
      });

      if (error) {
        return {
          messages: [],
          error: sanitizeChatError(error, 'Unable to load conversation transcript.'),
        };
      }

      const rows = Array.isArray(data) ? (data as CommunicationCentreMessage[]) : [];
      return { messages: rows, error: null };
    } catch (err: any) {
      return {
        messages: [],
        error: sanitizeChatError(err, 'Unable to load conversation transcript.'),
      };
    }
  },
};
