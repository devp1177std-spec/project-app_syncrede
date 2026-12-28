// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { computeOnboardingStatus } from '@/lib/onboarding';
import { UsernameField } from '@/components/profile/fields/handle-fields';
import { ProtectedRouteGuard } from '@/components/auth/protected-route-guard';

let mockPathname = '/';
let mockAuthState: any = {
  isAuthenticated: false,
  isLoading: false,
  isProfileSynced: false,
  user: null,
};

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockAuthState,
}));

describe('Compulsory username onboarding & route protection', () => {
  const originalLocation = window.location;
  const mockReplace = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/';
    mockAuthState = {
      isAuthenticated: false,
      isLoading: false,
      isProfileSynced: false,
      user: null,
    };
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

  it('computeOnboardingStatus returns NOT_COMPLETED when username is null or empty even if previously skipped or completed', () => {
    expect(
      computeOnboardingStatus({
        username: null,
        onboardingSkipped: true,
        onboardingCompletedAt: null,
      }),
    ).toBe('NOT_COMPLETED');

    expect(
      computeOnboardingStatus({
        username: '   ',
        onboardingSkipped: false,
        onboardingCompletedAt: new Date().toISOString(),
      }),
    ).toBe('NOT_COMPLETED');

    expect(
      computeOnboardingStatus({
        username: 'valid_user',
        onboardingSkipped: false,
        onboardingCompletedAt: new Date().toISOString(),
      }),
    ).toBe('COMPLETED');

    expect(
      computeOnboardingStatus({
        username: 'valid_user',
        onboardingSkipped: true,
        onboardingCompletedAt: null,
      }),
    ).toBe('SKIPPED');
  });

  it('marks UsernameField as required with accessible attributes', () => {
    render(
      <UsernameField
        value=""
        onChange={() => {}}
        status="idle"
        suggestions={[]}
        normalizedUsername=""
        onApplySuggestion={() => {}}
      />,
    );

    const input = screen.getByRole('textbox', { name: /username/i });
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-required', 'true');
  });

  it('redirects authenticated, synced users without a username to /create-profile', async () => {
    mockPathname = '/profile';
    mockAuthState = {
      isAuthenticated: true,
      isLoading: false,
      isProfileSynced: true,
      user: { id: 'u_no_handle', name: 'No Handle', username: null },
    };

    render(
      <ProtectedRouteGuard hasSessionCookie={true}>
        <div>Protected Content</div>
      </ProtectedRouteGuard>,
    );

    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/create-profile');
    });
  });

  it('does not redirect authenticated users who already have a valid username', () => {
    mockPathname = '/profile';
    mockAuthState = {
      isAuthenticated: true,
      isLoading: false,
      isProfileSynced: true,
      user: { id: 'u_has_handle', name: 'Has Handle', username: 'alice' },
    };

    render(
      <ProtectedRouteGuard hasSessionCookie={true}>
        <div>Protected Content</div>
      </ProtectedRouteGuard>,
    );

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
