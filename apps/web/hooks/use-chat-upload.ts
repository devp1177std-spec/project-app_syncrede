'use client';

import { useCallback, useState } from 'react';
import type { ChatAttachmentInputDto } from '@social/types';
import { apiClient } from '@/lib/api-client';
import {
  MAX_CHAT_AUDIO_BYTES,
  MAX_CHAT_DOCUMENT_BYTES,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_VIDEO_BYTES,
} from '@/lib/chat-media';

export type PendingUploadKind = 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'VOICE';
export type PendingUploadStatus = 'queued' | 'uploading' | 'done' | 'error';

export interface PendingChatUpload {
  localId: string;
  file: Blob;
  fileName: string;
  mimeType: string;
  fileSize: number;
  kind: PendingUploadKind;
  previewUrl?: string;
  durationMs?: number;
  waveform?: number[];
  progress: number;
  status: PendingUploadStatus;
  error?: string;
  uploaded?: ChatAttachmentInputDto;
}

function getMaxBytesForKind(kind: PendingUploadKind): number {
  switch (kind) {
    case 'VIDEO':
      return MAX_CHAT_VIDEO_BYTES;
    case 'DOCUMENT':
      return MAX_CHAT_DOCUMENT_BYTES;
    case 'AUDIO':
      return MAX_CHAT_AUDIO_BYTES;
    case 'VOICE':
    case 'IMAGE':
    default:
      return MAX_CHAT_IMAGE_BYTES;
  }
}

export function inferUploadKind(file: File): PendingUploadKind | null {
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  const name = file.name.toLowerCase();

  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/.test(name)) {
    return 'IMAGE';
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|mov)$/.test(name)) {
    return 'VIDEO';
  }
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/.test(name)) {
    return 'AUDIO';
  }
  if (
    mime === 'application/pdf' ||
    mime === 'text/plain' ||
    mime.includes('word') ||
    mime.includes('excel') ||
    mime.includes('spreadsheet') ||
    mime.includes('powerpoint') ||
    mime.includes('presentation') ||
    /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt)$/.test(name)
  ) {
    return 'DOCUMENT';
  }
  return null;
}

export function useChatUpload() {
  const [items, setItems] = useState<PendingChatUpload[]>([]);

  const uploadSingle = useCallback(async (item: PendingChatUpload) => {
    setItems((prev) =>
      prev.map((it) =>
        it.localId === item.localId
          ? { ...it, status: 'uploading', progress: 0, error: undefined }
          : it,
      ),
    );

    const res = await apiClient.storage.uploadChatFile(
      item.file,
      item.fileName,
      (pct) => {
        setItems((prev) =>
          prev.map((it) =>
            it.localId === item.localId ? { ...it, progress: pct } : it,
          ),
        );
      },
    );

    if (res.success && res.data?.fileKey) {
      const uploaded: ChatAttachmentInputDto = {
        storageKey: res.data.fileKey,
        fileName: item.fileName,
        mimeType: res.data.mimetype || item.mimeType || 'application/octet-stream',
        fileSize: res.data.size || item.fileSize,
        durationMs: item.durationMs ?? null,
        waveform: item.waveform ?? null,
      };
      setItems((prev) =>
        prev.map((it) =>
          it.localId === item.localId
            ? { ...it, status: 'done', progress: 100, uploaded }
            : it,
        ),
      );
      return uploaded;
    }

    const message = res.error?.message || 'Upload failed. Please try again.';
    setItems((prev) =>
      prev.map((it) =>
        it.localId === item.localId
          ? { ...it, status: 'error', error: message }
          : it,
      ),
    );
    return null;
  }, []);

  const addFiles = useCallback(
    (files: FileList | File[], forcedKind?: PendingUploadKind): string | null => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return null;

      let validationError: string | null = null;
      const newItems: PendingChatUpload[] = [];

      for (const file of fileArray) {
        const kind = forcedKind || inferUploadKind(file);
        if (!kind) {
          validationError = `Unsupported file format: ${file.name}`;
          continue;
        }
        const maxBytes = getMaxBytesForKind(kind);
        if (file.size <= 0 || file.size > maxBytes) {
          validationError = `${file.name} exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`;
          continue;
        }
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        const previewUrl =
          kind === 'IMAGE' || kind === 'VIDEO' || kind === 'AUDIO'
            ? URL.createObjectURL(file)
            : undefined;

        newItems.push({
          localId,
          file,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          kind,
          previewUrl,
          progress: 0,
          status: 'queued',
        });
      }

      if (newItems.length > 0) {
        setItems((prev) => [...prev, ...newItems].slice(0, 10));
        for (const item of newItems) {
          void uploadSingle(item);
        }
      }

      return validationError;
    },
    [uploadSingle],
  );

  const retryItem = useCallback(
    (localId: string) => {
      const target = items.find((it) => it.localId === localId);
      if (target) {
        void uploadSingle(target);
      }
    },
    [items, uploadSingle],
  );

  const removeItem = useCallback((localId: string) => {
    setItems((prev) => {
      const found = prev.find((it) => it.localId === localId);
      if (found?.previewUrl) {
        URL.revokeObjectURL(found.previewUrl);
      }
      return prev.filter((it) => it.localId !== localId);
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems((prev) => {
      for (const it of prev) {
        if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
      }
      return [];
    });
  }, []);

  const isUploading = items.some((it) => it.status === 'uploading' || it.status === 'queued');
  const hasErrors = items.some((it) => it.status === 'error');
  const readyAttachments = items
    .filter((it) => it.status === 'done' && it.uploaded)
    .map((it) => it.uploaded!);

  return {
    items,
    addFiles,
    retryItem,
    removeItem,
    clearAll,
    isUploading,
    hasErrors,
    readyAttachments,
  };
}
