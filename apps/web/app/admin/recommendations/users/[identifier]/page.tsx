'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Eye, Loader2, Radio, RefreshCw } from 'lucide-react';
import { fetchApi } from '@/lib/api-client';
import { useAdminAnalyticsSocket } from '@/hooks/use-admin-analytics-socket';
import { RecDecisionDrawer } from '@/components/admin/rec-decision-drawer';

type OutcomeFilter = 'ALL' | 'RECOMMENDED' | 'DISPLAYED' | 'WATCHED' | 'COMPLETED' | 'SKIPPED';

export default function AdminUserRecommendationInspectPage() {
  const params = useParams<{ identifier: string }>();
  const identifier = decodeURIComponent(params?.identifier || '');

  const [surface, setSurface] = useState<'' | 'REELS' | 'HOME'>('');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('ALL');
  const [data, setData] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<any>(null);

  const { isSubscribed, profilePulseAt } = useAdminAnalyticsSocket({
    watchUserId: data?.user?.id ?? null,
  });

  const load = useCallback(async () => {
    if (!identifier) return;
    setLoading(true);
    setError(null);
    const surfQs = surface ? `?surface=${surface}` : '';
    const [inspRes, tlRes] = await Promise.all([
      fetchApi<any>(`api/admin/analytics/users/${encodeURIComponent(identifier)}/inspection${surfQs}`),
      fetchApi<any>(`api/admin/analytics/users/${encodeURIComponent(identifier)}/timeline${surfQs}`),
    ]);
    if (inspRes.success) setData(inspRes.data);
    else setError(inspRes.error?.message || 'Failed to load user inspection');
    if (tlRes.success && Array.isArray(tlRes.data?.events)) setTimeline(tlRes.data.events);
    setLoading(false);
  }, [identifier, surface]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh automatically when this watched user's profile updates in real time
  useEffect(() => {
    if (profilePulseAt) void load();
  }, [profilePulseAt]);

  const items: any[] = (data?.items || []).filter((i: any) =>
    outcomeFilter === 'ALL' ? true : i.outcome === outcomeFilter,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/recommendations"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              User Inspection: @{data?.user?.username || identifier}
            </h2>
            <p className="text-xs text-slate-500 font-mono">{data?.user?.id || ''}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              isSubscribed ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Radio className="h-3 w-3" /> {isSubscribed ? 'Live' : 'Connecting'}
          </span>
          <select
            value={surface}
            onChange={(e) => setSurface(e.target.value as any)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Surfaces</option>
            <option value="REELS">Reels</option>
            <option value="HOME">Home Feed</option>
          </select>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>}
      {loading && !data && (
        <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" /> Loading user inspection...
        </div>
      )}

      {data && (
        <>
          {/* Active Session Summary */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {[
              { label: 'Session Status', value: data.activeSession?.isActive ? 'Active' : 'Idle' },
              { label: 'Current Surface', value: data.activeSession?.currentSurface || '-' },
              { label: 'Active Time', value: `${Math.round((data.activeSession?.activeDurationMs || 0) / 1000)}s` },
              { label: 'Video Watch Time', value: `${Math.round((data.activeSession?.videoWatchMs || 0) / 1000)}s` },
              { label: 'Displayed / Watched', value: `${data.activeSession?.videosDisplayed || 0} / ${data.activeSession?.videosWatched || 0}` },
              { label: 'Skipped / Interactions', value: `${data.activeSession?.videosSkipped || 0} / ${data.activeSession?.interactionsCount || 0}` },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-medium text-slate-500">{k.label}</div>
                <div className="mt-1 text-base font-bold text-slate-900">{k.value}</div>
              </div>
            ))}
          </div>

          {/* 4-Stage Outcome Filter */}
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'RECOMMENDED', 'DISPLAYED', 'WATCHED', 'COMPLETED', 'SKIPPED'] as OutcomeFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setOutcomeFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  outcomeFilter === f
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Recommended Videos Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Rank</th>
                  <th className="py-2.5 px-3">Post / Creator</th>
                  <th className="py-2.5 px-3">Topics & Hashtags</th>
                  <th className="py-2.5 px-3">Surface</th>
                  <th className="py-2.5 px-3">Outcome</th>
                  <th className="py-2.5 px-3">Watch / %</th>
                  <th className="py-2.5 px-3">Score</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 px-3">Explain</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.impressionId} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono font-semibold">#{item.rankPosition}</td>
                    <td className="py-2 px-3">
                      <div className="font-mono text-slate-900">{item.postId}</div>
                      <div className="text-[11px] text-slate-500">@{item.creator?.username || '-'}</div>
                    </td>
                    <td className="py-2 px-3 text-[11px]">
                      <div>{item.topics.join(', ') || '-'}</div>
                      <div className="text-indigo-600">{item.hashtags.slice(0, 3).map((h: string) => `#${h}`).join(' ')}</div>
                    </td>
                    <td className="py-2 px-3">{item.feedSurface}</td>
                    <td className="py-2 px-3 font-semibold">{item.outcome}</td>
                    <td className="py-2 px-3 font-mono">
                      {Math.round((item.watchDurationMs || 0) / 1000)}s / {Math.round(item.completionPct || 0)}%
                      {item.replayCount > 0 ? ` (${item.replayCount}x)` : ''}
                    </td>
                    <td className="py-2 px-3 font-mono">{Number(item.score || 0).toFixed(3)}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.isExploration ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-700'
                        }`}
                      >
                        {item.isExploration ? 'Exploration' : 'Personalized'}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline"
                      >
                        <Eye className="h-3.5 w-3.5" /> Why?
                      </button>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-slate-400">
                      No recommendation impressions recorded for this filter yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Interest Profile (Short / Long / Negative / Confidence) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Topic Interests</h3>
              {(data.profile?.topics || []).slice(0, 10).map((t: any) => (
                <div key={t.id} className="flex justify-between text-xs border-b border-slate-100 pb-1 last:border-0">
                  <span className="font-medium">{t.name}</span>
                  <span className="font-mono text-slate-600">
                    {t.score} (S:{t.shortTermScore} L:{t.longTermScore} N:{t.negativeScore})
                  </span>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Hashtag Interests</h3>
              {(data.profile?.hashtags || []).slice(0, 10).map((h: any) => (
                <div key={h.id} className="flex justify-between text-xs border-b border-slate-100 pb-1 last:border-0">
                  <span className="font-medium text-indigo-600">#{h.tag}</span>
                  <span className="font-mono text-slate-600">{h.score}</span>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Creator Affinities</h3>
              {(data.profile?.authors || []).slice(0, 10).map((a: any) => (
                <div key={a.id} className="flex justify-between text-xs border-b border-slate-100 pb-1 last:border-0">
                  <span className="font-medium">@{a.username}</span>
                  <span className="font-mono text-slate-600">
                    {a.score} (C:{a.completionCount} S:{a.skipCount})
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Chronological Behavior Timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Chronological Behavior Timeline</h3>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
              {timeline.map((ev) => (
                <div key={ev.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-400">{new Date(ev.createdAt).toLocaleTimeString()}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">{ev.type}</span>
                    {ev.postId && <span className="font-mono text-slate-600">{ev.postId}</span>}
                    {ev.topics?.length > 0 && <span className="text-indigo-600">[{ev.topics.join(', ')}]</span>}
                  </div>
                  <div className="font-mono text-slate-500">
                    {ev.feedSurface || '-'}
                    {typeof ev.watchPct === 'number' ? ` · ${Math.round(ev.watchPct)}%` : ''}
                    {typeof ev.activeDurationMs === 'number' ? ` · ${Math.round(ev.activeDurationMs / 1000)}s` : ''}
                    {ev.replayCount > 0 ? ` · ${ev.replayCount} replays` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <RecDecisionDrawer item={selectedItem} onClose={() => setSelectedItem(null)} />
    </div>
  );
}
