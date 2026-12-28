'use client';

import React from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import type { CallType, CallUserPreviewDto } from '@social/types';
import { getCallInitials } from './call-utils';

interface OutgoingCallModalProps {
  peer: CallUserPreviewDto;
  callType: CallType;
  status: 'calling' | 'ringing' | 'connecting';
  onCancel: () => void;
}

export function OutgoingCallModal({
  peer,
  callType,
  status,
  onCancel,
}: OutgoingCallModalProps) {
  const isVideo = callType === 'VIDEO';
  const displayName = peer.displayName || peer.username || 'User';
  const statusLabel =
    status === 'ringing' ? 'Ringing…' : status === 'connecting' ? 'Connecting…' : 'Calling…';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Outgoing ${isVideo ? 'video' : 'voice'} call to ${displayName}`}
      className="fixed inset-0 z-[70] bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white flex flex-col items-center justify-between py-16 px-6"
    >
      <div className="flex flex-col items-center gap-1.5 text-center">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-medium text-slate-200">
          {isVideo ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          <span>{isVideo ? 'Video Call' : 'Voice Call'}</span>
        </span>
      </div>

      <div className="flex flex-col items-center gap-5 text-center">
        <div className="relative">
          <span className="absolute -inset-4 rounded-full bg-blue-500/20 animate-ping" />
          <span className="absolute -inset-2 rounded-full bg-blue-500/25 animate-pulse" />
          {peer.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={peer.avatar}
              alt={displayName}
              className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover ring-4 ring-white/20"
            />
          ) : (
            <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-tr from-blue-500 via-indigo-500 to-violet-600 flex items-center justify-center font-bold text-3xl ring-4 ring-white/20">
              {getCallInitials(displayName)}
            </div>
          )}
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{displayName}</h2>
          <p className="text-sm text-slate-300 mt-1">{statusLabel}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel call"
        className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition"
      >
        <PhoneOff className="w-7 h-7" />
      </button>
    </div>
  );
}
