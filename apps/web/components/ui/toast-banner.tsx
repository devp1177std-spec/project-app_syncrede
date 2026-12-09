'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface ToastBannerProps {
  message: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

/**
 * Viewport-clamped floating toast pill safe on 320px screens through 1440px+ desktops.
 */
export function ToastBanner({ message, icon, className }: ToastBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed top-4 md:top-6 left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)] sm:max-w-sm bg-slate-900/95 text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg backdrop-blur-md flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200',
        className,
      )}
    >
      {icon}
      <span className="truncate">{message}</span>
    </div>
  );
}
