'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Eye, Image as ImageIcon, Search, Trash2, Video } from 'lucide-react';
import type { AdminStoryDto } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { AdminToast, ConfirmDialog } from '@/components/admin/admin-modal';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { AppImage } from '@/components/ui/app-image';
import { CardGridSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';
import { resolveMediaUrl } from '@/lib/media-url';

function formatCountdown(expiresAt: string): string {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`;
}

export default function AdminStoriesPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const [deletingStory, setDeletingStory] = useState<AdminStoryDto | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'stories', { q, page }],
    queryFn: () =>
      apiClient.admin.listStories({
        q: q || undefined,
        page,
        limit,
      }),
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);

  const stories = data?.success && data.data ? data.data.items : [];
  const total = data?.success && data.data ? data.data.total : 0;
  const hasMore = data?.success && data.data ? data.data.hasMore : false;

  const deleteMutation = useMutation({
    mutationFn: (storyId: string) => apiClient.stories.delete(storyId),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to delete story', type: 'error' });
        return;
      }
      setToast({ message: 'Story deleted', type: 'success' });
      setDeletingStory(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'stories'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Active Stories</h2>
          <p className="text-sm text-slate-500">
            Monitor unexpired 24-hour stories and remove violating content.
          </p>
        </div>
        <AdminRefreshingBadge show={isFetching && !isLoading} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(searchInput.trim());
            setPage(1);
          }}
          className="flex max-w-md items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search caption or author..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Search
          </button>
        </form>
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load active stories"
          message={data?.error?.message || 'Could not retrieve active stories.'}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-4">
            <CardGridSkeleton count={4} cardClassName="aspect-[9/12]" />
          </div>
        ) : hasError && stories.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">Unable to display stories.</div>
        ) : stories.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No active stories found.</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4">
            {stories.map((story) => (
              <div
                key={story.id}
                className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
              >
                <div className="relative aspect-[9/12] bg-slate-900 flex items-center justify-center overflow-hidden">
                  {story.mediaUrl ? (
                    story.mediaType === 'VIDEO' ? (
                      <video
                        src={resolveMediaUrl(story.mediaUrl)}
                        className="h-full w-full object-cover"
                        muted
                        playsInline
                      />
                    ) : (
                      <AppImage
                        src={story.mediaUrl}
                        alt={story.caption || 'Story'}
                        showSkeleton
                        objectFit="cover"
                        className="h-full w-full object-cover"
                      />
                    )
                  ) : (
                    <div className="text-slate-300 p-4 text-center text-sm">
                      {story.caption || 'Text Story'}
                    </div>
                  )}
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
                    {story.mediaType === 'VIDEO' ? (
                      <Video className="h-3 w-3" />
                    ) : (
                      <ImageIcon className="h-3 w-3" />
                    )}
                    {story.mediaType}
                  </span>
                  <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-amber-200">
                    <Clock className="h-3 w-3" />
                    {formatCountdown(story.expiresAt)}
                  </span>
                </div>

                <div className="p-3 bg-white flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {story.author.name}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      @{story.author.username || 'unknown'}
                    </div>
                    {story.caption ? (
                      <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">{story.caption}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Eye className="h-3.5 w-3.5" />
                      {story.viewCount} views
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeletingStory(story)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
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
        open={Boolean(deletingStory)}
        title="Delete Story"
        message={`Delete story by @${deletingStory?.author.username || 'user'}? It will be permanently removed.`}
        confirmLabel="Delete Story"
        isPending={deleteMutation.isPending}
        onConfirm={() => deletingStory && deleteMutation.mutate(deletingStory.id)}
        onClose={() => setDeletingStory(null)}
      />

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
