'use client';

import React from 'react';
import { Phone, Users, Video } from 'lucide-react';
import type { GroupCallDto } from '@social/types';

interface ActiveGroupCallBannerProps {
  call: GroupCallDto;
  isJoined: boolean;
  isBusyElsewhere: boolean;
  onJoinOrReturn: () => void;
}

export function ActiveGroupCallBanner({
  call,
  isJoined,
  isBusyElsewhere,
  onJoinOrReturn,
}: ActiveGroupCallBannerProps) {
  const isVideo = call.type === 'VIDEO';
  const count = call.activeParticipantCount || 1;

  return (
    <div
      role="status"
      aria-live="polite"
      className="px-3 sm:px-4 py-2.5 bg-emerald-50 border-b border-emerald-200/80 flex items-center justify-between gap-3 shrink-0"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5 truncate">
            {isVideo ? <Video className="w-3.5 h-3.5 shrink-0" /> : <Phone className="w-3.5 h-3.5 shrink-0" />}
            <span>Active {isVideo ? 'video' : 'voice'} call</span>
          </p>
          <p className="text-[11px] text-emerald-700 flex items-center gap-1">
            <Users className="w-3 h-3" />
            <span>
              {count} {count === 1 ? 'participant' : 'participants'} in call
            </span>
          </p>
        </div>
      </div>

      <button
        type="button"
        disabled={isBusyElsewhere && !isJoined}
        onClick={onJoinOrReturn}
        className="px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold shrink-0 transition active:scale-95"
      >
        {isJoined ? 'Return' : 'Join'}
      </button>
    </div>
  );
}
