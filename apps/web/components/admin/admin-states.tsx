'use client';

import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { InlineLoader } from '@/components/ui/loader';

interface AdminErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
  className?: string;
}

export function AdminErrorState({
  title = 'Failed to load data',
  message = 'An unexpected error occurred while fetching data.',
  onRetry,
  isRetrying = false,
  className = '',
}: AdminErrorStateProps) {
  return (
    <div
      role="alert"
      className={`rounded-xl border border-red-200 bg-red-50 p-6 text-center flex flex-col items-center justify-center gap-2.5 ${className}`}
    >
      <div className="rounded-full bg-red-100 p-2 text-red-600">
        <AlertCircle className="h-5 w-5" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-red-900">{title}</p>
        <p className="text-xs text-red-700 max-w-md">{message}</p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
          {isRetrying ? 'Retrying...' : 'Retry'}
        </button>
      ) : null}
    </div>
  );
}

export function AdminRefreshingBadge({
  show,
  label = 'Refreshing...',
}: {
  show: boolean;
  label?: string;
}) {
  if (!show) return null;
  return (
    <InlineLoader
      size="xs"
      tone="indigo"
      label={label}
      className="rounded-full bg-indigo-50 border border-indigo-100 px-2.5 py-1 text-[11px] font-medium text-indigo-700"
    />
  );
}
