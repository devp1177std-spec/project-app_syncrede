// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/providers/auth-provider';

const mockSignOut = vi.fn().mockResolvedValue(undefined);
const mockRouterReplace = vi.fn();
const mockRouterPush = vi.fn();
let idTokenCallback: ((user: any) => Promise<void> | void) | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockRouterReplace,
    push: mockRouterPush,
  }),
}));

vi.mock('firebase/auth', () => ({
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  sendPasswordResetEmail: vi.fn(),
  updateProfile: vi.fn(),
  onIdTokenChanged: (_auth: unknown, cb: (user: any) => Promise<void> | void) => {
    idTokenCallback = cb;
    return vi.fn();
  },
}));

vi.mock('@/lib/firebase/client', () => ({
  auth: { currentUser: { uid: 'uid_logout_1' } },
  googleProvider: { setCustomParameters: vi.fn() },
}));

vi.mock('@/lib/api-client', () => ({
  setAuthToken: vi.fn(),
  apiClient: {
    users: {
      getMe: vi.fn().mockResolvedValue({
        success: true,
        data: {
          id: 'uid_logout_1',
          displayName: 'Olivia',
          username: 'olivia',
          onboardingStatus: 'COMPLETED',
        },
      }),
    },
  },
}));

function LogoutHarness() {
  const { logout } = useAuth();
  return (
    <button type="button" onClick={() => void logout()}>
      Trigger Logout
    </button>
  );
}

describe('AuthProvider logout flow', () => {
  const originalLocation = window.location;
  const originalFetch = global.fetch;
  const mockReplace = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    idTokenCallback = null;
    localStorage.setItem('social_auth_token', 'fake-token');
    localStorage.setItem('profile_uid_logout_1', JSON.stringify({ id: 'uid_logout_1' }));

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        pathname: '/profile',
        replace: mockReplace,
      },
    });
  });

  afterEach(() => {
    localStorage.clear();
    global.fetch = originalFetch;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('clears tokens, signs out of Firebase, clears server cookie, and replaces location with /login', async () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LogoutHarness />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      if (idTokenCallback) {
        await idTokenCallback({
          uid: 'uid_logout_1',
          email: 'olivia@example.com',
          displayName: 'Olivia',
          emailVerified: true,
          metadata: { creationTime: '2026-01-01T00:00:00Z' },
          getIdToken: vi.fn().mockResolvedValue('id-token-123'),
        });
      }
    });

    await act(async () => {
      screen.getByRole('button', { name: 'Trigger Logout' }).click();
    });

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });

    expect(localStorage.getItem('social_auth_token')).toBeNull();
    expect(localStorage.getItem('profile_uid_logout_1')).toBeNull();
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
