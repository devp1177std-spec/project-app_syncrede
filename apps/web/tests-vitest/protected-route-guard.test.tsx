// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ProtectedRouteGuard } from '@/components/auth/protected-route-guard';

let mockPathname = '/profile';
let mockAuthState = {
  isAuthenticated: false,
  isLoading: false,
};

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockAuthState,
}));

describe('ProtectedRouteGuard', () => {
  const originalLocation = window.location;
  const mockReplace = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/profile';
    mockAuthState = { isAuthenticated: false, isLoading: false };
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        pathname: mockPathname,
        replace: mockReplace,
        reload: vi.fn(),
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('redirects to /login and blocks content on protected routes when logged out', async () => {
    render(
      <ProtectedRouteGuard hasSessionCookie={false}>
        <div>Internal Profile Content</div>
      </ProtectedRouteGuard>,
    );

    expect(screen.queryByText('Internal Profile Content')).not.toBeInTheDocument();
    expect(screen.getAllByText('Redirecting to login...').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('allows Home (/) to render when logged out', () => {
    mockPathname = '/';

    render(
      <ProtectedRouteGuard hasSessionCookie={false}>
        <div>Home Feed Content</div>
      </ProtectedRouteGuard>,
    );

    expect(screen.getByText('Home Feed Content')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('allows protected routes when session cookie or client auth is active', () => {
    mockPathname = '/profile/daniel';

    render(
      <ProtectedRouteGuard hasSessionCookie={true}>
        <div>User Profile Content</div>
      </ProtectedRouteGuard>,
    );

    expect(screen.getByText('User Profile Content')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
