'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio, StopCircle, Users } from 'lucide-react';
import type { AdminLiveSessionDto, LiveStatus } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { AdminToast, ConfirmDialog } from '@/components/admin/admin-modal';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { TableSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

export default function AdminLivePage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'' | LiveStatus>('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const [endingSession, setEndingSession] = useState<AdminLiveSessionDto | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'live', { statusFilter, page }],
    queryFn: () =>
      apiClient.admin.listLive({
        status: statusFilter || undefined,
        page,
        limit,
      }),
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);

  const sessions = data?.success && data.data ? data.data.items : [];
  const total = data?.success && data.data ? data.data.total : 0;
  const hasMore = data?.success && data.data ? data.data.hasMore : false;

  const endMutation = useMutation({
    mutationFn: (liveId: string) => apiClient.live.end(liveId),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to end live stream', type: 'error' });
        return;
      }
      setToast({ message: 'Live stream ended', type: 'success' });
      setEndingSession(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'live'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Live Streams</h2>
          <p className="text-sm text-slate-500">
            Monitor active and recent broadcasts. Force-end streams that violate guidelines.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <AdminRefreshingBadge show={isFetching && !isLoading} label="Updating..." />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | LiveStatus);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">All Streams</option>
            <option value="LIVE">Live Now</option>
            <option value="ENDED">Ended</option>
          </select>
        </div>
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load live sessions"
          message={data?.error?.message || 'Could not retrieve live stream sessions.'}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Title / Room</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Viewers</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {hasError && sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Unable to display live sessions.
                  </td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No live sessions found.
                  </td>
                </tr>
              ) : (
                sessions.map((session) => (
                  <tr key={session.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{session.host.name}</div>
                      <div className="text-xs text-slate-500">
                        @{session.host.username || 'unknown'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm text-slate-900">
                        {session.title || <span className="italic text-slate-400">Untitled stream</span>}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {session.roomName} · {session.provider}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          session.status === 'LIVE'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {session.status === 'LIVE' ? <Radio className="h-3 w-3 animate-pulse" /> : null}
                        {session.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-slate-400" />
                        {session.viewerCount} live (peak {session.peakViewerCount})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(session.startedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {session.status === 'LIVE' ? (
                        <button
                          type="button"
                          onClick={() => setEndingSession(session)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          Force End Stream
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Ended {session.endedAt ? new Date(session.endedAt).toLocaleTimeString() : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        )}
        <AdminPagination
          page={page}
          limit={limit}
          total={total}
          hasMore={hasMore}
          onPageChange={setPage}
        />
      </div>

      <ConfirmDialog
        open={Boolean(endingSession)}
        title="Force End Live Stream"
        message={`Immediately terminate @${endingSession?.host.username || 'host'}'s live broadcast?`}
        confirmLabel="Force End Stream"
        isPending={endMutation.isPending}
        onConfirm={() => endingSession && endMutation.mutate(endingSession.id)}
        onClose={() => setEndingSession(null)}
      />

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
