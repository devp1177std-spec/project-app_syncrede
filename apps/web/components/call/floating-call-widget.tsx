'use client';

import React from 'react';
import { Maximize2, Mic, MicOff, PhoneOff, Users, Video } from 'lucide-react';
import type { GroupCallDto } from '@social/types';
import { formatCallDuration, getCallInitials } from './call-utils';

interface FloatingCallWidgetProps {
  call: GroupCallDto;
  durationSec: number;
  participantCount: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onExpand: () => void;
  onLeave: () => void;
}

export function FloatingCallWidget({
  call,
  durationSec,
  participantCount,
  isMuted,
  onToggleMute,
  onExpand,
  onLeave,
}: FloatingCallWidgetProps) {
  const groupName = call.group?.name || 'Group Call';

  return (
    <div
      role="region"
      aria-label={`Minimized call in ${groupName}`}
      className="fixed bottom-20 md:bottom-5 right-3 md:right-5 z-[65] w-[calc(100vw-1.5rem)] max-w-xs bg-slate-900/95 backdrop-blur-xl text-white border border-white/15 rounded-2xl p-3 shadow-[0_18px_40px_rgba(15,23,42,0.45)] flex items-center gap-3"
    >
      <button
        type="button"
        onClick={onExpand}
        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
        aria-label="Return to group call"
      >
        <div className="relative shrink-0">
          <span className="absolute -inset-0.5 rounded-xl bg-emerald-400/30 animate-pulse" />
          {call.group?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={call.group.imageUrl}
              alt={groupName}
              className="relative w-10 h-10 rounded-xl object-cover"
            />
          ) : (
            <div className="relative w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-500 to-blue-600 flex items-center justify-center text-xs font-bold">
              {getCallInitials(groupName)}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold truncate flex items-center gap-1.5">
            {call.type === 'VIDEO' && <Video className="w-3 h-3 text-emerald-400 shrink-0" />}
            <span className="truncate">{groupName}</span>
          </p>
          <p className="text-[11px] text-slate-300 tabular-nums flex items-center gap-2">
            <span>{formatCallDuration(durationSec)}</span>
            <span className="inline-flex items-center gap-0.5 text-slate-400">
              <Users className="w-3 h-3" />
              {participantCount}
            </span>
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
            isMuted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25'
          }`}
        >
          {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onExpand}
          aria-label="Expand call"
          className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave call"
          className="w-8 h-8 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center transition"
        >
          <PhoneOff className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
