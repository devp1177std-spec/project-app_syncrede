'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Square, Trash2, SendHorizontal, Play, Pause, Loader2 } from 'lucide-react';
import { formatDuration } from '@/lib/chat-media';
import type { VoiceRecorderStatus } from '@/hooks/use-voice-recorder';

interface VoiceRecorderProps {
  status: VoiceRecorderStatus;
  durationMs: number;
  waveform: number[];
  audioUrl: string | null;
  error: string | null;
  isSending: boolean;
  onStop: () => void;
  onCancel: () => void;
  onSend: () => void;
}

export function VoiceRecorder({
  status,
  durationMs,
  waveform,
  audioUrl,
  error,
  isSending,
  onStop,
  onCancel,
  onSend,
}: VoiceRecorderProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    setIsPlaying(false);
  }, [audioUrl]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch(() => {});
    }
  };

  if (status === 'error') {
    return (
      <div className="flex items-center justify-between gap-2 flex-1 min-w-0 bg-red-50 border border-red-200 rounded-full px-3 h-10">
        <span className="text-xs text-red-700 truncate">{error || 'Recording error'}</span>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-semibold text-red-700 hover:underline shrink-0"
        >
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-1 min-w-0">
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel voice recording"
        disabled={isSending}
        className="w-9 h-9 rounded-full bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 flex items-center justify-center transition shrink-0"
      >
        <Trash2 className="w-4 h-4" />
      </button>

      {status === 'recording' ? (
        <>
          <div className="flex-1 min-w-0 h-10 rounded-full bg-rose-50 border border-rose-200/80 px-3 flex items-center gap-2.5 overflow-hidden">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
            <span className="text-xs font-mono font-semibold text-rose-700 shrink-0">
              {formatDuration(durationMs)}
            </span>
            <div className="flex-1 flex items-center gap-[2px] h-6 overflow-hidden">
              {(waveform.length > 0 ? waveform : Array(18).fill(0.25)).map((amp, i) => (
                <span
                  key={i}
                  className="flex-1 max-w-[4px] bg-rose-400 rounded-full transition-all duration-100"
                  style={{ height: `${Math.max(18, Math.round(amp * 100))}%` }}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop recording"
            className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center transition shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </>
      ) : (
        <>
          <div className="flex-1 min-w-0 h-10 rounded-full bg-blue-50 border border-blue-200/80 px-2.5 flex items-center gap-2">
            {audioUrl && (
              <audio
                ref={audioRef}
                src={audioUrl}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
              />
            )}
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 ml-0.5" />
              )}
            </button>
            <div className="flex-1 flex items-center gap-[2px] h-6 overflow-hidden">
              {(waveform.length > 0 ? waveform : Array(20).fill(0.4)).map((amp, i) => (
                <span
                  key={i}
                  className="flex-1 max-w-[4px] bg-blue-500/80 rounded-full"
                  style={{ height: `${Math.max(20, Math.round(amp * 100))}%` }}
                />
              ))}
            </div>
            <span className="text-[11px] font-mono font-semibold text-blue-800 shrink-0 pr-1">
              {formatDuration(durationMs)}
            </span>
          </div>
          <button
            type="button"
            onClick={onSend}
            disabled={isSending}
            aria-label="Send voice message"
            className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center transition shrink-0"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <SendHorizontal className="w-4 h-4" />
            )}
          </button>
        </>
      )}
    </div>
  );
}
