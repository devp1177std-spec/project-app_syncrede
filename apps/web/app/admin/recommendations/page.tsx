'use client';

import React, { useState, useCallback, useEffect } from 'react';
import Link from 'next/link';
import {
  Activity,
  BarChart3,
  Database,
  GitCompare,
  Layers,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  TrendingUp,
  Workflow,
  Users,
  Eye,
} from 'lucide-react';
import { fetchApi } from '@/lib/api-client';
import { AdminToast } from '@/components/admin/admin-modal';
import { UntaggedPostsPanel } from '@/components/admin/untagged-posts-panel';
import { RecCoveragePanel } from '@/components/admin/rec-coverage-panel';
import { RecDecisionDrawer } from '@/components/admin/rec-decision-drawer';
import {
  DEFAULT_EXHAUSTION_FILTERS,
  RecExhaustionAlerts,
  type ExhaustionAlertRecord,
  type ExhaustionFiltersState,
} from '@/components/admin/rec-exhaustion-alerts';
import type { ExhaustionAlertsResponseDto, ExhaustionSummaryStatsDto } from '@social/types';
import { useAdminAnalyticsSocket } from '@/hooks/use-admin-analytics-socket';

type TabKey =
  | 'overview'
  | 'coverage'
  | 'pipeline'
  | 'behaviour'
  | 'interests'
  | 'candidates'
  | 'ranking'
  | 'personalization'
  | 'content'
  | 'settings';

const TABS: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Live & Overview', icon: BarChart3 },
  { key: 'coverage', label: 'Coverage & Exhaustion', icon: Database },
  { key: 'pipeline', label: 'Pipeline View', icon: Workflow },
  { key: 'behaviour', label: 'Behaviour', icon: Activity },
  { key: 'interests', label: 'Interests', icon: TrendingUp },
  { key: 'candidates', label: 'Candidates', icon: Layers },
  { key: 'ranking', label: 'Ranking', icon: Sparkles },
  { key: 'personalization', label: 'Personalization', icon: Users },
  { key: 'content', label: 'Content', icon: GitCompare },
  { key: 'settings', label: 'Settings', icon: Sliders },
];

type PipelineStage = 'events' | 'interests' | 'candidates' | 'filtered' | 'ranked' | 'final';

export default function AdminRecommendationsPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [fromDate, setFromDate] = useState(() =>
    new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [liveSummaryInitial, setLiveSummaryInitial] = useState<any>(null);
  const [persistedAlerts, setPersistedAlerts] = useState<ExhaustionAlertRecord[]>([]);
  const [exhaustionSummary, setExhaustionSummary] = useState<ExhaustionSummaryStatsDto | null>(null);
  const [exhaustionPagination, setExhaustionPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    hasMore: false,
  });
  const [exhaustionFilters, setExhaustionFilters] = useState<ExhaustionFiltersState>(
    DEFAULT_EXHAUSTION_FILTERS,
  );
  const [livePaused, setLivePaused] = useState(false);
  const [comparison, setComparison] = useState<any>(null);
  const [contentStats, setContentStats] = useState<any>(null);
  const [contentPage, setContentPage] = useState(1);
  const [contentLoading, setContentLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [configId, setConfigId] = useState<'home' | 'reels'>('home');
  const [inspectInput, setInspectInput] = useState('');

  const {
    isSubscribed: isLiveSubscribed,
    liveSummary: liveSummaryPush,
    liveEvents,
    exhaustionAlerts,
    lastUpdatedAt,
  } = useAdminAnalyticsSocket({ paused: livePaused });

  const liveSummary = liveSummaryPush ?? liveSummaryInitial;

  // Merge live Socket.IO exhaustion alerts with persisted DB alerts (in-place update by batchId/id)
  const mergedExhaustionAlerts: ExhaustionAlertRecord[] = React.useMemo(() => {
    const map = new Map<string, ExhaustionAlertRecord>();
    const summaryAlerts = Array.isArray((liveSummaryPush as any)?.recentExhaustionAlerts)
      ? ((liveSummaryPush as any).recentExhaustionAlerts as ExhaustionAlertRecord[])
      : [];

    for (const a of [...persistedAlerts, ...summaryAlerts]) {
      const key = a.batchId || a.id || `${a.userId}:${a.surface}:${a.ts}`;
      if (!map.has(key)) map.set(key, a);
    }
    for (const a of exhaustionAlerts) {
      const key = a.batchId || a.id || `${a.userId}:${a.surface}:${a.ts}`;
      const existing = map.get(key);
      map.set(
        key,
        existing
          ? {
              ...existing,
              ...a,
              id: key,
              ts: a.isUpdate ? existing.ts : a.ts || existing.ts,
              isLive: true,
            }
          : { ...a, id: key, isLive: true },
      );
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime(),
    );
  }, [exhaustionAlerts, liveSummaryPush, persistedAlerts]);

  const activeExhaustionSummary: ExhaustionSummaryStatsDto | null =
    exhaustionSummary ?? (liveSummaryPush as any)?.exhaustionSummary ?? null;

  const loadExhaustionAlerts = useCallback(
    async (page = 1, nextFilters: ExhaustionFiltersState = exhaustionFilters) => {
      const sp = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (nextFilters.surface && nextFilters.surface !== 'ALL') sp.set('surface', nextFilters.surface);
      if (nextFilters.exhaustionType) sp.set('exhaustionType', nextFilters.exhaustionType);
      if (nextFilters.category.trim()) sp.set('category', nextFilters.category.trim());
      if (nextFilters.user.trim()) sp.set('user', nextFilters.user.trim());
      if (nextFilters.from) sp.set('from', nextFilters.from);
      if (nextFilters.to) sp.set('to', nextFilters.to);

      const res = await fetchApi<ExhaustionAlertsResponseDto | ExhaustionAlertRecord[]>(
        `api/admin/analytics/exhaustion-alerts?${sp.toString()}`,
      );
      if (!res.success || !res.data) return;
      if (Array.isArray(res.data)) {
        setPersistedAlerts(res.data);
      } else {
        setPersistedAlerts(res.data.items ?? []);
        if (res.data.summary) setExhaustionSummary(res.data.summary);
        if (res.data.pagination) setExhaustionPagination(res.data.pagination);
      }
    },
    [exhaustionFilters],
  );

  // Behaviour
  const [behaviourUser, setBehaviourUser] = useState('');
  const [behaviourData, setBehaviourData] = useState<any>(null);

  // Interests
  const [interestUser, setInterestUser] = useState('sports_tester');
  const [interestData, setInterestData] = useState<any>(null);

  // Traces / Pipeline / Candidates / Ranking
  const [traceUser, setTraceUser] = useState('sports_tester');
  const [traceList, setTraceList] = useState<any[]>([]);
  const [selectedTrace, setSelectedTrace] = useState<any>(null);
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>('ranked');
  const [selectedPostExplain, setSelectedPostExplain] = useState<any>(null);

  // Personalization side-by-side
  const [compareA, setCompareA] = useState('sports_tester');
  const [compareB, setCompareB] = useState('food_tester');
  const [compareData, setCompareData] = useState<any>(null);

  // Settings & preview
  const [configData, setConfigData] = useState<any>(null);
  const [configJson, setConfigJson] = useState('');
  const [configReason, setConfigReason] = useState('');
  const [previewUser, setPreviewUser] = useState('sports_tester');
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const loadTraces = useCallback(async (identifier?: string) => {
    const qs = identifier?.trim() ? `?identifier=${encodeURIComponent(identifier.trim())}` : '';
    const res = await fetchApi<any[]>(`api/admin/analytics/traces${qs}`);
    if (res.success && Array.isArray(res.data)) {
      setTraceList(res.data);
      if (res.data[0]?.id) {
        const detail = await fetchApi<any>(`api/admin/analytics/traces/${encodeURIComponent(res.data[0].id)}`);
        if (detail.success) setSelectedTrace(detail.data);
      } else {
        setSelectedTrace(null);
      }
    }
  }, []);

  const loadTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = `from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}T23:59:59Z`;
    try {
      if (activeTab === 'overview') {
        const [ov, cmp, live] = await Promise.all([
          fetchApi<any>(`api/admin/analytics/overview?${qs}`),
          fetchApi<any>(`api/admin/analytics/feed-comparison?${qs}`),
          fetchApi<any>('api/admin/analytics/live-summary'),
          loadExhaustionAlerts(1, exhaustionFilters),
        ]);
        if (ov.success) setOverview(ov.data);
        if (cmp.success) setComparison(cmp.data);
        if (live.success) {
          setLiveSummaryInitial(live.data);
        }
      } else if (activeTab === 'coverage') {
        await loadExhaustionAlerts(exhaustionPagination.page, exhaustionFilters);
      } else if (activeTab === 'behaviour') {
        const uq = behaviourUser.trim() ? `?identifier=${encodeURIComponent(behaviourUser.trim())}` : '';
        const res = await fetchApi<any>(`api/admin/analytics/behaviour${uq}`);
        if (res.success) setBehaviourData(res.data);
        else setError(res.error?.message || 'Failed to load behaviour');
      } else if (activeTab === 'interests') {
        const res = await fetchApi<any>(
          `api/admin/analytics/interests/${encodeURIComponent(interestUser.trim() || 'sports_tester')}`,
        );
        if (res.success) setInterestData(res.data);
        else setError(res.error?.message || 'Failed to load interests');
      } else if (activeTab === 'pipeline' || activeTab === 'candidates' || activeTab === 'ranking') {
        await loadTraces(traceUser);
      } else if (activeTab === 'personalization') {
        const [cmpRes] = await Promise.all([
          fetchApi<any>(
            `api/admin/analytics/compare-users?a=${encodeURIComponent(compareA)}&b=${encodeURIComponent(compareB)}`,
          ),
          loadTraces(compareA),
        ]);
        if (cmpRes.success) setCompareData(cmpRes.data);
        else setError(cmpRes.error?.message || 'Failed to compare users');
      } else if (activeTab === 'content') {
        const res = await fetchApi<any>('api/admin/analytics/content?page=1&limit=12');
        if (res.success) {
          setContentPage(1);
          setContentStats(res.data);
        } else {
          setError(res.error?.message || 'Failed to load content stats');
        }
      } else if (activeTab === 'settings') {
        const res = await fetchApi<any>(`api/admin/analytics/config?configId=${configId}`);
        if (res.success) {
          setConfigData(res.data);
          setConfigJson(JSON.stringify(res.data?.config, null, 2));
        }
      }
    } catch (e: any) {
      setError(e?.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [activeTab, fromDate, toDate, behaviourUser, interestUser, traceUser, compareA, compareB, configId, loadTraces, loadExhaustionAlerts, exhaustionFilters, exhaustionPagination.page]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const handleSelectTrace = async (traceId: string) => {
    setLoading(true);
    setSelectedPostExplain(null);
    const res = await fetchApi<any>(`api/admin/analytics/traces/${encodeURIComponent(traceId)}`);
    if (res.success) setSelectedTrace(res.data);
    setLoading(false);
  };

  const handlePreviewConfig = async () => {
    setError(null);
    setNotice(null);
    try {
      const parsed = JSON.parse(configJson);
      const res = await fetchApi<any>('api/admin/analytics/config/preview', {
        method: 'POST',
        body: JSON.stringify({ config: parsed, identifier: previewUser }),
      });
      if (res.success) setPreviewResult(res.data);
      else setError(res.error?.message || 'Preview failed');
    } catch (err: any) {
      setError(err?.message || 'Invalid JSON');
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      const parsed = JSON.parse(configJson);
      const res = await fetchApi<any>(`api/admin/analytics/config?configId=${configId}`, {
        method: 'PUT',
        body: JSON.stringify({ configId, config: parsed, reason: configReason }),
      });
      if (res.success) {
        setNotice(`Saved ${configId} ranking weights v${res.data?.version ?? ''}.`);
        setConfigReason('');
        void loadTab();
      } else {
        setError(res.error?.message || 'Save failed');
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid JSON');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleContentPageChange = async (nextPage: number) => {
    setContentPage(nextPage);
    setContentLoading(true);
    try {
      const res = await fetchApi<any>(`api/admin/analytics/content?page=${nextPage}&limit=12`);
      if (res.success) setContentStats(res.data);
      else setError(res.error?.message || 'Failed to load content stats');
    } catch (e: any) {
      setError(e?.message || 'Request failed');
    } finally {
      setContentLoading(false);
    }
  };

  const handleSavePostTopics = async (
    postId: string,
    topicIds: string[],
  ): Promise<{ success: boolean; error?: string }> => {
    if (topicIds.length === 0) return { success: false, error: 'Select at least one category' };
    try {
      const res = await fetchApi<any>(`api/admin/analytics/posts/${encodeURIComponent(postId)}/topics`, {
        method: 'PATCH',
        body: JSON.stringify({ topicIds }),
      });
      if (res.success) {
        setContentStats((prev: any) => {
          if (!prev) return prev;
          const nextPosts = (prev.untaggedPosts || []).filter((p: any) => p.id !== postId);
          const prevPagination = prev.untaggedPostsPagination || {
            page: contentPage,
            limit: 12,
            total: (prev.untaggedPosts || []).length,
            hasMore: false,
          };
          const nextTotal = Math.max(0, (prevPagination.total ?? prev.untaggedPostsTotal ?? nextPosts.length) - 1);
          return {
            ...prev,
            untaggedPosts: nextPosts,
            untaggedPostsTotal: nextTotal,
            untaggedPostsPagination: {
              ...prevPagination,
              total: nextTotal,
              hasMore: prevPagination.page * prevPagination.limit < nextTotal,
            },
          };
        });
        setNotice(`Updated topics for post ${postId}.`);
        return { success: true };
      }
      const message = res.error?.message || 'Failed to update topics';
      setError(message);
      return { success: false, error: message };
    } catch (err: any) {
      const message = err?.message || 'Failed to update topics';
      setError(message);
      return { success: false, error: message };
    }
  };

  const traceCandidates: any[] = Array.isArray(selectedTrace?.candidates) ? selectedTrace.candidates : [];
  const counts = selectedTrace?.counts || {};

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Recommendation Pipeline & Analytics</h2>
          <p className="text-sm text-slate-500">
            Real-time behavior tracking, dynamic Home & Reels ranking, exhaustion alerts, and audited explanations (no PII).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border ${
              livePaused
                ? 'bg-slate-100 text-slate-600 border-slate-200'
                : isLiveSubscribed
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${!livePaused && isLiveSubscribed ? 'animate-pulse' : ''}`} />
            {livePaused ? 'Paused' : isLiveSubscribed ? 'Live' : 'Connecting'}
          </span>
          <button
            type="button"
            onClick={() => setLivePaused((p) => !p)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {livePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {livePaused ? 'Resume' : 'Pause'}
          </button>
          <input
            type="text"
            value={inspectInput}
            onChange={(e) => setInspectInput(e.target.value)}
            placeholder="Inspect @username"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs w-36"
          />
          {inspectInput.trim() && (
            <Link
              href={`/admin/recommendations/users/${encodeURIComponent(inspectInput.trim().replace(/^@+/, ''))}`}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Inspect
            </Link>
          )}
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => void loadTab()}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setActiveTab(t.key);
                setError(null);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === t.key
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">{notice}</div>}
      {loading && (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" /> Loading...
        </div>
      )}

      {/* OVERVIEW */}
      {!loading && activeTab === 'overview' && (
        <div className="space-y-4">
          {liveSummary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  Live Activity (Auto-updating via Socket.IO)
                </div>
                <div className="text-[11px] text-emerald-700 font-mono">
                  {lastUpdatedAt ? `Updated ${new Date(lastUpdatedAt).toLocaleTimeString()}` : 'Snapshot'}
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
                {[
                  { label: 'Active Users', value: liveSummary.activeUsers },
                  { label: 'Watching Now', value: liveSummary.watchingVideos },
                  { label: 'On Home Feed', value: liveSummary.scrollingHome },
                  { label: 'On Reels', value: liveSummary.scrollingReels },
                  { label: 'Recommended', value: liveSummary.today.recommended },
                  { label: 'Displayed', value: liveSummary.today.displayed },
                  { label: 'Watched', value: liveSummary.today.watched },
                  { label: 'Completed', value: liveSummary.today.completed },
                  { label: 'Skipped', value: liveSummary.today.skipped },
                  { label: 'Replays', value: liveSummary.today.replays },
                  { label: 'Impressions', value: liveSummary.today.impressions },
                  { label: 'Likes', value: liveSummary.today.likes },
                  { label: 'Comments', value: liveSummary.today.comments },
                  { label: 'Shares', value: liveSummary.today.shares },
                  { label: 'Avg Watch', value: `${Math.round(liveSummary.today.avgWatchDurationMs / 1000)}s` },
                  { label: 'Avg Completion', value: `${liveSummary.today.avgCompletionPct}%` },
                ].map((k) => (
                  <div key={k.label} className="rounded-lg border border-emerald-100 bg-white p-2.5">
                    <div className="text-[10px] font-medium text-slate-500">{k.label}</div>
                    <div className="mt-0.5 text-base font-bold text-slate-900">{k.value}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <RecExhaustionAlerts
            alerts={mergedExhaustionAlerts}
            summary={activeExhaustionSummary}
            maxItems={8}
            title="Recent Content Exhaustion Events"
          />

          {overview && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
              {[
                { label: 'Period Active Users', value: overview.dau },
                { label: 'Views', value: overview.views },
                { label: 'Likes', value: overview.likes },
                { label: 'Comments', value: overview.comments },
                { label: 'Saves', value: overview.saves },
                { label: 'Shares', value: overview.shares },
                { label: 'Avg Watch %', value: `${overview.avgWatchPct}%` },
                { label: 'Hides', value: overview.hides },
                { label: '7-Day Retention', value: `${overview.retention7dPct}%` },
                { label: 'Feed Latency p95', value: `${overview.latency?.p95Ms ?? 0}ms / 500ms` },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
                  <div className="mt-1 text-xl font-bold text-slate-900">{kpi.value}</div>
                </div>
              ))}
            </div>
          )}

          {comparison && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[comparison.forYou, comparison.following].map((row: any) => (
                <div key={row.tab} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-bold uppercase text-slate-500 mb-2">
                    {row.tab === 'for-you' ? 'For You' : 'Following'}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div><div className="text-xs text-slate-400">Events</div><div className="font-bold">{row.totalEvents}</div></div>
                    <div><div className="text-xs text-slate-400">Eng Rate</div><div className="font-bold text-indigo-600">{row.engagementRate}%</div></div>
                    <div><div className="text-xs text-slate-400">Avg Watch</div><div className="font-bold">{row.avgWatchPct}%</div></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* COVERAGE & EXHAUSTION */}
      {activeTab === 'coverage' && (
        <div className="space-y-4">
          <RecExhaustionAlerts
            alerts={mergedExhaustionAlerts}
            summary={activeExhaustionSummary}
            filters={exhaustionFilters}
            onFiltersChange={(next) => {
              setExhaustionFilters(next);
              setExhaustionPagination((p) => ({ ...p, page: 1 }));
            }}
            onResetFilters={() => {
              setExhaustionFilters(DEFAULT_EXHAUSTION_FILTERS);
              setExhaustionPagination((p) => ({ ...p, page: 1 }));
            }}
            pagination={exhaustionPagination}
            onPageChange={(page) => setExhaustionPagination((p) => ({ ...p, page }))}
            maxItems={25}
            title="Exhaustion Events, Messages & Continuation Outcomes"
          />
          <RecCoveragePanel />
        </div>
      )}

      {/* PIPELINE VIEW (Phase 3) */}
      {activeTab === 'pipeline' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <input
              type="text"
              value={traceUser}
              onChange={(e) => setTraceUser(e.target.value)}
              placeholder="Username (e.g. sports_tester)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void loadTraces(traceUser)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              Load Traces
            </button>
            <select
              value={selectedTrace?.id ?? ''}
              onChange={(e) => e.target.value && void handleSelectTrace(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
            >
              {traceList.length === 0 && <option value="">No traces recorded yet</option>}
              {traceList.map((t) => (
                <option key={t.id} value={t.id}>
                  @{t.username} • {t.feedType} • cfg v{t.configVersion} • {t.durationMs}ms • {new Date(t.createdAt).toLocaleTimeString()}
                </option>
              ))}
            </select>
          </div>

          {selectedTrace ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                {(
                  [
                    { key: 'events', label: 'Events', count: 'tracked' },
                    { key: 'interests', label: 'Interests', count: 'decayed' },
                    { key: 'candidates', label: 'Candidates', count: counts.candidates ?? 0 },
                    { key: 'filtered', label: 'Filtered', count: counts.filtered ?? 0 },
                    { key: 'ranked', label: 'Ranked', count: counts.scored ?? 0 },
                    { key: 'final', label: 'Final Feed', count: counts.finalShown ?? 0 },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setPipelineStage(s.key)}
                    className={`rounded-xl border p-3 text-left transition ${
                      pipelineStage === s.key
                        ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-500">{s.label}</div>
                    <div className="text-lg font-bold text-slate-900">{s.count}</div>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Stage: {pipelineStage.toUpperCase()} — Click any post to explain why it was shown
                  </h3>
                  <span className="text-xs text-slate-500">
                    Config v{selectedTrace.configVersion} • {selectedTrace.durationMs}ms
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b">
                      <tr>
                        <th className="py-2 pr-3">Post ID</th>
                        <th className="py-2 pr-3">Source</th>
                        <th className="py-2 pr-3">Pre → Post</th>
                        <th className="py-2 pr-3">Move Reason</th>
                        <th className="py-2 pr-3">Score</th>
                        <th className="py-2">Explain</th>
                      </tr>
                    </thead>
                    <tbody>
                      {traceCandidates.slice(0, 20).map((c) => (
                        <tr key={c.postId} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="py-2 pr-3 font-mono">{c.postId}</td>
                          <td className="py-2 pr-3">{c.source}</td>
                          <td className="py-2 pr-3">#{c.preDiversityPos} → #{c.postDiversityPos}</td>
                          <td className="py-2 pr-3">
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                              {c.moveReason}
                            </span>
                          </td>
                          <td className="py-2 pr-3 font-semibold">{c.totalScore}</td>
                          <td className="py-2">
                            <button
                              type="button"
                              onClick={() => setSelectedPostExplain(c)}
                              className="inline-flex items-center gap-1 text-indigo-600 font-semibold hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" /> Why?
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedPostExplain && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-1 text-xs">
                  <div className="font-bold text-indigo-900">
                    Why post {selectedPostExplain.postId} was shown at #{selectedPostExplain.postDiversityPos}
                  </div>
                  <div className="text-slate-700">
                    Source: <b>{selectedPostExplain.source}</b> • Pre-diversity rank: <b>#{selectedPostExplain.preDiversityPos}</b> • Move reason: <b>{selectedPostExplain.moveReason}</b>
                  </div>
                  <div className="font-mono text-slate-800 pt-1">
                    interest={selectedPostExplain.scoreParts?.interestMatch} | affinity={selectedPostExplain.scoreParts?.authorAffinity} | recency={selectedPostExplain.scoreParts?.recency} | engagement={selectedPostExplain.scoreParts?.engagementRate} | following={selectedPostExplain.scoreParts?.isFollowing} | total={selectedPostExplain.scoreParts?.totalScore}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No feed traces yet for this user. Call <code>GET /api/feed?tab=for-you</code> while signed in as a test user (e.g. <code>sports_tester</code> or <code>food_tester</code>) to generate a trace.
            </div>
          )}
        </div>
      )}

      {/* BEHAVIOUR */}
      {!loading && activeTab === 'behaviour' && behaviourData && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={behaviourUser}
              onChange={(e) => setBehaviourUser(e.target.value)}
              placeholder="Filter by username (leave blank for live global stream)"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            />
            <button type="button" onClick={() => void loadTab()} className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
              Apply
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {behaviourData.byType.map((g: any) => (
              <span key={g.type} className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold">
                {g.type}: {g.count}
              </span>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b text-slate-500">
                <tr><th className="py-2 pr-3">Time</th><th className="py-2 pr-3">User</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Post</th><th className="py-2">Tab</th></tr>
              </thead>
              <tbody>
                {[
                  ...liveEvents.map((le, idx) => ({
                    id: `live_${le.eventId || idx}`,
                    username: le.username || le.userId || 'user',
                    type: le.type,
                    postId: le.postId || le.targetEntityId || '-',
                    sourceTab: le.feedSurface || 'live',
                    createdAt: le.createdAt || new Date().toISOString(),
                    isLive: true,
                  })),
                  ...behaviourData.stream,
                ]
                  .slice(0, 60)
                  .map((e: any) => (
                    <tr key={e.id} className={`border-b border-slate-100 ${e.isLive ? 'bg-emerald-50/40' : ''}`}>
                      <td className="py-1.5 pr-3 text-slate-500">{new Date(e.createdAt).toLocaleString()}</td>
                      <td className="py-1.5 pr-3 font-medium">
                        <Link
                          href={`/admin/recommendations/users/${encodeURIComponent(e.username)}`}
                          className="text-indigo-600 hover:underline"
                        >
                          @{e.username}
                        </Link>
                      </td>
                      <td className="py-1.5 pr-3 font-semibold">{e.type}</td>
                      <td className="py-1.5 pr-3 font-mono">{e.postId}</td>
                      <td className="py-1.5">{e.sourceTab || '-'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* INTERESTS */}
      {!loading && activeTab === 'interests' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={interestUser}
              onChange={(e) => setInterestUser(e.target.value)}
              placeholder="Username (e.g. sports_tester)"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            />
            <button type="button" onClick={() => void loadTab()} className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
              Load
            </button>
          </div>
          {interestData && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-bold mb-2">Current Topic Scores (@{interestData.user.username})</h3>
                {interestData.current.map((i: any) => (
                  <div key={i.topicId} className="flex justify-between text-sm py-1 border-b border-slate-100 last:border-0">
                    <span>{i.topicName}</span><span className="font-mono font-semibold">{i.score}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-bold mb-2">Recent Driving Events</h3>
                {interestData.drivingEvents.slice(0, 12).map((e: any) => (
                  <div key={e.id} className="text-xs py-1 border-b border-slate-100 last:border-0">
                    <b>{e.type}</b> on <span className="font-mono">{e.postId}</span> ({e.topics.join(', ') || 'none'})
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CANDIDATES */}
      {!loading && activeTab === 'candidates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold">Candidates by Source</h3>
            <div className="flex justify-between text-sm"><span>Followed (50% target)</span><b>{counts.bySource?.followed ?? 0}</b></div>
            <div className="flex justify-between text-sm"><span>Interests (30% target)</span><b>{counts.bySource?.interests ?? 0}</b></div>
            <div className="flex justify-between text-sm"><span>Trending / New (20% target)</span><b>{counts.bySource?.trending_or_new ?? 0}</b></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold">Removed by Filter Reason</h3>
            <div className="flex justify-between text-sm"><span>Already seen</span><b>{counts.byFilterReason?.seen ?? 0}</b></div>
            <div className="flex justify-between text-sm"><span>Duplicate across sources</span><b>{counts.byFilterReason?.duplicate ?? 0}</b></div>
            <div className="flex justify-between text-sm"><span>Blocked / muted authors</span><b>{counts.byFilterReason?.excluded_author ?? 0}</b></div>
            <div className="flex justify-between text-sm"><span>Hidden (Not Interested)</span><b>{counts.byFilterReason?.hidden_post ?? 0}</b></div>
          </div>
        </div>
      )}

      {/* RANKING */}
      {!loading && activeTab === 'ranking' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 overflow-x-auto">
          <h3 className="text-sm font-bold mb-2">
            Candidate Score Parts & Active Weights (cfg v{selectedTrace?.configVersion ?? 1})
          </h3>
          <table className="w-full text-xs text-left">
            <thead className="border-b text-slate-500">
              <tr>
                <th className="py-2 pr-3">Post</th>
                <th className="py-2 pr-3">Interest</th>
                <th className="py-2 pr-3">Affinity</th>
                <th className="py-2 pr-3">Recency</th>
                <th className="py-2 pr-3">Engagement</th>
                <th className="py-2 pr-3">Following</th>
                <th className="py-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {traceCandidates.slice(0, 25).map((c) => (
                <tr key={c.postId} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-mono">{c.postId}</td>
                  <td className="py-1.5 pr-3">{c.scoreParts?.interestMatch}</td>
                  <td className="py-1.5 pr-3">{c.scoreParts?.authorAffinity}</td>
                  <td className="py-1.5 pr-3">{c.scoreParts?.recency}</td>
                  <td className="py-1.5 pr-3">{c.scoreParts?.engagementRate}</td>
                  <td className="py-1.5 pr-3">{c.scoreParts?.isFollowing}</td>
                  <td className="py-1.5 font-bold text-indigo-600">{c.totalScore}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* PERSONALIZATION (SIDE-BY-SIDE) */}
      {!loading && activeTab === 'personalization' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input value={compareA} onChange={(e) => setCompareA(e.target.value)} className="rounded-lg border px-3 py-1.5 text-sm bg-white" />
            <span className="self-center text-xs font-bold text-slate-400">vs</span>
            <input value={compareB} onChange={(e) => setCompareB(e.target.value)} className="rounded-lg border px-3 py-1.5 text-sm bg-white" />
            <button type="button" onClick={() => void loadTab()} className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Compare</button>
          </div>

          {compareData && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[compareData.userA, compareData.userB].map((u: any) => (
                <div key={u.user.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <h3 className="text-sm font-bold">@{u.user.username}</h3>
                  <div className="text-xs text-slate-500">
                    Top Interests: {u.interests.slice(0, 3).map((i: any) => `${i.topicName} (${i.score})`).join(', ') || 'none'}
                  </div>
                  <div className="space-y-1 pt-2">
                    {u.recommendations.slice(0, 6).map((r: any, idx: number) => (
                      <div key={r.postId} className="flex justify-between text-xs bg-slate-50 rounded px-2 py-1">
                        <span className="font-mono">#{idx + 1} {r.postId}</span>
                        <span className="font-semibold">{r.breakdown?.totalScore}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CONTENT */}
      {!loading && activeTab === 'content' && contentStats && (
        <UntaggedPostsPanel
          posts={contentStats.untaggedPosts || []}
          topics={contentStats.allSelectableTopics || []}
          pagination={
            contentStats.untaggedPostsPagination || {
              page: contentPage,
              limit: 12,
              total: contentStats.untaggedPostsTotal ?? (contentStats.untaggedPosts?.length || 0),
              hasMore: false,
            }
          }
          loading={contentLoading}
          onPageChange={(nextPage) => void handleContentPageChange(nextPage)}
          onSavePostTopics={handleSavePostTopics}
          onNotify={(type, message) => setToast({ type, message })}
        />
      )}

      {/* SETTINGS + PREVIEW */}
      {!loading && activeTab === 'settings' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Ranking Weights Config (Independent Home & Reels)</h3>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(['home', 'reels'] as const).map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setConfigId(cid)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      configId === cid ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {cid === 'home' ? 'Home Feed' : 'Reels Feed'}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={configJson}
              onChange={(e) => setConfigJson(e.target.value)}
              rows={14}
              className="w-full font-mono text-xs rounded-lg border border-slate-200 bg-slate-50 p-3"
            />
            <div className="flex flex-wrap gap-2">
              <input
                value={previewUser}
                onChange={(e) => setPreviewUser(e.target.value)}
                placeholder="Preview user (e.g. sports_tester)"
                className="rounded-lg border px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handlePreviewConfig()}
                className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Preview Effect
              </button>
              <input
                value={configReason}
                onChange={(e) => setConfigReason(e.target.value)}
                placeholder="Reason for change"
                className="flex-1 rounded-lg border px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
              >
                <Save className="w-3.5 h-3.5" /> Save Weights
              </button>
            </div>

            {previewResult && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-xs space-y-1">
                <div className="font-bold">Dry-run Preview for @{previewResult.username}</div>
                {previewResult.after.slice(0, 6).map((r: any) => (
                  <div key={r.postId} className="flex justify-between font-mono">
                    <span>#{r.rank} {r.postId}</span>
                    <span>score={r.score} ({r.delta >= 0 ? `+${r.delta}` : r.delta} pos)</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {configData?.history?.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <h3 className="text-sm font-bold">Change History</h3>
              {configData.history.map((h: any) => (
                <div key={h.id} className="text-xs border-b border-slate-100 pb-2 last:border-0">
                  <b>v{h.version ?? '?'}</b> • {new Date(h.createdAt).toLocaleString()} — by {h.changedBy}
                  {h.reason ? ` (${h.reason})` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <RecDecisionDrawer
        item={selectedPostExplain ? { ...selectedPostExplain, configSnapshot: selectedTrace?.configSnapshot, configId: selectedTrace?.configId, configVersion: selectedTrace?.configVersion, drivingEventIds: selectedTrace?.drivingEventIds } : null}
        onClose={() => setSelectedPostExplain(null)}
      />

      <AdminToast
        message={toast?.message ?? null}
        type={toast?.type ?? 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
