// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { formatFirebaseAuthError } from '@/lib/firebase/errors';
import { computeOnboardingStatus } from '@/lib/onboarding';
import { middleware } from '@/middleware';

const mockVerifyIdToken = vi.fn();
const mockCreateSessionCookie = vi.fn();
const mockCookieSet = vi.fn();
const mockCookieDelete = vi.fn();

vi.mock('server-only', () => ({}));

vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {
    verifyIdToken: (...args: unknown[]) => mockVerifyIdToken(...args),
    createSessionCookie: (...args: unknown[]) => mockCreateSessionCookie(...args),
  },
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    set: mockCookieSet,
    delete: mockCookieDelete,
  }),
}));

describe('Authentication — Firebase Error Mapping, Onboarding Status, Session Cookies & Protected Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Firebase Auth Error Translation (Email/Password, Google Sign-In, Password Reset)', () => {
    it('maps Firebase error codes to user-friendly messages', () => {
      expect(formatFirebaseAuthError({ code: 'auth/invalid-credential' })).toBe(
        'Invalid email or password. Please verify your details.',
      );
      expect(formatFirebaseAuthError({ code: 'auth/email-already-in-use' })).toBe(
        'An account with this email already exists. Try logging in instead.',
      );
      expect(formatFirebaseAuthError({ code: 'auth/weak-password' })).toBe(
        'Password is too weak. Please choose a stronger password (at least 8 characters).',
      );
      expect(formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' })).toBe(
        'Sign in was cancelled before completion.',
      );
      expect(formatFirebaseAuthError({ code: 'auth/user-token-expired' })).toBe(
        'Your session has expired. Please sign in again to continue.',
      );
      expect(formatFirebaseAuthError({ code: 'auth/unauthorized-domain' })).toBe(
        'This domain is not authorized for Firebase sign-in. Check Firebase Console authorized domains.',
      );
    });

    it('computes 3-state onboarding status cleanly', () => {
      expect(computeOnboardingStatus({ onboardingCompletedAt: '2026-12-08T00:00:00Z' })).toBe(
        'COMPLETED',
      );
      expect(computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: true })).toBe(
        'SKIPPED',
      );
      expect(
        computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: false }),
      ).toBe('NOT_COMPLETED');
    });
  });

  describe('Edge Middleware Route Protection (apps/web/middleware.ts)', () => {
    it('redirects unauthenticated requests on protected routes to /login?redirect=...', () => {
      const protectedPaths = [
        '/profile',
        '/profile/daniel',
        '/reels',
        '/create-profile',
        '/create',
        '/chat',
        '/chat/daniel',
        '/social',
        '/stories',
        '/stories/daniel',
        '/search',
      ];

      for (const route of protectedPaths) {
        const req = new NextRequest(`http://localhost:3000${route}`);
        const res = middleware(req);
        expect(res.status).toBe(307);
        const location = res.headers.get('location');
        expect(location).toBe(`http://localhost:3000/login?redirect=${encodeURIComponent(route)}`);
        expect(res.headers.get('cache-control')).toContain('no-store');
      }
    });

    it('allows only home (/) and auth entry routes without __session cookie', () => {
      const publicPaths = [
        '/',
        '/login',
        '/signup',
        '/forgot-password',
        '/splash',
        '/api/auth/session',
        '/images/logo.png',
      ];

      for (const route of publicPaths) {
        const req = new NextRequest(`http://localhost:3000${route}`);
        const res = middleware(req);
        expect(res.status).toBe(200);
        expect(res.headers.get('location')).toBeNull();
      }
    });

    it('allows protected routes when __session cookie is present with no-store cache headers', () => {
      const req = new NextRequest('http://localhost:3000/profile', {
        headers: {
          cookie: '__session=valid_session_cookie_value',
        },
      });
      const res = middleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('cache-control')).toContain('no-store');
    });
  });

  describe('Session & Logout Route Handlers (/api/auth/session & /api/auth/logout)', () => {
    it('rejects cross-origin CSRF requests with 403 Forbidden', async () => {
      const { POST } = await import('@/app/api/auth/session/route');
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'https://evil.example.com',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'fake-token' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
    });

    it('rejects requests missing both origin and x-requested-with header with 403', async () => {
      const { POST } = await import('@/app/api/auth/session/route');
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'fake-token' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
    });

    it('returns 400 when idToken is missing', async () => {
      const { POST } = await import('@/app/api/auth/session/route');
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'x-requested-with': 'XMLHttpRequest',
          'content-type': 'application/json',
        },
        body: JSON.stringify({}),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it('returns 401 when Firebase Admin verifyIdToken rejects an invalid token', async () => {
      mockVerifyIdToken.mockRejectedValueOnce(new Error('Invalid Firebase ID token'));
      const { POST } = await import('@/app/api/auth/session/route');

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          'x-requested-with': 'XMLHttpRequest',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'bad-jwt' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      expect(mockCookieSet).not.toHaveBeenCalled();
    });

    it('verifies ID token and sets httpOnly __session cookie with 5-day maxAge', async () => {
      mockVerifyIdToken.mockResolvedValueOnce({
        uid: 'uid_123',
        email: 'olivia@example.com',
        name: 'Olivia Martinez',
      });
      mockCreateSessionCookie.mockResolvedValueOnce('signed-session-cookie-abc');

      const { POST } = await import('@/app/api/auth/session/route');
      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'x-requested-with': 'XMLHttpRequest',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ idToken: 'valid-firebase-id-token' }),
      });

      const res = await POST(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.user.uid).toBe('uid_123');
      expect(mockCreateSessionCookie).toHaveBeenCalledWith('valid-firebase-id-token', {
        expiresIn: 60 * 60 * 24 * 5 * 1000,
      });
      expect(mockCookieSet).toHaveBeenCalledWith(
        '__session',
        'signed-session-cookie-abc',
        expect.objectContaining({
          httpOnly: true,
          path: '/',
          sameSite: 'lax',
          maxAge: 60 * 60 * 24 * 5,
        }),
      );
    });

    it('POST and GET /api/auth/logout clear __session cookie cleanly', async () => {
      const { POST, GET } = await import('@/app/api/auth/logout/route');

      const postRes = await POST(new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST' }));
      expect(postRes.status).toBe(200);
      expect(mockCookieSet).toHaveBeenCalledWith(
        '__session',
        '',
        expect.objectContaining({ maxAge: 0, httpOnly: true, path: '/' }),
      );
      expect(mockCookieDelete).toHaveBeenCalledWith('__session');

      vi.clearAllMocks();
      const getRes = await GET(new NextRequest('http://localhost:3000/api/auth/logout', { method: 'GET' }));
      expect(getRes.status).toBe(200);
      expect(mockCookieDelete).toHaveBeenCalledWith('__session');
    });
  });
});
