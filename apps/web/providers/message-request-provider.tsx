'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChatAttachmentDto,
  ChatLocationDto,
  ChatMessageType,
  ChatPollDto,
  ChatPollUpdatedPayload,
  ChatReadAllSocketPayload,
  ChatReadSocketPayload,
  GroupDto,
  GroupMessageDto,
  GroupReadSocketPayload,
  MarkAllReadResponseDto,
  MarkConversationReadPayload,
  SendChatMessagePayload,
  ShareContentToChatPayload,
  ShareContentToChatResultDto,
  SharedPostPreviewDto,
  CallDto,
  SocketEvents,
} from '@social/types';
import { getMessagePreviewText } from '@/lib/chat-media';
import { useAuth } from '@/providers/auth-provider';
import { useSocket } from '@/providers/socket-provider';
import { apiClient } from '@/lib/api-client';

export type MessageRequestStatus = 'pending' | 'accepted' | 'rejected';
export type ProfileMessageButtonState = 'none' | 'requested' | 'accepted' | 'incoming_pending';

export interface MessageRequestUser {
  id: string;
  username: string;
  displayName: string;
  avatar?: string | null;
  isOnline?: boolean;
}

export interface MessageRequestRecord {
  id: string;
  pairKey: string;
  senderId?: string;
  recipientId?: string;
  sender: MessageRequestUser;
  recipient: MessageRequestUser;
  status: MessageRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AcceptedChatRecord {
  id: string;
  pairKey: string;
  participants: [MessageRequestUser, MessageRequestUser];
  createdAt: string;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  lastMessageSenderId?: string | null;
  hasUnread?: boolean;
  unreadCount?: number;
  lastReadAt?: string | null;
  lastReadMessageId?: string | null;
  unreadBy: string[];
}

export interface DirectMessageRecord {
  id: string;
  conversationId?: string;
  chatKey: string;
  senderId: string;
  type: ChatMessageType;
  text: string;
  attachments: ChatAttachmentDto[];
  poll?: ChatPollDto | null;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
  sharedPost?: SharedPostPreviewDto | null;
  callId?: string | null;
  call?: CallDto | null;
  time: string;
  createdAt: string;
}

function normalizeId(value?: string | null): string {
  return (value || '').trim().toLowerCase();
}

export function buildPairKey(idA: string, idB: string): string {
  const sorted = [normalizeId(idA), normalizeId(idB)].sort();
  return `${sorted[0]}::${sorted[1]}`;
}

export function usersMatch(
  a: Partial<MessageRequestUser> | null | undefined,
  b: Partial<MessageRequestUser> | null | undefined,
): boolean {
  if (!a || !b) return false;
  const aId = normalizeId(a.id);
  const bId = normalizeId(b.id);
  if (aId && bId && aId === bId) return true;
  const aUser = normalizeId(a.username);
  const bUser = normalizeId(b.username);
  if (aUser && bUser && aUser === bUser) return true;
  return false;
}

function userMatchesIdentifier(user: MessageRequestUser, rawIdentifier: string): boolean {
  const target = normalizeId(rawIdentifier);
  if (!target) return false;
  return normalizeId(user.id) === target || normalizeId(user.username) === target;
}

function mapApiConversation(
  conv: any,
  userId?: string,
  existing?: AcceptedChatRecord,
): AcceptedChatRecord {
  const apiLastTime = conv.lastMessageAt ? new Date(conv.lastMessageAt).getTime() : 0;
  const existingLastTime = existing?.lastMessageAt ? new Date(existing.lastMessageAt).getTime() : 0;

  // Guard against delayed API responses overwriting newer socket events
  const keepLocalNewer = Boolean(existing && existingLastTime > apiLastTime);

  const serverUnreadCount =
    typeof conv.unreadCount === 'number' ? Math.max(0, conv.unreadCount) : 0;
  const serverHasUnread =
    typeof conv.hasUnread === 'boolean' ? conv.hasUnread : serverUnreadCount > 0;

  const finalUnreadCount = keepLocalNewer
    ? Math.max(serverUnreadCount, existing?.unreadCount ?? 0)
    : serverUnreadCount;
  const finalHasUnread = keepLocalNewer
    ? Boolean(existing?.hasUnread || serverHasUnread)
    : serverHasUnread;

  const unreadBy =
    userId && finalHasUnread ? [userId] : [];

  return {
    id: conv.id,
    pairKey: conv.pairKey,
    participants: conv.participants,
    createdAt: conv.createdAt,
    lastMessage: keepLocalNewer ? existing?.lastMessage ?? conv.lastMessage ?? null : conv.lastMessage ?? null,
    lastMessageAt: keepLocalNewer
      ? existing?.lastMessageAt ?? conv.lastMessageAt ?? null
      : conv.lastMessageAt ?? null,
    lastMessageSenderId: keepLocalNewer
      ? existing?.lastMessageSenderId ?? conv.lastMessageSenderId ?? null
      : conv.lastMessageSenderId ?? null,
    hasUnread: finalHasUnread,
    unreadCount: finalUnreadCount,
    lastReadAt: conv.lastReadAt ?? existing?.lastReadAt ?? null,
    lastReadMessageId: conv.lastReadMessageId ?? existing?.lastReadMessageId ?? null,
    unreadBy,
  };
}

function isTimestampNewerThan(candidateIso?: string | null, cutoffIso?: string | null): boolean {
  if (!candidateIso) return false;
  if (!cutoffIso) return true;
  const c = new Date(candidateIso).getTime();
  const k = new Date(cutoffIso).getTime();
  if (Number.isNaN(c) || Number.isNaN(k)) return false;
  return c > k;
}

function mapApiMessage(msg: any): DirectMessageRecord {
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    chatKey: msg.pairKey || msg.conversationId,
    senderId: msg.senderId,
    type: (msg.type || 'TEXT') as ChatMessageType,
    text: msg.text || '',
    attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
    poll: msg.poll || null,
    location: msg.location || null,
    sharedPostId: msg.sharedPostId || null,
    sharedPost: msg.sharedPost || null,
    callId: msg.callId || null,
    call: msg.call || null,
    time: msg.time,
    createdAt: msg.createdAt,
  };
}

function sortAcceptedChats(chats: AcceptedChatRecord[]): AcceptedChatRecord[] {
  return [...chats].sort((a, b) => {
    const aTime = new Date(a.lastMessageAt || a.createdAt || 0).getTime();
    const bTime = new Date(b.lastMessageAt || b.createdAt || 0).getTime();
    return bTime - aTime;
  });
}

function sortGroups(groups: GroupDto[]): GroupDto[] {
  return [...groups].sort((a, b) => {
    const aTime = new Date(a.lastMessageAt || a.updatedAt || a.createdAt || 0).getTime();
    const bTime = new Date(b.lastMessageAt || b.updatedAt || b.createdAt || 0).getTime();
    return bTime - aTime;
  });
}

interface MessageRequestContextValue {
  currentUser: MessageRequestUser | null;
  requests: MessageRequestRecord[];
  incomingPendingRequests: MessageRequestRecord[];
  acceptedChats: AcceptedChatRecord[];
  isLoadingConversations: boolean;
  conversationsError: string | null;
  refreshConversations: () => Promise<void>;
  groupConversations: GroupDto[];
  isLoadingGroups: boolean;
  groupsError: string | null;
  unreadGroupIds: string[];
  refreshGroups: () => Promise<void>;
  upsertGroupConversation: (group: GroupDto) => void;
  removeGroupConversation: (groupId: string) => void;
  markGroupRead: (groupId: string, opts?: MarkConversationReadPayload) => Promise<void>;
  getGroupMessages: (groupId: string) => GroupMessageDto[];
  refreshGroupMessages: (groupId: string) => Promise<{ forbidden?: boolean; error?: string }>;
  sendGroupMessage: (
    groupId: string,
    input: string | SendChatMessagePayload,
  ) => Promise<GroupMessageDto | null>;
  getPeerForChat: (chat: AcceptedChatRecord) => MessageRequestUser;
  getRequestState: (targetUser: MessageRequestUser) => ProfileMessageButtonState;
  getAcceptedChatByUser: (targetUser: MessageRequestUser) => AcceptedChatRecord | null;
  getAcceptedChatByParam: (chatIdParam: string) => AcceptedChatRecord | null;
  refreshStatusWithUser: (targetUser: MessageRequestUser) => Promise<void>;
  refreshMessages: (chatKeyOrId: string) => Promise<void>;
  sendMessageRequest: (targetUser: MessageRequestUser) => Promise<MessageRequestRecord | null>;
  acceptRequest: (requestId: string) => Promise<AcceptedChatRecord | null>;
  rejectRequest: (requestId: string) => Promise<void>;
  markChatRead: (chatKeyOrId: string, opts?: MarkConversationReadPayload) => Promise<void>;
  markAllChatsRead: () => Promise<{ success: boolean; data?: MarkAllReadResponseDto; error?: string }>;
  isMarkingAllRead: boolean;
  setActiveConversation: (active: { kind: 'direct' | 'group'; id: string } | null) => void;
  getDirectMessages: (chatKey: string) => DirectMessageRecord[];
  sendDirectMessage: (
    chatKey: string,
    input: string | SendChatMessagePayload,
  ) => Promise<DirectMessageRecord | null>;
  sharePostToChats: (
    payload: ShareContentToChatPayload,
  ) => Promise<{ success: boolean; data?: ShareContentToChatResultDto; error?: string }>;
  voteChatPoll: (pollId: string, optionIds: string[]) => Promise<ChatPollDto | null>;
}

const MessageRequestContext = createContext<MessageRequestContextValue | null>(null);

export function MessageRequestProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();
  const queryClient = useQueryClient();

  const [pendingIncoming, setPendingIncoming] = useState<MessageRequestRecord[]>([]);
  const [statusByUserKey, setStatusByUserKey] = useState<
    Record<string, { status: ProfileMessageButtonState; requestId?: string; conversationId?: string }>
  >({});
  const [acceptedChats, setAcceptedChats] = useState<AcceptedChatRecord[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState<boolean>(false);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [messagesByKey, setMessagesByKey] = useState<Record<string, DirectMessageRecord[]>>({});

  const [groupConversations, setGroupConversations] = useState<GroupDto[]>([]);
  const [isLoadingGroups, setIsLoadingGroups] = useState<boolean>(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [unreadGroupIds, setUnreadGroupIds] = useState<string[]>([]);
  const [groupMessagesById, setGroupMessagesById] = useState<Record<string, GroupMessageDto[]>>({});
  const [isMarkingAllRead, setIsMarkingAllRead] = useState<boolean>(false);

  const activeConversationRef = useRef<{ kind: 'direct' | 'group'; id: string } | null>(null);
  const seenDirectMessageIdsRef = useRef<Set<string>>(new Set());
  const seenGroupMessageIdsRef = useRef<Set<string>>(new Set());
  const markAllInFlightRef = useRef<boolean>(false);
  const prevConnectedRef = useRef<boolean>(false);

  const setActiveConversation = useCallback(
    (active: { kind: 'direct' | 'group'; id: string } | null) => {
      activeConversationRef.current = active;
    },
    [],
  );

  const currentUser = useMemo<MessageRequestUser | null>(() => {
    if (!user) return null;
    return {
      id: user.id,
      username: user.username || user.id,
      displayName: user.name || user.username || 'User',
      avatar: user.avatarUrl || null,
      isOnline: true,
    };
  }, [user]);

  const fetchPendingRequests = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiClient.messages.getPendingRequests();
      if (res.success && Array.isArray(res.data)) {
        setPendingIncoming((prev) => {
          const byId = new Map<string, MessageRequestRecord>();
          for (const item of res.data!) byId.set(item.id, item);
          // Preserve any newly-arrived socket items not yet reflected in the response
          for (const item of prev) {
            if (!byId.has(item.id)) byId.set(item.id, item);
          }
          return Array.from(byId.values());
        });
      }
    } catch (err) {
      console.log('[MessageRequestProvider] Failed to fetch pending requests:', err);
    }
  }, [user]);

  const fetchConversations = useCallback(async () => {
    if (!user) return;
    setIsLoadingConversations(true);
    try {
      const res = await apiClient.messages.getConversations();
      if (res.success && Array.isArray(res.data)) {
        setConversationsError(null);
        setAcceptedChats((prev) => {
          const byPairKey = new Map<string, AcceptedChatRecord>();
          const existingMap = new Map(prev.map((c) => [c.pairKey, c]));
          for (const conv of res.data!) {
            const mapped = mapApiConversation(conv, user.id, existingMap.get(conv.pairKey));
            byPairKey.set(mapped.pairKey, mapped);
          }
          // Preserve any newly-accepted socket conversations not yet in the response
          for (const existing of prev) {
            if (!byPairKey.has(existing.pairKey)) {
              byPairKey.set(existing.pairKey, existing);
            }
          }
          return sortAcceptedChats(Array.from(byPairKey.values()));
        });
      } else {
        setConversationsError(res.error?.message || 'Failed to load conversations');
      }
    } catch (err) {
      console.log('[MessageRequestProvider] Failed to fetch conversations:', err);
      setConversationsError(err instanceof Error ? err.message : 'Failed to load conversations');
    } finally {
      setIsLoadingConversations(false);
    }
  }, [user]);

  const fetchGroups = useCallback(async () => {
    if (!user) return;
    if (!apiClient.groups?.list) return;
    setIsLoadingGroups(true);
    try {
      const res = await apiClient.groups.list({ joinedOnly: true });
      if (res.success && res.data && Array.isArray(res.data.items)) {
        setGroupsError(null);
        const serverUnreadIds = new Set<string>();
        setGroupConversations((prev) => {
          const byId = new Map<string, GroupDto>();
          const existingMap = new Map(prev.map((g) => [g.id, g]));
          for (const g of res.data!.items) {
            const existing = existingMap.get(g.id);
            const keepLocalNewer = Boolean(
              existing && isTimestampNewerThan(existing.lastMessageAt, g.lastMessageAt),
            );
            const mergedUnreadCount = keepLocalNewer
              ? Math.max(g.unreadCount ?? 0, existing?.unreadCount ?? 0)
              : g.unreadCount ?? 0;
            const mergedHasUnread = keepLocalNewer
              ? Boolean(existing?.hasUnread || g.hasUnread || mergedUnreadCount > 0)
              : Boolean(g.hasUnread || mergedUnreadCount > 0);
            if (mergedHasUnread) serverUnreadIds.add(g.id);
            byId.set(g.id, {
              ...g,
              lastMessage: keepLocalNewer ? existing?.lastMessage ?? g.lastMessage : g.lastMessage,
              lastMessageAt: keepLocalNewer
                ? existing?.lastMessageAt ?? g.lastMessageAt
                : g.lastMessageAt,
              lastMessageSenderId: keepLocalNewer
                ? existing?.lastMessageSenderId ?? g.lastMessageSenderId
                : g.lastMessageSenderId,
              hasUnread: mergedHasUnread,
              unreadCount: mergedUnreadCount,
            });
          }
          for (const existing of prev) {
            if (!byId.has(existing.id) && existing.isMember) {
              byId.set(existing.id, existing);
              if (existing.hasUnread) serverUnreadIds.add(existing.id);
            }
          }
          return sortGroups(Array.from(byId.values()));
        });
        setUnreadGroupIds(Array.from(serverUnreadIds));
      } else {
        setGroupsError(res.error?.message || 'Failed to load groups');
      }
    } catch (err) {
      console.log('[MessageRequestProvider] Failed to fetch groups:', err);
      setGroupsError(err instanceof Error ? err.message : 'Failed to load groups');
    } finally {
      setIsLoadingGroups(false);
    }
  }, [user]);

  // Reset state on logout; load initial data on login
  useEffect(() => {
    if (!user) {
      setPendingIncoming([]);
      setAcceptedChats([]);
      setConversationsError(null);
      setIsLoadingConversations(false);
      setStatusByUserKey({});
      setMessagesByKey({});
      setGroupConversations([]);
      setGroupsError(null);
      setIsLoadingGroups(false);
      setUnreadGroupIds([]);
      setGroupMessagesById({});
      seenDirectMessageIdsRef.current.clear();
      seenGroupMessageIdsRef.current.clear();
      activeConversationRef.current = null;
      return;
    }

    fetchPendingRequests();
    fetchConversations();
    fetchGroups();

    // Safety polling fallback in case Socket.IO disconnects transiently
    const intervalId = window.setInterval(() => {
      fetchPendingRequests();
      fetchConversations();
      fetchGroups();
    }, 10_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [user?.id, fetchPendingRequests, fetchConversations, fetchGroups]);

  // Re-sync authoritative unread state from backend upon Socket.IO reconnection
  useEffect(() => {
    if (isConnected && !prevConnectedRef.current && user) {
      fetchPendingRequests();
      fetchConversations();
      fetchGroups();
    }
    prevConnectedRef.current = isConnected;
  }, [isConnected, user, fetchPendingRequests, fetchConversations, fetchGroups]);

  // Listen to real-time Socket.IO events on user:<id> room
  useEffect(() => {
    if (!socket || !user) return;

    const handleNewRequest = (payload: MessageRequestRecord) => {
      console.log(`[MessageRequestProvider] Received ${SocketEvents.MESSAGE_REQUEST_NEW}:`, payload);
      if (!payload || !payload.id) return;
      setPendingIncoming((prev) => {
        if (prev.some((r) => r.id === payload.id)) return prev;
        return [payload, ...prev];
      });
      if (payload.sender?.id) {
        setStatusByUserKey((prev) => ({
          ...prev,
          [normalizeId(payload.sender.id)]: {
            status: 'incoming_pending',
            requestId: payload.id,
          },
          [normalizeId(payload.sender.username)]: {
            status: 'incoming_pending',
            requestId: payload.id,
          },
        }));
      }
    };

    const handleRequestAccepted = (payload: {
      request: MessageRequestRecord;
      conversation: any;
    }) => {
      console.log(
        `[MessageRequestProvider] Received ${SocketEvents.MESSAGE_REQUEST_ACCEPTED}:`,
        payload,
      );
      if (!payload?.request || !payload?.conversation) return;

      const { request, conversation } = payload;
      setPendingIncoming((prev) => prev.filter((r) => r.id !== request.id));

      const mappedConv = mapApiConversation(conversation, user.id);
      setAcceptedChats((prev) => {
        const filtered = prev.filter((c) => c.pairKey !== mappedConv.pairKey && c.id !== mappedConv.id);
        return sortAcceptedChats([mappedConv, ...filtered]);
      });

      const peer = usersMatch(request.sender, currentUser) ? request.recipient : request.sender;
      setStatusByUserKey((prev) => ({
        ...prev,
        [normalizeId(peer.id)]: { status: 'accepted', conversationId: mappedConv.id },
        [normalizeId(peer.username)]: { status: 'accepted', conversationId: mappedConv.id },
      }));
    };

    const handleRequestRejected = (payload: MessageRequestRecord) => {
      console.log(
        `[MessageRequestProvider] Received ${SocketEvents.MESSAGE_REQUEST_REJECTED}:`,
        payload,
      );
      if (!payload?.id) return;
      setPendingIncoming((prev) => prev.filter((r) => r.id !== payload.id));

      const peer = usersMatch(payload.sender, currentUser) ? payload.recipient : payload.sender;
      setStatusByUserKey((prev) => ({
        ...prev,
        [normalizeId(peer.id)]: { status: 'none' },
        [normalizeId(peer.username)]: { status: 'none' },
      }));
    };

    const handleNewMessage = (payload: any) => {
      console.log(`[MessageRequestProvider] Received ${SocketEvents.NEW_MESSAGE}:`, payload);
      if (!payload?.id) return;
      const mapped = mapApiMessage(payload);
      const key = mapped.chatKey;
      const isDuplicate = seenDirectMessageIdsRef.current.has(mapped.id);
      seenDirectMessageIdsRef.current.add(mapped.id);

      setMessagesByKey((prev) => {
        const existing = prev[key] || [];
        if (existing.some((m) => m.id === mapped.id)) return prev;
        return {
          ...prev,
          [key]: [...existing, mapped],
        };
      });

      const isFromMe = normalizeId(mapped.senderId) === normalizeId(user.id);
      const active = activeConversationRef.current;
      const isVisible =
        typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
      const isActiveOpenChat = Boolean(
        active &&
          active.kind === 'direct' &&
          (normalizeId(active.id) === normalizeId(mapped.conversationId) ||
            normalizeId(active.id) === normalizeId(key)),
      );

      if (!isFromMe && isActiveOpenChat && isVisible && mapped.conversationId && apiClient.messages.markRead) {
        // Persist read state immediately when the user is actively viewing this conversation
        apiClient.messages
          .markRead(mapped.conversationId, { lastMessageId: mapped.id, upTo: mapped.createdAt })
          .then((res) => {
            if (res.success && res.data) {
              const r = res.data;
              setAcceptedChats((prev) =>
                prev.map((chat) =>
                  chat.id === r.conversationId
                    ? {
                        ...chat,
                        hasUnread: r.hasUnread,
                        unreadCount: r.unreadCount,
                        lastReadAt: r.lastReadAt,
                        lastReadMessageId: r.lastReadMessageId,
                        unreadBy: r.hasUnread ? [user.id] : [],
                      }
                    : chat,
                ),
              );
            }
          })
          .catch(() => {});
      }

      setAcceptedChats((prev) =>
        sortAcceptedChats(
          prev.map((chat) => {
            if (chat.pairKey !== key && chat.id !== mapped.conversationId) return chat;
            const shouldIncrementUnread = !isFromMe && !isDuplicate && !(isActiveOpenChat && isVisible);
            const nextUnreadCount = shouldIncrementUnread
              ? (chat.unreadCount ?? (chat.unreadBy.length > 0 ? 1 : 0)) + 1
              : chat.unreadCount ?? (chat.unreadBy.length > 0 ? 1 : 0);
            const nextHasUnread = shouldIncrementUnread
              ? true
              : Boolean(chat.hasUnread || nextUnreadCount > 0);
            return {
              ...chat,
              lastMessage: getMessagePreviewText(mapped),
              lastMessageAt: mapped.createdAt,
              lastMessageSenderId: mapped.senderId,
              hasUnread: nextHasUnread,
              unreadCount: nextUnreadCount,
              unreadBy: nextHasUnread ? [user.id] : [],
            };
          }),
        ),
      );
    };

    const handleChatRead = (payload: ChatReadSocketPayload) => {
      if (!payload?.conversationId || normalizeId(payload.userId) !== normalizeId(user.id)) return;
      setAcceptedChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== payload.conversationId && chat.pairKey !== payload.pairKey) return chat;
          // Do not clear unread if a newer socket message arrived after payload.lastReadAt
          if (isTimestampNewerThan(chat.lastMessageAt, payload.lastReadAt)) {
            return chat;
          }
          return {
            ...chat,
            hasUnread: payload.hasUnread,
            unreadCount: payload.unreadCount,
            lastReadAt: payload.lastReadAt,
            lastReadMessageId: payload.lastReadMessageId,
            unreadBy: payload.hasUnread ? [user.id] : [],
          };
        }),
      );
    };

    const handleChatReadAll = (payload: ChatReadAllSocketPayload) => {
      if (!payload?.readAt || normalizeId(payload.userId) !== normalizeId(user.id)) return;
      const clearedGroupIds = new Set<string>();
      setAcceptedChats((prev) =>
        prev.map((chat) => {
          if (isTimestampNewerThan(chat.lastMessageAt, payload.readAt)) return chat;
          return {
            ...chat,
            hasUnread: false,
            unreadCount: 0,
            lastReadAt: payload.readAt,
            lastReadMessageId: null,
            unreadBy: [],
          };
        }),
      );
      setGroupConversations((prev) =>
        prev.map((g) => {
          if (isTimestampNewerThan(g.lastMessageAt, payload.readAt)) return g;
          clearedGroupIds.add(g.id);
          return {
            ...g,
            hasUnread: false,
            unreadCount: 0,
            lastReadAt: payload.readAt,
            lastReadMessageId: null,
          };
        }),
      );
      setUnreadGroupIds((prev) => prev.filter((id) => !clearedGroupIds.has(id)));
    };

    const handlePollUpdated = (payload: ChatPollUpdatedPayload) => {
      if (!payload?.pollId || !payload?.poll) return;

      if (payload.groupId) {
        const gId = payload.groupId;
        setGroupMessagesById((prev) => {
          const list = prev[gId];
          if (!list) return prev;
          return {
            ...prev,
            [gId]: list.map((m) => {
              if (m.poll?.id !== payload.pollId) return m;
              return {
                ...m,
                poll: {
                  ...payload.poll,
                  userVotedOptionIds: m.poll.userVotedOptionIds || [],
                },
              };
            }),
          };
        });
      } else {
        setMessagesByKey((prev) => {
          let changed = false;
          const next: Record<string, DirectMessageRecord[]> = {};
          for (const [k, list] of Object.entries(prev)) {
            next[k] = list.map((m) => {
              if (m.poll?.id !== payload.pollId) return m;
              changed = true;
              return {
                ...m,
                poll: {
                  ...payload.poll,
                  userVotedOptionIds: m.poll.userVotedOptionIds || [],
                },
              };
            });
          }
          return changed ? next : prev;
        });
      }
    };

    const handleGroupCreated = (payload: GroupDto) => {
      if (!payload?.id) return;
      setGroupConversations((prev) => {
        const filtered = prev.filter((g) => g.id !== payload.id);
        return sortGroups([{ ...payload, isMember: true }, ...filtered]);
      });
    };

    const handleGroupNewMessage = (payload: GroupMessageDto) => {
      if (!payload?.id || !payload?.groupId) return;
      const isDuplicate = seenGroupMessageIdsRef.current.has(payload.id);
      seenGroupMessageIdsRef.current.add(payload.id);

      setGroupMessagesById((prev) => {
        const existing = prev[payload.groupId] || [];
        if (existing.some((m) => m.id === payload.id)) return prev;
        return {
          ...prev,
          [payload.groupId]: [...existing, payload],
        };
      });

      const isFromMe = normalizeId(payload.senderId) === normalizeId(user.id);
      const active = activeConversationRef.current;
      const isVisible =
        typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
      const isActiveOpenGroup = Boolean(
        active && active.kind === 'group' && normalizeId(active.id) === normalizeId(payload.groupId),
      );

      if (!isFromMe && isActiveOpenGroup && isVisible && apiClient.groups?.markRead) {
        apiClient.groups
          .markRead(payload.groupId, { lastMessageId: payload.id, upTo: payload.createdAt })
          .then((res) => {
            if (res.success && res.data) {
              const r = res.data;
              setGroupConversations((prev) =>
                prev.map((g) =>
                  g.id === payload.groupId
                    ? {
                        ...g,
                        hasUnread: r.hasUnread,
                        unreadCount: r.unreadCount,
                        lastReadAt: r.lastReadAt,
                        lastReadMessageId: r.lastReadMessageId,
                      }
                    : g,
                ),
              );
              if (!r.hasUnread) {
                setUnreadGroupIds((prev) => prev.filter((id) => id !== payload.groupId));
              }
            }
          })
          .catch(() => {});
      } else if (!isFromMe && !isDuplicate && !(isActiveOpenGroup && isVisible)) {
        setUnreadGroupIds((prev) =>
          prev.includes(payload.groupId) ? prev : [...prev, payload.groupId],
        );
      }

      setGroupConversations((prev) =>
        sortGroups(
          prev.map((g) => {
            if (g.id !== payload.groupId) return g;
            const shouldIncrementUnread = !isFromMe && !isDuplicate && !(isActiveOpenGroup && isVisible);
            const nextUnreadCount = shouldIncrementUnread
              ? (g.unreadCount ?? 0) + 1
              : g.unreadCount ?? 0;
            const nextHasUnread = shouldIncrementUnread ? true : Boolean(g.hasUnread || nextUnreadCount > 0);
            return {
              ...g,
              lastMessage: getMessagePreviewText(payload),
              lastMessageAt: payload.createdAt,
              lastMessageSenderId: payload.senderId,
              updatedAt: payload.createdAt,
              hasUnread: nextHasUnread,
              unreadCount: nextUnreadCount,
            };
          }),
        ),
      );
    };

    const handleGroupRead = (payload: GroupReadSocketPayload) => {
      if (!payload?.groupId || normalizeId(payload.userId) !== normalizeId(user.id)) return;
      let shouldClear = false;
      setGroupConversations((prev) =>
        prev.map((g) => {
          if (g.id !== payload.groupId) return g;
          if (isTimestampNewerThan(g.lastMessageAt, payload.lastReadAt)) return g;
          shouldClear = !payload.hasUnread;
          return {
            ...g,
            hasUnread: payload.hasUnread,
            unreadCount: payload.unreadCount,
            lastReadAt: payload.lastReadAt,
            lastReadMessageId: payload.lastReadMessageId,
          };
        }),
      );
      if (shouldClear) {
        setUnreadGroupIds((prev) => prev.filter((id) => id !== payload.groupId));
      }
    };

    const handleGroupMemberJoined = (payload: {
      groupId: string;
      userId: string;
      memberCount: number;
      group?: GroupDto;
    }) => {
      if (!payload?.groupId) return;
      setGroupConversations((prev) => {
        const exists = prev.some((g) => g.id === payload.groupId);
        if (!exists && payload.group && payload.userId === user.id) {
          return sortGroups([{ ...payload.group, isMember: true }, ...prev]);
        }
        return prev.map((g) =>
          g.id === payload.groupId
            ? {
                ...g,
                memberCount: payload.memberCount,
                isMember: payload.userId === user.id ? true : g.isMember,
              }
            : g,
        );
      });
    };

    const handleGroupMemberLeft = (payload: {
      groupId: string;
      userId: string;
      memberCount: number;
    }) => {
      if (!payload?.groupId) return;
      if (payload.userId === user.id) {
        setGroupConversations((prev) => prev.filter((g) => g.id !== payload.groupId));
        setUnreadGroupIds((prev) => prev.filter((id) => id !== payload.groupId));
      } else {
        setGroupConversations((prev) =>
          prev.map((g) =>
            g.id === payload.groupId ? { ...g, memberCount: payload.memberCount } : g,
          ),
        );
      }
    };

    const handleGroupUpdated = (payload: GroupDto) => {
      if (!payload?.id) return;
      setGroupConversations((prev) => {
        const exists = prev.some((g) => g.id === payload.id);
        if (!exists && payload.isMember) {
          return sortGroups([payload, ...prev]);
        }
        return sortGroups(
          prev.map((g) => (g.id === payload.id ? { ...g, ...payload } : g)),
        );
      });
    };

    const handleGroupMemberRemoved = (payload: {
      groupId: string;
      userId: string;
      memberCount: number;
    }) => {
      if (!payload?.groupId) return;
      if (payload.userId === user.id) {
        setGroupConversations((prev) => prev.filter((g) => g.id !== payload.groupId));
        setUnreadGroupIds((prev) => prev.filter((id) => id !== payload.groupId));
        setGroupMessagesById((prev) => {
          if (!(payload.groupId in prev)) return prev;
          const next = { ...prev };
          delete next[payload.groupId];
          return next;
        });
      } else {
        setGroupConversations((prev) =>
          prev.map((g) =>
            g.id === payload.groupId
              ? {
                  ...g,
                  memberCount: payload.memberCount,
                  members: g.members?.filter((m) => m.userId !== payload.userId),
                }
              : g,
          ),
        );
      }
    };

    const handleGroupMemberRoleUpdated = (payload: {
      groupId: string;
      userId: string;
      role: 'ADMIN' | 'MEMBER';
    }) => {
      if (!payload?.groupId || !payload?.userId) return;
      setGroupConversations((prev) =>
        prev.map((g) =>
          g.id === payload.groupId && Array.isArray(g.members)
            ? {
                ...g,
                members: g.members.map((m) =>
                  m.userId === payload.userId ? { ...m, role: payload.role } : m,
                ),
              }
            : g,
        ),
      );
    };

    const handleGroupDeleted = (payload: { groupId: string }) => {
      if (!payload?.groupId) return;
      setGroupConversations((prev) => prev.filter((g) => g.id !== payload.groupId));
      setUnreadGroupIds((prev) => prev.filter((id) => id !== payload.groupId));
      setGroupMessagesById((prev) => {
        if (!(payload.groupId in prev)) return prev;
        const next = { ...prev };
        delete next[payload.groupId];
        return next;
      });
    };

    socket.on(SocketEvents.MESSAGE_REQUEST_NEW, handleNewRequest);
    socket.on(SocketEvents.MESSAGE_REQUEST_ACCEPTED, handleRequestAccepted);
    socket.on(SocketEvents.MESSAGE_REQUEST_REJECTED, handleRequestRejected);
    socket.on(SocketEvents.NEW_MESSAGE, handleNewMessage);
    socket.on(SocketEvents.CHAT_READ, handleChatRead);
    socket.on(SocketEvents.CHAT_READ_ALL, handleChatReadAll);
    socket.on(SocketEvents.GROUP_CREATED, handleGroupCreated);
    socket.on(SocketEvents.GROUP_UPDATED, handleGroupUpdated);
    socket.on(SocketEvents.GROUP_DELETED, handleGroupDeleted);
    socket.on(SocketEvents.GROUP_NEW_MESSAGE, handleGroupNewMessage);
    socket.on(SocketEvents.GROUP_READ, handleGroupRead);
    socket.on(SocketEvents.GROUP_MEMBER_JOINED, handleGroupMemberJoined);
    socket.on(SocketEvents.GROUP_MEMBER_LEFT, handleGroupMemberLeft);
    socket.on(SocketEvents.GROUP_MEMBER_REMOVED, handleGroupMemberRemoved);
    socket.on(SocketEvents.GROUP_MEMBER_ROLE_UPDATED, handleGroupMemberRoleUpdated);
    socket.on(SocketEvents.CHAT_POLL_UPDATED, handlePollUpdated);

    return () => {
      socket.off(SocketEvents.MESSAGE_REQUEST_NEW, handleNewRequest);
      socket.off(SocketEvents.MESSAGE_REQUEST_ACCEPTED, handleRequestAccepted);
      socket.off(SocketEvents.MESSAGE_REQUEST_REJECTED, handleRequestRejected);
      socket.off(SocketEvents.NEW_MESSAGE, handleNewMessage);
      socket.off(SocketEvents.CHAT_READ, handleChatRead);
      socket.off(SocketEvents.CHAT_READ_ALL, handleChatReadAll);
      socket.off(SocketEvents.GROUP_CREATED, handleGroupCreated);
      socket.off(SocketEvents.GROUP_UPDATED, handleGroupUpdated);
      socket.off(SocketEvents.GROUP_DELETED, handleGroupDeleted);
      socket.off(SocketEvents.GROUP_NEW_MESSAGE, handleGroupNewMessage);
      socket.off(SocketEvents.GROUP_READ, handleGroupRead);
      socket.off(SocketEvents.GROUP_MEMBER_JOINED, handleGroupMemberJoined);
      socket.off(SocketEvents.GROUP_MEMBER_LEFT, handleGroupMemberLeft);
      socket.off(SocketEvents.GROUP_MEMBER_REMOVED, handleGroupMemberRemoved);
      socket.off(SocketEvents.GROUP_MEMBER_ROLE_UPDATED, handleGroupMemberRoleUpdated);
      socket.off(SocketEvents.CHAT_POLL_UPDATED, handlePollUpdated);
    };
  }, [socket, isConnected, user, currentUser]);

  const getPeerForChat = useCallback(
    (chat: AcceptedChatRecord): MessageRequestUser => {
      if (currentUser && usersMatch(chat.participants[0], currentUser)) {
        return chat.participants[1];
      }
      return chat.participants[0];
    },
    [currentUser],
  );

  const getAcceptedChatByUser = useCallback(
    (targetUser: MessageRequestUser): AcceptedChatRecord | null => {
      if (!currentUser) return null;
      return (
        acceptedChats.find((chat) => {
          const hasCurrent =
            usersMatch(chat.participants[0], currentUser) ||
            usersMatch(chat.participants[1], currentUser);
          const hasTarget =
            usersMatch(chat.participants[0], targetUser) ||
            usersMatch(chat.participants[1], targetUser);
          return hasCurrent && hasTarget;
        }) || null
      );
    },
    [acceptedChats, currentUser],
  );

  const getAcceptedChatByParam = useCallback(
    (chatIdParam: string): AcceptedChatRecord | null => {
      const target = normalizeId(chatIdParam);
      if (!target) return null;
      return (
        acceptedChats.find((chat) => {
          if (normalizeId(chat.id) === target || normalizeId(chat.pairKey) === target) {
            return true;
          }
          return (
            userMatchesIdentifier(chat.participants[0], target) ||
            userMatchesIdentifier(chat.participants[1], target)
          );
        }) || null
      );
    },
    [acceptedChats],
  );

  const refreshStatusWithUser = useCallback(
    async (targetUser: MessageRequestUser) => {
      if (!user || usersMatch(currentUser, targetUser)) return;
      try {
        const res = await apiClient.messages.getStatusWithUser(targetUser.id || targetUser.username);
        if (res.success && res.data) {
          setStatusByUserKey((prev) => ({
            ...prev,
            [normalizeId(targetUser.id)]: {
              status: res.data!.status,
              requestId: res.data!.requestId,
              conversationId: res.data!.conversationId,
            },
            [normalizeId(targetUser.username)]: {
              status: res.data!.status,
              requestId: res.data!.requestId,
              conversationId: res.data!.conversationId,
            },
          }));
        }
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to refresh status:', err);
      }
    },
    [user, currentUser],
  );

  const getRequestState = useCallback(
    (targetUser: MessageRequestUser): ProfileMessageButtonState => {
      if (!currentUser) return 'none';
      if (getAcceptedChatByUser(targetUser)) return 'accepted';

      const byId = statusByUserKey[normalizeId(targetUser.id)];
      if (byId) return byId.status;

      const byUsername = statusByUserKey[normalizeId(targetUser.username)];
      if (byUsername) return byUsername.status;

      if (pendingIncoming.some((r) => usersMatch(r.sender, targetUser))) {
        return 'incoming_pending';
      }

      return 'none';
    },
    [currentUser, getAcceptedChatByUser, statusByUserKey, pendingIncoming],
  );

  const sendMessageRequest = useCallback(
    async (targetUser: MessageRequestUser): Promise<MessageRequestRecord | null> => {
      if (!currentUser || usersMatch(currentUser, targetUser)) return null;

      console.log('[MessageRequestProvider] Sending message request to:', {
        senderId: currentUser.id,
        recipientId: targetUser.id,
        recipientUsername: targetUser.username,
      });

      try {
        const res = await apiClient.messages.sendRequest(targetUser.id || targetUser.username);
        console.log('[MessageRequestProvider] sendRequest API response:', res);

        if (res.success && res.data) {
          const record = res.data as MessageRequestRecord;
          setStatusByUserKey((prev) => ({
            ...prev,
            [normalizeId(targetUser.id)]: {
              status: record.status === 'accepted' ? 'accepted' : 'requested',
              requestId: record.id,
            },
            [normalizeId(targetUser.username)]: {
              status: record.status === 'accepted' ? 'accepted' : 'requested',
              requestId: record.id,
            },
          }));
          return record;
        }
        return null;
      } catch (err) {
        console.log('[MessageRequestProvider] sendRequest failed:', err);
        return null;
      }
    },
    [currentUser],
  );

  const acceptRequest = useCallback(
    async (requestId: string): Promise<AcceptedChatRecord | null> => {
      try {
        const res = await apiClient.messages.acceptRequest(requestId);
        console.log('[MessageRequestProvider] acceptRequest API response:', res);

        if (res.success && res.data) {
          const { request, conversation } = res.data;
          setPendingIncoming((prev) => prev.filter((r) => r.id !== requestId));

          const mappedConv = mapApiConversation(conversation, user?.id);
          setAcceptedChats((prev) => {
            const filtered = prev.filter(
              (c) => c.pairKey !== mappedConv.pairKey && c.id !== mappedConv.id,
            );
            return [mappedConv, ...filtered];
          });

          const peer = usersMatch(request.sender, currentUser) ? request.recipient : request.sender;
          setStatusByUserKey((prev) => ({
            ...prev,
            [normalizeId(peer.id)]: { status: 'accepted', conversationId: mappedConv.id },
            [normalizeId(peer.username)]: { status: 'accepted', conversationId: mappedConv.id },
          }));

          return mappedConv;
        }
        return null;
      } catch (err) {
        console.log('[MessageRequestProvider] acceptRequest failed:', err);
        return null;
      }
    },
    [currentUser],
  );

  const rejectRequest = useCallback(
    async (requestId: string): Promise<void> => {
      try {
        const res = await apiClient.messages.rejectRequest(requestId);
        console.log('[MessageRequestProvider] rejectRequest API response:', res);
        setPendingIncoming((prev) => prev.filter((r) => r.id !== requestId));
      } catch (err) {
        console.log('[MessageRequestProvider] rejectRequest failed:', err);
      }
    },
    [],
  );

  const markChatRead = useCallback(
    async (chatKeyOrId: string, opts?: MarkConversationReadPayload): Promise<void> => {
      if (!currentUser) return;
      const target = normalizeId(chatKeyOrId);
      const matched = acceptedChats.find(
        (chat) =>
          normalizeId(chat.id) === target ||
          normalizeId(chat.pairKey) === target ||
          userMatchesIdentifier(chat.participants[0], target) ||
          userMatchesIdentifier(chat.participants[1], target),
      );
      const apiTargetId = matched?.id || chatKeyOrId;
      if (!apiClient.messages.markRead) return;

      try {
        const res = await apiClient.messages.markRead(apiTargetId, opts);
        if (res.success && res.data) {
          const r = res.data;
          setAcceptedChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== r.conversationId && chat.pairKey !== r.pairKey) return chat;
              if (isTimestampNewerThan(chat.lastMessageAt, r.lastReadAt)) return chat;
              return {
                ...chat,
                hasUnread: r.hasUnread,
                unreadCount: r.unreadCount,
                lastReadAt: r.lastReadAt,
                lastReadMessageId: r.lastReadMessageId,
                unreadBy: r.hasUnread ? [currentUser.id] : [],
              };
            }),
          );
          queryClient.invalidateQueries({ queryKey: ['conversations'] }).catch(() => {});
        }
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to mark chat read:', err);
      }
    },
    [currentUser, acceptedChats, queryClient],
  );

  const markAllChatsRead = useCallback(async (): Promise<{
    success: boolean;
    data?: MarkAllReadResponseDto;
    error?: string;
  }> => {
    if (!currentUser) {
      return { success: false, error: 'You must be signed in' };
    }
    if (markAllInFlightRef.current) {
      return { success: false, error: 'Already marking conversations as read' };
    }
    if (!apiClient.messages.markAllRead) {
      return { success: false, error: 'Mark all read endpoint unavailable' };
    }

    markAllInFlightRef.current = true;
    setIsMarkingAllRead(true);

    // Snapshot for rollback on failure
    const prevAccepted = acceptedChats;
    const prevGroups = groupConversations;
    const prevUnreadGroupIds = unreadGroupIds;
    const optimisticCutoffIso = new Date().toISOString();

    // Optimistic UI update (only clears items up to click time)
    setAcceptedChats((prev) =>
      prev.map((chat) => {
        if (isTimestampNewerThan(chat.lastMessageAt, optimisticCutoffIso)) return chat;
        return { ...chat, hasUnread: false, unreadCount: 0, unreadBy: [] };
      }),
    );
    setGroupConversations((prev) =>
      prev.map((g) => {
        if (isTimestampNewerThan(g.lastMessageAt, optimisticCutoffIso)) return g;
        return { ...g, hasUnread: false, unreadCount: 0 };
      }),
    );
    setUnreadGroupIds((prev) =>
      prev.filter((id) => {
        const g = prevGroups.find((item) => item.id === id);
        return Boolean(g && isTimestampNewerThan(g.lastMessageAt, optimisticCutoffIso));
      }),
    );

    try {
      const res = await apiClient.messages.markAllRead();
      if (res.success && res.data) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['conversations'] }),
          queryClient.invalidateQueries({ queryKey: ['groups'] }),
          queryClient.invalidateQueries({ queryKey: ['messages'] }),
        ]).catch(() => {});
        await Promise.all([fetchConversations(), fetchGroups()]);
        return { success: true, data: res.data };
      }

      // Roll back on API error
      setAcceptedChats(prevAccepted);
      setGroupConversations(prevGroups);
      setUnreadGroupIds(prevUnreadGroupIds);
      return { success: false, error: res.error?.message || 'Failed to mark all chats as read' };
    } catch (err) {
      // Roll back on network/unexpected error
      setAcceptedChats(prevAccepted);
      setGroupConversations(prevGroups);
      setUnreadGroupIds(prevUnreadGroupIds);
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to mark all chats as read',
      };
    } finally {
      markAllInFlightRef.current = false;
      setIsMarkingAllRead(false);
    }
  }, [currentUser, acceptedChats, groupConversations, unreadGroupIds, queryClient, fetchConversations, fetchGroups]);

  const refreshMessages = useCallback(
    async (chatKeyOrId: string) => {
      if (!user) return;
      try {
        const res = await apiClient.messages.getMessages(chatKeyOrId);
        if (res.success && Array.isArray(res.data)) {
          const mapped = res.data.map(mapApiMessage);
          const resolvedKey = mapped[0]?.chatKey || chatKeyOrId;
          setMessagesByKey((prev) => ({
            ...prev,
            [chatKeyOrId]: mapped,
            [resolvedKey]: mapped,
          }));
        }
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to fetch messages:', err);
      }
    },
    [user],
  );

  const getDirectMessages = useCallback(
    (chatKey: string): DirectMessageRecord[] => {
      return messagesByKey[chatKey] || [];
    },
    [messagesByKey],
  );

  const sendDirectMessage = useCallback(
    async (
      chatKey: string,
      input: string | SendChatMessagePayload,
    ): Promise<DirectMessageRecord | null> => {
      const payload: SendChatMessagePayload =
        typeof input === 'string' ? { type: 'TEXT', text: input.trim() } : input;
      if (!currentUser) return null;
      if ((payload.type || 'TEXT') === 'TEXT' && !(payload.text || '').trim()) return null;
      try {
        const res = await apiClient.messages.sendMessage(
          chatKey,
          typeof input === 'string' ? input.trim() : payload,
        );
        if (res.success && res.data) {
          const mapped = mapApiMessage(res.data);
          setMessagesByKey((prev) => {
            const existing = prev[mapped.chatKey] || [];
            if (existing.some((m) => m.id === mapped.id)) return prev;
            return {
              ...prev,
              [mapped.chatKey]: [...existing, mapped],
            };
          });
          setAcceptedChats((prev) =>
            sortAcceptedChats(
              prev.map((chat) =>
                chat.pairKey === mapped.chatKey || chat.id === mapped.conversationId
                  ? {
                      ...chat,
                      lastMessage: getMessagePreviewText(mapped),
                      lastMessageAt: mapped.createdAt,
                    }
                  : chat,
              ),
            ),
          );
          return mapped;
        }
        return null;
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to send direct message:', err);
        return null;
      }
    },
    [currentUser],
  );

  const sharePostToChats = useCallback(
    async (
      payload: ShareContentToChatPayload,
    ): Promise<{ success: boolean; data?: ShareContentToChatResultDto; error?: string }> => {
      if (!currentUser) {
        return { success: false, error: 'You must be signed in to share content' };
      }
      try {
        const res = await apiClient.messages.sharePost(payload);
        if (res.success && res.data) {
          const result = res.data;
          if (result.sent.length > 0) {
            const mappedList = result.sent.map(mapApiMessage);
            setMessagesByKey((prev) => {
              const next = { ...prev };
              for (const mapped of mappedList) {
                const existing = next[mapped.chatKey] || [];
                if (!existing.some((m) => m.id === mapped.id)) {
                  next[mapped.chatKey] = [...existing, mapped];
                }
              }
              return next;
            });
            setAcceptedChats((prev) => {
              const sentByConvId = new Map(mappedList.map((m) => [m.conversationId, m]));
              const sentByPairKey = new Map(mappedList.map((m) => [m.chatKey, m]));
              return sortAcceptedChats(
                prev.map((chat) => {
                  const matched = sentByConvId.get(chat.id) || sentByPairKey.get(chat.pairKey);
                  if (!matched) return chat;
                  return {
                    ...chat,
                    lastMessage: getMessagePreviewText(matched),
                    lastMessageAt: matched.createdAt,
                  };
                }),
              );
            });
          }
          return { success: true, data: result };
        }
        return {
          success: false,
          error: res.error?.message || 'Unable to share content',
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Unable to share content',
        };
      }
    },
    [currentUser],
  );

  const voteChatPoll = useCallback(
    async (pollId: string, optionIds: string[]): Promise<ChatPollDto | null> => {
      if (!currentUser) return null;
      try {
        const res = await apiClient.messages.votePoll(pollId, optionIds);
        if (res.success && res.data) {
          const updated = res.data;
          setMessagesByKey((prev) => {
            let changed = false;
            const next: Record<string, DirectMessageRecord[]> = {};
            for (const [k, list] of Object.entries(prev)) {
              next[k] = list.map((m) => {
                if (m.poll?.id !== pollId) return m;
                changed = true;
                return { ...m, poll: updated };
              });
            }
            return changed ? next : prev;
          });
          setGroupMessagesById((prev) => {
            let changed = false;
            const next: Record<string, GroupMessageDto[]> = {};
            for (const [k, list] of Object.entries(prev)) {
              next[k] = list.map((m) => {
                if (m.poll?.id !== pollId) return m;
                changed = true;
                return { ...m, poll: updated };
              });
            }
            return changed ? next : prev;
          });
          return updated;
        }
        return null;
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to vote on poll:', err);
        return null;
      }
    },
    [currentUser],
  );

  const upsertGroupConversation = useCallback((group: GroupDto) => {
    setGroupConversations((prev) => {
      const filtered = prev.filter((g) => g.id !== group.id);
      return sortGroups([{ ...group, isMember: true }, ...filtered]);
    });
  }, []);

  const removeGroupConversation = useCallback((groupId: string) => {
    setGroupConversations((prev) => prev.filter((g) => g.id !== groupId));
    setUnreadGroupIds((prev) => prev.filter((id) => id !== groupId));
  }, []);

  const markGroupRead = useCallback(
    async (groupId: string, opts?: MarkConversationReadPayload): Promise<void> => {
      if (!currentUser || !apiClient.groups?.markRead) return;
      try {
        const res = await apiClient.groups.markRead(groupId, opts);
        if (res.success && res.data) {
          const r = res.data;
          let shouldClear = false;
          setGroupConversations((prev) =>
            prev.map((g) => {
              if (g.id !== groupId) return g;
              if (isTimestampNewerThan(g.lastMessageAt, r.lastReadAt)) return g;
              shouldClear = !r.hasUnread;
              return {
                ...g,
                hasUnread: r.hasUnread,
                unreadCount: r.unreadCount,
                lastReadAt: r.lastReadAt,
                lastReadMessageId: r.lastReadMessageId,
              };
            }),
          );
          if (shouldClear) {
            setUnreadGroupIds((prev) => prev.filter((id) => id !== groupId));
          }
          queryClient.invalidateQueries({ queryKey: ['groups'] }).catch(() => {});
        }
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to mark group read:', err);
      }
    },
    [currentUser, queryClient],
  );

  const getGroupMessages = useCallback(
    (groupId: string): GroupMessageDto[] => {
      return groupMessagesById[groupId] || [];
    },
    [groupMessagesById],
  );

  const refreshGroupMessages = useCallback(
    async (groupId: string): Promise<{ forbidden?: boolean; error?: string }> => {
      if (!user || !apiClient.groups?.getMessages) return {};
      try {
        const res = await apiClient.groups.getMessages(groupId);
        if (res.success && Array.isArray(res.data)) {
          setGroupMessagesById((prev) => ({
            ...prev,
            [groupId]: res.data!,
          }));
          return {};
        }
        const msg = res.error?.message || 'Unable to load group messages';
        const isForbidden =
          res.error?.code === 'FORBIDDEN' || /only group members/i.test(msg);
        return { forbidden: isForbidden, error: msg };
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Unable to load group messages',
        };
      }
    },
    [user],
  );

  const sendGroupMessage = useCallback(
    async (
      groupId: string,
      input: string | SendChatMessagePayload,
    ): Promise<GroupMessageDto | null> => {
      const payload: SendChatMessagePayload =
        typeof input === 'string' ? { type: 'TEXT', text: input.trim() } : input;
      if (!currentUser || !apiClient.groups?.sendMessage) return null;
      if ((payload.type || 'TEXT') === 'TEXT' && !(payload.text || '').trim()) return null;
      try {
        const res = await apiClient.groups.sendMessage(
          groupId,
          typeof input === 'string' ? input.trim() : payload,
        );
        if (res.success && res.data) {
          const msg = res.data;
          setGroupMessagesById((prev) => {
            const existing = prev[groupId] || [];
            if (existing.some((m) => m.id === msg.id)) return prev;
            return { ...prev, [groupId]: [...existing, msg] };
          });
          setGroupConversations((prev) =>
            sortGroups(
              prev.map((g) =>
                g.id === groupId
                  ? {
                      ...g,
                      lastMessage: getMessagePreviewText(msg),
                      lastMessageAt: msg.createdAt,
                      lastMessageSenderId: msg.senderId,
                      updatedAt: msg.createdAt,
                    }
                  : g,
              ),
            ),
          );
          return msg;
        }
        return null;
      } catch (err) {
        console.log('[MessageRequestProvider] Failed to send group message:', err);
        return null;
      }
    },
    [currentUser],
  );

  const value = useMemo<MessageRequestContextValue>(
    () => ({
      currentUser,
      requests: pendingIncoming,
      incomingPendingRequests: pendingIncoming,
      acceptedChats,
      isLoadingConversations,
      conversationsError,
      refreshConversations: fetchConversations,
      groupConversations,
      isLoadingGroups,
      groupsError,
      unreadGroupIds,
      refreshGroups: fetchGroups,
      upsertGroupConversation,
      removeGroupConversation,
      markGroupRead,
      getGroupMessages,
      refreshGroupMessages,
      sendGroupMessage,
      getPeerForChat,
      getRequestState,
      getAcceptedChatByUser,
      getAcceptedChatByParam,
      refreshStatusWithUser,
      refreshMessages,
      sendMessageRequest,
      acceptRequest,
      rejectRequest,
      markChatRead,
      markAllChatsRead,
      isMarkingAllRead,
      setActiveConversation,
      getDirectMessages,
      sendDirectMessage,
      sharePostToChats,
      voteChatPoll,
    }),
    [
      currentUser,
      pendingIncoming,
      acceptedChats,
      isLoadingConversations,
      conversationsError,
      fetchConversations,
      groupConversations,
      isLoadingGroups,
      groupsError,
      unreadGroupIds,
      fetchGroups,
      upsertGroupConversation,
      removeGroupConversation,
      markGroupRead,
      getGroupMessages,
      refreshGroupMessages,
      sendGroupMessage,
      getPeerForChat,
      getRequestState,
      getAcceptedChatByUser,
      getAcceptedChatByParam,
      refreshStatusWithUser,
      refreshMessages,
      sendMessageRequest,
      acceptRequest,
      rejectRequest,
      markChatRead,
      markAllChatsRead,
      isMarkingAllRead,
      setActiveConversation,
      getDirectMessages,
      sendDirectMessage,
      sharePostToChats,
      voteChatPoll,
    ],
  );

  return (
    <MessageRequestContext.Provider value={value}>
      {children}
    </MessageRequestContext.Provider>
  );
}

export function useMessageRequests(): MessageRequestContextValue {
  const ctx = useContext(MessageRequestContext);
  if (!ctx) {
    throw new Error('useMessageRequests must be used within a MessageRequestProvider');
  }
  return ctx;
}
