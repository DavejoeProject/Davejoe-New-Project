import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  FolderKanban,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useChat } from '../../context/ChatContext';
import {
  ChatClientProjectContact,
  ChatConversation,
  ChatMessage,
  ChatRoleOption,
  ChatSearchMessageMatch,
  ChatService,
  ChatStaffDirectoryEntry,
  computeMessageDeliveryStatus,
  formatChatDateSeparator,
  formatChatTime,
  formatRoleLabel,
  getConversationCounterpart,
  getInitials,
  isSeniorManagementRole,
  normalizeCompanyLabel,
} from '../../services/chatService';
import { EmojiPickerPopover } from './EmojiPickerPopover';

type WidgetViewMode = 'conversations' | 'new_staff_role' | 'new_staff_users' | 'new_client_team' | 'thread';

function groupMessagesWithSeparators(
  messages: ChatMessage[],
  unreadMarkerMessageId: string | null | undefined
) {
  const items: Array<
    | { kind: 'date'; key: string; label: string }
    | { kind: 'unread'; key: string }
    | { kind: 'message'; key: string; message: ChatMessage }
  > = [];

  let lastDayKey = '';
  let insertedUnread = false;

  for (const msg of messages) {
    const dayKey = msg.created_at ? msg.created_at.slice(0, 10) : '';
    if (dayKey && dayKey !== lastDayKey) {
      lastDayKey = dayKey;
      items.push({
        kind: 'date',
        key: `date-${dayKey}`,
        label: formatChatDateSeparator(msg.created_at),
      });
    }

    if (!insertedUnread && unreadMarkerMessageId && msg.id === unreadMarkerMessageId) {
      insertedUnread = true;
      items.push({ kind: 'unread', key: `unread-${msg.id}` });
    }

    items.push({
      kind: 'message',
      key: msg.client_temp_id || msg.id,
      message: msg,
    });
  }

  return items;
}

export const FloatingChatWidget: React.FC = () => {
  const { user, currentRoleKey } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    canUseChat,
    isOpen,
    isExpanded,
    activeConversationId,
    conversations,
    totalUnreadCount,
    loadingConversations,
    migrationPending,
    connectionStatus,
    onlineUserIds,
    messagesByConversation,
    hasMoreByConversation,
    loadingMessagesFor,
    loadingOlderFor,
    unreadMarkerMessageIdByConv,
    incomingToast,
    staffRoles,
    staffDirectory,
    loadingDirectory,
    clientProjectContacts,
    loadingClientContacts,
    directoryError,
    openWidget,
    closeWidget,
    toggleWidget,
    toggleExpanded,
    dismissToast,
    selectConversation,
    refreshConversations,
    loadOlderMessages,
    loadStaffDirectory,
    loadClientProjectContacts,
    openDirectChat,
    openProjectChat,
    sendMessage,
    retryFailedMessage,
    discardFailedMessage,
  } = useChat();

  const [viewMode, setViewMode] = useState<WidgetViewMode>('conversations');
  const [searchQuery, setSearchQuery] = useState('');
  const [messageMatches, setMessageMatches] = useState<ChatSearchMessageMatch[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);

  // Two-step staff new-chat state
  const [roleSearch, setRoleSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<ChatRoleOption | null>(null);
  const [staffSearch, setStaffSearch] = useState('');

  // Client project team new-chat state
  const [selectedClientProjectId, setSelectedClientProjectId] = useState<string>('all');
  const [clientContactSearch, setClientContactSearch] = useState('');

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [startingChatForUserId, setStartingChatForUserId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const emojiWrapperRef = useRef<HTMLDivElement | null>(null);

  const isClientPartner = currentRoleKey === 'client_partner';
  const isSeniorMgmt = isSeniorManagementRole(currentRoleKey);

  // Position launcher safely above Machine Operator mobile bottom navigation bar
  const isOperatorRoute = location.pathname.startsWith('/rehab/operator');
  const isAuthScreen =
    location.pathname === '/login' ||
    location.pathname === '/access-denied' ||
    location.pathname.startsWith('/client/invite');

  useEffect(() => {
    if (activeConversationId && isOpen) {
      setViewMode('thread');
    }
  }, [activeConversationId, isOpen]);

  // Open chat directly when deep-linked with ?chatConversationId=...
  useEffect(() => {
    const deepLinkConvId = searchParams.get('chatConversationId');
    if (!canUseChat || !deepLinkConvId) return;
    openWidget(deepLinkConvId);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('chatConversationId');
    const nextSearch = nextParams.toString();
    navigate(
      `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`,
      { replace: true }
    );
  }, [canUseChat, location.pathname, navigate, openWidget, searchParams]);

  // Preload authorized staff directory when searching by name in inbox
  useEffect(() => {
    if (!canUseChat || isClientPartner || !isOpen) return;
    if (searchQuery.trim().length >= 2) {
      void loadStaffDirectory(false);
    }
  }, [canUseChat, isClientPartner, isOpen, loadStaffDirectory, searchQuery]);

  // Outside click closes emoji picker
  useEffect(() => {
    if (!showEmojiPicker) return;
    const onMouseDown = (e: MouseEvent) => {
      if (emojiWrapperRef.current && !emojiWrapperRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [showEmojiPicker]);

  // Search backend message text with debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!canUseChat || q.length < 2) {
      setMessageMatches([]);
      setSearchingMessages(false);
      return;
    }

    let cancelled = false;
    setSearchingMessages(true);
    const timer = window.setTimeout(async () => {
      const matches = await ChatService.searchMyMessages(q, 25);
      if (!cancelled) {
        setMessageMatches(matches);
        setSearchingMessages(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canUseChat, searchQuery]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draftText]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [activeConversationId, conversations]
  );

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConversation[activeConversationId] || [] : []),
    [activeConversationId, messagesByConversation]
  );

  // Scroll to bottom when active conversation or new bottom message arrives
  useEffect(() => {
    if (isOpen && viewMode === 'thread') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeConversationId, activeMessages.length, isOpen, viewMode]);

  const matchedConvIdsFromMessages = useMemo(() => {
    const map = new Map<string, ChatSearchMessageMatch>();
    for (const m of messageMatches) {
      if (!map.has(m.conversation_id)) map.set(m.conversation_id, m);
    }
    return map;
  }, [messageMatches]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((conv) => {
      if (conv.project_name?.toLowerCase().includes(q)) return true;
      if (conv.project_code?.toLowerCase().includes(q)) return true;
      if (conv.last_message_preview?.toLowerCase().includes(q)) return true;
      if (matchedConvIdsFromMessages.has(conv.id)) return true;
      return conv.participants.some(
        (p) =>
          p.full_name?.toLowerCase().includes(q) ||
          p.role_name?.toLowerCase().includes(q) ||
          p.role_slug?.toLowerCase().includes(q)
      );
    });
  }, [conversations, matchedConvIdsFromMessages, searchQuery]);

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return staffRoles;
    return staffRoles.filter(
      (r) => r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)
    );
  }, [roleSearch, staffRoles]);

  const directStaffMatches = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return [];
    return staffDirectory.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        (s.job_title || '').toLowerCase().includes(q) ||
        s.role_name.toLowerCase().includes(q) ||
        s.role_slug.toLowerCase().includes(q) ||
        s.primary_company.toLowerCase().includes(q)
    );
  }, [roleSearch, staffDirectory]);

  const inboxStaffMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (isClientPartner || q.length < 2) return [];
    const existingDirectUserIds = new Set<string>();
    for (const conv of filteredConversations) {
      if (conv.conversation_type === 'direct' && user?.id) {
        const cp = getConversationCounterpart(conv, user.id);
        if (cp?.user_id) existingDirectUserIds.add(cp.user_id);
      }
    }
    return staffDirectory.filter((s) => {
      if (existingDirectUserIds.has(s.user_id)) return false;
      return (
        s.full_name.toLowerCase().includes(q) ||
        (s.job_title || '').toLowerCase().includes(q) ||
        s.role_name.toLowerCase().includes(q) ||
        s.primary_company.toLowerCase().includes(q)
      );
    });
  }, [filteredConversations, isClientPartner, searchQuery, staffDirectory, user?.id]);

  const staffForSelectedRole = useMemo(() => {
    if (!selectedRole) return [];
    const q = staffSearch.trim().toLowerCase();
    return staffDirectory.filter((s) => {
      if (s.role_slug !== selectedRole.slug) return false;
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        (s.job_title || '').toLowerCase().includes(q) ||
        s.primary_company.toLowerCase().includes(q)
      );
    });
  }, [selectedRole, staffDirectory, staffSearch]);

  const clientProjects = useMemo(() => {
    const map = new Map<string, { id: string; name: string; code: string | null }>();
    for (const c of clientProjectContacts) {
      if (!map.has(c.project_id)) {
        map.set(c.project_id, {
          id: c.project_id,
          name: c.project_name,
          code: c.project_code,
        });
      }
    }
    return Array.from(map.values());
  }, [clientProjectContacts]);

  useEffect(() => {
    if (isClientPartner && clientProjects.length === 1) {
      setSelectedClientProjectId(clientProjects[0].id);
    } else if (
      isClientPartner &&
      selectedClientProjectId === 'all' &&
      clientProjects.length > 0
    ) {
      setSelectedClientProjectId(clientProjects[0].id);
    }
  }, [clientProjects, isClientPartner, selectedClientProjectId]);

  const filteredClientContacts = useMemo(() => {
    const q = clientContactSearch.trim().toLowerCase();
    return clientProjectContacts.filter((c) => {
      if (selectedClientProjectId !== 'all' && c.project_id !== selectedClientProjectId) {
        return false;
      }
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) ||
        c.role_name.toLowerCase().includes(q) ||
        c.project_role.toLowerCase().includes(q) ||
        c.project_name.toLowerCase().includes(q)
      );
    });
  }, [clientContactSearch, clientProjectContacts, selectedClientProjectId]);

  if (!canUseChat || !user?.id || isAuthScreen) {
    return null;
  }

  const handleOpenNewChat = () => {
    setComposerError(null);
    if (isClientPartner) {
      setClientContactSearch('');
      setViewMode('new_client_team');
      void loadClientProjectContacts(null);
    } else {
      setRoleSearch('');
      setStaffSearch('');
      setSelectedRole(null);
      setViewMode('new_staff_role');
      void loadStaffDirectory(false);
    }
  };

  const handleSelectRoleStep = (role: ChatRoleOption) => {
    setSelectedRole(role);
    setStaffSearch('');
    setViewMode('new_staff_users');
  };

  const handlePickStaffMember = async (member: ChatStaffDirectoryEntry) => {
    setStartingChatForUserId(member.user_id);
    setComposerError(null);
    const res = await openDirectChat(member.user_id);
    setStartingChatForUserId(null);
    if (res.error) {
      setComposerError(res.error);
      return;
    }
    setViewMode('thread');
  };

  const handlePickClientContact = async (contact: ChatClientProjectContact) => {
    setStartingChatForUserId(contact.user_id);
    setComposerError(null);
    const res = await openProjectChat(contact.project_id, contact.user_id);
    setStartingChatForUserId(null);
    if (res.error) {
      setComposerError(res.error);
      return;
    }
    setViewMode('thread');
  };

  const handleSend = async () => {
    if (!activeConversationId) return;
    const text = draftText;
    if (!text.trim()) return;
    setComposerError(null);
    setDraftText('');
    setShowEmojiPicker(false);
    const res = await sendMessage(activeConversationId, text);
    if (!res.ok && res.error) {
      setComposerError(res.error);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraftText((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? draftText.length;
    const end = el.selectionEnd ?? draftText.length;
    const next = draftText.slice(0, start) + emoji + draftText.slice(end);
    setDraftText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + emoji.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const renderConversationRow = (conv: ChatConversation) => {
    const counterpart = getConversationCounterpart(conv, user.id);
    const isOnline = counterpart ? onlineUserIds.has(counterpart.user_id) : false;
    const isSelected = conv.id === activeConversationId && viewMode === 'thread';
    const searchSnippet = matchedConvIdsFromMessages.get(conv.id)?.message_text;

    return (
      <button
        key={conv.id}
        type="button"
        onClick={() => {
          setViewMode('thread');
          void selectConversation(conv.id);
        }}
        className={`w-full px-3.5 py-3 flex items-start gap-3 text-left border-b border-slate-100 transition-colors cursor-pointer ${
          isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50/90 bg-white'
        }`}
      >
        <div className="relative shrink-0">
          {counterpart?.avatar_url ? (
            <img
              src={counterpart.avatar_url}
              alt={counterpart.full_name}
              className="w-10 h-10 rounded-full object-cover border border-slate-200"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#22372a] text-white text-xs font-bold flex items-center justify-center">
              {getInitials(counterpart?.full_name)}
            </div>
          )}
          <span
            title={isOnline ? 'Online' : 'Offline'}
            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
              isOnline ? 'bg-emerald-500' : 'bg-slate-300'
            }`}
          />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-900 truncate">
              {counterpart?.full_name || 'Conversation'}
            </p>
            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
              {formatChatTime(conv.last_message_at || conv.created_at)}
            </span>
          </div>

          <p className="text-[11px] font-medium text-[#149f7e] truncate mt-0.5">
            {conv.conversation_type === 'project' && conv.project_name
              ? `${conv.project_name} · ${formatRoleLabel(counterpart?.role_slug, counterpart?.role_name)}`
              : formatRoleLabel(counterpart?.role_slug, counterpart?.role_name)}
          </p>

          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-[11px] text-slate-500 truncate">
              {searchSnippet
                ? `Match: "${searchSnippet}"`
                : conv.last_message_preview || 'No messages yet'}
            </p>
            {conv.unread_count > 0 && (
              <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#18b892] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                {conv.unread_count > 99 ? '99+' : conv.unread_count}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  const renderLeftPaneContent = () => {
    if (viewMode === 'new_staff_role') {
      const hasNameQuery = roleSearch.trim().length > 0;
      return (
        <div className="flex flex-col h-full bg-white">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('conversations')}
                aria-label="Back to conversations"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Step 1: Select Staff Role</p>
                <p className="text-[10.5px] text-slate-500 truncate">
                  {isSeniorMgmt
                    ? 'Search any staff member by name or choose role'
                    : 'Search project colleagues by name or choose role'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadStaffDirectory(true)}
              disabled={loadingDirectory}
              aria-label="Reload staff roles and directory"
              title="Reload roles and colleagues"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDirectory ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="p-3 border-b border-slate-100 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Search staff by name or select role..."
                aria-label="Search staff by name or role"
                className="w-full h-9 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
              />
              {roleSearch && (
                <button
                  type="button"
                  onClick={() => setRoleSearch('')}
                  aria-label="Clear staff search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-500">
              {isSeniorMgmt
                ? 'Organization-wide directory — all active Davejoe & Rehab staff'
                : 'Project-scoped directory — colleagues sharing your active projects'}
            </p>
          </div>

          {composerError && (
            <div className="mx-3 mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
              {composerError}
            </div>
          )}

          {directoryError && (
            <div className="mx-3 mt-2.5 p-2.5 text-[11px] text-amber-900 bg-amber-50 rounded-xl border border-amber-200 flex items-start justify-between gap-2">
              <span className="leading-relaxed">{directoryError}</span>
              <button
                type="button"
                onClick={() => void loadStaffDirectory(true)}
                className="px-2 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {hasNameQuery && directStaffMatches.length > 0 && (
              <div className="border-b border-slate-200">
                <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100">
                  Matching Staff ({directStaffMatches.length})
                </p>
                <div className="divide-y divide-slate-100">
                  {directStaffMatches.map((member) => {
                    const isOnline = onlineUserIds.has(member.user_id);
                    const busy = startingChatForUserId === member.user_id;
                    return (
                      <button
                        key={member.user_id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePickStaffMember(member)}
                        className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-emerald-50/50 cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <div className="relative shrink-0">
                          {member.avatar_url ? (
                            <img
                              src={member.avatar_url}
                              alt={member.full_name}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[#22372a] text-white text-[11px] font-bold flex items-center justify-center">
                              {getInitials(member.full_name)}
                            </div>
                          )}
                          <span
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                              isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                            }`}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {member.full_name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {member.role_name} · {member.primary_company}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold shrink-0 ${
                            isOnline ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                        >
                          {busy ? 'Opening...' : isOnline ? 'Online' : 'Message'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {hasNameQuery && filteredRoles.length > 0 && (
              <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100">
                Roles &amp; Departments
              </p>
            )}

            <div className="divide-y divide-slate-100">
              {loadingDirectory && filteredRoles.length === 0 && directStaffMatches.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">Loading authorized roles...</div>
              ) : filteredRoles.length === 0 && directStaffMatches.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-400">
                  No staff members or roles match &ldquo;{roleSearch.trim()}&rdquo;.
                </div>
              ) : (
                filteredRoles.map((role) => (
                  <button
                    key={role.slug}
                    type="button"
                    onClick={() => handleSelectRoleStep(role)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{role.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {directoryError
                          ? 'Department available · directory sync pending'
                          : role.staffCount === 1
                          ? '1 active colleague'
                          : `${role.staffCount} active colleagues`}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      );
    }

    if (viewMode === 'new_staff_users' && selectedRole) {
      return (
        <div className="flex flex-col h-full bg-white">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('new_staff_role')}
                aria-label="Back to roles"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">
                  Step 2: {selectedRole.name}
                </p>
                <p className="text-[10.5px] text-slate-500">Select an active colleague to message</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadStaffDirectory(true)}
              disabled={loadingDirectory}
              aria-label="Reload colleagues"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDirectory ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="p-3 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Search colleague by name..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
              />
            </div>
          </div>

          {composerError && (
            <div className="mx-3 mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
              {composerError}
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {directoryError ? (
              <div className="p-4 text-xs text-amber-900 bg-amber-50 m-3 rounded-xl border border-amber-200 space-y-2">
                <p className="leading-relaxed">{directoryError}</p>
                <button
                  type="button"
                  onClick={() => void loadStaffDirectory(true)}
                  className="px-2.5 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold cursor-pointer"
                >
                  Retry Loading Colleagues
                </button>
              </div>
            ) : staffForSelectedRole.length === 0 ? (
              <div className="py-10 px-5 text-center text-xs text-slate-500 space-y-2">
                <Users className="w-6 h-6 text-slate-300 mx-auto" />
                <p>No active colleagues available under {selectedRole.name}.</p>
              </div>
            ) : (
              staffForSelectedRole.map((member) => {
                const isOnline = onlineUserIds.has(member.user_id);
                const busy = startingChatForUserId === member.user_id;
                return (
                  <button
                    key={member.user_id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePickStaffMember(member)}
                    className="w-full px-3.5 py-3 flex items-center gap-3 text-left hover:bg-slate-50 cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    <div className="relative shrink-0">
                      {member.avatar_url ? (
                        <img
                          src={member.avatar_url}
                          alt={member.full_name}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#22372a] text-white text-xs font-bold flex items-center justify-center">
                          {getInitials(member.full_name)}
                        </div>
                      )}
                      <span
                        className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{member.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {member.job_title || member.role_name} · {member.primary_company}
                      </p>
                    </div>

                    <span
                      className={`text-[10px] font-semibold shrink-0 ${
                        isOnline ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    >
                      {busy ? 'Opening...' : isOnline ? 'Online' : 'Offline'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      );
    }

    if (viewMode === 'new_client_team') {
      const leadershipContacts = filteredClientContacts.filter((c) => c.is_compulsory_leadership);
      const assignedContacts = filteredClientContacts.filter((c) => !c.is_compulsory_leadership);

      return (
        <div className="flex flex-col h-full bg-white">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center gap-2 bg-slate-50/70">
            <button
              type="button"
              onClick={() => setViewMode('conversations')}
              aria-label="Back to conversations"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">Message Project Team</p>
              <p className="text-[10.5px] text-slate-500">
                Assigned project personnel &amp; executive contacts
              </p>
            </div>
          </div>

          <div className="p-3 border-b border-slate-100 space-y-2">
            {clientProjects.length > 1 && (
              <select
                value={selectedClientProjectId}
                onChange={(e) => setSelectedClientProjectId(e.target.value)}
                aria-label="Select project"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
              >
                {clientProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code ? `${p.code} — ${p.name}` : p.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={clientContactSearch}
                onChange={(e) => setClientContactSearch(e.target.value)}
                placeholder="Search project contact..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
              />
            </div>
          </div>

          {composerError && (
            <div className="mx-3 mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
              {composerError}
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {loadingClientContacts ? (
              <div className="py-10 text-center text-xs text-slate-400">Loading project contacts...</div>
            ) : directoryError ? (
              <div className="p-4 text-xs text-amber-800 bg-amber-50 m-3 rounded-xl border border-amber-200">
                {directoryError}
              </div>
            ) : filteredClientContacts.length === 0 ? (
              <div className="py-10 px-5 text-center text-xs text-slate-500">
                No project contacts available for this project yet.
              </div>
            ) : (
              <div>
                {leadershipContacts.length > 0 && (
                  <div>
                    <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>Company Leadership &amp; Admin Contacts</span>
                    </p>
                    {leadershipContacts.map((contact) => {
                      const isOnline = onlineUserIds.has(contact.user_id);
                      const busy = startingChatForUserId === contact.user_id;
                      return (
                        <button
                          key={`${contact.project_id}-${contact.user_id}`}
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePickClientContact(contact)}
                          className="w-full px-3.5 py-3 flex items-center gap-3 text-left border-b border-slate-100 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                        >
                          <div className="relative shrink-0">
                            <div className="w-9 h-9 rounded-full bg-[#22372a] text-white text-xs font-bold flex items-center justify-center">
                              {getInitials(contact.full_name)}
                            </div>
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {contact.full_name}
                            </p>
                            <p className="text-[11px] text-[#149f7e] font-medium truncate">
                              {contact.role_name}
                            </p>
                            <p className="text-[10.5px] text-slate-400 truncate">
                              {contact.project_name}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {assignedContacts.length > 0 && (
                  <div>
                    <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5">
                      <FolderKanban className="w-3.5 h-3.5 text-[#18b892]" />
                      <span>Assigned Project Team</span>
                    </p>
                    {assignedContacts.map((contact) => {
                      const isOnline = onlineUserIds.has(contact.user_id);
                      const busy = startingChatForUserId === contact.user_id;
                      return (
                        <button
                          key={`${contact.project_id}-${contact.user_id}`}
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePickClientContact(contact)}
                          className="w-full px-3.5 py-3 flex items-center gap-3 text-left border-b border-slate-100 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                        >
                          <div className="relative shrink-0">
                            <div className="w-9 h-9 rounded-full bg-slate-700 text-white text-xs font-bold flex items-center justify-center">
                              {getInitials(contact.full_name)}
                            </div>
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {contact.full_name}
                            </p>
                            <p className="text-[11px] text-slate-600 truncate">
                              {contact.project_role || contact.role_name}
                            </p>
                            <p className="text-[10.5px] text-slate-400 truncate">
                              {contact.project_name}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    // Default: Conversations Inbox
    return (
      <div className="flex flex-col h-full bg-white">
        <div className="p-3 border-b border-slate-100 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, projects, messages..."
              aria-label="Search conversations and messages"
              className="w-full h-9 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:border-[#18b892]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleOpenNewChat}
            className="h-9 px-3 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            title={isClientPartner ? 'Message Project Team' : 'Start New Chat'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        {migrationPending && (
          <div className="m-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-2">
            <div>
              <p className="font-bold">Live Chat schema pending deployment</p>
              <p className="mt-0.5 leading-relaxed">
                Run migration{' '}
                <span className="font-mono">
                  20261210000004_global_live_chat_and_communication_centre.sql
                </span>{' '}
                in Supabase SQL Editor, then click Retry Sync.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshConversations();
                if (isClientPartner) {
                  void loadClientProjectContacts(null);
                } else {
                  void loadStaffDirectory(true);
                }
              }}
              className="px-2.5 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold cursor-pointer"
            >
              Retry Sync
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {loadingConversations && conversations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading conversations...</div>
          ) : filteredConversations.length === 0 && inboxStaffMatches.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-800">
                  {searchQuery ? 'No matching chats found' : 'No active conversations yet'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {isClientPartner
                    ? 'Start a project conversation with your assigned team or leadership.'
                    : isSeniorMgmt
                    ? 'Search any colleague by name or click New to start a direct conversation.'
                    : 'Select a colleague role to start a direct operational conversation.'}
                </p>
              </div>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={handleOpenNewChat}
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-[#22372a] hover:bg-[#192a20] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isClientPartner ? 'Contact Project Team' : 'Start New Chat'}</span>
                </button>
              )}
            </div>
          ) : (
            <div>
              {searchingMessages && searchQuery.trim().length >= 2 && (
                <p className="px-3.5 py-1.5 text-[10.5px] text-slate-400 bg-slate-50 border-b border-slate-100">
                  Searching message archive...
                </p>
              )}
              {filteredConversations.map(renderConversationRow)}

              {inboxStaffMatches.length > 0 && (
                <div className="border-t border-slate-200">
                  <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100">
                    Start Conversation with Staff
                  </p>
                  <div className="divide-y divide-slate-100">
                    {inboxStaffMatches.map((member) => {
                      const isOnline = onlineUserIds.has(member.user_id);
                      const busy = startingChatForUserId === member.user_id;
                      return (
                        <button
                          key={member.user_id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePickStaffMember(member)}
                          className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-emerald-50/50 cursor-pointer disabled:opacity-60 transition-colors"
                        >
                          <div className="relative shrink-0">
                            <div className="w-8 h-8 rounded-full bg-[#22372a] text-white text-[11px] font-bold flex items-center justify-center">
                              {getInitials(member.full_name)}
                            </div>
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {member.full_name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {member.role_name} · {member.primary_company}
                            </p>
                          </div>
                          <span className="text-[10px] font-semibold text-[#149f7e] shrink-0">
                            {busy ? 'Opening...' : 'Chat'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderThreadPane = () => {
    if (!activeConversationId) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center bg-slate-50/70 p-6 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-[#18b892]">
            <MessageSquare className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-slate-900">Select a conversation</p>
          <p className="text-xs text-slate-500 max-w-[240px]">
            Choose a thread on the left or click New to message an authorized colleague or project contact.
          </p>
        </div>
      );
    }

    const isSyncingMetadata =
      !activeConversation &&
      (loadingConversations || loadingMessagesFor === activeConversationId);

    if (!activeConversation && isSyncingMetadata && activeMessages.length === 0) {
      return (
        <div className="flex-1 flex flex-col h-full bg-[#f6f8f7]">
          <div className="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex items-center gap-2.5">
            {!isExpanded && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('conversations');
                  void selectConversation(null);
                }}
                aria-label="Back to conversations"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <p className="text-xs font-bold text-slate-900">Opening conversation...</p>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
            <div className="w-8 h-8 border-2 border-[#18b892]/20 border-t-[#18b892] rounded-full animate-spin" />
            <p className="text-xs text-slate-500">Loading messages and thread details...</p>
          </div>
        </div>
      );
    }

    if (!activeConversation && activeMessages.length === 0) {
      return (
        <div className="flex-1 flex flex-col h-full bg-slate-50/70">
          <div className="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex items-center gap-2.5">
            {!isExpanded && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('conversations');
                  void selectConversation(null);
                }}
                aria-label="Back to conversations"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <p className="text-xs font-bold text-slate-900">Conversation</p>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <p className="text-xs font-bold text-slate-800">
              Conversation unavailable or still syncing
            </p>
            <button
              type="button"
              onClick={() => void selectConversation(activeConversationId)}
              className="px-3 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
            >
              Retry Opening Thread
            </button>
          </div>
        </div>
      );
    }

    const counterpart = activeConversation
      ? getConversationCounterpart(activeConversation, user.id)
      : null;
    const fallbackSenderMsg = !counterpart
      ? activeMessages.find((m) => m.sender_id !== user.id)
      : undefined;
    const headerName =
      counterpart?.full_name ||
      (typeof fallbackSenderMsg?.metadata?.sender_name === 'string' &&
      fallbackSenderMsg.metadata.sender_name.trim()
        ? fallbackSenderMsg.metadata.sender_name.trim()
        : 'Live Conversation');
    const headerRoleLabel = counterpart
      ? formatRoleLabel(counterpart.role_slug, counterpart.role_name)
      : typeof fallbackSenderMsg?.metadata?.sender_role === 'string'
      ? formatRoleLabel(fallbackSenderMsg.metadata.sender_role, null)
      : 'Team Member';
    const isOnline = counterpart ? onlineUserIds.has(counterpart.user_id) : false;
    const isLoadingThread = loadingMessagesFor === activeConversationId && activeMessages.length === 0;
    const hasMore = Boolean(hasMoreByConversation[activeConversationId]);
    const isLoadingOlder = loadingOlderFor === activeConversationId;
    const unreadMarkerId = unreadMarkerMessageIdByConv[activeConversationId];
    const items = groupMessagesWithSeparators(activeMessages, unreadMarkerId);

    return (
      <div className="flex-1 flex flex-col h-full min-h-0 bg-[#f6f8f7]">
        {/* Thread Header */}
        <div className="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex items-center gap-2.5 shrink-0">
          {!isExpanded && (
            <button
              type="button"
              onClick={() => {
                setViewMode('conversations');
                void selectConversation(null);
              }}
              aria-label="Back to conversations"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          <div className="relative shrink-0">
            <div className="w-9 h-9 rounded-full bg-[#22372a] text-white text-xs font-bold flex items-center justify-center">
              {getInitials(headerName)}
            </div>
            <span
              className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                isOnline ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">
              {headerName}
            </p>
            <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 truncate">
              <span className={isOnline ? 'text-emerald-600 font-semibold' : 'text-slate-400'}>
                {isOnline ? 'Online' : 'Offline'}
              </span>
              <span>·</span>
              <span className="truncate">
                {headerRoleLabel}
              </span>
            </div>
            {activeConversation?.conversation_type === 'project' && activeConversation.project_name && (
              <p className="text-[10px] font-semibold text-[#149f7e] truncate">
                Project: {activeConversation.project_name}
              </p>
            )}
          </div>

          {activeConversation && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0">
              <Building2 className="w-3 h-3" />
              <span>{normalizeCompanyLabel(activeConversation.company_slug)}</span>
            </span>
          )}
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
          {hasMore && (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                disabled={isLoadingOlder}
                onClick={() => void loadOlderMessages(activeConversationId)}
                className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                {isLoadingOlder ? 'Loading earlier messages...' : 'Load earlier messages'}
              </button>
            </div>
          )}

          {isLoadingThread ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading messages...</div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Send the first message to start this conversation.
            </div>
          ) : (
            items.map((entry) => {
              if (entry.kind === 'date') {
                return (
                  <div key={entry.key} className="flex items-center justify-center py-1">
                    <span className="px-2.5 py-0.5 rounded-md bg-slate-200/70 text-[10px] font-semibold text-slate-600">
                      {entry.label}
                    </span>
                  </div>
                );
              }

              if (entry.kind === 'unread') {
                return (
                  <div key={entry.key} className="flex items-center gap-2 py-1">
                    <div className="flex-1 h-px bg-emerald-300" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Unread messages
                    </span>
                    <div className="flex-1 h-px bg-emerald-300" />
                  </div>
                );
              }

              const msg = entry.message;
              const isMine = msg.sender_id === user.id;
              const deliveryStatus = computeMessageDeliveryStatus(
                msg,
                activeConversation || undefined,
                user.id
              );

              return (
                <div
                  key={entry.key}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 shadow-2xs ${
                      isMine
                        ? deliveryStatus === 'failed'
                          ? 'bg-rose-950 text-white rounded-br-sm'
                          : 'bg-[#22372a] text-white rounded-br-sm'
                        : 'bg-white text-slate-900 border border-slate-200/80 rounded-bl-sm'
                    }`}
                  >
                    <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                      {msg.message_text}
                    </p>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                        isMine ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      <span>{formatChatTime(msg.created_at)}</span>
                      {isMine && (
                        <span className="inline-flex items-center" title={deliveryStatus}>
                          {deliveryStatus === 'sending' && <Clock className="w-3 h-3 text-slate-300" />}
                          {deliveryStatus === 'sent' && <Check className="w-3 h-3 text-slate-300" />}
                          {deliveryStatus === 'delivered' && (
                            <CheckCheck className="w-3.5 h-3.5 text-slate-300" />
                          )}
                          {deliveryStatus === 'read' && (
                            <CheckCheck className="w-3.5 h-3.5 text-[#34d399]" />
                          )}
                          {deliveryStatus === 'failed' && (
                            <AlertCircle className="w-3.5 h-3.5 text-rose-300" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {deliveryStatus === 'failed' && msg.client_temp_id && (
                    <div className="mt-1 flex items-center gap-2 text-[10.5px] text-rose-700">
                      <span>{msg.local_error || 'Failed to send'}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void retryFailedMessage(activeConversationId, msg.client_temp_id!)
                        }
                        className="inline-flex items-center gap-1 font-bold hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          discardFailedMessage(activeConversationId, msg.client_temp_id!)
                        }
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title="Discard failed message"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Composer */}
        <div className="p-2.5 bg-white border-t border-slate-200/80 shrink-0">
          {composerError && (
            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-center justify-between gap-2">
              <span>{composerError}</span>
              <button
                type="button"
                onClick={() => setComposerError(null)}
                className="text-rose-500 hover:text-rose-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="relative flex items-end gap-1.5" ref={emojiWrapperRef}>
            {showEmojiPicker && (
              <div className="absolute bottom-12 left-0 z-50">
                <EmojiPickerPopover
                  onSelect={handleInsertEmoji}
                  onClose={() => setShowEmojiPicker(false)}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowEmojiPicker((v) => !v)}
              aria-label="Insert emoji"
              className="h-9 w-9 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
              title="Emoji"
            >
              <Smile className="w-4 h-4" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Write a message... (Enter to send, Shift+Enter for newline)"
              aria-label="Message text"
              className="flex-1 min-h-[38px] max-h-[120px] py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 resize-none focus:outline-none focus:border-[#18b892] focus:bg-white"
            />

            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!draftText.trim()}
              aria-label="Send message"
              className="h-9 w-9 rounded-xl bg-[#18b892] hover:bg-[#149f7e] disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Subtle Non-Intrusive Incoming Message Toast */}
      {incomingToast && !isOpen && (
        <div
          className={`fixed right-4 sm:right-6 z-40 max-w-[320px] w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white shadow-xl p-3 flex items-start gap-2.5 ${
            isOperatorRoute ? 'bottom-36 lg:bottom-24' : 'bottom-20 sm:bottom-24'
          }`}
        >
          <div className="w-8 h-8 rounded-full bg-[#22372a] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
            {getInitials(incomingToast.senderName)}
          </div>
          <button
            type="button"
            onClick={() => openWidget(incomingToast.conversationId)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <p className="text-xs font-bold text-slate-900 truncate">
              {incomingToast.senderName}
            </p>
            <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
              {incomingToast.preview}
            </p>
          </button>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss chat notification"
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Bottom-Right Chat Launcher */}
      {!isOpen && (
        <button
          type="button"
          onClick={toggleWidget}
          aria-label={
            totalUnreadCount > 0
              ? `Open Live Chat (${totalUnreadCount} unread messages)`
              : 'Open Live Chat'
          }
          className={`fixed right-4 sm:right-6 z-40 h-13 px-4 sm:px-4 rounded-full bg-[#22372a] hover:bg-[#192a20] text-white shadow-lg border border-white/15 flex items-center gap-2.5 cursor-pointer transition-transform active:scale-95 ${
            isOperatorRoute ? 'bottom-20 lg:bottom-6' : 'bottom-5 sm:bottom-6'
          }`}
        >
          <MessageSquare className="w-5 h-5 text-[#34d399]" />
          <span className="hidden sm:inline text-xs font-bold tracking-wide">Chat</span>
          {totalUnreadCount > 0 && (
            <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#18b892] text-white text-[10.5px] font-bold flex items-center justify-center tabular-nums">
              {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
            </span>
          )}
        </button>
      )}

      {/* Responsive Chat Panel (Desktop Compact/Expanded | Mobile Full Screen) */}
      {isOpen && (
        <section
          role="dialog"
          aria-label="Davejoe Live Chat"
          className={`fixed inset-0 sm:inset-auto sm:bottom-6 sm:right-6 z-50 bg-white sm:rounded-2xl border border-slate-200/90 shadow-2xl flex flex-col overflow-hidden ${
            isExpanded
              ? 'sm:w-[760px] sm:max-w-[calc(100vw-3rem)] sm:h-[min(640px,calc(100vh-3rem))]'
              : 'sm:w-[410px] sm:max-w-[calc(100vw-3rem)] sm:h-[min(600px,calc(100vh-3rem))]'
          }`}
        >
          {/* Widget Header */}
          <header className="px-4 py-3 bg-[#22372a] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-[#34d399]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs font-bold tracking-wide truncate">
                  {isClientPartner ? 'Project Communication Chat' : 'Internal & Project Live Chat'}
                </h2>
                <p className="text-[10.5px] text-slate-300 truncate">
                  {connectionStatus === 'offline' || connectionStatus === 'reconnecting' ? (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <WifiOff className="w-3 h-3" />
                      Reconnecting live sync...
                    </span>
                  ) : (
                    <span>
                      {onlineUserIds.size > 1
                        ? `${onlineUserIds.size} team members online`
                        : 'Live encrypted channel'}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void refreshConversations()}
                title="Refresh chats"
                aria-label="Refresh chats"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingConversations ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={toggleExpanded}
                title={isExpanded ? 'Compact view' : 'Expand dual pane'}
                aria-label={isExpanded ? 'Compact view' : 'Expand dual pane'}
                className="hidden sm:flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                {isExpanded ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={closeWidget}
                title="Close chat"
                aria-label="Close chat"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Body: Single-pane or Dual-pane (when expanded on desktop) */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {isExpanded ? (
              <>
                <div className="w-[300px] border-r border-slate-200 flex flex-col min-h-0 shrink-0">
                  {viewMode === 'thread' ? (
                    <div className="flex flex-col h-full bg-white">
                      <div className="p-3 border-b border-slate-100 flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search chats..."
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-[#18b892]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleOpenNewChat}
                          className="h-9 px-2.5 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New</span>
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto">
                        {filteredConversations.map(renderConversationRow)}
                        {inboxStaffMatches.length > 0 && (
                          <div className="border-t border-slate-200">
                            <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100">
                              Start Conversation with Staff
                            </p>
                            <div className="divide-y divide-slate-100">
                              {inboxStaffMatches.map((member) => {
                                const isOnline = onlineUserIds.has(member.user_id);
                                const busy = startingChatForUserId === member.user_id;
                                return (
                                  <button
                                    key={member.user_id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePickStaffMember(member)}
                                    className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-emerald-50/50 cursor-pointer disabled:opacity-60 transition-colors"
                                  >
                                    <div className="relative shrink-0">
                                      <div className="w-8 h-8 rounded-full bg-[#22372a] text-white text-[11px] font-bold flex items-center justify-center">
                                        {getInitials(member.full_name)}
                                      </div>
                                      <span
                                        className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                          isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                                        }`}
                                      />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-xs font-bold text-slate-900 truncate">
                                        {member.full_name}
                                      </p>
                                      <p className="text-[11px] text-slate-500 truncate">
                                        {member.role_name} · {member.primary_company}
                                      </p>
                                    </div>
                                    <span className="text-[10px] font-semibold text-[#149f7e] shrink-0">
                                      {busy ? 'Opening...' : 'Chat'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    renderLeftPaneContent()
                  )}
                </div>
                {renderThreadPane()}
              </>
            ) : viewMode === 'thread' && activeConversationId ? (
              renderThreadPane()
            ) : (
              <div className="flex-1 flex flex-col min-h-0">{renderLeftPaneContent()}</div>
            )}
          </div>
        </section>
      )}
    </>
  );
};
