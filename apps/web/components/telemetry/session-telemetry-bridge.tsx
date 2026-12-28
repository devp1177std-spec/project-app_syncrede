'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { setSessionSurface, startAppSession } from '@/lib/telemetry/session-tracker';
import type { FeedSurface } from '@social/types';

function routeToSurface(pathname: string): FeedSurface {
  if (pathname.startsWith('/reels')) return 'REELS';
  if (pathname.startsWith('/search')) return 'SEARCH';
  if (pathname.startsWith('/profile')) return 'PROFILE';
  return 'HOME';
}

export function SessionTelemetryBridge() {
  const { user } = useAuth();
  const pathname = usePathname();

  useEffect(() => {
    if (!user) return;
    const stop = startAppSession(routeToSurface(pathname || '/'));
    return stop;
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    setSessionSurface(routeToSurface(pathname || '/'));
  }, [pathname, user?.id]);

  return null;
}
