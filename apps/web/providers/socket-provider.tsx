'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { Socket } from 'socket.io-client';

interface SocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  isConnected: false,
});

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Only load socket.io-client and connect on real-time routes
    const needsSocket = pathname.startsWith('/chat') || pathname.startsWith('/social');
    if (!needsSocket) {
      return;
    }

    let cancelled = false;
    let socketInstance: Socket | null = null;

    import('socket.io-client')
      .then(({ io }) => {
        if (cancelled) return;
        const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
        socketInstance = io(socketUrl, {
          withCredentials: true,
          autoConnect: true,
          reconnectionAttempts: 3,
          reconnectionDelay: 1500,
          transports: ['websocket', 'polling'],
        });

        socketInstance.on('connect', () => {
          if (!cancelled) setIsConnected(true);
        });

        socketInstance.on('disconnect', () => {
          if (!cancelled) setIsConnected(false);
        });

        socketInstance.on('connect_error', () => {
          if (!cancelled) setIsConnected(false);
        });

        setSocket(socketInstance);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (socketInstance) {
        socketInstance.disconnect();
      }
      setSocket(null);
      setIsConnected(false);
    };
  }, [pathname]);

  return (
    <SocketContext.Provider value={{ socket, isConnected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
