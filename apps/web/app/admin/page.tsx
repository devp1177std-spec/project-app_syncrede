'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  UserPlus,
  FileText,
  Clock,
  Radio,
  Flag,
  BadgeCheck,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { CardGridSkeleton } from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';

export default function AdminOverviewPage() {
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => apiClient.admin.getStats(),
    staleTime: 30_000,
  });

  const stats = data?.success ? data.data : null;

  const kpiCards = [
    {
      label: 'Total Users',
      value: stats?.totalUsers ?? 0,
      icon: Users,
      tone: 'bg-indigo-50 text-indigo-600',
      href: '/admin/users',
    },
    {
      label: 'New Users (7d)',
      value: stats?.newUsersLast7Days ?? 0,
      icon: UserPlus,
      tone: 'bg-emerald-50 text-emerald-600',
      href: '/admin/users',
    },
    {
      label: 'Total Posts',
      value: stats?.totalPosts ?? 0,
      icon: FileText,
      tone: 'bg-blue-50 text-blue-600',
      href: '/admin/posts',
    },
    {
      label: 'Active Stories',
      value: stats?.activeStories ?? 0,
      icon: Clock,
      tone: 'bg-purple-50 text-purple-600',
      href: '/admin/stories',
    },
    {
      label: 'Active Live Streams',
      value: stats?.activeLiveStreams ?? 0,
      icon: Radio,
      tone: 'bg-rose-50 text-rose-600',
      href: '/admin/live',
    },
    {
      label: 'Pending Reports',
      value: stats?.pendingReports ?? 0,
      icon: Flag,
      tone: 'bg-amber-50 text-amber-600',
      href: '/admin/reports',
    },
    {
      label: 'Pending Verifications',
      value: stats?.pendingVerifications ?? 0,
      icon: BadgeCheck,
      tone: 'bg-cyan-50 text-cyan-600',
      href: '/admin/verifications',
    },
  ];

  const hasError = isError || Boolean(data && !data.success);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Platform Overview</h2>
          <p className="text-sm text-slate-500">
            Live snapshot of users, content, active broadcasts, and moderation queues.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <AdminRefreshingBadge show={isFetching && !isLoading} />
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {hasError ? (
        <AdminErrorState
          title="Failed to load dashboard stats"
          message={data?.error?.message || 'Unexpected error while loading overview metrics.'}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : null}

      {isLoading && !stats ? (
        <CardGridSkeleton count={7} cardClassName="h-[116px]" />
      ) : !hasError || stats ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={card.href}
                className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-indigo-300 hover:shadow transition-all"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    {card.label}
                  </span>
                  <div className={`rounded-lg p-2 ${card.tone}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="text-3xl font-bold text-slate-900">
                    {card.value.toLocaleString()}
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all" />
                </div>
              </Link>
            );
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-amber-50 p-2.5 text-amber-600">
              <Flag className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Moderation Reports Queue</h3>
              <p className="mt-1 text-sm text-slate-500">
                {stats?.pendingReports ?? 0} pending{' '}
                {(stats?.pendingReports ?? 0) === 1 ? 'report requires' : 'reports require'} review.
                Dismiss false positives or hide violating content directly.
              </p>
            </div>
          </div>
          <Link
            href="/admin/reports"
            className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 transition-colors"
          >
            Review Reports
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-cyan-50 p-2.5 text-cyan-600">
              <BadgeCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Identity Verifications</h3>
              <p className="mt-1 text-sm text-slate-500">
                {stats?.pendingVerifications ?? 0} pending{' '}
                {(stats?.pendingVerifications ?? 0) === 1 ? 'request awaiting' : 'requests awaiting'}{' '}
                verification. Inspect submitted documents and approve or reject.
              </p>
            </div>
          </div>
          <Link
            href="/admin/verifications"
            className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
          >
            Review Verifications
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
