'use client';

import React, { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { isPublicAppRoute } from '@/lib/auth-routes';
import { PageLoader } from '@/components/ui/loader';

interface ProtectedRouteGuardProps {
  hasSessionCookie: boolean;
  children: React.ReactNode;
}

/**
 * Client-side guard for protected internal routes.
 * Prevents stale Router Cache or browser back-forward cache (bfcache)
 * from rendering protected pages after logout.
 */
export function ProtectedRouteGuard({
  hasSessionCookie,
  children,
}: ProtectedRouteGuardProps) {
  const pathname = usePathname() || '/';
  const { isAuthenticated, isLoading } = useAuth();
  const isPublic = isPublicAppRoute(pathname);
  const canAccess = isPublic || hasSessionCookie || isAuthenticated;

  useEffect(() => {
    if (isPublic) return;

    if (!canAccess && !isLoading && typeof window !== 'undefined') {
      window.location.replace('/login');
    }
  }, [isPublic, canAccess, isLoading]);

  useEffect(() => {
    if (isPublic || typeof window === 'undefined') return;

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !isPublicAppRoute(window.location.pathname)) {
        window.location.reload();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [isPublic]);

  if (!isPublic && !canAccess) {
    return <PageLoader label="Redirecting to login..." />;
  }

  return <>{children}</>;
}
