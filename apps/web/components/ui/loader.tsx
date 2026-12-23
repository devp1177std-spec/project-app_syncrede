import * as React from 'react';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';

interface PageLoaderProps {
  label?: string;
  tone?: 'light' | 'dark';
  className?: string;
}

export function PageLoader({
  label = 'Loading...',
  tone = 'light',
  className,
}: PageLoaderProps) {
  const isDark = tone === 'dark';

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex-1 w-full min-h-[280px] flex flex-col items-center justify-center gap-3 p-6 select-none',
        isDark ? 'bg-black text-white' : 'bg-white text-slate-700',
        className,
      )}
    >
      <Spinner
        size="lg"
        tone={isDark ? 'white' : 'primary'}
        label={label}
      />
      {label && (
        <p
          className={cn(
            'text-xs font-medium',
            isDark ? 'text-white/70' : 'text-slate-500',
          )}
        >
          {label}
        </p>
      )}
    </div>
  );
}

interface ComponentLoaderProps {
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  tone?: 'default' | 'primary' | 'muted' | 'white';
  className?: string;
}

export function ComponentLoader({
  label,
  size = 'sm',
  tone = 'muted',
  className,
}: ComponentLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center justify-center gap-2 py-3 text-xs text-slate-400',
        className,
      )}
    >
      <Spinner size={size} tone={tone} label={label || 'Loading'} />
      {label && <span>{label}</span>}
    </div>
  );
}
