'use client';

import React, { useEffect } from 'react';
import { cn } from '@/lib/utils';

interface ResponsiveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: 'xs' | 'sm' | 'md' | 'lg';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  overlayClassName?: string;
}

const MAX_WIDTH_CLASSES: Record<NonNullable<ResponsiveDialogProps['maxWidth']>, string> = {
  xs: 'md:max-w-xs',
  sm: 'md:max-w-sm',
  md: 'md:max-w-md',
  lg: 'md:max-w-lg',
};

/**
 * Mobile-first modal dialog that slides up as a bottom sheet on phones (<768px)
 * and centers as a bounded dialog on tablets, laptops, and desktops (>=768px).
 */
export function ResponsiveDialog({
  isOpen,
  onClose,
  children,
  maxWidth = 'md',
  ariaLabel,
  ariaLabelledBy,
  className,
  overlayClassName,
}: ResponsiveDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={cn(
        'fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4 animate-in fade-in duration-200',
        overlayClassName,
      )}
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'relative z-10 w-full bg-white rounded-t-3xl md:rounded-3xl shadow-2xl border border-slate-100 max-h-[90dvh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-6 md:zoom-in-95 duration-200 pb-safe md:pb-0',
          MAX_WIDTH_CLASSES[maxWidth],
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
