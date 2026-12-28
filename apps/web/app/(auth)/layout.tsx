import React from 'react';
import { NavigationOverlay } from '@/providers/navigation-provider';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-[100dvh] w-full bg-white sm:bg-slate-50 flex flex-col sm:items-center sm:justify-center sm:p-6 md:p-8">
      <div className="relative w-full flex-1 sm:flex-initial sm:max-w-[460px] bg-white sm:rounded-3xl sm:shadow-card sm:border sm:border-slate-100 flex flex-col overflow-hidden">
        {children}
        <NavigationOverlay label="Loading..." />
      </div>
    </div>
  );
}
