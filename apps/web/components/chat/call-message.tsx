'use client';

import React from 'react';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, Users, Video } from 'lucide-react';
import type { CallDto, GroupCallDto } from '@social/types';
import { formatCallDuration } from '@/components/call/call-utils';

interface CallMessageProps {
  call?: CallDto | null;
  groupCall?: GroupCallDto | null;
  isMe: boolean;
}

export function CallMessage({ call, groupCall, isMe }: CallMessageProps) {
  if (groupCall) {
    const isVideo = groupCall.type === 'VIDEO';
    const isMissed =
      groupCall.endReason === 'timeout' || groupCall.endReason === 'all_declined';
    const Icon = isMissed ? PhoneMissed : isVideo ? Video : Users;
    const accentClass = isMissed
      ? isMe
        ? 'bg-rose-400/30 text-white'
        : 'bg-rose-50 text-rose-600'
      : isMe
        ? 'bg-white/15 text-white'
        : 'bg-blue-50 text-blue-600';
    const label = isMissed
      ? `Missed group ${isVideo ? 'video' : 'voice'} call`
      : `Group ${isVideo ? 'video' : 'voice'} call`;
    const participantCount = groupCall.participants?.length || 0;
    const subtitleParts: string[] = [];
    if (typeof groupCall.durationSec === 'number' && groupCall.durationSec > 0) {
      subtitleParts.push(formatCallDuration(groupCall.durationSec));
    }
    if (participantCount > 0) {
      subtitleParts.push(`${participantCount} invited`);
    }

    return (
      <div className="flex items-center gap-2.5 min-w-[185px]">
        <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${accentClass}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-[13px] font-semibold leading-snug truncate">{label}</p>
          <p className={`text-[11px] tabular-nums ${isMe ? 'text-blue-100' : 'text-slate-500'}`}>
            {subtitleParts.join(' · ') || (isVideo ? 'Video' : 'Voice')}
          </p>
        </div>
      </div>
    );
  }

  if (!call) return null;
  const isVideo = call.type === 'VIDEO';
  const status = call.status;

  let label = isVideo ? 'Video call' : 'Voice call';
  let subtitle = '';
  let Icon = isVideo ? Video : isMe ? PhoneOutgoing : PhoneIncoming;
  let accentClass = isMe
    ? 'bg-white/15 text-white'
    : 'bg-blue-50 text-blue-600';

  if (status === 'MISSED') {
    label = isMe
      ? `No answer · ${isVideo ? 'Video' : 'Voice'} call`
      : `Missed ${isVideo ? 'video' : 'voice'} call`;
    Icon = PhoneMissed;
    accentClass = isMe ? 'bg-rose-400/30 text-white' : 'bg-rose-50 text-rose-600';
  } else if (status === 'DECLINED') {
    label = isVideo ? 'Declined video call' : 'Declined voice call';
    Icon = PhoneOff;
    accentClass = isMe ? 'bg-rose-400/30 text-white' : 'bg-rose-50 text-rose-600';
  } else if (status === 'CANCELLED') {
    label = isVideo ? 'Cancelled video call' : 'Cancelled voice call';
    Icon = PhoneOff;
    accentClass = isMe ? 'bg-white/15 text-blue-100' : 'bg-slate-100 text-slate-600';
  } else if (status === 'BUSY') {
    label = 'Line busy';
    Icon = PhoneOff;
    accentClass = isMe ? 'bg-white/15 text-blue-100' : 'bg-amber-50 text-amber-600';
  } else if (status === 'FAILED') {
    label = `Failed ${isVideo ? 'video' : 'voice'} call`;
    Icon = PhoneOff;
    accentClass = isMe ? 'bg-rose-400/30 text-white' : 'bg-rose-50 text-rose-600';
  } else {
    label = `${isMe ? 'Outgoing' : 'Incoming'} ${isVideo ? 'video' : 'voice'} call`;
    if (typeof call.durationSec === 'number' && call.durationSec > 0) {
      subtitle = formatCallDuration(call.durationSec);
    }
    Icon = isVideo ? Video : isMe ? PhoneOutgoing : PhoneIncoming;
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[175px]">
      <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${accentClass}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs sm:text-[13px] font-semibold leading-snug truncate">{label}</p>
        {subtitle ? (
          <p className={`text-[11px] tabular-nums ${isMe ? 'text-blue-100' : 'text-slate-500'}`}>
            {subtitle}
          </p>
        ) : (
          <p className={`text-[11px] ${isMe ? 'text-blue-100/80' : 'text-slate-400'} flex items-center gap-1`}>
            {isVideo ? <Video className="w-3 h-3" /> : <Phone className="w-3 h-3" />}
            <span>{isVideo ? 'Video' : 'Voice'}</span>
          </p>
        )}
      </div>
    </div>
  );
}
