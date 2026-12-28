'use client';

import React, { useEffect, useRef } from 'react';
import { MicOff } from 'lucide-react';
import { getCallInitials } from './call-utils';

interface GroupParticipantTileProps {
  userId: string;
  displayName: string;
  avatar: string | null;
  isLocal?: boolean;
  isMuted: boolean;
  isCameraOn: boolean;
  isSpeaking: boolean;
  isMirrored?: boolean;
  compact?: boolean;
  onAttachVideo: (userId: string, el: HTMLVideoElement | null) => void;
}

export function GroupParticipantTile({
  userId,
  displayName,
  avatar,
  isLocal = false,
  isMuted,
  isCameraOn,
  isSpeaking,
  isMirrored = false,
  compact = false,
  onAttachVideo,
}: GroupParticipantTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    onAttachVideo(userId, videoRef.current);
    return () => onAttachVideo(userId, null);
  }, [userId, isCameraOn, onAttachVideo]);

  return (
    <div
      className={`relative w-full h-full rounded-2xl overflow-hidden bg-slate-800 flex items-center justify-center transition-all duration-200 ${
        isSpeaking ? 'ring-2 ring-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.3)]' : 'ring-1 ring-white/10'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        muted={isLocal}
        playsInline
        className={`w-full h-full object-cover ${isMirrored ? '-scale-x-100' : ''} ${
          isCameraOn ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {!isCameraOn && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-slate-800 to-slate-900">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatar}
              alt={displayName}
              className={`${compact ? 'w-12 h-12' : 'w-16 h-16 sm:w-20 sm:h-20'} rounded-full object-cover ring-2 ${
                isSpeaking ? 'ring-emerald-400' : 'ring-white/15'
              }`}
            />
          ) : (
            <div
              className={`${compact ? 'w-12 h-12 text-sm' : 'w-16 h-16 sm:w-20 sm:h-20 text-xl'} rounded-full bg-gradient-to-tr from-blue-500 to-violet-600 text-white font-bold flex items-center justify-center ring-2 ${
                isSpeaking ? 'ring-emerald-400' : 'ring-white/15'
              }`}
            >
              {getCallInitials(displayName)}
            </div>
          )}
        </div>
      )}

      <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-2 pointer-events-none">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-[11px] font-medium text-white truncate max-w-[85%]">
          {isSpeaking && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
          <span className="truncate">{isLocal ? `${displayName} (You)` : displayName}</span>
        </span>
        {isMuted && (
          <span
            aria-label={`${displayName} is muted`}
            className="w-6 h-6 rounded-full bg-rose-600/90 text-white flex items-center justify-center shrink-0"
          >
            <MicOff className="w-3 h-3" />
          </span>
        )}
      </div>
    </div>
  );
}
