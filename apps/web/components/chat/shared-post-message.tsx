'use client';

import React from 'react';
import Link from 'next/link';
import { Film, Play, AlertCircle, Image as ImageIcon, FileText, BarChart2, Radio } from 'lucide-react';
import type { SharedPostPreviewDto } from '@social/types';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';
import { resolveMediaUrl } from '@/lib/media-url';

interface SharedPostMessageProps {
  sharedPost?: SharedPostPreviewDto | null;
  isMe: boolean;
}

function getUnavailableLabel(reason?: SharedPostPreviewDto['unavailableReason']): string {
  switch (reason) {
    case 'PRIVATE':
      return 'This account is private or you do not have access to this content.';
    case 'BLOCKED':
      return 'This content is unavailable.';
    case 'PROCESSING':
      return 'This content is still processing.';
    default:
      return 'This post may have been deleted or is no longer available.';
  }
}

function getTypeMeta(type?: SharedPostPreviewDto['type']) {
  switch (type) {
    case 'REEL':
      return { label: 'Reel', icon: Film };
    case 'VIDEO':
      return { label: 'Video', icon: Play };
    case 'TEXT':
      return { label: 'Post', icon: FileText };
    case 'POLL':
      return { label: 'Poll', icon: BarChart2 };
    case 'LIVE':
      return { label: 'Live', icon: Radio };
    default:
      return { label: 'Post', icon: ImageIcon };
  }
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U'
  );
}

export function SharedPostMessage({ sharedPost, isMe }: SharedPostMessageProps) {
  if (!sharedPost || !sharedPost.available) {
    return (
      <div
        data-testid="shared-post-unavailable"
        className={`rounded-xl border p-3 flex items-start gap-2.5 min-w-[210px] ${
          isMe
            ? 'bg-white/10 border-white/20 text-blue-50'
            : 'bg-slate-50 border-slate-200 text-slate-600'
        }`}
      >
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
            isMe ? 'bg-white/15 text-white' : 'bg-slate-200 text-slate-500'
          }`}
        >
          <AlertCircle className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className={`text-xs font-semibold ${isMe ? 'text-white' : 'text-slate-800'}`}>
            Content unavailable
          </p>
          <p className={`text-[11px] leading-snug mt-0.5 ${isMe ? 'text-blue-100' : 'text-slate-500'}`}>
            {getUnavailableLabel(sharedPost?.unavailableReason)}
          </p>
        </div>
      </div>
    );
  }

  const targetHref =
    sharedPost.type === 'REEL'
      ? `/reels?id=${encodeURIComponent(sharedPost.id)}`
      : `/posts/${encodeURIComponent(sharedPost.id)}`;
  const { label: typeLabel, icon: TypeIcon } = getTypeMeta(sharedPost.type);
  const previewSrc =
    sharedPost.thumbnailUrl ||
    (sharedPost.mediaType === 'IMAGE' ? sharedPost.mediaUrl : null) ||
    null;
  const authorName = sharedPost.author?.displayName || sharedPost.author?.username || 'User';
  const authorHandle = sharedPost.author?.username || '';
  const isVideo = sharedPost.type === 'REEL' || sharedPost.type === 'VIDEO' || sharedPost.mediaType === 'VIDEO';

  return (
    <Link
      href={targetHref}
      data-testid="shared-post-card"
      className={`block rounded-xl overflow-hidden border transition-opacity hover:opacity-95 min-w-[220px] max-w-[300px] ${
        isMe
          ? 'bg-white text-slate-900 border-white/30'
          : 'bg-slate-50 text-slate-900 border-slate-200'
      }`}
    >
      {/* Creator Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-full overflow-hidden border border-slate-200 shrink-0">
            <UserAvatar
              src={sharedPost.author?.avatarUrl}
              name={authorName}
              alt={authorName}
              size={24}
              fallbackClassName="bg-gradient-to-tr from-[#3b82f6] to-[#7c3aed] text-white text-[9px]"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[11px] font-bold text-slate-900 truncate">{authorName}</span>
              {sharedPost.author?.isVerified && <VerifiedBadge className="w-3 h-3" />}
            </div>
            {authorHandle && (
              <p className="text-[10px] text-slate-400 truncate leading-none">@{authorHandle}</p>
            )}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[9px] font-semibold shrink-0">
          <TypeIcon className="w-2.5 h-2.5" />
          {typeLabel}
        </span>
      </div>

      {/* Media Preview */}
      {previewSrc ? (
        <div className="relative w-full aspect-[4/3] bg-slate-900 overflow-hidden">
          <AppImage
            src={previewSrc}
            alt={sharedPost.caption || `Shared ${typeLabel.toLowerCase()}`}
            showSkeleton
            objectFit="cover"
            className="w-full h-full object-cover"
          />
          {isVideo && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/20">
              <div className="w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-xs">
                <Play className="w-4 h-4 fill-white ml-0.5" />
              </div>
            </div>
          )}
        </div>
      ) : isVideo && sharedPost.mediaUrl ? (
        <div className="relative w-full aspect-[4/3] bg-slate-900 overflow-hidden">
          <video
            src={resolveMediaUrl(sharedPost.mediaUrl)}
            preload="metadata"
            muted
            playsInline
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 flex items-center justify-center bg-black/25">
            <div className="w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-xs">
              <Play className="w-4 h-4 fill-white ml-0.5" />
            </div>
          </div>
        </div>
      ) : null}

      {/* Caption */}
      {sharedPost.caption && (
        <div className="px-2.5 py-2">
          <p className="text-[11px] text-slate-700 leading-snug line-clamp-2 break-words">
            {sharedPost.caption}
          </p>
        </div>
      )}
    </Link>
  );
}
