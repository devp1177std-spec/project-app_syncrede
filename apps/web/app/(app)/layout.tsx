import React from 'react';
import { cookies } from 'next/headers';
import { BottomTabBar, SideNav } from '@/components/bottom-tab-bar';
import { NavigationOverlay } from '@/providers/navigation-provider';
import { ProtectedRouteGuard } from '@/components/auth/protected-route-guard';
import { SessionTelemetryBridge } from '@/components/telemetry/session-telemetry-bridge';
import { SESSION_COOKIE_NAME } from '@/lib/auth-routes';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const hasSessionCookie = Boolean(cookieStore.get(SESSION_COOKIE_NAME)?.value);

  return (
    <ProtectedRouteGuard hasSessionCookie={hasSessionCookie}>
      <SessionTelemetryBridge />
      <div className="min-h-[100dvh] w-full bg-slate-50 md:bg-slate-50 flex flex-col">
        <div className="w-full max-w-[1440px] mx-auto flex-1 flex flex-col md:flex-row bg-white md:shadow-xs min-h-[100dvh]">
          <SideNav />

          <div className="flex-1 min-w-0 relative flex flex-col">
            <main className="flex-1 flex flex-col min-w-0">
              {children}
            </main>
            <NavigationOverlay />
          </div>

          <BottomTabBar />
        </div>
      </div>
    </ProtectedRouteGuard>
  );
}
