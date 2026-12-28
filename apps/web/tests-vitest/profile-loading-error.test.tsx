import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UserProfileResponse } from '@social/types';
import { ProfileScreen } from '@/components/profile/profile-screen';

const mockGetMe = vi.fn();
const mockGetProfile = vi.fn();
const mockGetUserPosts = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    back: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    users: {
      getMe: (...args: unknown[]) => mockGetMe(...args),
      getProfile: (...args: unknown[]) => mockGetProfile(...args),
      getUserPosts: (...args: unknown[]) => mockGetUserPosts(...args),
    },
  },
}));

const mockAuthState = {
  user: {
    id: 'auth_user_42',
    name: 'Real User',
    email: 'real@example.com',
    username: 'realuser',
  },
  isLoading: false,
  logout: vi.fn(),
  updateProfile: vi.fn(),
};

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/providers/navigation-provider', () => ({
  useNavigation: () => ({
    startNavigation: vi.fn(),
  }),
}));

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    getRequestState: () => 'none',
    sendMessageRequest: vi.fn(),
    refreshStatusWithUser: vi.fn(),
  }),
}));

const realProfile: UserProfileResponse = {
  id: 'auth_user_42',
  displayName: 'Aisha Khan',
  username: 'aishakhan',
  bio: 'Real bio from backend.',
  avatar: 'https://example.com/aisha.jpg',
  cover: null,
  location: 'Austin, TX',
  website: 'https://aishakhan.dev',
  verified: true,
  isOnline: true,
  isPrivate: false,
  accountType: 'PERSONAL',
  followerCount: 120,
  followingCount: 45,
  postCount: 12,
  relationship: {
    isFollowing: false,
    isFollowedBy: false,
    isBlocked: false,
    isBlocking: false,
    isMuted: false,
    requested: false,
  },
};

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

describe('ProfileScreen — Loading, Error/Retry, and Success States', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.isLoading = false;
    mockGetUserPosts.mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });
  });

  it('shows a centered circular loading spinner while fetching and never shows dummy data', async () => {
    let resolveMe!: (value: unknown) => void;
    mockGetMe.mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      }),
    );

    renderWithQueryClient(<ProfileScreen initialOwnProfile={true} />);

    expect(screen.getByTestId('profile-loading-state')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /Loading profile/i })).toBeInTheDocument();
    expect(screen.queryByText(/Olivia Martinez/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/@oliviamartinez/i)).not.toBeInTheDocument();

    resolveMe({ success: true, data: realProfile });

    await waitFor(() => {
      expect(screen.getByText('Aisha Khan')).toBeInTheDocument();
    });
    expect(screen.getByText('@aishakhan')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-loading-state')).not.toBeInTheDocument();
  });

  it('shows a reload icon on API error (never dummy data), shows spinner on retry, and loads real data on success', async () => {
    let resolveRetry!: (value: unknown) => void;
    mockGetMe
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'NETWORK_ERROR', message: 'Network unreachable' },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );

    renderWithQueryClient(<ProfileScreen initialOwnProfile={true} />);

    await waitFor(() => {
      expect(screen.getByTestId('profile-error-state')).toBeInTheDocument();
    });
    expect(screen.getByText('Failed to load profile')).toBeInTheDocument();
    expect(screen.getByText('Network unreachable')).toBeInTheDocument();
    expect(screen.queryByText(/Olivia Martinez/i)).not.toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: 'Retry loading profile' });
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(screen.getByTestId('profile-loading-state')).toBeInTheDocument();
    });
    expect(mockGetMe).toHaveBeenCalledTimes(2);

    resolveRetry({ success: true, data: realProfile });

    await waitFor(() => {
      expect(screen.getByText('Aisha Khan')).toBeInTheDocument();
    });
    expect(screen.getByText('@aishakhan')).toBeInTheDocument();
  });

  it('treats incomplete API responses as errors rather than displaying partial profile data', async () => {
    mockGetMe.mockResolvedValueOnce({
      success: true,
      data: { id: 'auth_user_42' }, // missing username and relationship
    });

    renderWithQueryClient(<ProfileScreen initialOwnProfile={true} />);

    await waitFor(() => {
      expect(screen.getByTestId('profile-error-state')).toBeInTheDocument();
    });
    expect(screen.getByText('Incomplete profile data received from server')).toBeInTheDocument();
    expect(screen.queryByText(/Olivia Martinez/i)).not.toBeInTheDocument();
  });

  it('shows the loading spinner while auth is resolving for own profile', () => {
    mockAuthState.isLoading = true;

    renderWithQueryClient(<ProfileScreen initialOwnProfile={true} />);

    expect(screen.getByTestId('profile-loading-state')).toBeInTheDocument();
    expect(mockGetMe).not.toHaveBeenCalled();
  });

  it('does not fall back to mock data when fetching another user profile fails', async () => {
    mockGetProfile.mockResolvedValueOnce({
      success: false,
      error: { code: 'NOT_FOUND', message: 'User not found' },
    });

    renderWithQueryClient(
      <ProfileScreen initialUsername="oliviamartinez" initialOwnProfile={false} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-error-state')).toBeInTheDocument();
    });
    expect(screen.getByText('User not found')).toBeInTheDocument();
    expect(screen.queryByText('Olivia Martinez')).not.toBeInTheDocument();
  });
});
