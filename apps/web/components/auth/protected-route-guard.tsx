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
  const { isAuthenticated, isLoading, isProfileSynced, user } = useAuth();
  const isPublic = isPublicAppRoute(pathname);
  const canAccess = isPublic || hasSessionCookie || isAuthenticated;
  const needsUsername =
    isAuthenticated &&
    Boolean(isProfileSynced) &&
    !isLoading &&
    Boolean(user) &&
    (!user?.username || !user.username.trim()) &&
    pathname !== '/create-profile';

  useEffect(() => {
    if (needsUsername && typeof window !== 'undefined') {
      window.location.replace('/create-profile');
      return;
    }

    if (isPublic) return;

    if (!canAccess && !isLoading && typeof window !== 'undefined') {
      window.location.replace('/login');
    }
  }, [isPublic, canAccess, isLoading, needsUsername]);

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

  if (needsUsername) {
    return <PageLoader label="Completing your profile setup..." />;
  }

  if (!isPublic && !canAccess) {
    return <PageLoader label="Redirecting to login..." />;
  }

  return <>{children}</>;
}
