'use client';

import React, { useEffect, useRef } from 'react';
import {
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  WifiOff,
} from 'lucide-react';
import type { CallUserPreviewDto } from '@social/types';
import { formatCallDuration, getCallInitials } from './call-utils';

interface ActiveVideoCallViewProps {
  peer: CallUserPreviewDto;
  phase: 'connecting' | 'connected' | 'reconnecting';
  durationSec: number;
  isMuted: boolean;
  isCameraEnabled: boolean;
  facingMode: 'user' | 'environment';
  hasRemoteVideo: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onToggleFullscreen: () => void;
  onAttachLocalVideo: (el: HTMLVideoElement | null) => void;
  onAttachRemoteVideo: (el: HTMLVideoElement | null) => void;
  onEndCall: () => void;
}

export function ActiveVideoCallView({
  peer,
  phase,
  durationSec,
  isMuted,
  isCameraEnabled,
  facingMode,
  hasRemoteVideo,
  isFullscreen,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleFullscreen,
  onAttachLocalVideo,
  onAttachRemoteVideo,
  onEndCall,
}: ActiveVideoCallViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const localRef = useRef<HTMLVideoElement>(null);
  const displayName = peer.displayName || peer.username || 'User';

  useEffect(() => {
    onAttachRemoteVideo(remoteRef.current);
    return () => onAttachRemoteVideo(null);
  }, [onAttachRemoteVideo]);

  useEffect(() => {
    onAttachLocalVideo(localRef.current);
    return () => onAttachLocalVideo(null);
  }, [onAttachLocalVideo, isCameraEnabled]);

  const handleFullscreen = () => {
    const el = containerRef.current;
    if (!el || typeof document === 'undefined') {
      onToggleFullscreen();
      return;
    }
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
    onToggleFullscreen();
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Video call with ${displayName}`}
      className="fixed inset-0 z-[70] bg-slate-950 text-white overflow-hidden select-none"
    >
      {/* Remote video */}
      <video
        ref={remoteRef}
        autoPlay
        playsInline
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          hasRemoteVideo ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Placeholder when remote camera is off or connecting */}
      {!hasRemoteVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-slate-900 to-slate-950">
          {peer.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={peer.avatar}
              alt={displayName}
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover ring-4 ring-white/15"
            />
          ) : (
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-tr from-blue-500 to-violet-600 flex items-center justify-center font-bold text-3xl ring-4 ring-white/15">
              {getCallInitials(displayName)}
            </div>
          )}
          <div className="text-center">
            <h2 className="text-xl font-bold">{displayName}</h2>
            <p className="text-xs text-slate-400 mt-1">
              {phase === 'connecting'
                ? 'Connecting video…'
                : phase === 'reconnecting'
                  ? 'Reconnecting…'
                  : 'Camera is off'}
            </p>
          </div>
        </div>
      )}

      {/* Top overlay bar */}
      <div className="absolute top-0 inset-x-0 p-4 sm:p-5 bg-gradient-to-b from-black/70 via-black/30 to-transparent flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm sm:text-base font-bold truncate">{displayName}</p>
          <p className="text-xs text-slate-200/90 tabular-nums flex items-center gap-1.5">
            {phase === 'reconnecting' ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-300" />
                <span className="text-amber-200">Reconnecting…</span>
              </>
            ) : phase === 'connecting' ? (
              <span>Connecting…</span>
            ) : (
              <span>{formatCallDuration(durationSec)}</span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md flex items-center justify-center transition"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Local camera preview PiP */}
      <div className="absolute bottom-24 sm:bottom-28 right-4 w-24 h-36 sm:w-32 sm:h-44 rounded-2xl overflow-hidden bg-slate-900 border border-white/20 shadow-2xl">
        <video
          ref={localRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-cover ${
            facingMode === 'user' ? '-scale-x-100' : ''
          } ${isCameraEnabled ? 'opacity-100' : 'opacity-0'}`}
        />
        {!isCameraEnabled && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 gap-1">
            <VideoOff className="w-5 h-5" />
            <span className="text-[10px]">You</span>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="absolute bottom-0 inset-x-0 pb-8 pt-6 px-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
            isMuted ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30 backdrop-blur-md'
          }`}
        >
          {isMuted ? <MicOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Mic className="w-5 h-5 sm:w-6 sm:h-6" />}
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          aria-label={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
            !isCameraEnabled
              ? 'bg-white text-slate-900'
              : 'bg-white/20 hover:bg-white/30 backdrop-blur-md'
          }`}
        >
          {isCameraEnabled ? (
            <Video className="w-5 h-5 sm:w-6 sm:h-6" />
          ) : (
            <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" />
          )}
        </button>

        <button
          type="button"
          onClick={onSwitchCamera}
          aria-label="Switch camera"
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md flex items-center justify-center transition active:scale-95"
        >
          <RefreshCw className="w-5 h-5 sm:w-6 sm:h-6" />
        </button>

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 flex items-center justify-center shadow-lg transition"
        >
          <PhoneOff className="w-6 h-6 sm:w-7 sm:h-7" />
        </button>
      </div>
    </div>
  );
}
