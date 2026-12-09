import React from 'react';
import { BottomTabBar, SideNav } from '@/components/bottom-tab-bar';
import { NavigationOverlay } from '@/providers/navigation-provider';

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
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
  );
}
