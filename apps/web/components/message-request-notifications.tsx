'use client';

import React, { useState } from 'react';
import { MessageCircle, Check, X } from 'lucide-react';
import { useMessageRequests } from '@/providers/message-request-provider';
import { ToastBanner } from '@/components/ui/toast-banner';

export function MessageRequestNotifications() {
  const { incomingPendingRequests, acceptRequest, rejectRequest } = useMessageRequests();
  const [feedback, setFeedback] = useState<string | null>(null);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => {
      setFeedback((current) => (current === msg ? null : current));
    }, 2600);
  };

  if (incomingPendingRequests.length === 0 && !feedback) {
    return null;
  }

  return (
    <>
      {feedback && (
        <ToastBanner
          message={feedback}
          icon={<Check className="w-3.5 h-3.5 text-emerald-400 stroke-[2.5] shrink-0" />}
        />
      )}

      {incomingPendingRequests.length > 0 && (
        <aside
          aria-label="Message requests"
          aria-live="polite"
          className="fixed top-16 md:top-5 right-3 sm:right-5 z-50 flex flex-col gap-2.5 w-[calc(100vw-1.5rem)] max-w-sm pointer-events-none"
        >
          {incomingPendingRequests.map((req) => {
            const sender = req.sender;
            const displayName = sender.displayName || sender.username || 'User';
            const initials = displayName
              .split(/\s+/)
              .map((part) => part[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={req.id}
                role="alert"
                className="pointer-events-auto bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] animate-in fade-in slide-in-from-right-4 duration-300"
              >
                <div className="flex items-start gap-3">
                  {/* Sender Avatar */}
                  <div className="relative shrink-0">
                    {sender.avatar ? (
                      <div className="w-11 h-11 rounded-full overflow-hidden ring-2 ring-blue-100 bg-slate-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sender.avatar}
                          alt={displayName}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#3b82f6] via-[#4f46e5] to-[#7c3aed] flex items-center justify-center text-white font-bold text-sm shadow-xs">
                        {initials || 'U'}
                      </div>
                    )}
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white border-2 border-white flex items-center justify-center absolute -bottom-0.5 -right-0.5 shadow-xs">
                      <MessageCircle className="w-2.5 h-2.5" />
                    </span>
                  </div>

                  {/* Sender Info & Actions */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {displayName}
                      </p>
                      <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full shrink-0">
                        Request
                      </span>
                    </div>
                    {sender.username && (
                      <p className="text-[11px] text-slate-400 truncate">
                        @{sender.username}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-600 mt-1">
                      wants to send you a message.
                    </p>

                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await acceptRequest(req.id);
                          showFeedback(`Accepted message request from ${displayName}`);
                        }}
                        className="flex-1 h-8 rounded-full bg-blue-600 hover:bg-blue-700 active:scale-98 text-white text-xs font-semibold flex items-center justify-center gap-1 transition shadow-xs"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await rejectRequest(req.id);
                          showFeedback(`Rejected message request from ${displayName}`);
                        }}
                        className="flex-1 h-8 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-98 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1 transition border border-slate-200/70"
                      >
                        <X className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </aside>
      )}
    </>
  );
}
