'use client';

import React from 'react';
import { QueryProvider } from './query-provider';
import { SocketProvider } from './socket-provider';
import { AuthProvider } from './auth-provider';
import { NavigationProvider } from './navigation-provider';
import { MessageRequestProvider } from './message-request-provider';
import { CallProvider } from './call-provider';
import { MessageRequestNotifications } from '@/components/message-request-notifications';
import { CallOverlayHost } from '@/components/call/call-overlay-host';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <AuthProvider>
        <SocketProvider>
          <MessageRequestProvider>
            <CallProvider>
              <NavigationProvider>
                {children}
                <MessageRequestNotifications />
                <CallOverlayHost />
              </NavigationProvider>
            </CallProvider>
          </MessageRequestProvider>
        </SocketProvider>
      </AuthProvider>
    </QueryProvider>
  );
}
