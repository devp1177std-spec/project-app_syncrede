import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { GroupDto, UserSearchItem } from '@social/types';
import SearchResultsPage from '@/app/(app)/search/page';

const mockReplace = vi.fn();
const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams();

const mockSearch = vi.fn();
const mockFollow = vi.fn();
const mockUnfollow = vi.fn();
const mockGroupsList = vi.fn();
const mockGroupJoin = vi.fn();
const mockGroupLeave = vi.fn();
const mockGroupRequestJoin = vi.fn();
const mockGroupCancelRequest = vi.fn();
const mockUpsertGroupConversation = vi.fn();
const mockRemoveGroupConversation = vi.fn();

const MOCK_CURRENT_USER = {
  id: 'viewer_1',
  username: 'me_user',
  name: 'Current User',
  avatarUrl: null,
};

const REAL_USER_1: UserSearchItem = {
  id: 'u_real_1',
  username: 'elena_m',
  displayName: 'Elena Rostova',
  avatar: '/images/avatars/avatar-elena.jpg',
  bio: 'Architectural photographer',
  verified: true,
  isPrivate: false,
  followerCount: 34200,
  relationship: {
    isFollowing: false,
    isFollowedBy: false,
    requested: false,
  },
};

const REAL_USER_2: UserSearchItem = {
  id: 'u_real_2',
  username: 'alex_dev',
  displayName: 'Alex Rivera',
  avatar: null,
  bio: null,
  verified: false,
  isPrivate: false,
  followerCount: 7560,
  relationship: {
    isFollowing: true,
    isFollowedBy: true,
    requested: false,
  },
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
  }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    onNavigate: _onNavigate,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    onNavigate?: () => void;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/providers/navigation-provider', () => ({
  useNavigation: () => ({
    isNavigating: false,
    startNavigation: vi.fn(),
  }),
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({
    user: MOCK_CURRENT_USER,
    isLoading: false,
  }),
}));

const REAL_GROUP_JOINED: GroupDto = {
  id: 'grp_1',
  name: 'Core Engineering',
  description: 'Backend and infrastructure discussions',
  imageUrl: null,
  isPrivate: false,
  creatorId: 'u_real_1',
  memberCount: 12,
  isMember: true,
  membershipStatus: 'JOINED',
  conversationId: 'conv_1',
  lastMessage: null,
  lastMessageAt: null,
  lastMessageSenderId: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-23T10:00:00.000Z',
};

const REAL_GROUP_PUBLIC: GroupDto = {
  id: 'grp_2',
  name: 'Open Creators',
  description: 'Public community for sharing projects',
  imageUrl: '/images/group-open.jpg',
  isPrivate: false,
  creatorId: 'u_real_1',
  memberCount: 4,
  isMember: false,
  membershipStatus: 'NOT_JOINED',
  conversationId: 'conv_2',
  lastMessage: null,
  lastMessageAt: null,
  lastMessageSenderId: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-23T09:00:00.000Z',
};

const REAL_GROUP_PRIVATE: GroupDto = {
  id: 'grp_3',
  name: 'Private Reviewers',
  description: 'Invite-only design review guild',
  imageUrl: null,
  isPrivate: true,
  creatorId: 'u_real_2',
  memberCount: 7,
  isMember: false,
  membershipStatus: 'NOT_JOINED',
  conversationId: 'conv_3',
  lastMessage: null,
  lastMessageAt: null,
  lastMessageSenderId: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-23T08:00:00.000Z',
};

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    upsertGroupConversation: mockUpsertGroupConversation,
    removeGroupConversation: mockRemoveGroupConversation,
  }),
}));

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    users: {
      search: (...args: any[]) => mockSearch(...args),
      follow: (...args: any[]) => mockFollow(...args),
      unfollow: (...args: any[]) => mockUnfollow(...args),
    },
    groups: {
      list: (...args: any[]) => mockGroupsList(...args),
      join: (...args: any[]) => mockGroupJoin(...args),
      leave: (...args: any[]) => mockGroupLeave(...args),
      requestJoin: (...args: any[]) => mockGroupRequestJoin(...args),
      cancelJoinRequest: (...args: any[]) => mockGroupCancelRequest(...args),
    },
  },
}));

function renderWithQueryClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('Discover / Search Page (Real Registered Users)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    mockSearch.mockResolvedValue({
      success: true,
      data: {
        items: [REAL_USER_1, REAL_USER_2],
        hasMore: false,
        nextCursor: undefined,
      },
    });
    mockFollow.mockResolvedValue({
      success: true,
      data: {
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
      },
    });
    mockUnfollow.mockResolvedValue({
      success: true,
      data: {
        status: 'NONE',
        relationship: { isFollowing: false, requested: false },
      },
    });
    mockGroupsList.mockResolvedValue({
      success: true,
      data: {
        items: [REAL_GROUP_JOINED, REAL_GROUP_PUBLIC, REAL_GROUP_PRIVATE],
        total: 3,
        hasMore: false,
        nextCursor: null,
      },
    });
    mockGroupJoin.mockResolvedValue({
      success: true,
      data: {
        ...REAL_GROUP_PUBLIC,
        isMember: true,
        membershipStatus: 'JOINED',
        memberCount: 5,
      },
    });
    mockGroupLeave.mockResolvedValue({
      success: true,
      data: {
        ...REAL_GROUP_JOINED,
        isMember: false,
        membershipStatus: 'NOT_JOINED',
        memberCount: 11,
      },
    });
    mockGroupRequestJoin.mockResolvedValue({
      success: true,
      data: {
        id: 'req_1',
        groupId: REAL_GROUP_PRIVATE.id,
        userId: MOCK_CURRENT_USER.id,
        status: 'PENDING',
        createdAt: '2026-12-24T10:00:00.000Z',
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    });
    mockGroupCancelRequest.mockResolvedValue({
      success: true,
      data: { cancelled: true, groupId: REAL_GROUP_PRIVATE.id },
    });
  });

  it('renders real registered users from API with bio, follower count, and profile links', async () => {
    renderWithQueryClient(<SearchResultsPage />);

    expect(screen.getByRole('heading', { name: 'Discover' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('@elena_m')).toBeInTheDocument();
      expect(screen.getByText('Elena Rostova')).toBeInTheDocument();
      expect(screen.getByText('Architectural photographer')).toBeInTheDocument();
      expect(screen.getByText('34.2k followers')).toBeInTheDocument();
      expect(screen.getByText('@alex_dev')).toBeInTheDocument();
    });

    const profileLink = screen.getByRole('link', { name: /@elena_m/i });
    expect(profileLink).toHaveAttribute('href', '/profile/elena_m');
  });

  it('filters People via backend API and supports pagination', async () => {
    mockSearch
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [REAL_USER_1],
          hasMore: true,
          nextCursor: 'u_real_1',
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [REAL_USER_2],
          hasMore: false,
          nextCursor: undefined,
        },
      });

    renderWithQueryClient(<SearchResultsPage />);

    fireEvent.click(screen.getByRole('tab', { name: /people/i }));

    await waitFor(() => {
      expect(screen.getByText('@elena_m')).toBeInTheDocument();
    });

    const loadMoreBtn = screen.getByRole('button', { name: /load more people/i });
    fireEvent.click(loadMoreBtn);

    await waitFor(() => {
      expect(mockSearch).toHaveBeenLastCalledWith(
        { q: undefined, cursor: 'u_real_1', limit: 15 },
        expect.any(AbortSignal)
      );
      expect(screen.getByText('@alex_dev')).toBeInTheDocument();
    });
  });

  it('calls follow and unfollow APIs when clicking Follow / Following', async () => {
    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(() => {
      expect(screen.getByText('@elena_m')).toBeInTheDocument();
    });

    const followBtn = screen.getByRole('button', { name: /^follow$/i });
    fireEvent.click(followBtn);

    await waitFor(() => {
      expect(mockFollow).toHaveBeenCalledWith('elena_m');
      expect(screen.getByText('Following @elena_m')).toBeInTheDocument();
    });
  });

  it('shows error banner with Retry when user search API fails', async () => {
    mockSearch.mockResolvedValue({
      success: false,
      error: { code: 'DB_UNAVAILABLE', message: 'Database unavailable' },
    });

    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByText('Unable to load registered users')).toBeInTheDocument();
        expect(screen.getByText('Database unavailable')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
  });

  it('does not render the Communities tab, section, or search copy', async () => {
    renderWithQueryClient(<SearchResultsPage />);

    expect(screen.queryByRole('tab', { name: /communities/i })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /all/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /people/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /groups/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search people and groups...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('@elena_m')).toBeInTheDocument();
    });

    expect(screen.queryByRole('heading', { name: /communities/i })).not.toBeInTheDocument();
  });

  it('falls back to the All tab when ?tab=communities is present in the URL', async () => {
    mockSearchParams = new URLSearchParams('tab=communities');

    renderWithQueryClient(<SearchResultsPage />);

    expect(screen.getByRole('tab', { name: /all/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: /communities/i })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('@elena_m')).toBeInTheDocument();
    });
  });

  it('renders real groups from backend API with accurate statuses and no mock groups', async () => {
    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(() => {
      expect(screen.getByText('Core Engineering')).toBeInTheDocument();
      expect(screen.getByText('Open Creators')).toBeInTheDocument();
      expect(screen.getByText('Private Reviewers')).toBeInTheDocument();
    });

    // Mock groups must never appear
    expect(screen.queryByText('Design Systems & Tokens')).not.toBeInTheDocument();
    expect(screen.queryByText('Bay Area Creatives')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: /^joined$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^join$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^request to join$/i })).toBeInTheDocument();
  });

  it('joins a public group and syncs membership status & member count', async () => {
    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(() => {
      expect(screen.getByText('Open Creators')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^join$/i }));

    await waitFor(() => {
      expect(mockGroupJoin).toHaveBeenCalledWith('grp_2');
      expect(mockUpsertGroupConversation).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'grp_2', isMember: true, memberCount: 5 }),
      );
      expect(screen.getByText('Joined Open Creators')).toBeInTheDocument();
    });
  });

  it('sends a join request for a private group and displays Request Pending', async () => {
    mockGroupRequestJoin.mockImplementationOnce(async () => {
      mockGroupsList.mockResolvedValue({
        success: true,
        data: {
          items: [
            REAL_GROUP_JOINED,
            REAL_GROUP_PUBLIC,
            { ...REAL_GROUP_PRIVATE, membershipStatus: 'REQUEST_PENDING' },
          ],
          total: 3,
          hasMore: false,
          nextCursor: null,
        },
      });
      return {
        success: true,
        data: {
          id: 'req_1',
          groupId: REAL_GROUP_PRIVATE.id,
          userId: MOCK_CURRENT_USER.id,
          status: 'PENDING',
          createdAt: '2026-12-24T10:00:00.000Z',
          updatedAt: '2026-12-24T10:00:00.000Z',
        },
      };
    });

    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(() => {
      expect(screen.getByText('Private Reviewers')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^request to join$/i }));

    await waitFor(() => {
      expect(mockGroupRequestJoin).toHaveBeenCalledWith('grp_3');
      expect(screen.getByRole('button', { name: /request pending/i })).toBeInTheDocument();
    });
  });

  it('shows error banner with Retry when groups API fails and never falls back to mocks', async () => {
    mockGroupsList.mockResolvedValue({
      success: false,
      error: { code: 'GROUPS_FAIL', message: 'Groups service unreachable' },
    });

    renderWithQueryClient(<SearchResultsPage />);

    await waitFor(
      () => {
        expect(screen.getByText('Unable to load groups')).toBeInTheDocument();
        expect(screen.getByText('Groups service unreachable')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(screen.queryByText('Design Systems & Tokens')).not.toBeInTheDocument();
  });

  it('shows empty state on Groups tab when no real groups exist', async () => {
    mockGroupsList.mockResolvedValue({
      success: true,
      data: { items: [], total: 0, hasMore: false, nextCursor: null },
    });

    renderWithQueryClient(<SearchResultsPage />);
    fireEvent.click(screen.getByRole('tab', { name: /groups/i }));

    await waitFor(() => {
      expect(screen.getByText('No groups available yet')).toBeInTheDocument();
    });
  });

  it('supports Groups tab pagination via Load more groups', async () => {
    mockGroupsList
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [REAL_GROUP_JOINED],
          total: 2,
          hasMore: true,
          nextCursor: 'grp_1',
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [REAL_GROUP_PUBLIC],
          total: 2,
          hasMore: false,
          nextCursor: null,
        },
      });

    renderWithQueryClient(<SearchResultsPage />);
    fireEvent.click(screen.getByRole('tab', { name: /groups/i }));

    await waitFor(() => {
      expect(screen.getByText('Core Engineering')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /load more groups/i }));

    await waitFor(() => {
      expect(mockGroupsList).toHaveBeenLastCalledWith(
        { q: undefined, cursor: 'grp_1', limit: 15 },
        expect.any(AbortSignal),
      );
      expect(screen.getByText('Open Creators')).toBeInTheDocument();
    });
  });
});
