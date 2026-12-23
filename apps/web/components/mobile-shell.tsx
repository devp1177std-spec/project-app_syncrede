'use client';

import React from 'react';
import { NavigationOverlay } from '@/providers/navigation-provider';
import { cn } from '@/lib/utils';

interface MobileShellProps {
  children: React.ReactNode;
  className?: string;
  hideStatusBar?: boolean;
  hideHomeIndicator?: boolean;
  bgWhite?: boolean;
  statusBarWhite?: boolean;
  homeIndicatorWhite?: boolean;
  indicatorOverlay?: boolean;
  showNavigationLoader?: boolean;
  onClick?: () => void;
}

/**
 * Responsive application shell container.
 * Preserves the MobileShell symbol for existing callers while rendering a fluid,
 * full-viewport layout across phones, tablets, laptops, and desktops.
 */
export function MobileShell({
  children,
  className = '',
  bgWhite = true,
  showNavigationLoader = true,
  onClick,
}: MobileShellProps) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'min-h-[100dvh] w-full flex flex-col relative antialiased',
        bgWhite ? 'bg-white' : 'bg-slate-50',
        'text-slate-900',
        className,
      )}
    >
      <div className="flex-1 relative flex flex-col min-h-0 min-w-0">
        {children}
        {showNavigationLoader && <NavigationOverlay />}
      </div>
    </div>
  );
}
