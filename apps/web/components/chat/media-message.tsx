'use client';

import React, { useState } from 'react';
import { Play, X, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import type { ChatAttachmentDto } from '@social/types';
import { resolveChatAttachmentUrl } from '@/lib/chat-media';
import { AppImage } from '@/components/ui/app-image';

interface MediaMessageProps {
  attachments: ChatAttachmentDto[];
  caption?: string;
  isMe: boolean;
}

export function MediaMessage({ attachments, caption, isMe }: MediaMessageProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  if (attachments.length === 0) return null;

  const isMulti = attachments.length > 1;
  const activeItem = viewerIndex !== null ? attachments[viewerIndex] : null;

  return (
    <div className="space-y-1.5">
      <div
        className={
          isMulti
            ? 'grid grid-cols-2 gap-1 rounded-xl overflow-hidden max-w-[280px] sm:max-w-[320px]'
            : 'rounded-xl overflow-hidden max-w-[260px] sm:max-w-[300px]'
        }
      >
        {attachments.slice(0, 4).map((att, idx) => {
          const url = resolveChatAttachmentUrl(att.url);
          const isVideo = att.mimeType.startsWith('video/');
          const extraCount = idx === 3 && attachments.length > 4 ? attachments.length - 4 : 0;

          return (
            <button
              key={att.id}
              type="button"
              onClick={() => setViewerIndex(idx)}
              className={`relative block w-full overflow-hidden bg-slate-900/10 group focus:outline-none ${
                isMulti ? 'aspect-square' : 'max-h-[320px]'
              }`}
              aria-label={`View ${att.fileName}`}
            >
              {isVideo ? (
                <div className="relative w-full h-full min-h-[140px] bg-slate-900 flex items-center justify-center">
                  <video
                    src={url}
                    className="w-full h-full object-cover opacity-85"
                    muted
                    playsInline
                    preload="metadata"
                  />
                  <span className="w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center absolute group-hover:scale-105 transition">
                    <Play className="w-5 h-5 ml-0.5 fill-current" />
                  </span>
                </div>
              ) : (
                <AppImage
                  src={url}
                  alt={att.fileName}
                  showSkeleton
                  objectFit="cover"
                  wrapperClassName={`w-full ${isMulti ? 'h-full' : 'min-h-[140px]'}`}
                  className={`w-full ${isMulti ? 'h-full' : 'max-h-[320px]'} object-cover group-hover:scale-[1.02] transition`}
                />
              )}

              {extraCount > 0 && (
                <div className="absolute inset-0 bg-black/55 text-white font-bold text-lg flex items-center justify-center">
                  +{extraCount}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {caption && (
        <p
          className={`text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-wrap ${
            isMe ? 'text-white' : 'text-slate-800'
          }`}
        >
          {caption}
        </p>
      )}

      {/* Full-screen viewer */}
      {activeItem && viewerIndex !== null && (
        <div
          role="dialog"
          aria-label="Media viewer"
          className="fixed inset-0 z-[100] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setViewerIndex(null)}
        >
          <div
            className="w-full max-w-4xl flex items-center justify-between text-white mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs sm:text-sm font-medium truncate pr-4">
              {activeItem.fileName}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={resolveChatAttachmentUrl(activeItem.downloadUrl || activeItem.url)}
                download={activeItem.fileName}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition"
                aria-label="Download media"
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setViewerIndex(null)}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition"
                aria-label="Close viewer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 w-full max-w-4xl flex items-center justify-center min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {activeItem.mimeType.startsWith('video/') ? (
              <video
                src={resolveChatAttachmentUrl(activeItem.url)}
                controls
                autoPlay
                className="max-h-[80vh] max-w-full rounded-lg"
              />
            ) : (
              <AppImage
                src={resolveChatAttachmentUrl(activeItem.url)}
                alt={activeItem.fileName}
                priority
                showSkeleton
                objectFit="contain"
                wrapperClassName="w-full h-full flex items-center justify-center"
                className="max-h-[80vh] max-w-full object-contain rounded-lg"
              />
            )}

            {attachments.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setViewerIndex((viewerIndex - 1 + attachments.length) % attachments.length)
                  }
                  aria-label="Previous media"
                  className="absolute left-2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewerIndex((viewerIndex + 1) % attachments.length)}
                  aria-label="Next media"
                  className="absolute right-2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {attachments.length > 1 && (
            <p className="text-[11px] text-white/70 mt-3">
              {viewerIndex + 1} / {attachments.length}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
