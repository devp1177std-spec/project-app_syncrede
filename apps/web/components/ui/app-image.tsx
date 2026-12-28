'use client';

import React, { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/media-url';

export interface AppImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> {
  src?: string | null;
  alt: string;
  fallbackSrc?: string | null;
  fallback?: React.ReactNode;
  showSkeleton?: boolean;
  skeletonClassName?: string;
  wrapperClassName?: string;
  objectFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  objectPosition?: string;
  priority?: boolean;
  maxRetries?: number;
}

const OBJECT_FIT_CLASS: Record<NonNullable<AppImageProps['objectFit']>, string> = {
  cover: 'object-cover',
  contain: 'object-contain',
  fill: 'object-fill',
  none: 'object-none',
  'scale-down': 'object-scale-down',
};

/**
 * Centralized, reliable image component used across the social media application.
 *
 * Features:
 * - Resolves local, legacy loopback, LAN, relative, blob, data, and external HTTPS URLs.
 * - Shows a loading skeleton until decoded (skipped for instant blob:/data: previews).
 * - Resets cleanly whenever `src` changes (e.g. after profile picture replacement).
 * - Prevents infinite retry loops on broken URLs (defaults to 0 retries; configurable).
 * - Graceful fallback to `fallbackSrc`, custom `fallback` node, or subtle placeholder icon.
 * - Accessible `alt`, responsive sizing, configurable `object-fit`, lazy loading by default.
 */
export function AppImage({
  src,
  alt,
  fallbackSrc,
  fallback,
  showSkeleton = true,
  skeletonClassName = '',
  wrapperClassName = '',
  className = '',
  style,
  objectFit,
  objectPosition,
  priority = false,
  loading,
  decoding = 'async',
  maxRetries = 0,
  onLoad,
  onError,
  ...rest
}: AppImageProps) {
  const resolvedPrimary = resolveMediaUrl(src);
  const resolvedFallback = resolveMediaUrl(fallbackSrc);

  const [usingFallback, setUsingFallback] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() => {
    if (!resolvedPrimary) {
      return resolvedFallback ? 'loading' : 'error';
    }
    if (resolvedPrimary.startsWith('blob:') || resolvedPrimary.startsWith('data:')) {
      return 'loaded';
    }
    return 'loading';
  });

  // Reset state cleanly whenever the primary src changes (e.g. avatar replacement)
  useEffect(() => {
    setUsingFallback(false);
    setRetryCount(0);
    if (!resolvedPrimary) {
      setStatus(resolvedFallback ? 'loading' : 'error');
    } else if (resolvedPrimary.startsWith('blob:') || resolvedPrimary.startsWith('data:')) {
      setStatus('loaded');
    } else {
      setStatus('loading');
    }
  }, [resolvedPrimary, resolvedFallback]);

  const effectiveSrc = !resolvedPrimary || usingFallback ? resolvedFallback : resolvedPrimary;

  // Render final fallback if no valid URL or all candidates failed
  if (!effectiveSrc || status === 'error') {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <div
        role="img"
        aria-label={alt || 'Image unavailable'}
        className={`flex items-center justify-center bg-slate-100 text-slate-300 ${className} ${wrapperClassName}`}
        style={style}
      >
        <ImageOff className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
      </div>
    );
  }

  const isLocalPreview = effectiveSrc.startsWith('blob:') || effectiveSrc.startsWith('data:');
  const renderSrc =
    retryCount > 0 && !isLocalPreview
      ? `${effectiveSrc}${effectiveSrc.includes('?') ? '&' : '?'}__r=${retryCount}`
      : effectiveSrc;

  const fitClass = objectFit ? OBJECT_FIT_CLASS[objectFit] : '';
  const mergedStyle: React.CSSProperties = {
    ...(objectPosition ? { objectPosition } : null),
    ...style,
  };

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    setStatus('loaded');
    onLoad?.(e);
  };

  const handleError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    // Optional bounded retry on transient network failure (never infinite)
    if (!usingFallback && retryCount < maxRetries && !isLocalPreview) {
      setRetryCount((prev) => prev + 1);
      return;
    }

    // Try fallbackSrc once if available and distinct from primary
    if (!usingFallback && resolvedFallback && resolvedFallback !== resolvedPrimary) {
      setUsingFallback(true);
      setRetryCount(0);
      setStatus('loading');
      return;
    }

    setStatus('error');
    onError?.(e);
  };

  const handleImgRef = (el: HTMLImageElement | null) => {
    if (!el) return;
    if (el.complete && el.naturalWidth > 0 && status === 'loading') {
      setStatus('loaded');
    }
  };

  const imgEl = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      ref={handleImgRef}
      key={renderSrc}
      src={renderSrc}
      alt={alt}
      loading={priority ? 'eager' : (loading ?? 'lazy')}
      decoding={decoding}
      fetchPriority={priority ? 'high' : undefined}
      onLoad={handleLoad}
      onError={handleError}
      style={mergedStyle}
      className={`${className} ${fitClass} transition-opacity duration-200 ${
        status === 'loaded' || !showSkeleton ? 'opacity-100' : 'opacity-0'
      }`.trim()}
    />
  );

  if (!showSkeleton) {
    return imgEl;
  }

  return (
    <span className={`relative block overflow-hidden w-full h-full ${wrapperClassName}`}>
      {status !== 'loaded' && (
        <span
          aria-hidden="true"
          className={`absolute inset-0 animate-pulse bg-slate-200/80 ${skeletonClassName}`}
        />
      )}
      {imgEl}
    </span>
  );
}
