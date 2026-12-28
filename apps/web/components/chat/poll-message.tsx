'use client';

import React, { useState } from 'react';
import { BarChart3, Check } from 'lucide-react';
import type { ChatPollDto } from '@social/types';

interface PollMessageProps {
  poll: ChatPollDto;
  isMe: boolean;
  onVote: (pollId: string, optionIds: string[]) => Promise<unknown>;
}

export function PollMessage({ poll, isMe, onVote }: PollMessageProps) {
  const [isVoting, setIsVoting] = useState(false);
  const selectedIds = poll.userVotedOptionIds || [];
  const hasVoted = selectedIds.length > 0;
  const isExpired = Boolean(poll.expiresAt && new Date(poll.expiresAt).getTime() < Date.now());
  const canRevealResults = poll.showResults || hasVoted || isExpired;
  const canChange = !isExpired && (!hasVoted || poll.allowVoteChange);

  const handleToggleOption = async (optionId: string) => {
    if (isVoting || !canChange) return;
    let nextIds: string[];

    if (poll.allowMultiple) {
      nextIds = selectedIds.includes(optionId)
        ? selectedIds.filter((id) => id !== optionId)
        : [...selectedIds, optionId];
    } else {
      if (selectedIds.includes(optionId)) {
        nextIds = poll.allowVoteChange ? [] : selectedIds;
      } else {
        nextIds = [optionId];
      }
    }

    setIsVoting(true);
    try {
      await onVote(poll.id, nextIds);
    } finally {
      setIsVoting(false);
    }
  };

  return (
    <div className="min-w-[230px] sm:min-w-[270px] space-y-2.5">
      <div className="flex items-start gap-2">
        <BarChart3
          className={`w-4 h-4 mt-0.5 shrink-0 ${isMe ? 'text-blue-100' : 'text-emerald-600'}`}
        />
        <div className="min-w-0">
          <p className="text-xs sm:text-[13px] font-bold leading-snug break-words">
            {poll.question}
          </p>
          <p className={`text-[10px] mt-0.5 ${isMe ? 'text-blue-100' : 'text-slate-500'}`}>
            {poll.allowMultiple ? 'Multiple choice' : 'Single choice'}
            {!poll.allowVoteChange && ' • Final vote'}
            {isExpired && ' • Closed'}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const isSelected = selectedIds.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              disabled={isVoting || !canChange}
              onClick={() => handleToggleOption(opt.id)}
              className={`w-full relative overflow-hidden rounded-xl border px-3 py-2 text-left transition ${
                isMe
                  ? isSelected
                    ? 'border-white/80 bg-white/20 text-white'
                    : 'border-white/25 bg-white/10 hover:bg-white/15 text-white'
                  : isSelected
                    ? 'border-blue-500 bg-blue-50/70 text-slate-900'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800'
              } disabled:cursor-default`}
            >
              {/* Result fill bar */}
              {canRevealResults && (
                <div
                  className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                    isMe
                      ? isSelected
                        ? 'bg-white/30'
                        : 'bg-white/15'
                      : isSelected
                        ? 'bg-blue-200/70'
                        : 'bg-slate-200/70'
                  }`}
                  style={{ width: `${opt.percentage}%` }}
                />
              )}

              <div className="relative flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-4 h-4 shrink-0 flex items-center justify-center border ${
                      poll.allowMultiple ? 'rounded' : 'rounded-full'
                    } ${
                      isSelected
                        ? isMe
                          ? 'bg-white border-white text-blue-600'
                          : 'bg-blue-600 border-blue-600 text-white'
                        : isMe
                          ? 'border-white/60'
                          : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span className="text-xs font-medium truncate">{opt.text}</span>
                </div>

                {canRevealResults && (
                  <span
                    className={`text-[10px] font-semibold shrink-0 tabular-nums ${
                      isMe ? 'text-blue-100' : 'text-slate-600'
                    }`}
                  >
                    {opt.voteCount} ({opt.percentage}%)
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div
        className={`flex items-center justify-between text-[10px] pt-0.5 ${
          isMe ? 'text-blue-100' : 'text-slate-500'
        }`}
      >
        <span>
          {poll.totalVoters} {poll.totalVoters === 1 ? 'voter' : 'voters'}
          {poll.allowMultiple && poll.totalVotes !== poll.totalVoters
            ? ` • ${poll.totalVotes} votes`
            : ''}
        </span>
        {!canRevealResults && <span>Vote to see results</span>}
      </div>
    </div>
  );
}
