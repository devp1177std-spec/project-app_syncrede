import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CreateGroupPage from '@/app/groups/new/page';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u1', name: 'Alice Wonder', username: 'alice', avatarUrl: null },
    isLoading: false,
  }),
}));

const upsertGroupConversationMock = vi.fn();
let mockAcceptedChats: any[] = [];

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    acceptedChats: mockAcceptedChats,
    isLoadingConversations: false,
    conversationsError: null,
    refreshConversations: vi.fn(),
    getPeerForChat: (chat: any) => chat.participants[1],
    upsertGroupConversation: upsertGroupConversationMock,
  }),
}));

const searchUsersMock = vi.fn();
const createGroupMock = vi.fn();
vi.mock('@/lib/api-client', () => ({
  apiClient: {
    users: {
      search: (...args: any[]) => searchUsersMock(...args),
    },
    groups: {
      create: (...args: any[]) => createGroupMock(...args),
    },
    storage: {
      uploadFile: vi.fn(),
    },
  },
}));

describe('CreateGroupPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAcceptedChats = [
      {
        id: 'conv1',
        pairKey: 'u1::u2',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'Hey',
        lastMessageAt: new Date().toISOString(),
        unreadBy: [],
      },
      {
        id: 'conv2',
        pairKey: 'u1::u3',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u3', username: 'charlie', displayName: 'Charlie Park', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        lastMessage: 'Hi!',
        lastMessageAt: new Date().toISOString(),
        unreadBy: [],
      },
    ];
  });

  it('shows only accepted chat connections, never queries directory search, and allows creating a group', async () => {
    createGroupMock.mockResolvedValue({
      success: true,
      data: {
        id: 'grp-123',
        name: 'Weekend Shoot',
        description: 'Photo walks',
        imageUrl: null,
        isPrivate: false,
        creatorId: 'u1',
        memberCount: 2,
        isMember: true,
        conversationId: 'gc-123',
        lastMessage: null,
        lastMessageAt: null,
        lastMessageSenderId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    render(<CreateGroupPage />);

    expect(screen.getByText('Bob Builder')).toBeTruthy();
    expect(screen.getByText('Charlie Park')).toBeTruthy();
    expect(searchUsersMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Group name/i), {
      target: { value: 'Weekend Shoot' },
    });
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Photo walks' },
    });

    fireEvent.click(screen.getByText('Bob Builder'));
    fireEvent.click(screen.getByText('Charlie Park'));

    expect(screen.getByText('Selected members (2)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Charlie Park' }));
    expect(screen.getByText('Selected members (1)')).toBeTruthy();

    const submitButtons = screen.getAllByRole('button', { name: /Create Group/i });
    fireEvent.click(submitButtons[0]);

    await waitFor(() => {
      expect(createGroupMock).toHaveBeenCalledWith({
        name: 'Weekend Shoot',
        description: 'Photo walks',
        imageUrl: undefined,
        memberIds: ['u2'],
      });
      expect(upsertGroupConversationMock).toHaveBeenCalled();
      expect(pushMock).toHaveBeenCalledWith('/chat/group/grp-123');
    });
  });

  it('shows an empty state when there are no accepted chat connections', () => {
    mockAcceptedChats = [];
    render(<CreateGroupPage />);

    expect(screen.getByText('No accepted chat connections yet')).toBeTruthy();
    expect(searchUsersMock).not.toHaveBeenCalled();
  });
});
