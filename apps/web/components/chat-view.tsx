'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  Check,
  Users,
  MessageCircle,
  Loader2,
  AlertCircle,
  Info,
  Phone,
  Video,
} from 'lucide-react';
import {
  SocketEvents,
  type CallType,
  type GroupCallDto,
  type GroupCallEndedPayload,
  type GroupCallStartedPayload,
  type GroupCallUpdatedPayload,
  type GroupDto,
  type SendChatMessagePayload,
} from '@social/types';
import { ToastBanner } from '@/components/ui/toast-banner';
import { Spinner } from '@/components/ui/spinner';
import { SectionLoader } from '@/components/ui/loader';
import { UserAvatar } from '@/components/ui/user-avatar';
import { GroupDetailsPanel } from '@/components/groups/group-details-panel';
import { ChatMessageBubble } from '@/components/chat/chat-message-bubble';
import { MessageComposer } from '@/components/chat/message-composer';
import { GroupCallMemberSelectModal } from '@/components/call/group-call-member-select-modal';
import { ActiveGroupCallBanner } from '@/components/call/active-group-call-banner';
import { useNavigation } from '@/providers/navigation-provider';
import { useMessageRequests } from '@/providers/message-request-provider';
import { useSocket } from '@/providers/socket-provider';
import { useCall } from '@/providers/call-provider';
import { apiClient } from '@/lib/api-client';
import { formatRelativeTime } from '@/types/post';

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U'
  );
}

interface ChatViewProps {
  chatId?: string;
  groupId?: string;
}

export function ChatView({ chatId, groupId }: ChatViewProps) {
  const isGroupMode = Boolean(groupId);
  const router = useRouter();
  const { startNavigation } = useNavigation();
  const { socket } = useSocket();
  const {
    startCall,
    phase: callPhase,
    groupCall,
    groupCallPhase,
    startGroupCall,
    joinGroupCall,
    setGroupMinimized,
  } = useCall();
  const isCallBusy =
    callPhase !== 'idle' ||
    (groupCallPhase !== 'idle' && groupCallPhase !== 'ended' && groupCallPhase !== 'failed');
  const {
    currentUser,
    acceptedChats,
    isLoadingConversations,
    groupConversations,
    isLoadingGroups,
    unreadGroupIds,
    getPeerForChat,
    getAcceptedChatByParam,
    getDirectMessages,
    refreshMessages,
    sendDirectMessage,
    markChatRead,
    getGroupMessages,
    refreshGroupMessages,
    sendGroupMessage,
    markGroupRead,
    upsertGroupConversation,
    removeGroupConversation,
    voteChatPoll,
    setActiveConversation,
  } = useMessageRequests();

  const [isSending, setIsSending] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [groupDetail, setGroupDetail] = useState<GroupDto | null>(null);
  const [isLoadingGroupDetail, setIsLoadingGroupDetail] = useState(false);
  const [groupAccessError, setGroupAccessError] = useState<{
    forbidden?: boolean;
    message: string;
  } | null>(null);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [isJoiningOrLeaving, setIsJoiningOrLeaving] = useState(false);
  const [activeGroupCallBanner, setActiveGroupCallBanner] = useState<GroupCallDto | null>(null);
  const [memberSelectCallType, setMemberSelectCallType] = useState<CallType | null>(null);
  const [isStartingGroupCall, setIsStartingGroupCall] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2400);
  };

  // Resolve active direct conversation (accepted only)
  const acceptedChat = useMemo(() => {
    if (isGroupMode) return null;
    if (chatId) return getAcceptedChatByParam(chatId);
    return acceptedChats[0] || null;
  }, [isGroupMode, chatId, getAcceptedChatByParam, acceptedChats]);

  const acceptedPeer = acceptedChat ? getPeerForChat(acceptedChat) : null;

  // Resolve active group conversation
  const activeGroupFromList = useMemo(() => {
    if (!isGroupMode || !groupId) return null;
    return groupConversations.find((g) => g.id === groupId) || null;
  }, [isGroupMode, groupId, groupConversations]);

  const activeGroup = groupDetail && groupDetail.id === groupId ? groupDetail : activeGroupFromList;

  // Register currently open conversation so live incoming messages mark as read only while visible
  useEffect(() => {
    if (isGroupMode && groupId) {
      setActiveConversation({ kind: 'group', id: groupId });
      return () => setActiveConversation(null);
    }
    if (!isGroupMode && acceptedChat) {
      setActiveConversation({ kind: 'direct', id: acceptedChat.id });
      return () => setActiveConversation(null);
    }
    setActiveConversation(null);
    return undefined;
  }, [isGroupMode, groupId, acceptedChat?.id, setActiveConversation]);

  // Load direct chat messages and mark read after loading (only while tab is visible)
  useEffect(() => {
    if (isGroupMode || !acceptedChat) return;
    let cancelled = false;
    refreshMessages(acceptedChat.pairKey).then(() => {
      if (cancelled) return;
      const isVisible =
        typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
      if (isVisible) {
        markChatRead(acceptedChat.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isGroupMode, acceptedChat?.id, acceptedChat?.pairKey, markChatRead, refreshMessages]);

  // Load group details & message history
  const reloadGroupDetail = React.useCallback(async () => {
    if (!isGroupMode || !groupId) return;
    setIsLoadingGroupDetail(true);
    setGroupAccessError(null);
    try {
      const detailRes = await apiClient.groups.getById(groupId);
      if (detailRes.success && detailRes.data) {
        setGroupDetail(detailRes.data);
        if (detailRes.data.isMember) {
          upsertGroupConversation(detailRes.data);
          const msgRes = await refreshGroupMessages(groupId);
          if (msgRes.forbidden) {
            setGroupAccessError({
              forbidden: true,
              message: msgRes.error || 'Only group members can view messages.',
            });
          } else if (msgRes.error) {
            setGroupAccessError({ message: msgRes.error });
          } else {
            const isVisible =
              typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
            if (isVisible) {
              markGroupRead(groupId);
            }
          }
        } else {
          setGroupAccessError({
            forbidden: true,
            message: 'Join this group to view and send messages.',
          });
        }
      } else {
        setGroupDetail(null);
        setGroupAccessError({
          message: detailRes.error?.message || 'Group not found.',
        });
      }
    } catch (err) {
      setGroupAccessError({
        message: err instanceof Error ? err.message : 'Unable to load group.',
      });
    } finally {
      setIsLoadingGroupDetail(false);
    }
  }, [isGroupMode, groupId, markGroupRead, refreshGroupMessages, upsertGroupConversation]);

  useEffect(() => {
    if (!isGroupMode || !groupId) return;
    reloadGroupDetail();
  }, [isGroupMode, groupId, reloadGroupDetail]);

  // Re-mark open conversation as read when the user returns to a hidden tab
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (isGroupMode && groupId && activeGroup?.isMember) {
        markGroupRead(groupId);
      } else if (!isGroupMode && acceptedChat) {
        markChatRead(acceptedChat.id);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isGroupMode, groupId, activeGroup?.isMember, acceptedChat?.id, markChatRead, markGroupRead]);

  // Load active group call banner & sync via Socket.IO
  useEffect(() => {
    if (!isGroupMode || !groupId || !activeGroup?.isMember) {
      setActiveGroupCallBanner(null);
      return;
    }
    let cancelled = false;
    apiClient.groupCalls
      .getActiveForGroup(groupId)
      .then((res) => {
        if (!cancelled && res.success) {
          setActiveGroupCallBanner(res.data || null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isGroupMode, groupId, activeGroup?.isMember]);

  useEffect(() => {
    if (!isGroupMode || !groupId || !socket) return;

    const handleCallStarted = (payload: GroupCallStartedPayload) => {
      if (payload?.groupId !== groupId) return;
      apiClient.groupCalls
        .getActiveForGroup(groupId)
        .then((res) => {
          if (res.success) setActiveGroupCallBanner(res.data || null);
        })
        .catch(() => {});
    };

    const handleCallUpdated = (payload: GroupCallUpdatedPayload) => {
      if (payload?.groupId !== groupId) return;
      setActiveGroupCallBanner((prev) =>
        prev && prev.id === payload.callId
          ? {
              ...prev,
              status: payload.status,
              type: payload.type,
              activeParticipantCount: payload.activeParticipantCount,
            }
          : prev,
      );
    };

    const handleCallEnded = (payload: GroupCallEndedPayload) => {
      if (payload?.groupId !== groupId) return;
      setActiveGroupCallBanner((prev) => (prev?.id === payload.callId ? null : prev));
    };

    socket.on(SocketEvents.GROUP_CALL_STARTED, handleCallStarted);
    socket.on(SocketEvents.GROUP_CALL_UPDATED, handleCallUpdated);
    socket.on(SocketEvents.GROUP_CALL_ENDED, handleCallEnded);

    return () => {
      socket.off(SocketEvents.GROUP_CALL_STARTED, handleCallStarted);
      socket.off(SocketEvents.GROUP_CALL_UPDATED, handleCallUpdated);
      socket.off(SocketEvents.GROUP_CALL_ENDED, handleCallEnded);
    };
  }, [isGroupMode, groupId, socket]);

  // Keep active group header & details synced in real time
  useEffect(() => {
    if (!isGroupMode || !groupId || !socket) return;

    const handleUpdated = (payload: GroupDto) => {
      if (payload?.id === groupId) {
        setGroupDetail((prev) => (prev ? { ...prev, ...payload } : payload));
      }
    };
    const handleMemberJoined = (payload: { groupId: string; memberCount: number }) => {
      if (payload?.groupId === groupId) reloadGroupDetail();
    };
    const handleMemberLeft = (payload: { groupId: string; userId: string }) => {
      if (payload?.groupId !== groupId) return;
      if (currentUser && payload.userId === currentUser.id) {
        setShowGroupInfo(false);
        setGroupAccessError({
          forbidden: true,
          message: 'You left this group. Your message history is preserved if you rejoin.',
        });
      } else {
        reloadGroupDetail();
      }
    };
    const handleMemberRemoved = (payload: { groupId: string; userId: string }) => {
      if (payload?.groupId !== groupId) return;
      if (currentUser && payload.userId === currentUser.id) {
        setShowGroupInfo(false);
        setGroupDetail((prev) => (prev ? { ...prev, isMember: false } : prev));
        setGroupAccessError({
          forbidden: true,
          message: 'You were removed from this group by an admin.',
        });
        showToast('You were removed from this group');
      } else {
        reloadGroupDetail();
      }
    };
    const handleRoleUpdated = (payload: {
      groupId: string;
      userId: string;
      role: 'ADMIN' | 'MEMBER';
    }) => {
      if (payload?.groupId !== groupId) return;
      setGroupDetail((prev) =>
        prev && Array.isArray(prev.members)
          ? {
              ...prev,
              members: prev.members.map((m) =>
                m.userId === payload.userId ? { ...m, role: payload.role } : m,
              ),
            }
          : prev,
      );
    };
    const handleDeleted = (payload: { groupId: string }) => {
      if (payload?.groupId === groupId) {
        setShowGroupInfo(false);
        showToast('This group was deleted');
        router.push('/social');
      }
    };

    socket.on(SocketEvents.GROUP_UPDATED, handleUpdated);
    socket.on(SocketEvents.GROUP_MEMBER_JOINED, handleMemberJoined);
    socket.on(SocketEvents.GROUP_MEMBER_LEFT, handleMemberLeft);
    socket.on(SocketEvents.GROUP_MEMBER_REMOVED, handleMemberRemoved);
    socket.on(SocketEvents.GROUP_MEMBER_ROLE_UPDATED, handleRoleUpdated);
    socket.on(SocketEvents.GROUP_DELETED, handleDeleted);

    return () => {
      socket.off(SocketEvents.GROUP_UPDATED, handleUpdated);
      socket.off(SocketEvents.GROUP_MEMBER_JOINED, handleMemberJoined);
      socket.off(SocketEvents.GROUP_MEMBER_LEFT, handleMemberLeft);
      socket.off(SocketEvents.GROUP_MEMBER_REMOVED, handleMemberRemoved);
      socket.off(SocketEvents.GROUP_MEMBER_ROLE_UPDATED, handleRoleUpdated);
      socket.off(SocketEvents.GROUP_DELETED, handleDeleted);
    };
  }, [isGroupMode, groupId, socket, currentUser, router, reloadGroupDetail]);

  const handleOpenGroupDetails = () => {
    if (!isGroupMode || !groupId) return;
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      router.push(`/chat/group/${groupId}/details`);
      return;
    }
    setShowGroupInfo((prev) => !prev);
  };

  const directMessages = acceptedChat ? getDirectMessages(acceptedChat.pairKey) : [];
  const groupMessages = isGroupMode && groupId ? getGroupMessages(groupId) : [];

  const activeMessageCount = isGroupMode ? groupMessages.length : directMessages.length;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessageCount]);

  const handleSendPayload = async (payload: SendChatMessagePayload): Promise<boolean> => {
    if (isSending) return false;
    setIsSending(true);
    try {
      if (isGroupMode && groupId) {
        const sent = await sendGroupMessage(groupId, payload);
        return Boolean(sent);
      }
      if (acceptedChat) {
        const sent = await sendDirectMessage(acceptedChat.pairKey, payload);
        return Boolean(sent);
      }
      return false;
    } finally {
      setIsSending(false);
    }
  };

  const handleJoinGroup = async () => {
    if (!groupId || isJoiningOrLeaving) return;
    setIsJoiningOrLeaving(true);
    try {
      const res = await apiClient.groups.join(groupId);
      if (res.success && res.data) {
        setGroupDetail(res.data);
        upsertGroupConversation(res.data);
        setGroupAccessError(null);
        await refreshGroupMessages(groupId);
        showToast(`Joined ${res.data.name}`);
      } else {
        showToast(res.error?.message || 'Could not join group');
      }
    } finally {
      setIsJoiningOrLeaving(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!groupId || isJoiningOrLeaving) return;
    setIsJoiningOrLeaving(true);
    try {
      const res = await apiClient.groups.leave(groupId);
      if (res.success && res.data) {
        setGroupDetail(res.data);
        removeGroupConversation(groupId);
        setShowGroupInfo(false);
        setGroupAccessError({
          forbidden: true,
          message: 'You left this group. Your message history is preserved if you rejoin.',
        });
        showToast(`Left ${res.data.name}`);
      } else {
        showToast(res.error?.message || 'Could not leave group');
      }
    } finally {
      setIsJoiningOrLeaving(false);
    }
  };

  // Header metadata
  const headerName = isGroupMode
    ? activeGroup?.name || 'Group'
    : acceptedPeer?.displayName || acceptedPeer?.username || 'Messages';
  const headerAvatar = isGroupMode ? activeGroup?.imageUrl : acceptedPeer?.avatar;
  const headerSubtitle = isGroupMode
    ? activeGroup
      ? `${activeGroup.memberCount} ${activeGroup.memberCount === 1 ? 'member' : 'members'}`
      : ''
    : acceptedPeer
      ? `@${acceptedPeer.username}`
      : '';

  const totalSidebarCount = acceptedChats.length + groupConversations.length;
  const isWaitingForDirect = !isGroupMode && !acceptedChat && isLoadingConversations;
  const isWaitingForGroup = isGroupMode && isLoadingGroupDetail && !activeGroup;

  return (
    <div className="min-h-[100dvh] h-[100dvh] w-full bg-slate-100 md:p-4 lg:p-6 flex items-stretch justify-center select-none overflow-hidden">
      {toastMessage && (
        <ToastBanner
          message={toastMessage}
          icon={<Check className="w-3.5 h-3.5 text-emerald-400 stroke-[2.5] shrink-0" />}
        />
      )}

      <div className="w-full max-w-[1200px] h-full bg-white md:rounded-3xl md:border md:border-slate-200/80 md:shadow-card flex overflow-hidden">
        {/* Left Conversation Sidebar (Real Accepted DMs + Joined Groups) */}
        <aside className="hidden md:flex flex-col w-72 lg:w-80 shrink-0 border-r border-slate-100 bg-white">
          <div className="h-14 px-4 border-b border-slate-100 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  startNavigation('/social');
                  router.push('/social');
                }}
                className="p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-full transition"
                aria-label="Back to Social"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h2 className="font-bold text-base text-slate-900">Messages</h2>
            </div>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
              {totalSidebarCount}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-4">
            {/* Accepted Direct Chats */}
            <div>
              <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Direct Chats
              </p>
              {isLoadingConversations && acceptedChats.length === 0 ? (
                <div className="px-2.5 py-3 text-xs text-slate-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading chats...</span>
                </div>
              ) : acceptedChats.length === 0 ? (
                <p className="px-2.5 py-2 text-[11px] text-slate-400">
                  No accepted conversations yet.
                </p>
              ) : (
                <div className="space-y-1">
                  {acceptedChats.map((chat) => {
                    const peer = getPeerForChat(chat);
                    const name = peer.displayName || peer.username || 'User';
                    const isSelected = !isGroupMode && acceptedChat?.id === chat.id;
                    const isUnread = Boolean(
                      chat.hasUnread ||
                        (chat.unreadCount ?? 0) > 0 ||
                        (currentUser &&
                          chat.unreadBy.some((id) => id.toLowerCase() === currentUser.id.toLowerCase())),
                    );
                    return (
                      <Link
                        key={chat.id}
                        href={`/chat/${peer.id}`}
                        className={`flex items-center gap-3 p-2.5 rounded-2xl transition-colors ${
                          isSelected ? 'bg-blue-50/90 text-blue-950' : 'hover:bg-slate-50 text-slate-900'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <div className="w-10 h-10 rounded-full overflow-hidden border border-slate-100">
                            <UserAvatar
                              src={peer.avatar}
                              name={name}
                              alt={name}
                              size={40}
                              fallbackClassName="bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] text-white text-xs"
                            />
                          </div>
                          {isUnread && (
                            <span
                              aria-label="Unread messages"
                              className="w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white absolute -top-0.5 -left-0.5 z-10 shadow-xs"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold truncate">{name}</span>
                            {chat.lastMessageAt && (
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {formatRelativeTime(chat.lastMessageAt)}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500 truncate block">
                            {chat.lastMessage || 'Message request accepted'}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Joined Group Conversations */}
            <div>
              <div className="px-2.5 pb-1.5 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Groups
                </p>
                <Link
                  href="/groups/new"
                  className="text-[10px] font-semibold text-blue-600 hover:underline"
                >
                  + New
                </Link>
              </div>
              {isLoadingGroups && groupConversations.length === 0 ? (
                <div className="px-2.5 py-3 text-xs text-slate-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading groups...</span>
                </div>
              ) : groupConversations.length === 0 ? (
                <p className="px-2.5 py-2 text-[11px] text-slate-400">
                  No joined groups yet.
                </p>
              ) : (
                <div className="space-y-1">
                  {groupConversations.map((group) => {
                    const isSelected = isGroupMode && groupId === group.id;
                    const isUnread = Boolean(
                      group.hasUnread || (group.unreadCount ?? 0) > 0 || unreadGroupIds.includes(group.id),
                    );
                    return (
                      <Link
                        key={group.id}
                        href={`/chat/group/${group.id}`}
                        className={`flex items-center gap-3 p-2.5 rounded-2xl transition-colors ${
                          isSelected ? 'bg-blue-50/90 text-blue-950' : 'hover:bg-slate-50 text-slate-900'
                        }`}
                      >
                        <div className="relative shrink-0">
                          {group.imageUrl ? (
                            <div className="w-10 h-10 rounded-xl overflow-hidden border border-slate-100">
                              <UserAvatar
                                src={group.imageUrl}
                                name={group.name}
                                alt={group.name}
                                size={40}
                                fallbackClassName="bg-gradient-to-tr from-indigo-500 to-purple-600 text-white text-xs"
                              />
                            </div>
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-500 to-blue-600 flex items-center justify-center text-white font-bold text-xs">
                              {getInitials(group.name)}
                            </div>
                          )}
                          <span className="w-4 h-4 rounded-full bg-indigo-600 text-white border-2 border-white flex items-center justify-center absolute -bottom-1 -right-1">
                            <Users className="w-2 h-2" />
                          </span>
                          {isUnread && (
                            <span
                              aria-label="Unread messages"
                              className="w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white absolute -top-0.5 -left-0.5 z-10 shadow-xs"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold truncate">{group.name}</span>
                            {group.lastMessageAt && (
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {formatRelativeTime(group.lastMessageAt)}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500 truncate block">
                            {group.lastMessage || `${group.memberCount} members`}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Main Active Conversation Pane */}
        <div className="flex-1 min-w-0 flex flex-col h-full bg-[#f8fafc] overflow-hidden">
          {/* Header */}
          <header className="w-full h-14 px-3 sm:px-4 bg-white border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 shadow-xs z-30">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  startNavigation('/social');
                  router.push('/social');
                }}
                className="p-1 -ml-1 text-slate-700 hover:text-slate-900 active:scale-95 rounded-full transition md:hidden shrink-0"
                aria-label="Back to Social"
              >
                <ChevronLeft className="w-6 h-6 stroke-[2.2]" />
              </button>

              {(isGroupMode ? activeGroup : acceptedPeer) ? (
                isGroupMode ? (
                  <button
                    type="button"
                    onClick={handleOpenGroupDetails}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:opacity-85 active:scale-[0.99] transition rounded-xl py-1"
                    aria-label={`Open ${headerName} details`}
                  >
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl overflow-hidden border border-slate-100 shrink-0">
                      <UserAvatar
                        src={headerAvatar}
                        name={headerName}
                        alt={headerName}
                        size={40}
                        fallbackClassName="bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] text-white text-sm"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <h1 className="font-bold text-sm sm:text-[15px] text-slate-900 truncate">
                        {headerName}
                      </h1>
                      {headerSubtitle && (
                        <span className="text-[11px] text-slate-500 block truncate">
                          {headerSubtitle}
                        </span>
                      )}
                    </div>
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden border border-slate-100 shrink-0">
                      <UserAvatar
                        src={headerAvatar}
                        name={headerName}
                        alt={headerName}
                        size={40}
                        fallbackClassName="bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] text-white text-sm"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/profile/${acceptedPeer?.username || acceptedPeer?.id}`}
                        className="font-bold text-sm sm:text-[15px] text-slate-900 hover:underline truncate block"
                      >
                        {headerName}
                      </Link>
                      {headerSubtitle && (
                        <span className="text-[11px] text-slate-500 block truncate">
                          {headerSubtitle}
                        </span>
                      )}
                    </div>
                  </div>
                )
              ) : (
                <h1 className="font-bold text-sm sm:text-[15px] text-slate-900 truncate">
                  {isGroupMode ? 'Group Chat' : 'Messages'}
                </h1>
              )}
            </div>

            {isGroupMode && activeGroup && (
              <div className="flex items-center gap-1 shrink-0">
                {activeGroup.isMember && (
                  <>
                    <button
                      type="button"
                      disabled={isCallBusy || Boolean(activeGroupCallBanner)}
                      onClick={() => setMemberSelectCallType('VOICE')}
                      className="p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                      aria-label={`Start group voice call in ${activeGroup.name}`}
                      title={
                        activeGroupCallBanner
                          ? 'A call is already active in this group'
                          : 'Group voice call'
                      }
                    >
                      <Phone className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      disabled={isCallBusy || Boolean(activeGroupCallBanner)}
                      onClick={() => setMemberSelectCallType('VIDEO')}
                      className="p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                      aria-label={`Start group video call in ${activeGroup.name}`}
                      title={
                        activeGroupCallBanner
                          ? 'A call is already active in this group'
                          : 'Group video call'
                      }
                    >
                      <Video className="w-5 h-5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleOpenGroupDetails}
                  className={`p-2 rounded-full transition shrink-0 ${
                    showGroupInfo
                      ? 'text-blue-600 bg-blue-50'
                      : 'text-slate-600 hover:text-blue-600 hover:bg-slate-100'
                  }`}
                  aria-label="Group info"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>
            )}

            {!isGroupMode && acceptedChat && acceptedPeer && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isCallBusy}
                  onClick={() =>
                    startCall(
                      acceptedChat.id,
                      {
                        id: acceptedPeer.id,
                        username: acceptedPeer.username,
                        displayName: acceptedPeer.displayName,
                        avatar: acceptedPeer.avatar ?? null,
                      },
                      'VOICE',
                    )
                  }
                  className="p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                  aria-label={`Start voice call with ${acceptedPeer.displayName}`}
                  title="Voice call"
                >
                  <Phone className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={isCallBusy}
                  onClick={() =>
                    startCall(
                      acceptedChat.id,
                      {
                        id: acceptedPeer.id,
                        username: acceptedPeer.username,
                        displayName: acceptedPeer.displayName,
                        avatar: acceptedPeer.avatar ?? null,
                      },
                      'VIDEO',
                    )
                  }
                  className="p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition"
                  aria-label={`Start video call with ${acceptedPeer.displayName}`}
                  title="Video call"
                >
                  <Video className="w-5 h-5" />
                </button>
              </div>
            )}
          </header>

          {isGroupMode && activeGroup?.isMember && activeGroupCallBanner && (
            <ActiveGroupCallBanner
              call={activeGroupCallBanner}
              isJoined={Boolean(groupCall?.id === activeGroupCallBanner.id && groupCallPhase !== 'idle' && groupCallPhase !== 'incoming')}
              isBusyElsewhere={isCallBusy && groupCall?.id !== activeGroupCallBanner.id}
              onJoinOrReturn={() => {
                if (groupCall?.id === activeGroupCallBanner.id && groupCallPhase !== 'idle' && groupCallPhase !== 'incoming') {
                  setGroupMinimized(false);
                } else {
                  joinGroupCall(activeGroupCallBanner.id);
                }
              }}
            />
          )}

          {isGroupMode && activeGroup && memberSelectCallType && currentUser && (
            <GroupCallMemberSelectModal
              groupName={activeGroup.name}
              callType={memberSelectCallType}
              members={activeGroup.members || []}
              currentUserId={currentUser.id}
              isSubmitting={isStartingGroupCall}
              onStart={async (selectedIds) => {
                setIsStartingGroupCall(true);
                try {
                  const ok = await startGroupCall(activeGroup.id, memberSelectCallType, selectedIds);
                  if (ok) {
                    setMemberSelectCallType(null);
                  } else {
                    showToast('Could not start group call');
                  }
                } finally {
                  setIsStartingGroupCall(false);
                }
              }}
              onClose={() => setMemberSelectCallType(null)}
            />
          )}

          {/* Body */}
          {isWaitingForDirect || isWaitingForGroup ? (
            <SectionLoader
              label="Loading conversation..."
              size="md"
              tone="muted"
              className="flex-1"
            />
          ) : isGroupMode && groupAccessError ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-sm w-full bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
                  {groupAccessError.forbidden ? (
                    <Users className="w-6 h-6" />
                  ) : (
                    <AlertCircle className="w-6 h-6" />
                  )}
                </div>
                <h2 className="text-sm font-bold text-slate-900">
                  {activeGroup?.name || 'Group conversation'}
                </h2>
                <p className="text-xs text-slate-500">{groupAccessError.message}</p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  {groupAccessError.forbidden && activeGroup && (
                    <button
                      type="button"
                      onClick={handleJoinGroup}
                      disabled={isJoiningOrLeaving}
                      className="h-9 px-4 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                    >
                      {isJoiningOrLeaving ? 'Joining...' : 'Join Group'}
                    </button>
                  )}
                  <Link
                    href="/social"
                    className="h-9 px-4 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center transition"
                  >
                    Back to Social
                  </Link>
                </div>
              </div>
            </div>
          ) : !isGroupMode && !acceptedChat ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-sm w-full bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <h2 className="text-sm font-bold text-slate-900">
                  {chatId ? 'Conversation unavailable' : 'No accepted conversations yet'}
                </h2>
                <p className="text-xs text-slate-500">
                  {chatId
                    ? 'Only users whose message requests have been accepted appear in your chat list.'
                    : 'Send a message request from a user profile or accept an incoming request to start chatting.'}
                </p>
                <Link
                  href="/social"
                  className="inline-flex items-center h-9 px-4 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  Back to Social
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Messages Scroll Area */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 no-scrollbar bg-slate-50/60">
                {isGroupMode ? (
                  groupMessages.length === 0 ? (
                    <div className="flex justify-center my-8">
                      <div className="max-w-xs text-center bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-xs">
                        <p className="text-xs font-semibold text-slate-800">
                          Welcome to {activeGroup?.name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          No messages yet. Start the conversation with the group!
                        </p>
                      </div>
                    </div>
                  ) : (
                    groupMessages.map((msg) => {
                      const isMe = Boolean(currentUser && msg.senderId === currentUser.id);
                      const senderName =
                        msg.sender?.displayName || msg.sender?.username || 'Member';
                      return (
                        <ChatMessageBubble
                          key={msg.id}
                          message={msg}
                          isMe={isMe}
                          senderName={senderName}
                          senderAvatar={msg.sender?.avatar}
                          showSenderHeader
                          onVotePoll={voteChatPoll}
                        />
                      );
                    })
                  )
                ) : directMessages.length === 0 ? (
                  <div className="flex justify-center my-8">
                    <div className="max-w-xs text-center bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-xs">
                      <p className="text-xs font-semibold text-slate-800">
                        Message request accepted
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        You can now message {headerName} directly. Say hello!
                      </p>
                    </div>
                  </div>
                ) : (
                  directMessages.map((msg) => {
                    const isMe = Boolean(currentUser && msg.senderId === currentUser.id);
                    return (
                      <ChatMessageBubble
                        key={msg.id}
                        message={msg}
                        isMe={isMe}
                        onVotePoll={voteChatPoll}
                      />
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer with Attachments, Polls, Voice & Emoji */}
              <MessageComposer
                placeholder={isGroupMode ? `Message ${headerName}...` : 'Write a message...'}
                isSending={isSending}
                onSendMessage={handleSendPayload}
                onError={showToast}
              />
            </>
          )}
        </div>
        {/* Docked Desktop Group Details Panel */}
        {isGroupMode && showGroupInfo && (
          <div className="hidden lg:flex h-full shrink-0">
            <GroupDetailsPanel
              group={activeGroup}
              isLoading={isLoadingGroupDetail}
              error={groupAccessError && !activeGroup ? groupAccessError.message : null}
              mode="panel"
              onClose={() => setShowGroupInfo(false)}
              onRetry={reloadGroupDetail}
              onGroupUpdated={(updated) => setGroupDetail(updated)}
              onLeftGroup={(left) => {
                setGroupDetail(left);
                setShowGroupInfo(false);
                setGroupAccessError({
                  forbidden: true,
                  message: 'You left this group. Your message history is preserved if you rejoin.',
                });
              }}
              onDeletedGroup={() => {
                setShowGroupInfo(false);
                router.push('/social');
              }}
              onToast={showToast}
            />
          </div>
        )}
      </div>
    </div>
  );
}
