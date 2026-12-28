'use client';

import React from 'react';
import { X } from 'lucide-react';

interface RecDecisionDrawerProps {
  item: any | null;
  onClose: () => void;
}

export function RecDecisionDrawer({ item, onClose }: RecDecisionDrawerProps) {
  if (!item) return null;

  const parts = item.scoreBreakdown || item.scoreParts || {};
  const weights = item.configSnapshot?.rankingWeights || {};

  const rows = [
    { key: 'interestMatch', label: 'Topic Interest', raw: parts.interestMatch ?? 0, weight: weights.interestMatch ?? 0 },
    { key: 'hashtagMatch', label: 'Hashtag Interest', raw: parts.hashtagMatch ?? 0, weight: weights.hashtagMatch ?? 0 },
    { key: 'authorAffinity', label: 'Creator Affinity', raw: parts.authorAffinity ?? 0, weight: weights.authorAffinity ?? 0 },
    { key: 'recency', label: 'Content Freshness', raw: parts.recency ?? 0, weight: weights.recency ?? 0 },
    { key: 'engagementRate', label: 'Engagement / Trending', raw: parts.engagementRate ?? 0, weight: weights.engagementRate ?? 0 },
    { key: 'isFollowing', label: 'Following Relationship', raw: parts.isFollowing ?? 0, weight: weights.isFollowing ?? 0 },
  ].map((r) => ({ ...r, contrib: Number((r.raw * r.weight).toFixed(4)) }));

  const negativeContrib = Number(
    (((parts.negativePenalty ?? 0) as number) * ((weights.negativePenalty ?? 0) as number)).toFixed(4),
  );
  const posSum = rows.reduce((acc, r) => acc + Math.max(0, r.contrib), 0) || 1;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 overflow-y-auto p-5 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Recommendation Decision Explanation</h3>
            <p className="text-xs text-slate-500 font-mono mt-0.5">{item.postId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <div className="text-slate-500">Config Snapshot</div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {item.configId || 'home'} v{item.configVersion ?? 1}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <div className="text-slate-500">Selection Type</div>
            <div className="font-semibold text-slate-900 mt-0.5">
              {item.isExploration ? 'Exploration' : 'Personalized'}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <div className="text-slate-500">Final Score</div>
            <div className="font-mono font-bold text-indigo-600 mt-0.5">
              {parts.totalScore ?? item.totalScore ?? item.score ?? 0}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <div className="text-slate-500">Move Reason</div>
            <div className="font-semibold text-slate-900 mt-0.5">{item.moveReason || 'unchanged'}</div>
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Signal Contributions (Exact Config Snapshot)
          </h4>
          {rows.map((r) => {
            const pct = Math.round((r.contrib / posSum) * 100);
            return (
              <div key={r.key} className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium text-slate-700">{r.label}</span>
                  <span className="font-mono text-slate-600">
                    {pct}% ({r.raw.toFixed(2)} × {r.weight})
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              </div>
            );
          })}
          {negativeContrib > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex justify-between">
              <span>Negative Penalty Applied</span>
              <span className="font-mono font-semibold">-{negativeContrib}</span>
            </div>
          )}
        </div>

        {Array.isArray(item.drivingEventIds) && item.drivingEventIds.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Recent Driving Events ({item.drivingEventIds.length})
            </h4>
            <div className="flex flex-wrap gap-1">
              {item.drivingEventIds.slice(0, 10).map((eid: string) => (
                <span key={eid} className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                  {eid.slice(0, 12)}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
