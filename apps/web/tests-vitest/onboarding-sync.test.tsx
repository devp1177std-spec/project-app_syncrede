// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getApiBaseUrl, apiClient } from '@/lib/api-client';
import { AuthProvider, useAuth } from '@/providers/auth-provider';

const mockSignInWithEmailAndPassword = vi.fn();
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
  signInWithEmailAndPassword: (...args: unknown[]) => mockSignInWithEmailAndPassword(...args),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn(),
  updateProfile: vi.fn(),
  onIdTokenChanged: (_auth: unknown, cb: (user: any) => Promise<void> | void) => {
    idTokenCallback = cb;
    return vi.fn();
  },
}));

vi.mock('@/lib/firebase/client', () => ({
  auth: {
    currentUser: null,
    authStateReady: vi.fn().mockResolvedValue(undefined),
  },
  googleProvider: { setCustomParameters: vi.fn() },
}));

describe('Phone browser API URL resolution & onboarding sync fallback', () => {
  const originalLocation = window.location;
  const originalFetch = global.fetch;
  const originalNextPublicApiUrl = process.env.NEXT_PUBLIC_API_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    idTokenCallback = null;
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_API_URL = originalNextPublicApiUrl;
    global.fetch = originalFetch;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('uses same-origin relative path when accessed from a phone LAN IP and NEXT_PUBLIC_API_URL is localhost', () => {
    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000';
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: '192.168.1.42' },
    });

    expect(getApiBaseUrl()).toBe('');
  });

  it('uses same-origin relative path when accessed via a tunnel hostname', () => {
    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000';
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'demo-app.ngrok-free.app' },
    });

    expect(getApiBaseUrl()).toBe('');
  });

  it('keeps localhost API URL when accessed on localhost desktop browser', () => {
    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000';
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'localhost' },
    });

    expect(getApiBaseUrl()).toBe('http://localhost:4000');
  });

  it('uses explicit remote NEXT_PUBLIC_API_URL when configured', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://api.syncrede.com/';
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: '192.168.1.42' },
    });

    expect(getApiBaseUrl()).toBe('https://api.syncrede.com');
  });

  it('marks isProfileSynced=false when getMe fails on a fresh device so registered users are not sent to onboarding', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    const getMeSpy = vi.spyOn(apiClient.users, 'getMe').mockResolvedValue({
      success: false,
      error: { code: 'NETWORK_ERROR', message: 'Failed to fetch' },
    });

    mockSignInWithEmailAndPassword.mockResolvedValue({
      user: {
        uid: 'uid_phone_1',
        email: 'registered@example.com',
        displayName: 'Registered User',
        emailVerified: true,
        metadata: { creationTime: '2026-01-01T00:00:00Z' },
        getIdToken: vi.fn().mockResolvedValue('token-phone-1'),
      },
    });

    const authSnapshotRef: { current: ReturnType<typeof useAuth> | null } = { current: null };
    let loginResult: any = null;

    function Harness() {
      const ctx = useAuth();
      authSnapshotRef.current = ctx;
      return (
        <button
          type="button"
          onClick={async () => {
            loginResult = await ctx.loginWithCredentials('registered@example.com', 'Password123!');
          }}
        >
          Login
        </button>
      );
    }

    const queryClient = new QueryClient();
    const { getByRole } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Harness />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      if (idTokenCallback) {
        await idTokenCallback(null);
      }
    });

    await act(async () => {
      getByRole('button', { name: 'Login' }).click();
    });

    await waitFor(() => {
      expect(loginResult).not.toBeNull();
    });

    expect(loginResult.success).toBe(true);
    expect(loginResult.isProfileSynced).toBe(false);
    expect(loginResult.isOnboarded).toBeUndefined();
    expect(loginResult.onboardingStatus).toBeUndefined();
    expect(authSnapshotRef.current?.isProfileSynced).toBe(false);

    getMeSpy.mockRestore();
  });

  it('marks isProfileSynced=true and isOnboarded=true when getMe returns COMPLETED', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    const getMeSpy = vi.spyOn(apiClient.users, 'getMe').mockResolvedValue({
      success: true,
      data: {
        id: 'uid_phone_2',
        displayName: 'Olivia',
        username: 'olivia',
        bio: null,
        avatar: null,
        cover: null,
        location: null,
        website: null,
        verified: true,
        isOnline: true,
        isPrivate: false,
        followerCount: 0,
        followingCount: 0,
        postCount: 0,
        relationship: {
          isFollowing: false,
          isFollowedBy: false,
          isBlocked: false,
          isBlocking: false,
          isMuted: false,
          requested: false,
        },
        onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
        onboardingSkipped: false,
        onboardingStatus: 'COMPLETED',
      },
    });

    mockSignInWithEmailAndPassword.mockResolvedValue({
      user: {
        uid: 'uid_phone_2',
        email: 'olivia@example.com',
        displayName: 'Olivia',
        emailVerified: true,
        metadata: { creationTime: '2026-01-01T00:00:00Z' },
        getIdToken: vi.fn().mockResolvedValue('token-phone-2'),
      },
    });

    let loginResult: any = null;
    function Harness() {
      const ctx = useAuth();
      return (
        <button
          type="button"
          onClick={async () => {
            loginResult = await ctx.loginWithCredentials('olivia@example.com', 'Password123!');
          }}
        >
          Login
        </button>
      );
    }

    const queryClient = new QueryClient();
    const { getByRole } = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Harness />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      if (idTokenCallback) {
        await idTokenCallback(null);
      }
    });

    await act(async () => {
      getByRole('button', { name: 'Login' }).click();
    });

    await waitFor(() => {
      expect(loginResult).not.toBeNull();
    });

    expect(loginResult).toEqual({
      success: true,
      onboardingStatus: 'COMPLETED',
      isOnboarded: true,
      isProfileSynced: true,
    });

    getMeSpy.mockRestore();
  });
});
