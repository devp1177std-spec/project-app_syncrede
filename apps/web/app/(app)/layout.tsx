import React from 'react';
import { MobileShell } from '@/components/mobile-shell';
import { BottomTabBar } from '@/components/bottom-tab-bar';
import { NavigationOverlay } from '@/providers/navigation-provider';

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MobileShell bgWhite className="pb-0 overflow-hidden" showNavigationLoader={false}>
      <div className="flex-1 relative flex flex-col min-h-0">
        <div className="flex-1 flex flex-col overflow-y-auto no-scrollbar min-h-0">
          {children}
        </div>
        <NavigationOverlay />
      </div>
      <BottomTabBar />
    </MobileShell>
  );
}
