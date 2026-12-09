import React from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE_NAME } from '@/lib/auth-routes';
import { ProtectedRouteGuard } from './protected-route-guard';

/**
 * Server-enforced layout wrapper for standalone protected routes (/chat, /create, /stories).
 */
export async function ProtectedServerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const hasSessionCookie = Boolean(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  if (!hasSessionCookie) {
    redirect('/login');
  }

  return (
    <ProtectedRouteGuard hasSessionCookie={hasSessionCookie}>
      {children}
    </ProtectedRouteGuard>
  );
}
