import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SocialPage from '@/app/(app)/social/page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u1', name: 'Alice Wonder', username: 'alice', avatarUrl: null },
    isLoading: false,
  }),
}));

vi.mock('@/providers/socket-provider', () => ({
  useSocket: () => ({ socket: null, isConnected: false }),
}));

let mockAcceptedChats: any[] = [];
let mockGroupConversations: any[] = [];
let mockIsMarkingAllRead = false;
const markAllChatsReadMock = vi.fn();

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    acceptedChats: mockAcceptedChats,
    isLoadingConversations: false,
    conversationsError: null,
    refreshConversations: vi.fn(),
    groupConversations: mockGroupConversations,
    isLoadingGroups: false,
    groupsError: null,
    unreadGroupIds: [],
    refreshGroups: vi.fn(),
    upsertGroupConversation: vi.fn(),
    removeGroupConversation: vi.fn(),
    getPeerForChat: (chat: any) =>
      chat.participants[0].id === 'u1' ? chat.participants[1] : chat.participants[0],
    markChatRead: vi.fn(),
    markGroupRead: vi.fn(),
    markAllChatsRead: markAllChatsReadMock,
    isMarkingAllRead: mockIsMarkingAllRead,
  }),
}));

const listGroupsMock = vi.fn();
const getFeedMock = vi.fn();

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    groups: {
      list: (...args: any[]) => listGroupsMock(...args),
      join: vi.fn(),
      leave: vi.fn(),
    },
    feed: {
      getFeed: (...args: any[]) => getFeedMock(...args),
    },
    posts: {
      like: vi.fn(),
      unlike: vi.fn(),
      save: vi.fn(),
      unsave: vi.fn(),
      getComments: vi.fn(),
      addComment: vi.fn(),
      delete: vi.fn(),
    },
    users: {
      follow: vi.fn(),
      unfollow: vi.fn(),
    },
  },
}));

function renderSocialPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SocialPage />
    </QueryClientProvider>,
  );
}

describe('SocialPage (real backend data)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAcceptedChats = [];
    mockGroupConversations = [];
    mockIsMarkingAllRead = false;
    markAllChatsReadMock.mockResolvedValue({ success: true, data: { markedDirectCount: 1, markedGroupCount: 1, readAt: new Date().toISOString() } });
    listGroupsMock.mockResolvedValue({ success: true, data: { items: [], total: 0 } });
    getFeedMock.mockResolvedValue({ success: true, data: { items: [], hasMore: false } });
  });

  it('removes dummy users/communities/posts, keeps Bots section intact, and shows Create Group button', async () => {
    renderSocialPage();

    await waitFor(() => {
      expect(screen.getByText('No accepted conversations yet')).toBeTruthy();
      expect(screen.getByText('No groups available yet')).toBeTruthy();
      expect(screen.getByText('No posts to display')).toBeTruthy();
    });

    // Dummy data must be gone
    expect(screen.queryByText('Mohan Vit')).toBeNull();
    expect(screen.queryByText('UI Creators')).toBeNull();
    expect(screen.queryByText('Communities')).toBeNull();
    expect(screen.queryByText('Olivia Martinez')).toBeNull();

    // Bots section must remain intact
    expect(screen.getByText('Bots')).toBeTruthy();
    expect(screen.getByText('AI Studio')).toBeTruthy();
    expect(screen.getByText('PromptGen')).toBeTruthy();
    expect(screen.getByText('Translate')).toBeTruthy();
    expect(screen.getByText('CodePilot')).toBeTruthy();

    // Groups section with Create Group link
    const createGroupLink = screen.getByRole('link', { name: /Create Group/i });
    expect(createGroupLink.getAttribute('href')).toBe('/groups/new');
  });

  it('renders real accepted DMs and joined group conversations in the chat list', async () => {
    mockAcceptedChats = [
      {
        id: 'conv-1',
        pairKey: 'u1::u2',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'See you at 5!',
        lastMessageAt: new Date().toISOString(),
        unreadBy: [],
      },
    ];
    mockGroupConversations = [
      {
        id: 'grp-1',
        name: 'Launch Crew',
        description: 'Shipping updates',
        imageUrl: null,
        isPrivate: false,
        creatorId: 'u1',
        memberCount: 4,
        isMember: true,
        conversationId: 'gc-1',
        lastMessage: 'Build is green!',
        lastMessageAt: new Date().toISOString(),
        lastMessageSenderId: 'u2',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    listGroupsMock.mockResolvedValue({
      success: true,
      data: { items: mockGroupConversations, total: 1 },
    });

    renderSocialPage();

    await waitFor(() => {
      expect(screen.getByText('Bob Builder')).toBeTruthy();
      expect(screen.getByText('See you at 5!')).toBeTruthy();
      expect(screen.getAllByText('Launch Crew').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Build is green!')).toBeTruthy();
      expect(screen.getByText('4 members')).toBeTruthy();
    });
  });

  it('displays green top-left unread dots on unread direct and group avatars and wires Mark all read', async () => {
    mockAcceptedChats = [
      {
        id: 'conv-unread',
        pairKey: 'u1::u2',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'Unread DM',
        lastMessageAt: new Date().toISOString(),
        hasUnread: true,
        unreadCount: 2,
        unreadBy: ['u1'],
      },
      {
        id: 'conv-read',
        pairKey: 'u1::u3',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u3', username: 'carol', displayName: 'Carol Dan', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'Already read',
        lastMessageAt: new Date().toISOString(),
        hasUnread: false,
        unreadCount: 0,
        unreadBy: [],
      },
    ];
    mockGroupConversations = [
      {
        id: 'grp-unread',
        name: 'Product Team',
        description: 'Daily sync',
        imageUrl: null,
        isPrivate: false,
        creatorId: 'u2',
        memberCount: 5,
        isMember: true,
        conversationId: 'gc-unread',
        lastMessage: 'New update',
        lastMessageAt: new Date().toISOString(),
        lastMessageSenderId: 'u2',
        hasUnread: true,
        unreadCount: 3,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    renderSocialPage();

    await waitFor(() => {
      const dmDot = screen.getByTestId('unread-dot-direct-conv-unread');
      const groupDot = screen.getByTestId('unread-dot-group-grp-unread');
      expect(dmDot.className).toContain('bg-emerald-500');
      expect(dmDot.className).toContain('-left-0.5');
      expect(groupDot.className).toContain('bg-emerald-500');
      expect(groupDot.className).toContain('-left-0.5');
      expect(screen.queryByTestId('unread-dot-direct-conv-read')).toBeNull();
    });

    const markAllBtn = screen.getByRole('button', { name: /Mark all read/i });
    fireEvent.click(markAllBtn);

    await waitFor(() => {
      expect(markAllChatsReadMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('All chats marked as read')).toBeTruthy();
    });
  });

  it('shows error toast when Mark all read fails', async () => {
    markAllChatsReadMock.mockResolvedValue({ success: false, error: 'Network error' });
    mockAcceptedChats = [
      {
        id: 'conv-unread',
        pairKey: 'u1::u2',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'Unread DM',
        lastMessageAt: new Date().toISOString(),
        hasUnread: true,
        unreadCount: 1,
        unreadBy: ['u1'],
      },
    ];

    renderSocialPage();

    const markAllBtn = await screen.findByRole('button', { name: /Mark all read/i });
    fireEvent.click(markAllBtn);

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeTruthy();
    });
  });
});
