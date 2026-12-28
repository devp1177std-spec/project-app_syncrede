'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Scissors } from 'lucide-react';

interface VideoTrimBarProps {
  videoSrc: string;
  duration: number;
  trimStart: number;
  trimEnd: number;
  currentTime: number;
  minClipSec?: number;
  onTrimStart?: () => void;
  onTrimChange: (nextStart: number, nextEnd: number) => void;
  onTrimEnd?: () => void;
  onScrub?: (timeSec: number) => void;
}

const THUMB_COUNT = 8;

function formatTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function VideoTrimBar({
  videoSrc,
  duration,
  trimStart,
  trimEnd,
  currentTime,
  minClipSec = 1.0,
  onTrimStart,
  onTrimChange,
  onTrimEnd,
  onScrub,
}: VideoTrimBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const dragModeRef = useRef<'start' | 'end' | 'scrub' | null>(null);

  const safeDuration = Math.max(0.1, duration || 0.1);
  const safeStart = clamp(trimStart, 0, Math.max(0, safeDuration - 0.1));
  const safeEnd = clamp(trimEnd > safeStart ? trimEnd : safeDuration, safeStart + 0.1, safeDuration);
  const clipDuration = Math.max(0, safeEnd - safeStart);
  const effectiveMinClip = Math.min(minClipSec, safeDuration);

  // Extract evenly spaced frame thumbnails from the source video
  useEffect(() => {
    if (!videoSrc || !Number.isFinite(duration) || duration <= 0.1) return;

    let cancelled = false;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';

    const canvas = document.createElement('canvas');
    const thumbW = 72;
    const thumbH = 112;
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');

    const extractAll = async () => {
      try {
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('metadata timeout')), 4000);
          video.onloadeddata = () => {
            clearTimeout(timeout);
            resolve();
          };
          video.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('video load failed'));
          };
          video.src = videoSrc;
        });

        if (cancelled || !ctx) return;

        const frames: string[] = [];
        for (let i = 0; i < THUMB_COUNT; i++) {
          if (cancelled) return;
          const targetTime = clamp((duration * (i + 0.5)) / THUMB_COUNT, 0, Math.max(0, duration - 0.05));
          await new Promise<void>((resolve) => {
            const timeout = setTimeout(resolve, 700);
            const onSeeked = () => {
              clearTimeout(timeout);
              video.removeEventListener('seeked', onSeeked);
              resolve();
            };
            video.addEventListener('seeked', onSeeked);
            try {
              video.currentTime = targetTime;
            } catch {
              clearTimeout(timeout);
              video.removeEventListener('seeked', onSeeked);
              resolve();
            }
          });

          try {
            const vw = video.videoWidth || thumbW;
            const vh = video.videoHeight || thumbH;
            const scale = Math.max(thumbW / vw, thumbH / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            ctx.drawImage(video, (thumbW - dw) / 2, (thumbH - dh) / 2, dw, dh);
            frames.push(canvas.toDataURL('image/jpeg', 0.55));
          } catch {
            // Skip tainted/failed frame gracefully
          }
        }

        if (!cancelled && frames.length > 0) {
          setThumbnails(frames);
        }
      } catch {
        // Fallback: empty array renders a styled dark timeline strip
      } finally {
        video.src = '';
        video.load();
      }
    };

    void extractAll();

    return () => {
      cancelled = true;
    };
  }, [videoSrc, duration]);

  const timeFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * safeDuration;
  };

  const handlePointerDown = (mode: 'start' | 'end' | 'scrub', e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragModeRef.current = mode;

    if (mode === 'start' || mode === 'end') {
      onTrimStart?.();
    } else if (mode === 'scrub') {
      const t = clamp(timeFromClientX(e.clientX), safeStart, safeEnd);
      onScrub?.(t);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    e.stopPropagation();

    const t = timeFromClientX(e.clientX);
    if (mode === 'start') {
      const nextStart = clamp(t, 0, safeEnd - effectiveMinClip);
      onTrimChange(nextStart, safeEnd);
      onScrub?.(nextStart);
    } else if (mode === 'end') {
      const nextEnd = clamp(t, safeStart + effectiveMinClip, safeDuration);
      onTrimChange(safeStart, nextEnd);
      onScrub?.(nextEnd);
    } else if (mode === 'scrub') {
      onScrub?.(clamp(t, safeStart, safeEnd));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    e.stopPropagation();
    dragModeRef.current = null;
    if (mode === 'start' || mode === 'end') {
      onTrimEnd?.();
    }
  };

  const startPct = (safeStart / safeDuration) * 100;
  const endPct = (safeEnd / safeDuration) * 100;
  const playheadPct = clamp((currentTime / safeDuration) * 100, startPct, endPct);

  return (
    <div className="w-full space-y-1.5 select-none">
      {/* Header row: Range + Selected Duration */}
      <div className="flex items-center justify-between px-1 text-[11px] font-medium">
        <div className="flex items-center gap-1.5 text-white/75">
          <Scissors className="w-3.5 h-3.5 text-blue-400" />
          <span className="font-mono">
            {formatTime(safeStart)} – {formatTime(safeEnd)}
          </span>
        </div>
        <span className="font-mono text-blue-400 font-semibold">
          {clipDuration.toFixed(1)}s
        </span>
      </div>

      {/* Thumbnail Strip + Handles */}
      <div
        ref={trackRef}
        onPointerDown={(e) => handlePointerDown('scrub', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative h-12 w-full rounded-xl overflow-hidden bg-[#181d24] border border-white/15 touch-none cursor-pointer"
      >
        {/* Extracted Frame Thumbnails */}
        <div className="absolute inset-0 flex pointer-events-none">
          {thumbnails.length > 0 ? (
            thumbnails.map((src, idx) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={idx}
                src={src}
                alt=""
                draggable={false}
                className="flex-1 h-full object-cover min-w-0"
              />
            ))
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-slate-800 via-slate-700 to-slate-800 flex items-center justify-center text-[10px] text-white/40">
              Loading timeline...
            </div>
          )}
        </div>

        {/* Left & Right Dimmed Out-of-Range Masks */}
        <div
          className="absolute inset-y-0 left-0 bg-black/65 pointer-events-none"
          style={{ width: `${startPct}%` }}
        />
        <div
          className="absolute inset-y-0 right-0 bg-black/65 pointer-events-none"
          style={{ width: `${Math.max(0, 100 - endPct)}%` }}
        />

        {/* Active Selection Frame */}
        <div
          className="absolute inset-y-0 border-y-2 border-blue-400 pointer-events-none"
          style={{ left: `${startPct}%`, right: `${Math.max(0, 100 - endPct)}%` }}
        />

        {/* Live Playhead */}
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)] pointer-events-none z-10"
          style={{ left: `${playheadPct}%` }}
        />

        {/* Left Trim Handle */}
        <button
          type="button"
          aria-label="Trim start time"
          onPointerDown={(e) => handlePointerDown('start', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-y-0 w-4 bg-blue-500 hover:bg-blue-400 flex items-center justify-center cursor-ew-resize z-20 touch-none rounded-l-lg shadow"
          style={{ left: `calc(${startPct}% - 2px)` }}
        >
          <span className="w-0.5 h-5 rounded-full bg-white" />
        </button>

        {/* Right Trim Handle */}
        <button
          type="button"
          aria-label="Trim end time"
          onPointerDown={(e) => handlePointerDown('end', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-y-0 w-4 bg-blue-500 hover:bg-blue-400 flex items-center justify-center cursor-ew-resize z-20 touch-none rounded-r-lg shadow"
          style={{ left: `calc(${endPct}% - 14px)` }}
        >
          <span className="w-0.5 h-5 rounded-full bg-white" />
        </button>
      </div>
    </div>
  );
}
