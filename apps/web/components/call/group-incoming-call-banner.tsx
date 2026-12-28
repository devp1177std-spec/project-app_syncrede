'use client';

import React from 'react';
import { Phone, PhoneOff, Users, Video } from 'lucide-react';
import type { GroupCallDto } from '@social/types';
import { getCallInitials } from './call-utils';

interface GroupIncomingCallBannerProps {
  call: GroupCallDto;
  onAccept: () => void;
  onDecline: () => void;
}

export function GroupIncomingCallBanner({
  call,
  onAccept,
  onDecline,
}: GroupIncomingCallBannerProps) {
  const isVideo = call.type === 'VIDEO';
  const groupName = call.group?.name || 'Group Call';
  const callerName = call.initiator?.displayName || call.initiator?.username || 'Someone';
  const participantCount = call.activeParticipantCount || 1;

  return (
    <aside
      role="alertdialog"
      aria-label={`Incoming group ${isVideo ? 'video' : 'voice'} call in ${groupName}`}
      aria-live="assertive"
      className="fixed top-16 md:top-5 left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-5 z-[70] w-[calc(100vw-1.5rem)] max-w-sm"
    >
      <div className="bg-slate-900/95 backdrop-blur-xl text-white border border-white/10 rounded-3xl p-4 shadow-[0_20px_50px_rgba(15,23,42,0.45)] animate-in fade-in slide-in-from-top-4 duration-300">
        <div className="flex items-center gap-3.5">
          <div className="relative shrink-0">
            <span className="absolute -inset-1 rounded-2xl bg-emerald-400/30 animate-ping" />
            {call.group?.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={call.group.imageUrl}
                alt={groupName}
                className="relative w-12 h-12 rounded-2xl object-cover ring-2 ring-emerald-400/70"
              />
            ) : (
              <div className="relative w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-blue-600 flex items-center justify-center font-bold text-sm ring-2 ring-emerald-400/70">
                {getCallInitials(groupName)}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold truncate">{groupName}</p>
            <p className="text-xs text-slate-300 flex items-center gap-1.5 mt-0.5 truncate">
              {isVideo ? (
                <Video className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span className="truncate">
                {callerName} started a {isVideo ? 'video' : 'voice'} call
              </span>
            </p>
            <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
              <Users className="w-3 h-3" />
              <span>
                {participantCount} {participantCount === 1 ? 'participant' : 'participants'} in call
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 mt-4">
          <button
            type="button"
            onClick={onDecline}
            aria-label="Decline group call"
            className="flex-1 h-10 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <PhoneOff className="w-4 h-4" />
            <span>Decline</span>
          </button>
          <button
            type="button"
            onClick={onAccept}
            aria-label="Accept group call"
            className="flex-1 h-10 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            {isVideo ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
            <span>Accept</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
