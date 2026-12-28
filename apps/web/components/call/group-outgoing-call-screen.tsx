'use client';

import React from 'react';
import { Phone, PhoneOff, Users, Video } from 'lucide-react';
import type { GroupCallDto } from '@social/types';
import { getCallInitials } from './call-utils';

interface GroupOutgoingCallScreenProps {
  call: GroupCallDto;
  onCancel: () => void;
}

export function GroupOutgoingCallScreen({ call, onCancel }: GroupOutgoingCallScreenProps) {
  const isVideo = call.type === 'VIDEO';
  const groupName = call.group?.name || 'Group Call';
  const invitedCount = call.participants.filter(
    (p) => p.status === 'INVITED' || p.status === 'RINGING',
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Calling ${groupName}`}
      className="fixed inset-0 z-[70] bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white flex flex-col items-center justify-between py-16 px-6"
    >
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-medium text-slate-200">
        {isVideo ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
        <span>Group {isVideo ? 'Video' : 'Voice'} Call</span>
      </span>

      <div className="flex flex-col items-center gap-5 text-center">
        <div className="relative">
          <span className="absolute -inset-4 rounded-3xl bg-blue-500/20 animate-ping" />
          <span className="absolute -inset-2 rounded-3xl bg-blue-500/25 animate-pulse" />
          {call.group?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={call.group.imageUrl}
              alt={groupName}
              className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl object-cover ring-4 ring-white/20"
            />
          ) : (
            <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-tr from-indigo-500 via-blue-500 to-violet-600 flex items-center justify-center font-bold text-3xl ring-4 ring-white/20">
              {getCallInitials(groupName)}
            </div>
          )}
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{groupName}</h2>
          <p className="text-sm text-slate-300 mt-1 flex items-center justify-center gap-1.5">
            <Users className="w-4 h-4 text-blue-300" />
            <span>
              Calling {invitedCount} {invitedCount === 1 ? 'member' : 'members'}…
            </span>
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel group call"
        className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition"
      >
        <PhoneOff className="w-7 h-7" />
      </button>
    </div>
  );
}
