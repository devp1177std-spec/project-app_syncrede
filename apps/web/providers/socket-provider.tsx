'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import {
  FollowerCountUpdatedPayload,
  PostDeletedPayload,
  PostEngagementUpdatedPayload,
  SocketEvents,
  UserGridPostsResponse,
} from '@social/types';
import type { InfiniteData } from '@tanstack/react-query';
import { useAuth } from '@/providers/auth-provider';
import { applyFollowerCountUpdate } from '@/hooks/use-follow-mutation';
import { applyPostEngagementUpdate } from '@/lib/post-engagement-sync';
import { invalidateDiscoverGroups, patchDiscoverGroupCache } from '@/lib/group-sync';
import { auth } from '@/lib/firebase/client';

interface SocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  isConnected: false,
});

function resolveSocketUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000').trim();
  if (typeof window === 'undefined') {
    return configured;
  }

  try {
    const parsed = new URL(configured);
    const isConfiguredLoopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
    const currentHost = window.location.hostname;
    const isBrowserLoopback =
      currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost === '::1';

    if (isConfiguredLoopback && !isBrowserLoopback) {
      // In HTTPS/reverse-proxy production environments, use same-origin instead of preserving :4000
      if (window.location.protocol === 'https:') {
        return window.location.origin;
      }
      parsed.hostname = currentHost;
      parsed.protocol = window.location.protocol;
      return parsed.toString().replace(/\/$/, '');
    }
  } catch {
    // Fall back to configured value
  }

  return configured;
}

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Connect whenever authenticated so global notifications (like message requests)
    // are delivered on every route, including /search and /profile/*
    if (!user) {
      return;
    }

    let cancelled = false;
    let socketInstance: Socket | null = null;

    const connect = async () => {
      let token: string | undefined;
      if (auth.currentUser) {
        try {
          token = await auth.currentUser.getIdToken(false);
        } catch {
          token = undefined;
        }
      }
      if (!token && typeof window !== 'undefined') {
        token = localStorage.getItem('social_auth_token') || undefined;
      }
      if (!token || cancelled) return;

      const { io } = await import('socket.io-client');
      if (cancelled) return;

      const socketUrl = resolveSocketUrl();
      socketInstance = io(socketUrl, {
        withCredentials: true,
        autoConnect: true,
        auth: { token },
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1500,
        transports: ['websocket', 'polling'],
      });

      socketInstance.on('connect', () => {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[SocketProvider] Connected (${socketInstance?.id}) for user ${user.id}`);
        }
        if (!cancelled) setIsConnected(true);
      });

      socketInstance.on('disconnect', (reason) => {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[SocketProvider] Disconnected (${reason}) for user ${user.id}`);
        }
        if (!cancelled) setIsConnected(false);
      });

      socketInstance.on('connect_error', (err) => {
        if (process.env.NODE_ENV !== 'production') {
          console.log(`[SocketProvider] Connect error for user ${user.id}:`, err?.message);
        }
        if (!cancelled) setIsConnected(false);
      });

      socketInstance.on(
        SocketEvents.USER_FOLLOWER_COUNT_UPDATED,
        (payload: FollowerCountUpdatedPayload) => {
          if (!payload || typeof payload.followerCount !== 'number') return;
          applyFollowerCountUpdate(queryClient, payload);
        },
      );

      socketInstance.on(
        SocketEvents.POST_ENGAGEMENT_UPDATED,
        (payload: PostEngagementUpdatedPayload) => {
          if (!payload || !payload.postId) return;
          applyPostEngagementUpdate(queryClient, payload);
          if (typeof payload.commentCount === 'number') {
            void queryClient.invalidateQueries({
              queryKey: ['post-comments', payload.postId],
              refetchType: 'active',
            });
          }
        },
      );

      socketInstance.on(
        SocketEvents.POST_DELETED,
        (payload: PostDeletedPayload) => {
          if (!payload?.postId) return;
          queryClient.setQueriesData<InfiniteData<UserGridPostsResponse, string | undefined>>(
            { queryKey: ['user-posts'] },
            (old) => {
              if (!old) return old;
              let changed = false;
              const nextPages = old.pages.map((page) => {
                const nextItems = page.items.filter((item) => item.id !== payload.postId);
                if (nextItems.length !== page.items.length) {
                  changed = true;
                  return { ...page, items: nextItems };
                }
                return page;
              });
              return changed ? { ...old, pages: nextPages } : old;
            },
          );
          queryClient.removeQueries({ queryKey: ['post-detail', payload.postId] });
          void queryClient.invalidateQueries({ queryKey: ['profile'] });
        },
      );

      socketInstance.on(
        SocketEvents.GROUP_MEMBER_JOINED,
        (payload: { groupId?: string; userId?: string; memberCount?: number }) => {
          if (!payload?.groupId) return;
          patchDiscoverGroupCache(queryClient, payload.groupId, (g) => ({
            ...g,
            ...(typeof payload.memberCount === 'number'
              ? { memberCount: payload.memberCount }
              : {}),
            ...(payload.userId === user.id
              ? { isMember: true, membershipStatus: 'JOINED' as const }
              : {}),
          }));
          invalidateDiscoverGroups(queryClient);
        },
      );

      socketInstance.on(
        SocketEvents.GROUP_MEMBER_LEFT,
        (payload: { groupId?: string; userId?: string; memberCount?: number }) => {
          if (!payload?.groupId) return;
          patchDiscoverGroupCache(queryClient, payload.groupId, (g) => ({
            ...g,
            ...(typeof payload.memberCount === 'number'
              ? { memberCount: payload.memberCount }
              : {}),
            ...(payload.userId === user.id
              ? { isMember: false, membershipStatus: 'NOT_JOINED' as const }
              : {}),
          }));
          invalidateDiscoverGroups(queryClient);
        },
      );

      socketInstance.on(
        SocketEvents.GROUP_MEMBER_REMOVED,
        (payload: { groupId?: string; userId?: string; memberCount?: number }) => {
          if (!payload?.groupId) return;
          patchDiscoverGroupCache(queryClient, payload.groupId, (g) => ({
            ...g,
            ...(typeof payload.memberCount === 'number'
              ? { memberCount: payload.memberCount }
              : {}),
            ...(payload.userId === user.id
              ? { isMember: false, membershipStatus: 'NOT_JOINED' as const }
              : {}),
          }));
          invalidateDiscoverGroups(queryClient);
        },
      );

      socketInstance.on(SocketEvents.GROUP_UPDATED, () => {
        invalidateDiscoverGroups(queryClient);
      });

      socketInstance.on(SocketEvents.GROUP_DELETED, () => {
        invalidateDiscoverGroups(queryClient);
      });

      socketInstance.on(SocketEvents.GROUP_JOIN_REQUEST_RESOLVED, () => {
        invalidateDiscoverGroups(queryClient);
      });

      setSocket(socketInstance);
    };

    connect().catch(() => {});

    return () => {
      cancelled = true;
      if (socketInstance) {
        socketInstance.disconnect();
      }
      setSocket(null);
      setIsConnected(false);
    };
  }, [user?.id, queryClient]);

  return (
    <SocketContext.Provider value={{ socket, isConnected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
