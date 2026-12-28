'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, EyeOff, XCircle } from 'lucide-react';
import type { ReportModerationAction, ReportStatus } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { AdminToast } from '@/components/admin/admin-modal';
import { Spinner } from '@/components/ui/spinner';
import { TableSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

const STATUS_TABS: ReportStatus[] = ['PENDING', 'REVIEWED', 'DISMISSED', 'ACTION_TAKEN'];

const STATUS_BADGE: Record<ReportStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  REVIEWED: 'bg-blue-50 text-blue-700 border-blue-200',
  DISMISSED: 'bg-slate-100 text-slate-600 border-slate-200',
  ACTION_TAKEN: 'bg-red-50 text-red-700 border-red-200',
};

export default function AdminReportsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ReportStatus>('PENDING');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [activeAction, setActiveAction] = useState<{
    id: string;
    nextStatus: Exclude<ReportStatus, 'PENDING'>;
  } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'reports', status],
    queryFn: () => apiClient.reports.list({ status, limit: 50 }),
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);
  const reports = data?.success && data.data ? data.data.items : [];

  const reviewMutation = useMutation({
    mutationFn: ({
      id,
      nextStatus,
      action,
    }: {
      id: string;
      nextStatus: Exclude<ReportStatus, 'PENDING'>;
      action?: ReportModerationAction;
    }) => apiClient.reports.review(id, { status: nextStatus, action: action ?? 'NONE' }),
    onMutate: ({ id, nextStatus }) => {
      setActiveAction({ id, nextStatus });
    },
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to update report', type: 'error' });
        return;
      }
      setToast({ message: 'Report updated', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
    onSettled: () => {
      setActiveAction(null);
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Moderation Reports</h2>
          <p className="text-sm text-slate-500">
            Review reported posts, stories, comments, users, and live streams.
          </p>
        </div>
        <AdminRefreshingBadge show={isFetching && !isLoading} />
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setStatus(tab)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              status === tab
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tab.replace('_', ' ')}
          </button>
        ))}
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load reports"
          message={data?.error?.message || 'Could not retrieve moderation reports.'}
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
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Reported</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {hasError && reports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Unable to display reports.
                  </td>
                </tr>
              ) : reports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No {status.toLowerCase().replace('_', ' ')} reports.
                  </td>
                </tr>
              ) : (
                reports.map((report) => {
                  const isRowBusy = activeAction?.id === report.id;
                  const isDismissing = isRowBusy && activeAction?.nextStatus === 'DISMISSED';
                  const isReviewing = isRowBusy && activeAction?.nextStatus === 'REVIEWED';
                  const isHiding = isRowBusy && activeAction?.nextStatus === 'ACTION_TAKEN';

                  return (
                  <tr key={report.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {report.targetType}
                      </span>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        {report.targetId}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{report.reason}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                      {report.details || <span className="italic text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[report.status]}`}
                      >
                        {report.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(report.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isRowBusy}
                          aria-busy={isDismissing || undefined}
                          onClick={() =>
                            reviewMutation.mutate({
                              id: report.id,
                              nextStatus: 'DISMISSED',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {isDismissing ? <Spinner size="xs" tone="muted" label="Dismissing report" /> : <XCircle className="h-3.5 w-3.5" />}
                          Dismiss
                        </button>
                        <button
                          type="button"
                          disabled={isRowBusy}
                          aria-busy={isReviewing || undefined}
                          onClick={() =>
                            reviewMutation.mutate({
                              id: report.id,
                              nextStatus: 'REVIEWED',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                        >
                          {isReviewing ? <Spinner size="xs" tone="primary" label="Marking reviewed" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          Mark Reviewed
                        </button>
                        {report.targetType !== 'USER' ? (
                          <button
                            type="button"
                            disabled={isRowBusy}
                            aria-busy={isHiding || undefined}
                            onClick={() =>
                              reviewMutation.mutate({
                                id: report.id,
                                nextStatus: 'ACTION_TAKEN',
                                action: 'HIDE_CONTENT',
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isHiding ? <Spinner size="xs" tone="white" label="Hiding content" /> : <EyeOff className="h-3.5 w-3.5" />}
                            Hide Content
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        )}
      </div>

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
