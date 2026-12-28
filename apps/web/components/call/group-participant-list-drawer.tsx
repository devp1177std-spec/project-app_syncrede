'use client';

import React from 'react';
import { MicOff, UserPlus, Video, VideoOff, X } from 'lucide-react';
import type { CallParticipantStatus, GroupCallParticipantDto } from '@social/types';
import { getCallInitials } from './call-utils';

interface GroupParticipantListDrawerProps {
  participants: GroupCallParticipantDto[];
  activeSpeakerUserIds: string[];
  currentUserId: string;
  onOpenInvite: () => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<CallParticipantStatus, string> = {
  JOINED: 'In call',
  INVITED: 'Invited',
  RINGING: 'Ringing…',
  DECLINED: 'Declined',
  LEFT: 'Left',
  DISCONNECTED: 'Reconnecting…',
  MISSED: 'Missed',
};

export function GroupParticipantListDrawer({
  participants,
  activeSpeakerUserIds,
  currentUserId,
  onOpenInvite,
  onClose,
}: GroupParticipantListDrawerProps) {
  const joinedCount = participants.filter((p) => p.status === 'JOINED').length;

  return (
    <aside
      aria-label="Call participants"
      className="fixed inset-x-0 bottom-0 md:inset-y-0 md:left-auto md:right-0 md:w-80 z-[72] bg-slate-900 border-t md:border-t-0 md:border-l border-white/10 text-white rounded-t-3xl md:rounded-none shadow-2xl flex flex-col max-h-[65vh] md:max-h-full"
    >
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">Participants ({joinedCount})</h3>
          <p className="text-[11px] text-slate-400">{participants.length} total</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-xs font-semibold transition"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close participant list"
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {participants.map((p) => {
          const name = p.user.displayName || p.user.username || 'Member';
          const isSpeaking = activeSpeakerUserIds.includes(p.userId);
          return (
            <div
              key={p.userId}
              className={`flex items-center gap-3 px-2.5 py-2 rounded-xl ${
                isSpeaking ? 'bg-emerald-500/15 ring-1 ring-emerald-400/40' : 'bg-white/5'
              }`}
            >
              {p.user.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.user.avatar}
                  alt={name}
                  className="w-9 h-9 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-blue-500 to-violet-600 text-xs font-bold flex items-center justify-center shrink-0">
                  {getCallInitials(name)}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate">
                  {name}
                  {p.userId === currentUserId ? ' (You)' : ''}
                </p>
                <p
                  className={`text-[11px] truncate ${
                    p.status === 'JOINED'
                      ? 'text-emerald-300'
                      : p.status === 'DISCONNECTED'
                        ? 'text-amber-300'
                        : 'text-slate-400'
                  }`}
                >
                  {STATUS_LABEL[p.status] || p.status}
                </p>
              </div>

              {p.status === 'JOINED' && (
                <div className="flex items-center gap-1.5 text-slate-300 shrink-0">
                  {p.isMuted && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                  {p.isCameraOn ? (
                    <Video className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <VideoOff className="w-3.5 h-3.5 text-slate-500" />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
