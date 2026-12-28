'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BadgeCheck, Lock, Pencil, Plus, Search, Shield, Trash2 } from 'lucide-react';
import type { AdminUserDto, UserRole } from '@social/types';
import {
  adminCreateUserSchema,
  adminUpdateUserSchema,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
} from '@social/validation';
import { apiClient } from '@/lib/api-client';
import { AdminModal, AdminToast, ConfirmDialog } from '@/components/admin/admin-modal';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { UserAvatar } from '@/components/ui/user-avatar';
import { ButtonLoader, TableSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

export default function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [verifiedFilter, setVerifiedFilter] = useState<'' | 'true' | 'false'>('');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserDto | null>(null);
  const [deletingUser, setDeletingUser] = useState<AdminUserDto | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'users', { q, roleFilter, verifiedFilter, page }],
    queryFn: () =>
      apiClient.admin.listUsers({
        q: q || undefined,
        role: roleFilter || undefined,
        isVerified:
          verifiedFilter === '' ? undefined : verifiedFilter === 'true',
        page,
        limit,
      }),
    placeholderData: keepPreviousData,
  });

  const hasError = isError || Boolean(data && !data.success);

  const users = data?.success && data.data ? data.data.items : [];
  const total = data?.success && data.data ? data.data.total : 0;
  const hasMore = data?.success && data.data ? data.data.hasMore : false;

  const createForm = useForm<AdminCreateUserInput>({
    resolver: zodResolver(adminCreateUserSchema),
    defaultValues: {
      name: '',
      email: '',
      username: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isPrivate: false,
    },
  });

  const editForm = useForm<AdminUpdateUserInput>({
    resolver: zodResolver(adminUpdateUserSchema),
    defaultValues: {
      name: '',
      username: '',
      bio: '',
      role: 'user',
      isVerified: false,
      isPrivate: false,
    },
  });

  const invalidateUsers = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
  };

  const createMutation = useMutation({
    mutationFn: (values: AdminCreateUserInput) =>
      apiClient.admin.createUser({
        ...values,
        username: values.username || undefined,
        bio: values.bio || undefined,
      }),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to create user', type: 'error' });
        return;
      }
      setToast({ message: 'User created successfully', type: 'success' });
      setCreateOpen(false);
      createForm.reset();
      invalidateUsers();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: AdminUpdateUserInput }) =>
      apiClient.admin.updateUser(id, values),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to update user', type: 'error' });
        return;
      }
      setToast({ message: 'User updated successfully', type: 'success' });
      setEditingUser(null);
      invalidateUsers();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.admin.deleteUser(id),
    onSuccess: (res) => {
      if (!res.success) {
        setToast({ message: res.error?.message || 'Failed to delete user', type: 'error' });
        return;
      }
      setToast({ message: 'User deleted', type: 'success' });
      setDeletingUser(null);
      invalidateUsers();
    },
  });

  const openEdit = (user: AdminUserDto) => {
    setEditingUser(user);
    editForm.reset({
      name: user.name,
      username: user.username || '',
      bio: user.bio || '',
      role: user.role,
      isVerified: user.isVerified,
      isPrivate: user.isPrivate,
    });
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setQ(searchInput.trim());
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Users</h2>
          <p className="text-sm text-slate-500">Manage user accounts, roles, and verification badges.</p>
        </div>
        <div className="flex items-center gap-2.5">
          <AdminRefreshingBadge show={isFetching && !isLoading} />
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Create User
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form onSubmit={handleSearch} className="flex flex-1 min-w-[220px] items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, username, or email..."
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
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value as '' | UserRole);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Roles</option>
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>

        <select
          value={verifiedFilter}
          onChange={(e) => {
            setVerifiedFilter(e.target.value as '' | 'true' | 'false');
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Status</option>
          <option value="true">Verified</option>
          <option value="false">Unverified</option>
        </select>
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load users"
          message={data?.error?.message || 'Could not retrieve user accounts.'}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : null}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Stats</th>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {hasError && users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Unable to display users.
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No users match the current filters.
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-full overflow-hidden bg-slate-100 shrink-0">
                          <UserAvatar
                            src={user.image}
                            name={user.name}
                            alt={user.name}
                            size={36}
                            fallbackClassName="bg-indigo-100 text-indigo-700 text-xs font-semibold"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-slate-900">
                            <span className="truncate">{user.name}</span>
                            {user.isVerified ? (
                              <BadgeCheck className="h-4 w-4 text-sky-500 shrink-0" />
                            ) : null}
                            {user.isPrivate ? (
                              <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-500">
                            {user.username ? `@${user.username}` : 'No username'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{user.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          user.role === 'admin'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {user.role === 'admin' ? <Shield className="h-3 w-3" /> : null}
                        {user.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {user.followerCount} followers · {user.followingCount} following · {user.postCount} posts
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(user)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                          title="Edit user"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingUser(user)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="Delete user"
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

      {/* Create User Modal */}
      <AdminModal
        open={createOpen}
        title="Create User"
        description="Seed a new user record in PostgreSQL."
        onClose={() => setCreateOpen(false)}
      >
        <form
          onSubmit={createForm.handleSubmit((values) => createMutation.mutate(values))}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
            <input
              {...createForm.register('name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {createForm.formState.errors.name ? (
              <p className="mt-1 text-xs text-red-600">{createForm.formState.errors.name.message}</p>
            ) : null}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email *</label>
            <input
              type="email"
              {...createForm.register('email')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {createForm.formState.errors.email ? (
              <p className="mt-1 text-xs text-red-600">{createForm.formState.errors.email.message}</p>
            ) : null}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
            <input
              {...createForm.register('username')}
              placeholder="e.g. jane_doe"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {createForm.formState.errors.username ? (
              <p className="mt-1 text-xs text-red-600">{createForm.formState.errors.username.message}</p>
            ) : null}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bio</label>
            <textarea
              {...createForm.register('bio')}
              rows={2}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select
                {...createForm.register('role')}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 pt-5">
              <input type="checkbox" {...createForm.register('isVerified')} className="rounded" />
              Verified
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 pt-5">
              <input type="checkbox" {...createForm.register('isPrivate')} className="rounded" />
              Private
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              aria-busy={createMutation.isPending || undefined}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {createMutation.isPending ? (
                <ButtonLoader label="Creating..." size="sm" tone="white" />
              ) : (
                'Create User'
              )}
            </button>
          </div>
        </form>
      </AdminModal>

      {/* Edit User Modal */}
      <AdminModal
        open={Boolean(editingUser)}
        title={`Edit ${editingUser?.name || 'User'}`}
        description={editingUser?.email}
        onClose={() => setEditingUser(null)}
      >
        <form
          onSubmit={editForm.handleSubmit((values) => {
            if (!editingUser) return;
            updateMutation.mutate({
              id: editingUser.id,
              values: {
                ...values,
                username: values.username || undefined,
              },
            });
          })}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Name</label>
            <input
              {...editForm.register('name')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
            <input
              {...editForm.register('username')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bio</label>
            <textarea
              {...editForm.register('bio')}
              rows={2}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select
                {...editForm.register('role')}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm bg-white"
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 pt-5">
              <input type="checkbox" {...editForm.register('isVerified')} className="rounded" />
              Verified
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 pt-5">
              <input type="checkbox" {...editForm.register('isPrivate')} className="rounded" />
              Private
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={updateMutation.isPending}
              aria-busy={updateMutation.isPending || undefined}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {updateMutation.isPending ? (
                <ButtonLoader label="Saving..." size="sm" tone="white" />
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </form>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title="Delete User"
        message={`Are you sure you want to permanently delete ${deletingUser?.name} (${deletingUser?.email})? This action cannot be undone.`}
        confirmLabel="Delete User"
        isPending={deleteMutation.isPending}
        onConfirm={() => deletingUser && deleteMutation.mutate(deletingUser.id)}
        onClose={() => setDeletingUser(null)}
      />

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
