'use client';

import React from 'react';
import { PhoneOff, X } from 'lucide-react';
import type { CallUserPreviewDto } from '@social/types';
import type { CallUiPhase } from '@/providers/call-provider';
import { formatCallDuration, getCallInitials } from './call-utils';

interface CallStatusScreenProps {
  peer: CallUserPreviewDto | null;
  phase: CallUiPhase;
  durationSec: number;
  errorMessage: string | null;
  onDismiss: () => void;
}

const PHASE_LABELS: Record<string, string> = {
  declined: 'Call declined',
  missed: 'No answer',
  cancelled: 'Call cancelled',
  ended: 'Call ended',
  failed: 'Call failed',
  busy: 'User is busy',
  offline: 'User is offline',
};

export function CallStatusScreen({
  peer,
  phase,
  durationSec,
  errorMessage,
  onDismiss,
}: CallStatusScreenProps) {
  const displayName = peer?.displayName || peer?.username || 'Call';
  const label = PHASE_LABELS[phase] || 'Call ended';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 md:top-5 left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-5 z-[70] w-[calc(100vw-1.5rem)] max-w-xs"
    >
      <div className="bg-slate-900/95 backdrop-blur-xl text-white border border-white/10 rounded-2xl p-3.5 shadow-2xl flex items-center gap-3">
        {peer?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={peer.avatar}
            alt={displayName}
            className="w-10 h-10 rounded-full object-cover shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center shrink-0 text-xs font-bold">
            {peer ? getCallInitials(displayName) : <PhoneOff className="w-4 h-4 text-rose-400" />}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold truncate">{displayName}</p>
          <p className="text-[11px] text-slate-300 truncate">
            {errorMessage || (phase === 'ended' && durationSec > 0 ? `${label} · ${formatCallDuration(durationSec)}` : label)}
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss call status"
          className="p-1 text-slate-400 hover:text-white rounded-full transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
