'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Eye, X } from 'lucide-react';
import type { AdminVerificationItemDto, VerificationStatusType } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { AdminModal, AdminToast } from '@/components/admin/admin-modal';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { Spinner } from '@/components/ui/spinner';
import { ButtonLoader, TableSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

const STATUS_TABS: VerificationStatusType[] = ['PENDING', 'APPROVED', 'REJECTED'];

const STATUS_BADGE: Record<VerificationStatusType, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

export default function AdminVerificationsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<VerificationStatusType>('PENDING');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [inspecting, setInspecting] = useState<AdminVerificationItemDto | null>(null);
  const [rejecting, setRejecting] = useState<AdminVerificationItemDto | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'verifications', { status, page }],
    queryFn: () => apiClient.admin.listVerifications({ status, page, limit }),
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);

  const items = data?.success && data.data ? data.data.items : [];
  const total = data?.success && data.data ? data.data.total : 0;
  const hasMore = data?.success && data.data ? data.data.hasMore : false;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'verifications'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
  };

  const approveMutation = useMutation({
    mutationFn: (id: string) => apiClient.admin.approveVerification(id),
    onMutate: (id) => setApprovingId(id),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to approve request', type: 'error' });
        return;
      }
      setToast({ message: 'Verification approved! Verified badge granted.', type: 'success' });
      setInspecting(null);
      invalidate();
    },
    onSettled: () => setApprovingId(null),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiClient.admin.rejectVerification(id, reason),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to reject request', type: 'error' });
        return;
      }
      setToast({ message: 'Verification rejected', type: 'success' });
      setRejecting(null);
      setRejectionReason('');
      setInspecting(null);
      invalidate();
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Identity Verifications</h2>
          <p className="text-sm text-slate-500">
            Review submitted identity documents and approve or reject verified badge requests.
          </p>
        </div>
        <AdminRefreshingBadge show={isFetching && !isLoading} />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => {
              setStatus(tab);
              setPage(1);
            }}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              status === tab
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load verification requests"
          message={data?.error?.message || 'Could not retrieve verification requests.'}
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
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Legal Name</th>
                <th className="px-4 py-3">Category / Doc</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Submitted</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {hasError && items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Unable to display verification requests.
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No {status.toLowerCase()} verification requests.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const isApproving = approvingId === item.id;
                  return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{item.user.name}</div>
                      <div className="text-xs text-slate-500">
                        @{item.user.username || 'unknown'} · {item.user.email}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-800">{item.legalName}</td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-slate-800">{item.category}</div>
                      <div className="text-[11px] text-slate-500">{item.documentType}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[item.status]}`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspecting(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                        {item.status === 'PENDING' ? (
                          <>
                            <button
                              type="button"
                              disabled={isApproving}
                              aria-busy={isApproving || undefined}
                              onClick={() => approveMutation.mutate(item.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {isApproving ? <Spinner size="xs" tone="white" label="Approving" /> : <Check className="h-3.5 w-3.5" />}
                              {isApproving ? 'Approving...' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              disabled={isApproving}
                              onClick={() => {
                                setRejecting(item);
                                setRejectionReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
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
        <AdminPagination
          page={page}
          limit={limit}
          total={total}
          hasMore={hasMore}
          onPageChange={setPage}
        />
      </div>

      {/* Inspect Modal */}
      <AdminModal
        open={Boolean(inspecting)}
        title="Inspect Verification Request"
        description={`${inspecting?.user.name} (@${inspecting?.user.username || 'unknown'})`}
        onClose={() => setInspecting(null)}
        maxWidthClass="max-w-xl"
      >
        {inspecting ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 border border-slate-200">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Legal Name</div>
                <div className="font-medium text-slate-900">{inspecting.legalName}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Category</div>
                <div className="font-medium text-slate-900">{inspecting.category}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Document Type</div>
                <div className="font-medium text-slate-900">{inspecting.documentType}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Status</div>
                <div className="font-medium text-slate-900">{inspecting.status}</div>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700 mb-1">Submitted Document</div>
              <a
                href={inspecting.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline break-all"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                {inspecting.documentUrl}
              </a>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700 mb-1">Additional Info</div>
              <p className="rounded-lg border border-slate-200 bg-white p-3 text-slate-700">
                {inspecting.additionalInfo || 'No additional information provided.'}
              </p>
            </div>

            {inspecting.rejectionReason ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                <div className="text-xs font-semibold">Rejection Reason</div>
                <p className="mt-1 text-sm">{inspecting.rejectionReason}</p>
              </div>
            ) : null}

            {inspecting.status === 'PENDING' ? (
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setRejecting(inspecting);
                    setRejectionReason('');
                  }}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={approvingId === inspecting.id}
                  aria-busy={approvingId === inspecting.id || undefined}
                  onClick={() => approveMutation.mutate(inspecting.id)}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {approvingId === inspecting.id ? (
                    <ButtonLoader label="Approving..." size="sm" tone="white" />
                  ) : (
                    'Approve'
                  )}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </AdminModal>

      {/* Reject Modal */}
      <AdminModal
        open={Boolean(rejecting)}
        title="Reject Verification Request"
        description={`Provide a clear reason for rejecting ${rejecting?.user.name}'s request.`}
        onClose={() => setRejecting(null)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rejecting || !rejectionReason.trim()) return;
            rejectMutation.mutate({ id: rejecting.id, reason: rejectionReason.trim() });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Rejection Reason *
            </label>
            <textarea
              required
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g. Document image is blurry or expired."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejecting(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rejectMutation.isPending || !rejectionReason.trim()}
              aria-busy={rejectMutation.isPending || undefined}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {rejectMutation.isPending ? (
                <ButtonLoader label="Rejecting..." size="sm" tone="white" />
              ) : (
                'Confirm Reject'
              )}
            </button>
          </div>
        </form>
      </AdminModal>

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
