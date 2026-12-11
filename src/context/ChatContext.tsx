import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import {
  ChatClientProjectContact,
  ChatConversation,
  ChatMessage,
  ChatMessageReceipt,
  ChatRoleOption,
  ChatService,
  ChatStaffDirectoryEntry,
  canUserAccessChatWidget,
  getConversationCounterpart,
  validateOutgoingMessage,
} from '../services/chatService';

export interface ChatIncomingToast {
  id: string;
  conversationId: string;
  senderName: string;
  senderRole?: string;
  preview: string;
  createdAt: string;
}

export interface ChatContextValue {
  canUseChat: boolean;
  isOpen: boolean;
  isExpanded: boolean;
  activeConversationId: string | null;
  conversations: ChatConversation[];
  totalUnreadCount: number;
  loadingConversations: boolean;
  migrationPending: boolean;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting' | 'offline';
  onlineUserIds: Set<string>;
  messagesByConversation: Record<string, ChatMessage[]>;
  hasMoreByConversation: Record<string, boolean>;
  loadingMessagesFor: string | null;
  loadingOlderFor: string | null;
  unreadMarkerMessageIdByConv: Record<string, string | null>;
  incomingToast: ChatIncomingToast | null;
  staffRoles: ChatRoleOption[];
  staffDirectory: ChatStaffDirectoryEntry[];
  loadingDirectory: boolean;
  clientProjectContacts: ChatClientProjectContact[];
  loadingClientContacts: boolean;
  directoryError: string | null;

  openWidget: (conversationId?: string | null) => void;
  closeWidget: () => void;
  toggleWidget: () => void;
  toggleExpanded: () => void;
  dismissToast: () => void;
  selectConversation: (conversationId: string | null) => Promise<void>;
  refreshConversations: () => Promise<void>;
  loadOlderMessages: (conversationId: string) => Promise<void>;
  loadStaffDirectory: (force?: boolean) => Promise<void>;
  loadClientProjectContacts: (projectId?: string | null, force?: boolean) => Promise<void>;
  openDirectChat: (recipientUserId: string) => Promise<{ conversationId: string | null; error: string | null }>;
  openProjectChat: (
    projectId: string,
    targetUserId: string
  ) => Promise<{ conversationId: string | null; error: string | null }>;
  sendMessage: (
    conversationId: string,
    text: string,
    replyToMessageId?: string | null
  ) => Promise<{ ok: boolean; error: string | null }>;
  retryFailedMessage: (conversationId: string, tempId: string) => Promise<void>;
  discardFailedMessage: (conversationId: string, tempId: string) => void;
}

const ChatContext = createContext<ChatContextValue | undefined>(undefined);

function sortConversationsByActivity(list: ChatConversation[]): ChatConversation[] {
  return [...list].sort((a, b) => {
    const tsA = new Date(a.last_message_at || a.created_at).getTime();
    const tsB = new Date(b.last_message_at || b.created_at).getTime();
    return tsB - tsA;
  });
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  const failedOrSending: ChatMessage[] = [];

  for (const msg of existing) {
    if (msg.local_state === 'failed' || msg.local_state === 'sending') {
      failedOrSending.push(msg);
    } else {
      byId.set(msg.id, msg);
    }
  }

  for (const msg of incoming) {
    const prev = byId.get(msg.id);
    if (prev) {
      byId.set(msg.id, {
        ...prev,
        ...msg,
        receipts:
          msg.receipts && msg.receipts.length > 0
            ? msg.receipts
            : prev.receipts || [],
      });
    } else {
      byId.set(msg.id, msg);
    }
  }

  const persisted = Array.from(byId.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  // Append active optimistic / failed items not yet replaced
  const persistedIds = new Set(persisted.map((m) => m.id));
  const pendingOnly = failedOrSending.filter((m) => !persistedIds.has(m.id));
  return [...persisted, ...pendingOnly];
}

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, currentRoleKey, companyAccess, isInitialized } = useAuth();

  const canUseChat = useMemo(
    () =>
      Boolean(
        isInitialized &&
          canUserAccessChatWidget({
            userId: user?.id,
            profileStatus: profile?.status,
            currentRoleKey,
          })
      ),
    [isInitialized, user?.id, profile?.status, currentRoleKey]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [migrationPending, setMigrationPending] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'offline'
  >('connecting');
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());

  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, ChatMessage[]>>({});
  const [hasMoreByConversation, setHasMoreByConversation] = useState<Record<string, boolean>>({});
  const [loadingMessagesFor, setLoadingMessagesFor] = useState<string | null>(null);
  const [loadingOlderFor, setLoadingOlderFor] = useState<string | null>(null);
  const [unreadMarkerMessageIdByConv, setUnreadMarkerMessageIdByConv] = useState<
    Record<string, string | null>
  >({});

  const [incomingToast, setIncomingToast] = useState<ChatIncomingToast | null>(null);

  const [staffRoles, setStaffRoles] = useState<ChatRoleOption[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<ChatStaffDirectoryEntry[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryLoaded, setDirectoryLoaded] = useState(false);
  const [clientProjectContacts, setClientProjectContacts] = useState<ChatClientProjectContact[]>([]);
  const [loadingClientContacts, setLoadingClientContacts] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);

  const isOpenRef = useRef(isOpen);
  const activeConvRef = useRef(activeConversationId);
  const conversationsRef = useRef(conversations);
  const toastTimerRef = useRef<number | null>(null);
  const hasSubscribedOnceRef = useRef(false);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const companyAccessKey = companyAccess.join(',');
  useEffect(() => {
    setDirectoryLoaded(false);
  }, [currentRoleKey, companyAccessKey]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setIncomingToast(null);
  }, []);

  const showToast = useCallback((toast: ChatIncomingToast) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setIncomingToast(toast);
    toastTimerRef.current = window.setTimeout(() => {
      setIncomingToast(null);
      toastTimerRef.current = null;
    }, 5200);
  }, []);

  const refreshConversations = useCallback(async () => {
    if (!canUseChat || !user?.id) return;
    setLoadingConversations(true);
    const res = await ChatService.getMyConversations();
    setMigrationPending(res.migrationPending);
    if (!res.error) {
      setConversations(sortConversationsByActivity(res.conversations));
    }
    setLoadingConversations(false);
  }, [canUseChat, user?.id]);

  const loadConversationMessages = useCallback(
    async (conversationId: string, markVisibleRead = false) => {
      if (!canUseChat || !user?.id) return;
      setLoadingMessagesFor(conversationId);

      const convSnapshot = conversationsRef.current.find((c) => c.id === conversationId);
      const lastReadIso = convSnapshot?.my_last_read_at || null;
      const lastReadMs = lastReadIso ? new Date(lastReadIso).getTime() : 0;

      const res = await ChatService.fetchMessages(conversationId, { limit: 45 });
      if (!res.error) {
        setMessagesByConversation((prev) => ({
          ...prev,
          [conversationId]: mergeMessages(prev[conversationId] || [], res.messages),
        }));
        setHasMoreByConversation((prev) => ({
          ...prev,
          [conversationId]: res.hasMore,
        }));

        // Determine first unread message from counterpart before marking read
        if (convSnapshot && convSnapshot.unread_count > 0) {
          const firstUnread = res.messages.find(
            (m) =>
              m.sender_id !== user.id &&
              (!lastReadMs || new Date(m.created_at).getTime() > lastReadMs)
          );
          if (firstUnread) {
            setUnreadMarkerMessageIdByConv((prev) => ({
              ...prev,
              [conversationId]: firstUnread.id,
            }));
          }
        }
      }

      if (
        markVisibleRead &&
        isOpenRef.current &&
        activeConvRef.current === conversationId &&
        document.visibilityState === 'visible'
      ) {
        await ChatService.markRead(conversationId);
        const nowIso = new Date().toISOString();
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? { ...c, unread_count: 0, my_last_read_at: nowIso }
              : c
          )
        );
      }

      setLoadingMessagesFor((curr) => (curr === conversationId ? null : curr));
    },
    [canUseChat, user?.id]
  );

  const loadOlderMessages = useCallback(
    async (conversationId: string) => {
      if (!canUseChat) return;
      const currentList = messagesByConversation[conversationId] || [];
      const oldestPersisted = currentList.find(
        (m) => m.local_state !== 'failed' && m.local_state !== 'sending'
      );
      if (!oldestPersisted) return;

      setLoadingOlderFor(conversationId);
      const res = await ChatService.fetchMessages(conversationId, {
        limit: 40,
        beforeCreatedAt: oldestPersisted.created_at,
      });

      if (!res.error) {
        setMessagesByConversation((prev) => ({
          ...prev,
          [conversationId]: mergeMessages(prev[conversationId] || [], res.messages),
        }));
        setHasMoreByConversation((prev) => ({
          ...prev,
          [conversationId]: res.hasMore,
        }));
      }
      setLoadingOlderFor(null);
    },
    [canUseChat, messagesByConversation]
  );

  const selectConversation = useCallback(
    async (conversationId: string | null) => {
      setActiveConversationId(conversationId);
      activeConvRef.current = conversationId;
      if (conversationId) {
        const convKnown = conversationsRef.current.some((c) => c.id === conversationId);
        if (!convKnown) {
          await Promise.all([
            refreshConversations(),
            loadConversationMessages(conversationId, true),
          ]);
        } else {
          await loadConversationMessages(conversationId, true);
        }
      }
    },
    [loadConversationMessages, refreshConversations]
  );

  const openWidget = useCallback(
    (conversationId?: string | null) => {
      if (!canUseChat) return;
      dismissToast();
      setIsOpen(true);
      isOpenRef.current = true;
      if (conversationId) {
        void selectConversation(conversationId);
      } else if (activeConvRef.current) {
        void loadConversationMessages(activeConvRef.current, true);
      }
    },
    [canUseChat, dismissToast, loadConversationMessages, selectConversation]
  );

  const closeWidget = useCallback(() => {
    setIsOpen(false);
    isOpenRef.current = false;
  }, []);

  const toggleWidget = useCallback(() => {
    if (isOpenRef.current) {
      closeWidget();
    } else {
      openWidget();
    }
  }, [closeWidget, openWidget]);

  const toggleExpanded = useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  const loadStaffDirectory = useCallback(
    async (force = false) => {
      if (!canUseChat || currentRoleKey === 'client_partner') return;
      if (directoryLoaded && !force) return;
      setLoadingDirectory(true);
      setDirectoryError(null);
      const res = await ChatService.getAuthorizedStaffDirectory({
        companyAccess,
        currentRoleKey,
      });
      setStaffRoles(res.roles);
      setStaffDirectory(res.staff);
      setMigrationPending(res.migrationPending);
      setDirectoryError(res.error);
      setDirectoryLoaded(!res.error);
      setLoadingDirectory(false);
    },
    [canUseChat, companyAccess, currentRoleKey, directoryLoaded]
  );

  const loadClientProjectContacts = useCallback(
    async (projectId?: string | null) => {
      if (!canUseChat || currentRoleKey !== 'client_partner') return;
      setLoadingClientContacts(true);
      setDirectoryError(null);
      const res = await ChatService.getClientProjectContacts(projectId || null);
      setClientProjectContacts(res.contacts);
      setMigrationPending(res.migrationPending);
      setDirectoryError(res.error);
      setLoadingClientContacts(false);
    },
    [canUseChat, currentRoleKey]
  );

  const openDirectChat = useCallback(
    async (recipientUserId: string) => {
      const res = await ChatService.startDirectConversation(recipientUserId);
      if (res.conversationId) {
        await refreshConversations();
        openWidget(res.conversationId);
      }
      return res;
    },
    [openWidget, refreshConversations]
  );

  const openProjectChat = useCallback(
    async (projectId: string, targetUserId: string) => {
      const res = await ChatService.startProjectConversation(projectId, targetUserId);
      if (res.conversationId) {
        await refreshConversations();
        openWidget(res.conversationId);
      }
      return res;
    },
    [openWidget, refreshConversations]
  );

  const sendMessage = useCallback(
    async (conversationId: string, text: string, replyToMessageId?: string | null) => {
      if (!canUseChat || !user?.id) {
        return { ok: false, error: 'You must be signed in with an active account to send messages.' };
      }

      const check = validateOutgoingMessage(text);
      if (!check.valid) {
        return { ok: false, error: check.error || 'Message cannot be empty.' };
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const nowIso = new Date().toISOString();
      const optimistic: ChatMessage = {
        id: tempId,
        client_temp_id: tempId,
        conversation_id: conversationId,
        sender_id: user.id,
        message_type: 'text',
        message_text: check.cleaned,
        reply_to_message_id: replyToMessageId || null,
        created_at: nowIso,
        local_state: 'sending',
      };

      setUnreadMarkerMessageIdByConv((prev) => ({ ...prev, [conversationId]: null }));
      setMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: [...(prev[conversationId] || []), optimistic],
      }));

      const res = await ChatService.sendMessage(conversationId, check.cleaned, replyToMessageId);
      if (res.error || !res.message) {
        setMessagesByConversation((prev) => ({
          ...prev,
          [conversationId]: (prev[conversationId] || []).map((m) =>
            m.client_temp_id === tempId
              ? {
                  ...m,
                  local_state: 'failed',
                  local_error: res.error || 'Message failed to send.',
                }
              : m
          ),
        }));
        return { ok: false, error: res.error || 'Message failed to send.' };
      }

      const persisted = res.message;
      setMessagesByConversation((prev) => {
        const filtered = (prev[conversationId] || []).filter(
          (m) => m.client_temp_id !== tempId && m.id !== persisted.id
        );
        return {
          ...prev,
          [conversationId]: mergeMessages(filtered, [persisted]),
        };
      });

      const preview = check.cleaned.replace(/\s+/g, ' ').trim().slice(0, 140);
      setConversations((prev) =>
        sortConversationsByActivity(
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  last_message_at: persisted.created_at,
                  last_message_preview: preview,
                  last_message_sender_id: user.id,
                }
              : c
          )
        )
      );

      return { ok: true, error: null };
    },
    [canUseChat, user?.id]
  );

  const retryFailedMessage = useCallback(
    async (conversationId: string, tempId: string) => {
      const list = messagesByConversation[conversationId] || [];
      const failed = list.find((m) => m.client_temp_id === tempId);
      if (!failed) return;

      // Remove failed placeholder before sending anew
      setMessagesByConversation((prev) => ({
        ...prev,
        [conversationId]: (prev[conversationId] || []).filter((m) => m.client_temp_id !== tempId),
      }));

      await sendMessage(conversationId, failed.message_text, failed.reply_to_message_id);
    },
    [messagesByConversation, sendMessage]
  );

  const discardFailedMessage = useCallback((conversationId: string, tempId: string) => {
    setMessagesByConversation((prev) => ({
      ...prev,
      [conversationId]: (prev[conversationId] || []).filter((m) => m.client_temp_id !== tempId),
    }));
  }, []);

  // Clean teardown when logged out or inactive
  useEffect(() => {
    if (!canUseChat || !user?.id) {
      setIsOpen(false);
      setActiveConversationId(null);
      setConversations([]);
      setMessagesByConversation({});
      setHasMoreByConversation({});
      setOnlineUserIds(new Set());
      setStaffRoles([]);
      setStaffDirectory([]);
      setClientProjectContacts([]);
      setDirectoryLoaded(false);
      dismissToast();
      return;
    }

    void refreshConversations();
    if (currentRoleKey === 'client_partner') {
      void loadClientProjectContacts(null);
    }
  }, [canUseChat, currentRoleKey, dismissToast, loadClientProjectContacts, refreshConversations, user?.id]);

  // Realtime DB changes + Presence synchronization
  useEffect(() => {
    if (!canUseChat || !user?.id) return;

    let dbChannel: RealtimeChannel | null = null;
    let presenceChannel: RealtimeChannel | null = null;

    setConnectionStatus('connecting');

    dbChannel = supabase
      .channel(`chat-db:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        (payload) => {
          const row = payload.new as any;
          if (!row?.id || !row?.conversation_id) return;

          const incomingMsg: ChatMessage = {
            id: String(row.id),
            conversation_id: String(row.conversation_id),
            sender_id: String(row.sender_id),
            message_type: row.message_type === 'system' ? 'system' : 'text',
            message_text: String(row.message_text || ''),
            reply_to_message_id: row.reply_to_message_id || null,
            metadata: row.metadata || {},
            created_at: String(row.created_at),
            receipts: [],
            local_state: 'sent',
          };

          const convExists = conversationsRef.current.some((c) => c.id === incomingMsg.conversation_id);
          if (!convExists) {
            void refreshConversations();
          }

          setMessagesByConversation((prev) => ({
            ...prev,
            [incomingMsg.conversation_id]: mergeMessages(
              prev[incomingMsg.conversation_id] || [],
              [incomingMsg]
            ),
          }));

          const preview = incomingMsg.message_text.replace(/\s+/g, ' ').trim().slice(0, 140);
          const isMine = incomingMsg.sender_id === user.id;
          const isViewingThread =
            isOpenRef.current &&
            activeConvRef.current === incomingMsg.conversation_id &&
            document.visibilityState === 'visible';

          setConversations((prev) =>
            sortConversationsByActivity(
              prev.map((c) => {
                if (c.id !== incomingMsg.conversation_id) return c;
                return {
                  ...c,
                  last_message_at: incomingMsg.created_at,
                  last_message_preview: preview,
                  last_message_sender_id: incomingMsg.sender_id,
                  unread_count: !isMine && !isViewingThread ? (c.unread_count || 0) + 1 : 0,
                };
              })
            )
          );

          if (!isMine) {
            if (isViewingThread) {
              void ChatService.markRead(incomingMsg.conversation_id);
            } else {
              void ChatService.markDelivered(incomingMsg.conversation_id);
              const conv = conversationsRef.current.find(
                (c) => c.id === incomingMsg.conversation_id
              );
              const sender = conv
                ? conv.participants.find((p) => p.user_id === incomingMsg.sender_id) ||
                  getConversationCounterpart(conv, user.id)
                : null;
              const metaSenderName =
                typeof incomingMsg.metadata?.sender_name === 'string' &&
                incomingMsg.metadata.sender_name.trim()
                  ? incomingMsg.metadata.sender_name.trim()
                  : undefined;
              const metaSenderRole =
                typeof incomingMsg.metadata?.sender_role === 'string' &&
                incomingMsg.metadata.sender_role.trim()
                  ? incomingMsg.metadata.sender_role.trim()
                  : undefined;
              showToast({
                id: incomingMsg.id,
                conversationId: incomingMsg.conversation_id,
                senderName: sender?.full_name || metaSenderName || 'New message',
                senderRole: sender?.role_name || metaSenderRole || undefined,
                preview,
                createdAt: incomingMsg.created_at,
              });
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_message_receipts' },
        (payload) => {
          const receipt = payload.new as ChatMessageReceipt;
          if (!receipt?.message_id || !receipt?.conversation_id) return;
          setMessagesByConversation((prev) => {
            const list = prev[receipt.conversation_id!];
            if (!list) return prev;
            return {
              ...prev,
              [receipt.conversation_id!]: list.map((msg) => {
                if (msg.id !== receipt.message_id) return msg;
                const existingReceipts = msg.receipts || [];
                const idx = existingReceipts.findIndex((r) => r.user_id === receipt.user_id);
                const nextReceipts =
                  idx >= 0
                    ? existingReceipts.map((r, i) => (i === idx ? receipt : r))
                    : [...existingReceipts, receipt];
                return { ...msg, receipts: nextReceipts };
              }),
            };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_participants' },
        (payload) => {
          const row = payload.new as any;
          if (!row?.conversation_id || !row?.user_id) return;
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== row.conversation_id) return c;
              return {
                ...c,
                participants: c.participants.map((p) =>
                  p.user_id === row.user_id
                    ? {
                        ...p,
                        last_delivered_at: row.last_delivered_at ?? p.last_delivered_at,
                        last_read_at: row.last_read_at ?? p.last_read_at,
                      }
                    : p
                ),
              };
            })
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_participants' },
        () => {
          void refreshConversations();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionStatus('connected');
          if (hasSubscribedOnceRef.current) {
            void refreshConversations();
            if (activeConvRef.current) {
              void loadConversationMessages(activeConvRef.current, true);
            }
          }
          hasSubscribedOnceRef.current = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnectionStatus('reconnecting');
        } else if (status === 'CLOSED') {
          setConnectionStatus('offline');
        }
      });

    presenceChannel = supabase.channel('chat-online-presence', {
      config: { presence: { key: user.id } },
    });

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        if (!presenceChannel) return;
        const state = presenceChannel.presenceState();
        const ids = new Set<string>();
        Object.keys(state).forEach((key) => {
          if (key) ids.add(key);
        });
        setOnlineUserIds(ids);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && presenceChannel) {
          try {
            await presenceChannel.track({
              user_id: user.id,
              role: currentRoleKey || 'staff',
              online_at: new Date().toISOString(),
            });
          } catch {
            // Presence track best effort
          }
        }
      });

    return () => {
      if (dbChannel) void supabase.removeChannel(dbChannel);
      if (presenceChannel) void supabase.removeChannel(presenceChannel);
    };
  }, [canUseChat, currentRoleKey, loadConversationMessages, refreshConversations, showToast, user?.id]);

  // Mark active conversation read when user returns to tab & reconcile missed messages
  useEffect(() => {
    if (!canUseChat || !user?.id) return;

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void refreshConversations();
        if (isOpenRef.current && activeConvRef.current) {
          void loadConversationMessages(activeConvRef.current, true);
        }
      }
    };

    const handleOffline = () => setConnectionStatus('offline');

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [canUseChat, loadConversationMessages, refreshConversations, user?.id]);

  const totalUnreadCount = useMemo(
    () => conversations.reduce((sum, conv) => sum + (conv.unread_count || 0), 0),
    [conversations]
  );

  const value: ChatContextValue = {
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
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) {
    throw new Error('useChat must be used within a ChatProvider.');
  }
  return ctx;
}

export function useOptionalChat(): ChatContextValue | null {
  return useContext(ChatContext) || null;
}
