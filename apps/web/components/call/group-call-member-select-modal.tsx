'use client';

import React, { useMemo, useState } from 'react';
import { Check, Phone, Users, Video, X } from 'lucide-react';
import type { CallType, GroupMemberDto } from '@social/types';
import { getCallInitials } from './call-utils';

interface GroupCallMemberSelectModalProps {
  groupName: string;
  callType: CallType;
  members: GroupMemberDto[];
  currentUserId: string;
  maxParticipants?: number;
  isSubmitting?: boolean;
  onStart: (selectedUserIds: string[]) => void;
  onClose: () => void;
}

export function GroupCallMemberSelectModal({
  groupName,
  callType,
  members,
  currentUserId,
  maxParticipants = 20,
  isSubmitting = false,
  onStart,
  onClose,
}: GroupCallMemberSelectModalProps) {
  const eligibleMembers = useMemo(
    () => members.filter((m) => m.userId !== currentUserId),
    [members, currentUserId],
  );
  const maxInvitees = Math.max(1, maxParticipants - 1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggle = (userId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(userId)) return prev.filter((id) => id !== userId);
      if (prev.length >= maxInvitees) return prev;
      return [...prev, userId];
    });
  };

  const selectAll = () => {
    setSelectedIds(eligibleMembers.slice(0, maxInvitees).map((m) => m.userId));
  };

  const clearAll = () => setSelectedIds([]);
  const isVideo = callType === 'VIDEO';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Select members for ${isVideo ? 'video' : 'voice'} call`}
      className="fixed inset-0 z-[75] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              {isVideo ? (
                <Video className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <Phone className="w-4 h-4 text-blue-600 shrink-0" />
              )}
              <span className="truncate">Start {isVideo ? 'video' : 'voice'} call</span>
            </h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">{groupName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close member selector"
            className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-600 font-medium">
            {selectedIds.length} selected (max {maxInvitees})
          </span>
          <div className="flex items-center gap-3">
            {eligibleMembers.length > 0 && (
              <button
                type="button"
                onClick={selectedIds.length === Math.min(eligibleMembers.length, maxInvitees) ? clearAll : selectAll}
                className="text-blue-600 font-semibold hover:underline"
              >
                {selectedIds.length === Math.min(eligibleMembers.length, maxInvitees)
                  ? 'Clear'
                  : 'Select all'}
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {eligibleMembers.length === 0 ? (
            <div className="py-10 text-center text-slate-400">
              <Users className="w-8 h-8 mx-auto mb-2 opacity-60" />
              <p className="text-sm font-medium text-slate-600">No other members in this group</p>
              <p className="text-xs mt-1">Add members to start a group call.</p>
            </div>
          ) : (
            eligibleMembers.map((member) => {
              const checked = selectedIds.includes(member.userId);
              const name = member.user.displayName || member.user.username || 'Member';
              const disabled = !checked && selectedIds.length >= maxInvitees;
              return (
                <button
                  key={member.userId}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(member.userId)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition ${
                    checked
                      ? 'bg-blue-50 text-blue-950'
                      : 'hover:bg-slate-50 text-slate-800 disabled:opacity-40'
                  }`}
                >
                  {member.user.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={member.user.avatar}
                      alt={name}
                      className="w-10 h-10 rounded-full object-cover border border-slate-100 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-blue-500 to-violet-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {getCallInitials(name)}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{name}</p>
                    <p className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
                      <span>@{member.user.username}</span>
                      {member.user.isOnline && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Online
                        </span>
                      )}
                    </p>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                      checked
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="p-4 border-t border-slate-100 bg-white flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0 || isSubmitting}
            onClick={() => onStart(selectedIds)}
            className="flex-[1.5] h-11 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 transition"
          >
            {isVideo ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
            <span>
              {isSubmitting
                ? 'Starting…'
                : `Call ${selectedIds.length > 0 ? `(${selectedIds.length})` : ''}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
