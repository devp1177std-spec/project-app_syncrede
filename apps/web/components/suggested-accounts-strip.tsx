'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { UserPlus, Check, Sparkles, Users } from 'lucide-react';
import type { SuggestedAccountDto } from '@social/types';
import { api } from '@/lib/api-client';
import { useAuth } from '@/providers/auth-provider';
import { UserAvatar } from '@/components/ui/user-avatar';
import { VerifiedBadge } from '@/components/ui/verified-badge';

function formatReasonLabel(account: SuggestedAccountDto): string {
  if (account.reason === 'mutual_friends' && account.mutualCount > 0) {
    return `${account.mutualCount} mutual`;
  }
  if (account.reason === 'shared_interests' && account.sharedTopics.length > 0) {
    return `Likes ${account.sharedTopics[0]}`;
  }
  return 'Popular';
}

export function SuggestedAccountsStrip() {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<SuggestedAccountDto[]>([]);
  const [pendingIds, setPendingIds] = useState<Record<string, boolean>>({});
  const [followedMap, setFollowedMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    api.feed
      .getSuggestions(8)
      .then((res) => {
        if (!cancelled && res.success && Array.isArray(res.data)) {
          setAccounts(res.data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleToggleFollow = useCallback(
    async (account: SuggestedAccountDto) => {
      if (!user || pendingIds[account.id]) return;
      const currentlyFollowing = Boolean(followedMap[account.id]);
      setPendingIds((prev) => ({ ...prev, [account.id]: true }));
      setFollowedMap((prev) => ({ ...prev, [account.id]: !currentlyFollowing }));

      try {
        const res = currentlyFollowing
          ? await api.users.unfollow(account.username)
          : await api.users.follow(account.username);
        if (!res.success) {
          setFollowedMap((prev) => ({ ...prev, [account.id]: currentlyFollowing }));
        }
      } catch {
        setFollowedMap((prev) => ({ ...prev, [account.id]: currentlyFollowing }));
      } finally {
        setPendingIds((prev) => ({ ...prev, [account.id]: false }));
      }
    },
    [user, pendingIds, followedMap],
  );

  if (accounts.length === 0) return null;

  return (
    <section
      aria-label="Suggested accounts"
      className="bg-white border border-slate-200/80 rounded-2xl p-3.5 shadow-sm"
    >
      <div className="flex items-center justify-between mb-2.5 px-0.5">
        <div className="flex items-center gap-1.5">
          <Users className="w-4 h-4 text-blue-600" />
          <h2 className="text-xs font-bold text-slate-900">Suggested for you</h2>
        </div>
        <span className="text-[11px] font-medium text-slate-400">Based on your network &amp; interests</span>
      </div>

      <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
        {accounts.map((account) => {
          const isFollowing = Boolean(followedMap[account.id]);
          const isPending = Boolean(pendingIds[account.id]);
          const reasonLabel = formatReasonLabel(account);

          return (
            <div
              key={account.id}
              className="w-[144px] shrink-0 rounded-xl border border-slate-100 bg-slate-50/70 p-3 flex flex-col items-center text-center gap-2"
            >
              <Link
                href={`/profile/${encodeURIComponent(account.username)}`}
                className="flex flex-col items-center gap-1.5 min-w-0 w-full"
              >
                <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-white shadow-sm">
                  <UserAvatar
                    src={account.avatarUrl}
                    name={account.displayName}
                    alt={account.displayName}
                    size={48}
                  />
                </div>
                <div className="w-full min-w-0">
                  <div className="flex items-center justify-center gap-1 min-w-0">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {account.displayName}
                    </span>
                    {account.isVerified && <VerifiedBadge />}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">@{account.username}</p>
                </div>
              </Link>

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200/80 text-[10px] font-medium text-slate-600 max-w-full truncate">
                <Sparkles className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                <span className="truncate">{reasonLabel}</span>
              </span>

              <button
                type="button"
                disabled={!user || isPending}
                onClick={() => void handleToggleFollow(account)}
                className={`w-full mt-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition active:scale-95 disabled:opacity-50 ${
                  isFollowing
                    ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {isFollowing ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3 h-3" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
