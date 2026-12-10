import React from 'react';
import { cn } from '@/lib/utils';

export function VerifiedBadge({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      className={cn('text-blue-600 shrink-0', className)}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-label="Verified account"
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14.5l-4-4 1.41-1.41L11 13.67l6.59-6.59L19 8.5l-8 8z" />
    </svg>
  );
}
