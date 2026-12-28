'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Pencil, Search, Trash2 } from 'lucide-react';
import type { AdminPostDto, PostType, PostVisibility } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { AdminModal, AdminToast, ConfirmDialog } from '@/components/admin/admin-modal';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { AppImage } from '@/components/ui/app-image';
import { ButtonLoader, TableSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

const POST_TYPES: PostType[] = ['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL', 'LIVE'];

export default function AdminPostsPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | PostType>('');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [editingPost, setEditingPost] = useState<AdminPostDto | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editVisibility, setEditVisibility] = useState<PostVisibility>('PUBLIC');
  const [deletingPost, setDeletingPost] = useState<AdminPostDto | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'posts', { q, typeFilter, page }],
    queryFn: () =>
      apiClient.admin.listPosts({
        q: q || undefined,
        type: typeFilter || undefined,
        page,
        limit,
      }),
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);

  const posts = data?.success && data.data ? data.data.items : [];
  const total = data?.success && data.data ? data.data.total : 0;
  const hasMore = data?.success && data.data ? data.data.hasMore : false;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
  };

  const updateMutation = useMutation({
    mutationFn: ({ id, caption, visibility }: { id: string; caption: string; visibility: PostVisibility }) =>
      apiClient.admin.updatePost(id, { caption: caption.trim() || null, visibility }),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to update post', type: 'error' });
        return;
      }
      setToast({ message: 'Post updated', type: 'success' });
      setEditingPost(null);
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.admin.deletePost(id),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to delete post', type: 'error' });
        return;
      }
      setToast({ message: 'Post soft-deleted (media purge scheduled)', type: 'success' });
      setDeletingPost(null);
      invalidate();
    },
  });

  const openEdit = (post: AdminPostDto) => {
    setEditingPost(post);
    setEditCaption(post.caption || '');
    setEditVisibility(post.visibility);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Posts</h2>
          <p className="text-sm text-slate-500">
            Inspect, edit, or soft-delete platform posts and reels.
          </p>
        </div>
        <AdminRefreshingBadge show={isFetching && !isLoading} />
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(searchInput.trim());
            setPage(1);
          }}
          className="flex flex-1 min-w-[220px] items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search captions..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Search
          </button>
        </form>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as '' | PostType);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Types</option>
          {POST_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load posts"
          message={data?.error?.message || 'Could not retrieve posts.'}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Post</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Author</th>
                <th className="px-4 py-3">Engagement</th>
                <th className="px-4 py-3">Visibility</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {hasError && posts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Unable to display posts.
                  </td>
                </tr>
              ) : posts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No posts found.
                  </td>
                </tr>
              ) : (
                posts.map((post) => (
                  <tr key={post.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 max-w-xs">
                        {post.thumbnailUrl ? (
                          <div className="h-12 w-12 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                            <AppImage
                              src={post.thumbnailUrl}
                              alt={post.caption || 'Post thumbnail'}
                              objectFit="cover"
                              className="h-12 w-12 rounded-lg object-cover bg-slate-100 shrink-0"
                            />
                          </div>
                        ) : (
                          <div className="h-12 w-12 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                            <FileText className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm text-slate-900">
                            {post.caption || <span className="italic text-slate-400">No caption</span>}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {post.mediaCount} media · {post.processingStatus}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {post.type}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm font-medium text-slate-900">{post.author.name}</div>
                      <div className="text-xs text-slate-500">
                        @{post.author.username || 'unknown'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {post.likeCount} likes · {post.commentCount} comments · {post.viewCount} views
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          post.visibility === 'PUBLIC'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {post.visibility}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(post.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(post)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                          title="Edit post"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingPost(post)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="Delete post"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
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

      <AdminModal
        open={Boolean(editingPost)}
        title="Edit Post"
        description={`Post ID: ${editingPost?.id}`}
        onClose={() => setEditingPost(null)}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Caption</label>
            <textarea
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Visibility</label>
            <select
              value={editVisibility}
              onChange={(e) => setEditVisibility(e.target.value as PostVisibility)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="PUBLIC">PUBLIC</option>
              <option value="FOLLOWERS">FOLLOWERS</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingPost(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={updateMutation.isPending}
              aria-busy={updateMutation.isPending || undefined}
              onClick={() =>
                editingPost &&
                updateMutation.mutate({
                  id: editingPost.id,
                  caption: editCaption,
                  visibility: editVisibility,
                })
              }
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {updateMutation.isPending ? (
                <ButtonLoader label="Saving..." size="sm" tone="white" />
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(deletingPost)}
        title="Soft-Delete Post"
        message="This will hide the post immediately and schedule delayed media cleanup. Continue?"
        confirmLabel="Delete Post"
        isPending={deleteMutation.isPending}
        onConfirm={() => deletingPost && deleteMutation.mutate(deletingPost.id)}
        onClose={() => setDeletingPost(null)}
      />

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
