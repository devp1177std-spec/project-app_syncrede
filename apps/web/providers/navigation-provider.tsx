'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  Suspense,
} from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { PageLoader } from '@/components/ui/loader';

interface NavigationContextValue {
  pendingPath: string | null;
  isNavigating: boolean;
  startNavigation: (href: string) => void;
  clearNavigation: () => void;
}

const NavigationContext = createContext<NavigationContextValue>({
  pendingPath: null,
  isNavigating: false,
  startNavigation: () => {},
  clearNavigation: () => {},
});

const NAVIGATION_TIMEOUT_MS = 8000;

function normalizeTargetPath(href: string): string | null {
  if (!href || href.startsWith('#')) return null;
  if (typeof window === 'undefined') {
    return href.split('#')[0] || null;
  }
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function NavigationRouteListener({
  onRouteChanged,
}: {
  onRouteChanged: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? '';

  useEffect(() => {
    onRouteChanged();
  }, [pathname, searchKey, onRouteChanged]);

  return null;
}

export function NavigationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearNavigation = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setPendingPath(null);
  }, []);

  const startNavigation = useCallback(
    (href: string) => {
      const target = normalizeTargetPath(href);
      if (!target) return;

      if (typeof window !== 'undefined') {
        const current = `${window.location.pathname}${window.location.search}`;
        if (target === current) {
          return;
        }
      }

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }

      setPendingPath(target);
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        setPendingPath(null);
      }, NAVIGATION_TIMEOUT_MS);
    },
    [],
  );

  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest('a');
      if (!anchor) return;

      const hrefAttr = anchor.getAttribute('href');
      if (!hrefAttr || hrefAttr.startsWith('#')) return;
      if (anchor.hasAttribute('download')) return;

      const targetAttr = anchor.getAttribute('target');
      if (targetAttr && targetAttr !== '_self') return;

      startNavigation(anchor.href);
    };

    const handlePopState = () => {
      clearNavigation();
    };

    document.addEventListener('click', handleDocumentClick, true);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      window.removeEventListener('popstate', handlePopState);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [startNavigation, clearNavigation]);

  return (
    <NavigationContext.Provider
      value={{
        pendingPath,
        isNavigating: pendingPath !== null,
        startNavigation,
        clearNavigation,
      }}
    >
      <Suspense fallback={null}>
        <NavigationRouteListener onRouteChanged={clearNavigation} />
      </Suspense>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation() {
  return useContext(NavigationContext);
}

interface NavigationOverlayProps {
  label?: string;
  tone?: 'light' | 'dark';
  spinnerTone?: 'default' | 'primary' | 'indigo' | 'muted' | 'white';
  className?: string;
}

export function NavigationOverlay({
  label = 'Loading...',
  tone = 'light',
  spinnerTone,
  className = '',
}: NavigationOverlayProps) {
  const { isNavigating } = useNavigation();

  if (!isNavigating) return null;

  return (
    <div
      data-testid="navigation-overlay"
      className={`absolute inset-0 z-30 flex flex-col ${
        tone === 'dark' ? 'bg-black' : 'bg-white'
      } ${className}`}
    >
      <PageLoader
        label={label}
        tone={tone}
        spinnerTone={spinnerTone}
        className="flex-1 bg-transparent"
      />
    </div>
  );
}
