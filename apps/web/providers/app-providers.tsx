'use client';

import React from 'react';
import { QueryProvider } from './query-provider';
import { SocketProvider } from './socket-provider';
import { AuthProvider } from './auth-provider';
import { NavigationProvider } from './navigation-provider';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <SocketProvider>
        <AuthProvider>
          <NavigationProvider>{children}</NavigationProvider>
        </AuthProvider>
      </SocketProvider>
    </QueryProvider>
  );
}
