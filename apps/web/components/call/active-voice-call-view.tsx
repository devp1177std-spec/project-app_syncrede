'use client';

import React, { useEffect, useState } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, VolumeX, WifiOff } from 'lucide-react';
import type { CallUserPreviewDto } from '@social/types';
import { formatCallDuration, getCallInitials } from './call-utils';

interface ActiveVoiceCallViewProps {
  peer: CallUserPreviewDto;
  phase: 'connecting' | 'connected' | 'reconnecting';
  durationSec: number;
  isMuted: boolean;
  isSpeakerMuted: boolean;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onSetAudioOutputDevice: (deviceId: string) => Promise<boolean>;
  onEndCall: () => void;
}

export function ActiveVoiceCallView({
  peer,
  phase,
  durationSec,
  isMuted,
  isSpeakerMuted,
  onToggleMute,
  onToggleSpeaker,
  onSetAudioOutputDevice,
  onEndCall,
}: ActiveVoiceCallViewProps) {
  const displayName = peer.displayName || peer.username || 'User';
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices ||
      !('setSinkId' in HTMLMediaElement.prototype)
    ) {
      return;
    }
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      })
      .catch(() => {});
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Voice call with ${displayName}`}
      className="fixed inset-0 z-[70] bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white flex flex-col items-center justify-between py-14 px-6"
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
          Voice Call
        </span>
        {phase === 'reconnecting' && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-medium">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Reconnecting…</span>
          </span>
        )}
      </div>

      <div className="flex flex-col items-center gap-5 text-center">
        <div className="relative">
          {phase === 'connected' && (
            <span className="absolute -inset-3 rounded-full bg-emerald-400/15 animate-pulse" />
          )}
          {peer.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={peer.avatar}
              alt={displayName}
              className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover ring-4 ring-white/15"
            />
          ) : (
            <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-tr from-blue-500 via-indigo-500 to-violet-600 flex items-center justify-center font-bold text-3xl ring-4 ring-white/15">
              {getCallInitials(displayName)}
            </div>
          )}
        </div>

        <div>
          <h2 className="text-2xl font-bold tracking-tight">{displayName}</h2>
          <p className="text-sm text-slate-300 mt-1 tabular-nums">
            {phase === 'connecting'
              ? 'Connecting…'
              : phase === 'reconnecting'
                ? 'Reconnecting…'
                : formatCallDuration(durationSec)}
          </p>
        </div>

        {audioOutputs.length > 1 && (
          <select
            aria-label="Audio output device"
            onChange={(e) => {
              onSetAudioOutputDevice(e.target.value).catch(() => {});
            }}
            className="mt-2 bg-white/10 text-xs text-slate-200 border border-white/15 rounded-full px-3 py-1.5 outline-none"
          >
            {audioOutputs.map((dev, idx) => (
              <option key={dev.deviceId || idx} value={dev.deviceId} className="text-slate-900">
                {dev.label || `Speaker ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-5">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
            isMuted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
        >
          {isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
        </button>

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition"
        >
          <PhoneOff className="w-7 h-7" />
        </button>

        <button
          type="button"
          onClick={onToggleSpeaker}
          aria-label={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
            isSpeakerMuted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
        >
          {isSpeakerMuted ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
        </button>
      </div>
    </div>
  );
}
