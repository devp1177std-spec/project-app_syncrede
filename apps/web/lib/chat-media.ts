import type { ChatMessageType } from '@social/types';
import { resolveMediaUrl } from '@/lib/media-url';

export const CHAT_MEDIA_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';

export const CHAT_DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain';

export const CHAT_AUDIO_ACCEPT =
  'audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm,audio/mp4,audio/x-m4a,audio/aac,.mp3,.wav,.ogg,.m4a,.aac';

export const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_CHAT_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_CHAT_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_CHAT_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_CHAT_VOICE_BYTES = 10 * 1024 * 1024;
export const MAX_VOICE_DURATION_MS = 5 * 60 * 1000;

export function resolveChatAttachmentUrl(rawUrl?: string | null): string {
  return resolveMediaUrl(rawUrl);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function formatDuration(msOrSec: number, isSeconds = false): string {
  const totalSeconds = Math.max(0, Math.floor(isSeconds ? msOrSec : msOrSec / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx === -1 || idx === fileName.length - 1) return 'FILE';
  return fileName.slice(idx + 1).toUpperCase().slice(0, 6);
}

/**
 * Returns true if the message contains only emojis and whitespace (1-3 emojis looks best enlarged).
 */
export function isEmojiOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Remove whitespace and emoji/variation-selector/ZWJ sequences
  const stripped = trimmed
    .replace(/\s+/g, '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\u200D\uFE0F]/gu, '');
  if (stripped.length > 0) return false;
  return trimmed.length <= 24;
}

export function getMessagePreviewText(msg: {
  type?: ChatMessageType;
  text?: string;
  attachments?: Array<{ fileName: string }>;
  poll?: { question: string } | null;
  location?: { label?: string | null; address?: string | null } | null;
  sharedPost?: { type?: string | null } | null;
}): string {
  const trimmed = (msg.text || '').trim();
  switch (msg.type) {
    case 'SHARED_POST':
      if (trimmed) return trimmed;
      return msg.sharedPost?.type === 'REEL' ? '↪ Shared a reel' : '↪ Shared a post';
    case 'LOCATION': {
      const label = msg.location?.label?.trim() || msg.location?.address?.trim();
      return label ? `📍 ${label}` : '📍 Location';
    }
    case 'POLL':
      return `📊 ${msg.poll?.question || 'Poll'}`;
    case 'VOICE':
      return '🎤 Voice message';
    case 'AUDIO':
      return `🎵 ${msg.attachments?.[0]?.fileName || 'Audio file'}`;
    case 'DOCUMENT':
      return `📄 ${msg.attachments?.[0]?.fileName || 'Document'}`;
    case 'VIDEO':
      return trimmed || '🎥 Video';
    case 'IMAGE':
      return (
        trimmed ||
        (msg.attachments && msg.attachments.length > 1
          ? `📷 ${msg.attachments.length} Photos`
          : '📷 Photo')
      );
    default:
      return trimmed;
  }
}

export function generateDefaultWaveform(seed = 1, bars = 28): number[] {
  const values: number[] = [];
  for (let i = 0; i < bars; i++) {
    const wave =
      Math.abs(Math.sin((i + seed) * 0.65)) * 0.55 +
      Math.abs(Math.cos((i * 1.3 + seed) * 0.4)) * 0.35 +
      0.1;
    values.push(Number(Math.min(1, Math.max(0.12, wave)).toFixed(2)));
  }
  return values;
}

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

export function buildGoogleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${latitude},${longitude}`)}`;
}

export function buildOpenStreetMapEmbedUrl(latitude: number, longitude: number): string {
  const delta = 0.008;
  const left = (longitude - delta).toFixed(5);
  const bottom = (latitude - delta).toFixed(5);
  const right = (longitude + delta).toFixed(5);
  const top = (latitude + delta).toFixed(5);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${left}%2C${bottom}%2C${right}%2C${top}&layer=mapnik&marker=${latitude}%2C${longitude}`;
}
