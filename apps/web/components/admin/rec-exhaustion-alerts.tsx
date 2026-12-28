'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Filter,
  Hash,
  Layers,
  Tag,
  XCircle,
} from 'lucide-react';
import type {
  ExhaustionAlertRecordDto,
  ExhaustionSummaryStatsDto,
  ExhaustionType,
} from '@social/types';
import { EXHAUSTION_TYPE_LABELS } from '@/components/feed-exhaustion-banner';
import { AdminPagination } from '@/components/admin/admin-pagination';

export type ExhaustionAlertRecord = Partial<ExhaustionAlertRecordDto> & {
  id: string;
  userId: string;
  surface: string;
  exhaustionLevel: string;
  ts: string;
  isUpdate?: boolean;
};

export interface ExhaustionFiltersState {
  surface: 'ALL' | 'HOME' | 'REELS';
  exhaustionType: '' | Exclude<ExhaustionType, 'NONE'>;
  category: string;
  user: string;
  from: string;
  to: string;
}

export const DEFAULT_EXHAUSTION_FILTERS: ExhaustionFiltersState = {
  surface: 'ALL',
  exhaustionType: '',
  category: '',
  user: '',
  from: '',
  to: '',
};

function resolveExhaustionType(alert: ExhaustionAlertRecord): ExhaustionType {
  if (alert.exhaustionType && alert.exhaustionType !== 'NONE') {
    return alert.exhaustionType;
  }
  if (alert.exhaustionLevel === 'GLOBAL_EXHAUSTED') return 'ALL_CONTENT_FINISHED';
  if (alert.relatedExhausted) {
    return alert.surface === 'REELS' ? 'RELATED_REELS_FINISHED' : 'RELATED_CONTENT_FINISHED';
  }
  if (alert.exhaustionLevel === 'CANDIDATE_POOL_LOW' || alert.exhaustionLevel === 'BUFFER_LOW') {
    return 'CANDIDATE_POOL_EXHAUSTED';
  }
  return 'NONE';
}

function badgeForType(type: ExhaustionType) {
  switch (type) {
    case 'ALL_CONTENT_FINISHED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
          {EXHAUSTION_TYPE_LABELS.ALL_CONTENT_FINISHED}
        </span>
      );
    case 'RELATED_REELS_FINISHED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
          {EXHAUSTION_TYPE_LABELS.RELATED_REELS_FINISHED}
        </span>
      );
    case 'RELATED_CONTENT_FINISHED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
          {EXHAUSTION_TYPE_LABELS.RELATED_CONTENT_FINISHED}
        </span>
      );
    case 'CANDIDATE_POOL_EXHAUSTED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
          {EXHAUSTION_TYPE_LABELS.CANDIDATE_POOL_EXHAUSTED}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
          {type}
        </span>
      );
  }
}

function continuationStatusBadge(alert: ExhaustionAlertRecord) {
  if (!alert.continuedAt) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
        <Clock className="h-3 w-3" />
        Not continued
      </span>
    );
  }

  if (alert.continuedStatus === 'LOADED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" />
        Continued · Loaded +{alert.loadedAfterContinueCount ?? 0}
      </span>
    );
  }

  if (alert.continuedStatus === 'EMPTY') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
        <AlertTriangle className="h-3 w-3" />
        Continued · No more items
      </span>
    );
  }

  if (alert.continuedStatus === 'FAILED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
        <XCircle className="h-3 w-3" />
        Continued · Load failed
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
      Continued
    </span>
  );
}

interface RecExhaustionAlertsProps {
  alerts: ExhaustionAlertRecord[];
  summary?: ExhaustionSummaryStatsDto | null;
  filters?: ExhaustionFiltersState;
  onFiltersChange?: (next: ExhaustionFiltersState) => void;
  onResetFilters?: () => void;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
  onPageChange?: (page: number) => void;
  maxItems?: number;
  title?: string;
}

export function RecExhaustionAlerts({
  alerts,
  summary = null,
  filters,
  onFiltersChange,
  onResetFilters,
  pagination,
  onPageChange,
  maxItems = 20,
  title = 'Content Exhaustion Events & Messages',
}: RecExhaustionAlertsProps) {
  const visible = alerts.slice(0, maxItems);

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <span>{title}</span>
          <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-900">
            {pagination?.total ?? summary?.totalEvents ?? alerts.length}
          </span>
        </div>
        <span className="text-[11px] text-amber-800">
          Live updates via Socket.IO · Tracks exact messages, continue clicks, and load outcomes
        </span>
      </div>

      {/* Summary Statistics */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Total Events</div>
            <div className="text-base font-bold text-slate-900">{summary.totalEvents}</div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Home / Reels</div>
            <div className="text-base font-bold text-slate-900">
              {summary.bySurface.HOME} / {summary.bySurface.REELS}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Related Finished</div>
            <div className="text-base font-bold text-indigo-700">
              {(summary.byType.RELATED_CONTENT_FINISHED ?? 0) +
                (summary.byType.RELATED_REELS_FINISHED ?? 0)}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Pool / All Finished</div>
            <div className="text-base font-bold text-rose-700">
              {summary.byType.CANDIDATE_POOL_EXHAUSTED ?? 0} /{' '}
              {summary.byType.ALL_CONTENT_FINISHED ?? 0}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Continue Rate</div>
            <div className="text-base font-bold text-emerald-700">
              {summary.continueRatePct}% ({summary.continuedCount})
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/80 bg-white p-2.5">
            <div className="text-[10px] font-medium text-slate-500">Load Success</div>
            <div className="text-base font-bold text-emerald-700">
              {summary.loadedSuccessRatePct}% ({summary.loadedSuccessCount})
            </div>
          </div>
        </div>
      )}

      {/* Top Exhausted Categories */}
      {summary && summary.topCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-amber-900 mr-1">Top exhausted:</span>
          {summary.topCategories.map((c) => (
            <button
              key={c.category}
              type="button"
              onClick={() =>
                filters && onFiltersChange?.({ ...filters, category: c.category })
              }
              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 transition"
            >
              <Tag className="h-3 w-3" />
              {c.category} ({c.count})
            </button>
          ))}
        </div>
      )}

      {/* Filter Controls */}
      {filters && onFiltersChange && (
        <div className="rounded-lg border border-amber-200/70 bg-white p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
            <Filter className="h-3.5 w-3.5" />
            Filter Exhaustion Events
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <select
              aria-label="Filter by surface"
              value={filters.surface}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  surface: e.target.value as 'ALL' | 'HOME' | 'REELS',
                })
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Surfaces</option>
              <option value="HOME">Home</option>
              <option value="REELS">Reels</option>
            </select>

            <select
              aria-label="Filter by exhaustion type"
              value={filters.exhaustionType}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  exhaustionType: e.target.value as '' | Exclude<ExhaustionType, 'NONE'>,
                })
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            >
              <option value="">All Exhaustion Types</option>
              <option value="RELATED_CONTENT_FINISHED">
                {EXHAUSTION_TYPE_LABELS.RELATED_CONTENT_FINISHED}
              </option>
              <option value="RELATED_REELS_FINISHED">
                {EXHAUSTION_TYPE_LABELS.RELATED_REELS_FINISHED}
              </option>
              <option value="CANDIDATE_POOL_EXHAUSTED">
                {EXHAUSTION_TYPE_LABELS.CANDIDATE_POOL_EXHAUSTED}
              </option>
              <option value="ALL_CONTENT_FINISHED">
                {EXHAUSTION_TYPE_LABELS.ALL_CONTENT_FINISHED}
              </option>
            </select>

            <input
              type="text"
              aria-label="Filter by category or topic"
              value={filters.category}
              onChange={(e) => onFiltersChange({ ...filters, category: e.target.value })}
              placeholder="Category / topic"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            />

            <input
              type="text"
              aria-label="Filter by user"
              value={filters.user}
              onChange={(e) => onFiltersChange({ ...filters, user: e.target.value })}
              placeholder="User (@username)"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            />

            <input
              type="date"
              aria-label="Filter from date"
              value={filters.from}
              onChange={(e) => onFiltersChange({ ...filters, from: e.target.value })}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
            />

            <div className="flex gap-1.5">
              <input
                type="date"
                aria-label="Filter to date"
                value={filters.to}
                onChange={(e) => onFiltersChange({ ...filters, to: e.target.value })}
                className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
              />
              {onResetFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-lg border border-amber-100 bg-white/80 px-3 py-4 text-xs text-slate-500 text-center">
          No content exhaustion events match the current filters.
        </div>
      ) : (
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {visible.map((alert) => {
            const handle = alert.username || alert.userId;
            const exType = resolveExhaustionType(alert);
            const exhaustedTopics = alert.exhaustedTopics ?? [];
            const hashtags = alert.exhaustedHashtags ?? [];
            const displayedMessage =
              alert.exhaustionMessage ||
              `${EXHAUSTION_TYPE_LABELS[exType] || 'Exhaustion event'} for @${handle}`;

            return (
              <div
                key={alert.batchId || alert.id}
                className={`rounded-lg border p-3 text-xs space-y-2 ${
                  alert.isLive ? 'border-emerald-200 bg-white shadow-xs' : 'border-amber-200/70 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {badgeForType(exType)}
                      {alert.isLive && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          LIVE
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                        <Layers className="h-3 w-3 text-slate-500" />
                        {alert.surface} · {alert.feedType || 'ALL'}
                      </span>
                      {alert.exhaustedCategory && (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-50 border border-rose-200 px-2 py-0.5 font-semibold text-rose-800">
                          <Tag className="h-3 w-3" />
                          {alert.exhaustedCategory}
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-slate-900 text-[13px] pt-1">
                      &ldquo;{displayedMessage}&rdquo;
                    </p>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 shrink-0">
                    {new Date(alert.ts).toLocaleString()}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/recommendations/users/${encodeURIComponent(handle)}`}
                      className="font-semibold text-indigo-600 hover:underline"
                    >
                      @{handle}
                    </Link>
                    {continuationStatusBadge(alert)}
                    {alert.continuedAt && (
                      <span className="text-[10px] text-slate-400 font-mono">
                        at {new Date(alert.continuedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    Eligible left: <strong className="text-slate-900">{alert.remainingEligibleCount ?? alert.remainingCount ?? 0}</strong>
                  </div>
                </div>

                {(exhaustedTopics.length > 0 || hashtags.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {exhaustedTopics.map((t) => (
                      <span
                        key={`ex-${t.id || t.name}`}
                        className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                      >
                        <Tag className="h-2.5 w-2.5" />
                        {t.name} ({t.remaining ?? 0}/{t.available ?? 0})
                      </span>
                    ))}
                    {hashtags.map((tag) => (
                      <span
                        key={`h-${tag}`}
                        className="inline-flex items-center gap-0.5 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700"
                      >
                        <Hash className="h-2.5 w-2.5" />
                        {tag.replace(/^#+/, '')}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pagination && onPageChange && pagination.total > pagination.limit && (
        <AdminPagination
          page={pagination.page}
          limit={pagination.limit}
          total={pagination.total}
          hasMore={pagination.hasMore}
          onPageChange={onPageChange}
        />
      )}
    </div>
  );
}
