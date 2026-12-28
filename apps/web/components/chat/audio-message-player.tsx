'use client';

import React, { useRef, useState } from 'react';
import { Play, Pause, Download, Headphones } from 'lucide-react';
import type { ChatAttachmentDto } from '@social/types';
import { formatDuration, resolveChatAttachmentUrl } from '@/lib/chat-media';

interface AudioMessagePlayerProps {
  attachment: ChatAttachmentDto;
  isMe: boolean;
}

export function AudioMessagePlayer({ attachment, isMe }: AudioMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(
    attachment.durationMs ? attachment.durationMs / 1000 : 0,
  );

  const url = resolveChatAttachmentUrl(attachment.url);
  const downloadUrl = resolveChatAttachmentUrl(attachment.downloadUrl || attachment.url);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = next;
    }
    setCurrentTime(next);
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[220px] sm:min-w-[260px]">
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
        aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition ${
          isMe
            ? 'bg-white text-blue-600 hover:bg-blue-50'
            : 'bg-amber-100 text-amber-700 hover:bg-amber-200'
        }`}
      >
        {isPlaying ? (
          <Pause className="w-4 h-4" />
        ) : (
          <Play className="w-4 h-4 ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-1">
          <Headphones className="w-3 h-3 opacity-80 shrink-0" />
          <p className="text-[11px] font-semibold truncate">{attachment.fileName}</p>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(duration, 1)}
          step={0.1}
          value={Math.min(currentTime, Math.max(duration, 1))}
          onChange={handleSeek}
          aria-label="Audio playback position"
          className={`w-full h-1 rounded-full appearance-none cursor-pointer ${
            isMe ? 'accent-white bg-white/30' : 'accent-amber-600 bg-slate-200'
          }`}
        />
        <div
          className={`flex items-center justify-between text-[10px] font-mono ${
            isMe ? 'text-blue-100' : 'text-slate-500'
          }`}
        >
          <span>{formatDuration(currentTime, true)}</span>
          <span>{formatDuration(duration, true)}</span>
        </div>
      </div>

      <a
        href={downloadUrl}
        download={attachment.fileName}
        aria-label={`Download ${attachment.fileName}`}
        className={`p-1.5 rounded-full transition shrink-0 ${
          isMe ? 'hover:bg-white/20 text-white' : 'hover:bg-slate-100 text-slate-600'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
      </a>
    </div>
  );
}
