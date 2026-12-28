'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { SocketEvents, type GroupDto } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { useSocket } from '@/providers/socket-provider';
import { useMessageRequests } from '@/providers/message-request-provider';
import { GroupDetailsPanel } from '@/components/groups/group-details-panel';
import { ToastBanner } from '@/components/ui/toast-banner';

export default function GroupDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const groupId = params?.id;
  const { socket } = useSocket();
  const { currentUser } = useMessageRequests();

  const [group, setGroup] = useState<GroupDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const loadGroup = useCallback(async () => {
    if (!groupId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await apiClient.groups.getById(groupId);
      if (res.success && res.data) {
        setGroup(res.data);
      } else {
        setError(res.error?.message || 'Failed to load group details');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load group details');
    } finally {
      setIsLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  useEffect(() => {
    if (!socket || !groupId) return;

    const handleUpdated = (payload: GroupDto) => {
      if (payload?.id === groupId) {
        setGroup((prev) => (prev ? { ...prev, ...payload } : payload));
      }
    };
    const handleMemberJoined = (payload: { groupId: string; memberCount: number }) => {
      if (payload?.groupId === groupId) {
        loadGroup();
      }
    };
    const handleMemberLeft = (payload: { groupId: string; userId: string }) => {
      if (payload?.groupId !== groupId) return;
      if (currentUser && payload.userId === currentUser.id) {
        router.push('/social');
      } else {
        loadGroup();
      }
    };
    const handleMemberRemoved = (payload: { groupId: string; userId: string }) => {
      if (payload?.groupId !== groupId) return;
      if (currentUser && payload.userId === currentUser.id) {
        router.push('/social');
      } else {
        loadGroup();
      }
    };
    const handleRoleUpdated = (payload: {
      groupId: string;
      userId: string;
      role: 'ADMIN' | 'MEMBER';
    }) => {
      if (payload?.groupId !== groupId) return;
      setGroup((prev) =>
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
  }, [socket, groupId, currentUser, router, loadGroup]);

  return (
    <div className="min-h-[100dvh] h-[100dvh] w-full flex flex-col bg-white">
      {toastMessage && (
        <ToastBanner
          message={toastMessage}
          icon={<Check className="w-3.5 h-3.5 text-emerald-400 stroke-[2.5] shrink-0" />}
        />
      )}

      <GroupDetailsPanel
        group={group}
        isLoading={isLoading}
        error={error}
        mode="page"
        onClose={() => router.push(`/chat/group/${groupId}`)}
        onRetry={loadGroup}
        onGroupUpdated={(updated) => setGroup(updated)}
        onLeftGroup={() => router.push('/social')}
        onDeletedGroup={() => router.push('/social')}
        onToast={showToast}
      />
    </div>
  );
}
