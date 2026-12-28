'use client';

import React from 'react';
import {
  FileText,
  Headphones,
  Film,
  X,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { PendingChatUpload } from '@/hooks/use-chat-upload';
import { formatFileSize } from '@/lib/chat-media';

interface MessageUploadProgressProps {
  items: PendingChatUpload[];
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
}

export function MessageUploadProgress({
  items,
  onRetry,
  onRemove,
}: MessageUploadProgressProps) {
  if (items.length === 0) return null;

  return (
    <div className="px-3 sm:px-4 pt-2.5 pb-1 bg-white border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
      {items.map((item) => {
        const isImage = item.kind === 'IMAGE';
        const isVideo = item.kind === 'VIDEO';
        const isAudio = item.kind === 'AUDIO' || item.kind === 'VOICE';

        return (
          <div
            key={item.localId}
            className="relative group shrink-0 w-36 rounded-xl border border-slate-200/80 bg-slate-50 overflow-hidden"
          >
            {/* Preview header */}
            <div className="h-16 bg-slate-100 flex items-center justify-center overflow-hidden relative">
              {isImage && item.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.previewUrl}
                  alt={item.fileName}
                  className="w-full h-full object-cover"
                />
              ) : isVideo && item.previewUrl ? (
                <div className="w-full h-full relative bg-slate-900 flex items-center justify-center">
                  <video
                    src={item.previewUrl}
                    className="w-full h-full object-cover opacity-80"
                    muted
                  />
                  <Film className="w-5 h-5 text-white absolute" />
                </div>
              ) : isAudio ? (
                <Headphones className="w-6 h-6 text-amber-600" />
              ) : (
                <FileText className="w-6 h-6 text-indigo-600" />
              )}

              {/* Remove button */}
              <button
                type="button"
                onClick={() => onRemove(item.localId)}
                aria-label={`Remove ${item.fileName}`}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>

              {/* Status badge */}
              {item.status === 'done' && (
                <span className="absolute bottom-1 left-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xs">
                  <CheckCircle2 className="w-3 h-3" />
                </span>
              )}
              {item.status === 'error' && (
                <button
                  type="button"
                  onClick={() => onRetry(item.localId)}
                  aria-label={`Retry uploading ${item.fileName}`}
                  className="absolute inset-0 bg-red-900/60 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retry</span>
                </button>
              )}
            </div>

            {/* Meta + progress bar */}
            <div className="px-2 py-1.5">
              <p className="text-[10px] font-semibold text-slate-800 truncate">
                {item.fileName}
              </p>
              <div className="flex items-center justify-between gap-1 mt-0.5">
                <span className="text-[9px] text-slate-500">
                  {formatFileSize(item.fileSize)}
                </span>
                {item.status === 'uploading' && (
                  <span className="text-[9px] font-semibold text-blue-600">
                    {item.progress}%
                  </span>
                )}
                {item.status === 'error' && (
                  <AlertCircle className="w-3 h-3 text-red-500 shrink-0" />
                )}
              </div>
              {(item.status === 'uploading' || item.status === 'queued') && (
                <div className="w-full h-1 bg-slate-200 rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${Math.max(5, item.progress)}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
