'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, UserPlus, X } from 'lucide-react';
import type { GroupMemberDto } from '@social/types';
import { apiClient } from '@/lib/api-client';
import { getCallInitials } from './call-utils';

interface InviteGroupMembersModalProps {
  groupId: string;
  alreadyJoinedUserIds: string[];
  onInvite: (userIds: string[]) => Promise<void>;
  onClose: () => void;
}

export function InviteGroupMembersModal({
  groupId,
  alreadyJoinedUserIds,
  onInvite,
  onClose,
}: InviteGroupMembersModalProps) {
  const [members, setMembers] = useState<GroupMemberDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiClient.groups
      .getById(groupId)
      .then((res) => {
        if (!cancelled && res.success && res.data?.members) {
          setMembers(res.data.members);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  const eligible = useMemo(
    () => members.filter((m) => !alreadyJoinedUserIds.includes(m.userId)),
    [members, alreadyJoinedUserIds],
  );

  const toggle = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleConfirm = async () => {
    if (selectedIds.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onInvite(selectedIds);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Invite members to call"
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-sm bg-slate-900 text-white rounded-t-3xl sm:rounded-3xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[75vh]">
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-400" />
            <span>Invite members</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite modal"
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading group members…</span>
            </div>
          ) : eligible.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">
              All group members are already in the call.
            </p>
          ) : (
            eligible.map((m) => {
              const name = m.user.displayName || m.user.username || 'Member';
              const checked = selectedIds.includes(m.userId);
              return (
                <button
                  key={m.userId}
                  type="button"
                  onClick={() => toggle(m.userId)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition ${
                    checked ? 'bg-blue-600/25' : 'hover:bg-white/5'
                  }`}
                >
                  {m.user.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.user.avatar} alt={name} className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-blue-500 to-violet-600 text-xs font-bold flex items-center justify-center">
                      {getCallInitials(name)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold truncate">{name}</p>
                    <p className="text-[11px] text-slate-400 truncate">@{m.user.username}</p>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      checked ? 'bg-blue-500 border-blue-500 text-white' : 'border-white/25'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="p-3.5 border-t border-white/10 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-10 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0 || isSubmitting}
            onClick={handleConfirm}
            className="flex-[1.5] h-10 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-semibold transition"
          >
            {isSubmitting ? 'Inviting…' : `Invite (${selectedIds.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
