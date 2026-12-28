import * as React from 'react';
import { cn } from '@/lib/utils';
import { Spinner, type SpinnerProps } from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/skeleton';

type LoaderSize = NonNullable<SpinnerProps['size']>;
type LoaderTone = NonNullable<SpinnerProps['tone']>;

interface PageLoaderProps {
  label?: string;
  tone?: 'light' | 'dark';
  spinnerTone?: LoaderTone;
  minHeightClassName?: string;
  className?: string;
}

export function PageLoader({
  label = 'Loading...',
  tone = 'light',
  spinnerTone,
  minHeightClassName = 'min-h-[280px]',
  className,
}: PageLoaderProps) {
  const isDark = tone === 'dark';
  const resolvedSpinnerTone = spinnerTone ?? (isDark ? 'white' : 'primary');

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
      className={cn(
        'flex-1 w-full flex flex-col items-center justify-center gap-3 p-6 select-none',
        minHeightClassName,
        isDark ? 'bg-black text-white' : 'bg-white text-slate-700',
        className,
      )}
    >
      <Spinner
        size="lg"
        tone={resolvedSpinnerTone}
        label={label}
        decorative={Boolean(label)}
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
  size?: Exclude<LoaderSize, 'lg'>;
  tone?: LoaderTone;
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
      aria-label={label || 'Loading'}
      className={cn(
        'flex items-center justify-center gap-2 py-3 text-xs text-slate-400',
        className,
      )}
    >
      <Spinner size={size} tone={tone} label={label || 'Loading'} decorative={Boolean(label)} />
      {label && <span>{label}</span>}
    </div>
  );
}

interface SectionLoaderProps {
  label?: string;
  size?: LoaderSize;
  tone?: LoaderTone;
  minHeightClassName?: string;
  className?: string;
}

export function SectionLoader({
  label = 'Loading...',
  size = 'md',
  tone = 'primary',
  minHeightClassName = 'min-h-[160px]',
  className,
}: SectionLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
      className={cn(
        'w-full flex flex-col items-center justify-center gap-2.5 p-6 text-slate-500 select-none',
        minHeightClassName,
        className,
      )}
    >
      <Spinner size={size} tone={tone} label={label} decorative={Boolean(label)} />
      {label && <p className="text-xs font-medium">{label}</p>}
    </div>
  );
}

interface InlineLoaderProps {
  label?: string;
  size?: Exclude<LoaderSize, 'lg'>;
  tone?: LoaderTone;
  className?: string;
}

export function InlineLoader({
  label,
  size = 'xs',
  tone = 'muted',
  className,
}: InlineLoaderProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
      className={cn('inline-flex items-center gap-1.5 text-xs text-slate-500', className)}
    >
      <Spinner size={size} tone={tone} label={label || 'Loading'} decorative={Boolean(label)} />
      {label && <span>{label}</span>}
    </span>
  );
}

interface ButtonLoaderProps {
  label?: React.ReactNode;
  size?: Exclude<LoaderSize, 'lg'>;
  tone?: LoaderTone;
  className?: string;
}

export function ButtonLoader({
  label,
  size = 'sm',
  tone = 'default',
  className,
}: ButtonLoaderProps) {
  return (
    <span className={cn('inline-flex items-center justify-center gap-1.5', className)}>
      <Spinner size={size} tone={tone} label={typeof label === 'string' ? label : 'Loading'} decorative={Boolean(label)} />
      {label && <span>{label}</span>}
    </span>
  );
}

interface InfiniteScrollLoaderProps {
  isLoading: boolean;
  hasMore?: boolean;
  loadingLabel?: string;
  loadMoreLabel?: string;
  onLoadMore?: () => void;
  tone?: LoaderTone;
  endContent?: React.ReactNode;
  className?: string;
}

export function InfiniteScrollLoader({
  isLoading,
  hasMore = false,
  loadingLabel = 'Loading more...',
  loadMoreLabel = 'Load more',
  onLoadMore,
  tone = 'primary',
  endContent,
  className,
}: InfiniteScrollLoaderProps) {
  return (
    <div className={cn('py-6 text-center text-xs text-slate-400', className)}>
      {isLoading ? (
        <InlineLoader size="sm" tone={tone} label={loadingLabel} className="justify-center text-slate-500" />
      ) : hasMore && onLoadMore ? (
        <button
          type="button"
          onClick={onLoadMore}
          className="text-blue-600 font-semibold hover:underline"
        >
          {loadMoreLabel}
        </button>
      ) : (
        endContent ?? null
      )}
    </div>
  );
}

interface TableSkeletonProps {
  rows?: number;
  columns?: number;
  className?: string;
}

export function TableSkeleton({ rows = 5, columns = 6, className }: TableSkeletonProps) {
  return (
    <div role="status" aria-label="Loading table data" className={cn('w-full divide-y divide-slate-200', className)}>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className="flex items-center gap-4 px-4 py-3.5"
        >
          {Array.from({ length: columns }).map((__, colIdx) => (
            <Skeleton
              key={colIdx}
              className={cn(
                'h-4',
                colIdx === 0 ? 'w-40 max-w-[30%] shrink-0' : 'flex-1',
              )}
            />
          ))}
        </div>
      ))}
      <span className="sr-only">Loading table data</span>
    </div>
  );
}

interface CardGridSkeletonProps {
  count?: number;
  cardClassName?: string;
  className?: string;
}

export function CardGridSkeleton({
  count = 4,
  cardClassName = 'h-32',
  className,
}: CardGridSkeletonProps) {
  return (
    <div
      role="status"
      aria-label="Loading items"
      className={cn('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4', className)}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={cn('rounded-xl border border-slate-200 bg-white p-5 space-y-3', cardClassName)}
        >
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
      <span className="sr-only">Loading items</span>
    </div>
  );
}
