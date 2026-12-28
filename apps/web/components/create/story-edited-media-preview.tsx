'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  StoryMediaEdit,
  DEFAULT_MEDIA_EDIT,
  getCropClipPath,
  getMediaLayerStyle,
  isFullCrop,
  normalizeMediaEdit,
} from '@/lib/story-media-edit';

interface StoryEditedMediaPreviewProps {
  mediaSrc: string;
  mediaType: 'image' | 'video';
  edit?: StoryMediaEdit | null;
  className?: string;
}

/**
 * Renders the original photo or video non-destructively using the saved
 * StoryMediaEdit transform, Fit/Fill background, and crop clip-path so
 * preview matches the final exported Story exactly.
 */
export function StoryEditedMediaPreview({
  mediaSrc,
  mediaType,
  edit,
  className = '',
}: StoryEditedMediaPreviewProps) {
  const activeEdit = edit ?? DEFAULT_MEDIA_EDIT;
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const blurVideoRef = useRef<HTMLVideoElement | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 });

  const handleVideoTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const start = typeof activeEdit.trimStart === 'number' ? activeEdit.trimStart : 0;
    const end =
      typeof activeEdit.trimEnd === 'number' && activeEdit.trimEnd > start
        ? activeEdit.trimEnd
        : v.duration || 0;

    if (end > start && (v.currentTime < start - 0.05 || v.currentTime >= end)) {
      v.currentTime = start;
    }

    if (blurVideoRef.current && Math.abs(blurVideoRef.current.currentTime - v.currentTime) > 0.2) {
      blurVideoRef.current.currentTime = v.currentTime;
    }
  };

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrameSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const safeEdit =
    mediaSize.width > 0 && frameSize.width > 0
      ? normalizeMediaEdit(
          activeEdit,
          mediaSize.width,
          mediaSize.height,
          frameSize.width,
          frameSize.height,
        )
      : activeEdit;

  const showBlurBg = safeEdit.fitMode === 'fit' && safeEdit.fitBgType === 'blur';
  const solidBgColor = safeEdit.fitMode === 'fit' ? safeEdit.fitBgColor : '#000000';
  const mediaStyle = getMediaLayerStyle(
    safeEdit,
    mediaSize.width,
    mediaSize.height,
    frameSize.width,
    frameSize.height,
  );
  const clipPath = isFullCrop(safeEdit.crop) ? undefined : getCropClipPath(safeEdit.crop);

  return (
    <div
      ref={frameRef}
      className={`relative w-full h-full overflow-hidden ${className}`}
      style={{ backgroundColor: showBlurBg ? '#000000' : solidBgColor }}
    >
      {/* Background blur layer for Fit mode */}
      {showBlurBg &&
        (mediaType === 'video' ? (
          <video
            ref={blurVideoRef}
            src={mediaSrc}
            autoPlay
            loop
            muted
            playsInline
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-[0.65] pointer-events-none select-none"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaSrc}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-[0.65] pointer-events-none select-none"
          />
        ))}

      {/* Clipped foreground media layer */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        style={clipPath ? { clipPath } : undefined}
      >
        {mediaType === 'video' ? (
          <video
            ref={videoRef}
            src={mediaSrc}
            autoPlay
            loop
            playsInline
            onTimeUpdate={handleVideoTimeUpdate}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setMediaSize({ width: v.videoWidth, height: v.videoHeight });
              }
              if (typeof activeEdit.trimStart === 'number' && activeEdit.trimStart > 0) {
                v.currentTime = activeEdit.trimStart;
              }
            }}
            style={mediaStyle}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaSrc}
            alt="Story media preview"
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setMediaSize({ width: img.naturalWidth, height: img.naturalHeight });
              }
            }}
            style={mediaStyle}
          />
        )}
      </div>
    </div>
  );
}
