'use client';

import React from 'react';
import { AppImage } from '@/components/ui/app-image';
import { getAvatarInitials } from '@/lib/media-url';

export interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  alt?: string;
  size?: number;
  className?: string;
  fallbackClassName?: string;
  objectPosition?: string;
  priority?: boolean;
  showSkeleton?: boolean;
}

/**
 * Reusable circular avatar built on AppImage.
 * Renders a deterministic initials fallback when `src` is missing or fails to load,
 * eliminating broken avatar icons and 404s across feeds, search, chat, calls, and admin.
 */
export function UserAvatar({
  src,
  name,
  alt,
  size,
  className = '',
  fallbackClassName = '',
  objectPosition,
  priority = false,
  showSkeleton = false,
}: UserAvatarProps) {
  const label = alt || name || 'User avatar';
  const initials = getAvatarInitials(name || alt);

  return (
    <AppImage
      src={src}
      alt={label}
      width={size}
      height={size}
      priority={priority}
      showSkeleton={showSkeleton}
      objectFit="cover"
      objectPosition={objectPosition}
      className={`w-full h-full object-cover ${className}`.trim()}
      fallback={
        <div
          role="img"
          aria-label={label}
          className={`w-full h-full flex items-center justify-center bg-gradient-to-tr from-slate-200 to-slate-100 text-slate-600 font-bold select-none ${fallbackClassName}`.trim()}
        >
          {initials}
        </div>
      }
    />
  );
}
