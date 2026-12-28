'use client';

import React, { useState } from 'react';
import { FileText, Download, Eye, X } from 'lucide-react';
import type { ChatAttachmentDto } from '@social/types';
import {
  formatFileSize,
  getFileExtension,
  resolveChatAttachmentUrl,
} from '@/lib/chat-media';

interface DocumentMessageProps {
  attachments: ChatAttachmentDto[];
  caption?: string;
  isMe: boolean;
}

export function DocumentMessage({ attachments, caption, isMe }: DocumentMessageProps) {
  const [previewDoc, setPreviewDoc] = useState<ChatAttachmentDto | null>(null);

  return (
    <div className="space-y-1.5 min-w-[210px] sm:min-w-[250px]">
      {attachments.map((att) => {
        const ext = getFileExtension(att.fileName);
        const isPdf = att.mimeType === 'application/pdf' || ext === 'PDF';
        const downloadUrl = resolveChatAttachmentUrl(att.downloadUrl || att.url);
        const streamUrl = resolveChatAttachmentUrl(att.url);

        return (
          <div
            key={att.id}
            className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
              isMe
                ? 'bg-white/10 border-white/20 text-white'
                : 'bg-slate-50 border-slate-200/80 text-slate-900'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-lg flex flex-col items-center justify-center shrink-0 ${
                isMe ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span className="text-[8px] font-bold leading-none mt-0.5">{ext}</span>
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">{att.fileName}</p>
              <p
                className={`text-[10px] ${
                  isMe ? 'text-blue-100' : 'text-slate-500'
                }`}
              >
                {ext} • {formatFileSize(att.fileSize)}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isPdf && (
                <button
                  type="button"
                  onClick={() => setPreviewDoc(att)}
                  aria-label={`Preview ${att.fileName}`}
                  className={`p-1.5 rounded-lg transition ${
                    isMe
                      ? 'hover:bg-white/20 text-white'
                      : 'hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              )}
              <a
                href={downloadUrl}
                download={att.fileName}
                aria-label={`Download ${att.fileName}`}
                className={`p-1.5 rounded-lg transition ${
                  isMe
                    ? 'hover:bg-white/20 text-white'
                    : 'hover:bg-slate-200 text-slate-600'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        );
      })}

      {caption && (
        <p className="text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-wrap">
          {caption}
        </p>
      )}

      {/* Inline PDF preview modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-label={`Preview ${previewDoc.fileName}`}
          className="fixed inset-0 z-[100] bg-black/85 flex flex-col p-3 sm:p-6"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="flex items-center justify-between text-white mb-2 max-w-5xl w-full mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs sm:text-sm font-semibold truncate pr-4">
              {previewDoc.fileName}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={resolveChatAttachmentUrl(previewDoc.downloadUrl || previewDoc.url)}
                download={previewDoc.fileName}
                className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Close document preview"
                className="p-2 rounded-full bg-white/15 hover:bg-white/25"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <iframe
            src={resolveChatAttachmentUrl(previewDoc.url)}
            title={previewDoc.fileName}
            className="flex-1 w-full max-w-5xl mx-auto rounded-xl bg-white"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
