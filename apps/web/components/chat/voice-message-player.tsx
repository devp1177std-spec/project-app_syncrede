'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import type { ChatAttachmentDto } from '@social/types';
import {
  formatDuration,
  generateDefaultWaveform,
  resolveChatAttachmentUrl,
} from '@/lib/chat-media';

interface VoiceMessagePlayerProps {
  attachment: ChatAttachmentDto;
  isMe: boolean;
}

export function VoiceMessagePlayer({ attachment, isMe }: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(
    attachment.durationMs ? attachment.durationMs / 1000 : 0,
  );

  const bars = useMemo(() => {
    if (Array.isArray(attachment.waveform) && attachment.waveform.length >= 8) {
      return attachment.waveform.slice(0, 32);
    }
    const seed = attachment.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return generateDefaultWaveform(seed, 28);
  }, [attachment.id, attachment.waveform]);

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const url = resolveChatAttachmentUrl(attachment.url);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const handleBarSeek = (ratio: number) => {
    if (!audioRef.current || !duration) return;
    const next = ratio * duration;
    audioRef.current.currentTime = next;
    setCurrentTime(next);
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[200px] sm:min-w-[240px]">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition ${
          isMe
            ? 'bg-white text-blue-600 hover:bg-blue-50'
            : 'bg-blue-600 text-white hover:bg-blue-700'
        }`}
      >
        {isPlaying ? (
          <Pause className="w-4 h-4" />
        ) : (
          <Play className="w-4 h-4 ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-[2px] h-7">
          {bars.map((amp, i) => {
            const ratio = (i + 1) / bars.length;
            const active = ratio <= progressRatio;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleBarSeek(ratio)}
                aria-label={`Seek to ${Math.round(ratio * 100)}%`}
                className={`flex-1 max-w-[4px] rounded-full transition-colors ${
                  isMe
                    ? active
                      ? 'bg-white'
                      : 'bg-white/40'
                    : active
                      ? 'bg-blue-600'
                      : 'bg-slate-300'
                }`}
                style={{ height: `${Math.max(20, Math.round(amp * 100))}%` }}
              />
            );
          })}
        </div>
        <div
          className={`flex items-center justify-between text-[10px] font-mono ${
            isMe ? 'text-blue-100' : 'text-slate-500'
          }`}
        >
          <span>{isPlaying || currentTime > 0 ? formatDuration(currentTime, true) : formatDuration(duration, true)}</span>
          <span className="uppercase tracking-wider text-[9px] opacity-80">Voice</span>
        </div>
      </div>
    </div>
  );
}
