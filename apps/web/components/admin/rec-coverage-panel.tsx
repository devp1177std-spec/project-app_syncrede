'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { fetchApi } from '@/lib/api-client';

function levelBadge(level: string, topicName?: string, surface?: string) {
  const noun = surface === 'REELS' ? 'reels' : 'content';
  switch (level) {
    case 'GLOBAL_EXHAUSTED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
          <AlertTriangle className="h-3 w-3" /> {topicName ? `${topicName} ${noun} finished` : `All ${noun} finished`}
        </span>
      );
    case 'CANDIDATE_POOL_LOW':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
          <AlertTriangle className="h-3 w-3" /> {topicName ? `${topicName} running low` : 'Pool Low'}
        </span>
      );
    case 'BUFFER_LOW':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
          Buffer Low
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
          <CheckCircle2 className="h-3 w-3" /> Available
        </span>
      );
  }
}

export function RecCoveragePanel() {
  const [surface, setSurface] = useState<'REELS' | 'HOME'>('REELS');
  const [identifier, setIdentifier] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ surface });
    if (identifier.trim()) sp.set('identifier', identifier.trim());
    const res = await fetchApi<any>(`api/admin/analytics/coverage?${sp.toString()}`);
    if (res.success) setData(res.data);
    else setError(res.error?.message || 'Failed to load content coverage');
    setLoading(false);
  }, [surface, identifier]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(['REELS', 'HOME'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSurface(s)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${
                surface === s ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {s === 'REELS' ? 'Reels' : 'Home Feed'}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="Optional username (blank = global)"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" /> Calculating inventory...
        </div>
      )}

      {!loading && data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            {[
              { label: 'Eligible Available', value: data.totalAvailable },
              { label: 'Recommended', value: data.totalRecommended },
              { label: 'Displayed', value: data.totalDisplayed },
              { label: 'Watched', value: data.totalWatched },
              { label: 'Completed', value: data.totalCompleted },
              { label: 'Remaining Unseen', value: data.totalRemaining },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-medium text-slate-500">{k.label}</div>
                <div className="mt-1 text-lg font-bold text-slate-900">{k.value}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <span className="font-semibold text-slate-700">
              Overall {surface} Pool Status {identifier.trim() ? `for @${identifier.trim()}` : '(Platform-wide)'}
            </span>
            {levelBadge(data.overallExhaustionLevel, undefined, surface)}
          </div>

          {(data.topics || []).some((t: any) => t.remaining === 0) && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 space-y-1.5">
              <div className="text-xs font-bold text-rose-900">
                Finished {surface === 'REELS' ? 'Reels' : 'Content'} Topics {identifier.trim() ? `for @${identifier.trim()}` : ''}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(data.topics || [])
                  .filter((t: any) => t.remaining === 0)
                  .map((t: any) => (
                    <span
                      key={t.topicId}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-rose-800"
                    >
                      <AlertTriangle className="h-3 w-3 text-rose-600" />
                      {t.name} {surface === 'REELS' ? 'reels' : 'content'} finished (0/{t.available} left)
                    </span>
                  ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Topic</th>
                  <th className="py-2.5 px-3 text-right">Available</th>
                  <th className="py-2.5 px-3 text-right">Recommended</th>
                  <th className="py-2.5 px-3 text-right">Displayed</th>
                  <th className="py-2.5 px-3 text-right">Watched</th>
                  <th className="py-2.5 px-3 text-right">Completed</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-right">Unique Creators</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {(data.topics || []).map((t: any) => (
                  <tr key={t.topicId} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="py-2 px-3 font-semibold text-slate-900">{t.name}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.available}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.recommended}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.displayed}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.watched}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.completed}</td>
                    <td className="py-2 px-3 text-right font-mono font-semibold">{t.remaining}</td>
                    <td className="py-2 px-3 text-right font-mono">{t.uniqueCreatorsShown}</td>
                    <td className="py-2 px-3">{levelBadge(t.exhaustionLevel, t.name, surface)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
