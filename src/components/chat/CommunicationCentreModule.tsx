import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCheck,
  Clock,
  Eye,
  FolderKanban,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ROLE_CONFIGS, StandardRoleKey } from '../../services/authService';
import {
  ChatService,
  CommunicationCentreConversation,
  CommunicationCentreFilters,
  CommunicationCentreMessage,
  canUserAccessCommunicationCentre,
  formatChatDateSeparator,
  formatChatTime,
  formatRoleLabel,
  getInitials,
  normalizeCompanyLabel,
} from '../../services/chatService';
import { AccessDenied } from '../AccessDenied';

interface CommunicationCentreModuleProps {
  onBackToDashboard?: () => void;
}

export const CommunicationCentreModule: React.FC<CommunicationCentreModuleProps> = ({
  onBackToDashboard,
}) => {
  const { user, profile, currentRoleKey, permissions } = useAuth();

  const isAuthorized = canUserAccessCommunicationCentre({
    userId: user?.id,
    profileStatus: profile?.status,
    currentRoleKey,
    permissions,
  });

  const [filters, setFilters] = useState<CommunicationCentreFilters>({
    search: '',
    companySlug: 'all',
    commType: 'all',
    readStatus: 'all',
    roleSlug: 'all',
    dateFrom: '',
    dateTo: '',
    limit: 60,
    offset: 0,
  });

  const [conversations, setConversations] = useState<CommunicationCentreConversation[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [migrationPending, setMigrationPending] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommunicationCentreMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  const fetchArchiveConversations = useCallback(async () => {
    if (!isAuthorized) return;
    setLoadingList(true);
    setListError(null);
    const res = await ChatService.getCommunicationCentreConversations(filters);
    setMigrationPending(res.migrationPending);
    setListError(res.error);
    if (!res.error) {
      setConversations(res.conversations);
    }
    setLoadingList(false);
  }, [filters, isAuthorized]);

  useEffect(() => {
    if (!isAuthorized) return;
    const timer = window.setTimeout(() => {
      void fetchArchiveConversations();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [fetchArchiveConversations, isAuthorized]);

  const openTranscript = useCallback(async (convId: string) => {
    setSelectedConvId(convId);
    setLoadingMessages(true);
    setTranscriptError(null);
    const res = await ChatService.getCommunicationCentreMessages(convId, { limit: 80 });
    setTranscriptError(res.error);
    setMessages(res.messages);
    setHasMoreMessages(res.messages.length >= 80);
    setLoadingMessages(false);
  }, []);

  const handleLoadOlderTranscript = async () => {
    if (!selectedConvId || messages.length === 0) return;
    const oldest = messages[0];
    setLoadingOlder(true);
    const res = await ChatService.getCommunicationCentreMessages(selectedConvId, {
      limit: 80,
      beforeCreatedAt: oldest.created_at,
    });
    if (!res.error && res.messages.length > 0) {
      const existingIds = new Set(messages.map((m) => m.id));
      const merged = [...res.messages.filter((m) => !existingIds.has(m.id)), ...messages];
      setMessages(merged);
      setHasMoreMessages(res.messages.length >= 80);
    } else {
      setHasMoreMessages(false);
    }
    setLoadingOlder(false);
  };

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  );

  const kpis = useMemo(() => {
    const total = conversations.length;
    const clientThreads = conversations.filter((c) => c.has_client_participant).length;
    const unreadThreads = conversations.filter((c) => c.unread_participants_count > 0).length;
    const rehabThreads = conversations.filter((c) => c.company_slug === 'rehab_global').length;
    return { total, clientThreads, unreadThreads, rehabThreads };
  }, [conversations]);

  if (!isAuthorized) {
    return (
      <AccessDenied
        isModuleRestricted
        title="Communication Centre Access Restricted"
        message="Organization-wide communication oversight is strictly restricted to Management / CEO and Executive Director accounts with archive oversight authorization."
        onBack={onBackToDashboard}
      />
    );
  }

  const roleFilterOptions = Object.values(ROLE_CONFIGS) as Array<{
    key: StandardRoleKey;
    label: string;
  }>;

  const resetFilters = () => {
    setFilters({
      search: '',
      companySlug: 'all',
      commType: 'all',
      readStatus: 'all',
      roleSlug: 'all',
      dateFrom: '',
      dateTo: '',
      limit: 60,
      offset: 0,
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                title="Back to overview"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Communication Centre
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Read-only organization-wide oversight archive across staff direct channels, Rehab Global factory operations, and client project communications.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">
            <Lock className="w-3.5 h-3.5 text-[#34d399]" />
            <span>Read-Only Audited Archive</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchArchiveConversations()}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin text-[#18b892]' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Matching Conversations
          </p>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Client Project Threads
          </p>
          <p className="text-2xl font-bold text-[#149f7e] mt-1 tabular-nums">{kpis.clientThreads}</p>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Unread Receipts Pending
          </p>
          <p className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">{kpis.unreadThreads}</p>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Rehab Factory Threads
          </p>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{kpis.rehabThreads}</p>
        </div>
      </div>

      {migrationPending && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required to activate Communication Centre</p>
            <p className="mt-0.5">
              Apply migration <span className="font-mono">supabase/migrations/20261210000004_global_live_chat_and_communication_centre.sql</span> to Supabase SQL Editor before viewing live archive data.
            </p>
          </div>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.search || ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Search employee, client, project, role, or message text..."
              aria-label="Search archive"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-[#18b892] focus:bg-white"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={filters.companySlug || 'all'}
              onChange={(e) => setFilters((prev) => ({ ...prev, companySlug: e.target.value }))}
              aria-label="Filter by company"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            >
              <option value="all">All Entities</option>
              <option value="davejoe_interiors">Davejoe Interiors</option>
              <option value="rehab_global">Rehab Global</option>
              <option value="cross_company">Cross-Company</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={filters.commType || 'all'}
              onChange={(e) => setFilters((prev) => ({ ...prev, commType: e.target.value }))}
              aria-label="Filter by communication type"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            >
              <option value="all">All Types</option>
              <option value="staff_direct">Staff Direct</option>
              <option value="client_project">Client Project</option>
              <option value="client_leadership">Client ↔ Leadership</option>
              <option value="rehab">Rehab Operations</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={filters.roleSlug || 'all'}
              onChange={(e) => setFilters((prev) => ({ ...prev, roleSlug: e.target.value }))}
              aria-label="Filter by participant role"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            >
              <option value="all">All Roles</option>
              {roleFilterOptions.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={filters.readStatus || 'all'}
              onChange={(e) => setFilters((prev) => ({ ...prev, readStatus: e.target.value }))}
              aria-label="Filter by read status"
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            >
              <option value="all">All Read States</option>
              <option value="unread">Has Unread</option>
              <option value="read">Fully Read</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-slate-500 font-medium">From:</label>
            <input
              type="date"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, dateFrom: e.target.value }))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
            <label className="text-slate-500 font-medium ml-2">To:</label>
            <input
              type="date"
              value={filters.dateTo || ''}
              onChange={(e) => setFilters((prev) => ({ ...prev, dateTo: e.target.value }))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-[#149f7e] hover:underline cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {listError && !migrationPending && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          {listError}
        </div>
      )}

      {/* Split Archive Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
        {/* Left Thread Directory */}
        <section
          className={`lg:col-span-5 rounded-xl border border-slate-200/90 bg-white flex flex-col overflow-hidden ${
            selectedConvId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              Recorded Conversations ({conversations.length})
            </span>
            <span className="text-[11px] text-slate-500">Sorted by latest activity</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[600px]">
            {loadingList && conversations.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-400">
                Loading communication archive...
              </div>
            ) : conversations.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-2">
                <MessageSquare className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-700">No conversations match these filters</p>
                <p className="text-[11px] text-slate-500">
                  Adjust search criteria or date filters to inspect historical transcripts.
                </p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv.id === selectedConvId;
                const names = conv.participants.map((p) => p.full_name).join(' ↔ ');
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void openTranscript(conv.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 line-clamp-1">
                        {names || 'Conversation'}
                      </p>
                      <span className="text-[10.5px] text-slate-400 tabular-nums shrink-0">
                        {formatChatTime(conv.last_message_at || conv.created_at)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[10.5px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Building2 className="w-3 h-3 text-[#18b892]" />
                        {normalizeCompanyLabel(conv.company_slug)}
                      </span>
                      {conv.project_name && (
                        <span className="inline-flex items-center gap-1 text-[#149f7e] font-semibold">
                          <FolderKanban className="w-3 h-3" />
                          {conv.project_name}
                        </span>
                      )}
                      {conv.has_client_participant && (
                        <span className="text-slate-600 font-medium">· Client Thread</span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      <p className="text-[11px] text-slate-500 truncate">
                        {conv.last_message_preview || 'No messages recorded'}
                      </p>
                      <div className="flex items-center gap-2 shrink-0 text-[10.5px] tabular-nums">
                        <span className="text-slate-400">{conv.total_messages} msgs</span>
                        {conv.unread_participants_count > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 font-semibold">
                            Unread
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Read-Only Transcript Inspector */}
        <section
          className={`lg:col-span-7 rounded-xl border border-slate-200/90 bg-white flex flex-col overflow-hidden ${
            selectedConvId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5 bg-slate-50/40">
              <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#18b892]">
                <Eye className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-slate-900">Select a conversation transcript</p>
              <p className="text-xs text-slate-500 max-w-sm">
                Inspect full timestamped communication records, participant roles, and per-recipient delivery and read confirmations. Opening a transcript logs an oversight entry in the audit trail.
              </p>
            </div>
          ) : (
            <>
              {/* Transcript Header */}
              <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedConvId(null)}
                      className="lg:hidden p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 truncate">
                        {selectedConversation.project_name
                          ? `${selectedConversation.project_name} (${selectedConversation.project_code || 'Project'})`
                          : 'Direct Employee Thread'}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {normalizeCompanyLabel(selectedConversation.company_slug)} ·{' '}
                        {selectedConversation.total_messages} messages recorded
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-200/80 text-slate-700 text-[10.5px] font-bold shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#149f7e]" />
                    <span>Read-Only Transcript</span>
                  </span>
                </div>

                {/* Participant Chips */}
                <div className="flex flex-wrap gap-2">
                  {selectedConversation.participants.map((p) => (
                    <div
                      key={p.user_id}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#22372a] text-white text-[9.5px] font-bold flex items-center justify-center">
                        {getInitials(p.full_name)}
                      </span>
                      <span className="font-semibold text-slate-900">{p.full_name}</span>
                      <span className="text-slate-400">
                        ({formatRoleLabel(p.role_slug, p.role_name)})
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f7f9f8] max-h-[500px]">
                {hasMoreMessages && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlderTranscript()}
                      className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      {loadingOlder ? 'Loading earlier messages...' : 'Load earlier messages'}
                    </button>
                  </div>
                )}

                {transcriptError ? (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    {transcriptError}
                  </div>
                ) : loadingMessages ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    Loading transcript...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    No messages recorded in this thread yet.
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const prevMsg = idx > 0 ? messages[idx - 1] : null;
                    const showDate =
                      !prevMsg || prevMsg.created_at.slice(0, 10) !== msg.created_at.slice(0, 10);
                    return (
                      <React.Fragment key={msg.id}>
                        {showDate && (
                          <div className="flex justify-center py-1">
                            <span className="px-2.5 py-0.5 rounded-md bg-slate-200/80 text-[10px] font-semibold text-slate-600">
                              {formatChatDateSeparator(msg.created_at)}
                            </span>
                          </div>
                        )}

                        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Users className="w-3.5 h-3.5 text-[#18b892]" />
                              <span className="text-xs font-bold text-slate-900">
                                {msg.sender_name}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatChatTime(msg.created_at)}
                            </span>
                          </div>

                          <p className="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                            {msg.message_text}
                          </p>

                          {msg.receipts && msg.receipts.length > 0 && (
                            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-[10.5px] text-slate-500">
                              {msg.receipts.map((r) => (
                                <span
                                  key={r.user_id}
                                  className="inline-flex items-center gap-1 tabular-nums"
                                >
                                  {r.read_at ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : r.delivered_at ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
                                  ) : (
                                    <Clock className="w-3 h-3 text-slate-300" />
                                  )}
                                  <span>
                                    {r.recipient_name}:{' '}
                                    {r.read_at
                                      ? `Read ${formatChatTime(r.read_at)}`
                                      : r.delivered_at
                                      ? `Delivered ${formatChatTime(r.delivered_at)}`
                                      : 'Pending'}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
              </div>

              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between">
                <span>Read-only audit archive. Message editing and deletion are disabled.</span>
                <span className="font-mono text-[10px]">ID: {selectedConversation.id.slice(0, 8)}</span>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
