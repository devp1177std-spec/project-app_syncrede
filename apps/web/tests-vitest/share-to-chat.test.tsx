import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShareToChatSheet } from '@/components/share-to-chat-sheet';
import { SharedPostMessage } from '@/components/chat/shared-post-message';
import { ChatMessageBubble } from '@/components/chat/chat-message-bubble';
import type { Post } from '@/types/post';

const mockSharePostToChats = vi.fn();
const mockRefreshConversations = vi.fn();

const acceptedChatsFixture = [
  {
    id: 'conv_1',
    pairKey: 'me::alice',
    participants: [
      { id: 'me', username: 'me', displayName: 'Me', avatar: null },
      { id: 'alice', username: 'alice', displayName: 'Alice Carter', avatar: null },
    ],
    createdAt: '2026-12-20T00:00:00.000Z',
    unreadBy: [],
  },
  {
    id: 'conv_2',
    pairKey: 'bob::me',
    participants: [
      { id: 'bob', username: 'bob', displayName: 'Bob Smith', avatar: null },
      { id: 'me', username: 'me', displayName: 'Me', avatar: null },
    ],
    createdAt: '2026-12-21T00:00:00.000Z',
    unreadBy: [],
  },
];

let mockAcceptedChats = acceptedChatsFixture;
let mockIsLoading = false;
let mockError: string | null = null;

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    acceptedChats: mockAcceptedChats,
    isLoadingConversations: mockIsLoading,
    conversationsError: mockError,
    refreshConversations: mockRefreshConversations,
    getPeerForChat: (chat: (typeof acceptedChatsFixture)[number]) =>
      chat.participants.find((p) => p.id !== 'me') || chat.participants[0],
    sharePostToChats: mockSharePostToChats,
  }),
}));

const samplePost: Post = {
  id: 'post_123',
  type: 'REEL',
  author: {
    id: 'creator_1',
    username: 'creator_one',
    displayName: 'Creator One',
    avatarUrl: '/avatar.png',
    isVerified: true,
    location: '',
    isFollowing: true,
  },
  mediaUrl: '/reel.mp4',
  mediaAlt: 'Sample reel',
  media: [
    {
      id: 'm1',
      url: '/reel.mp4',
      thumbnailUrl: '/thumb.jpg',
      type: 'VIDEO',
      processingStatus: 'READY',
      order: 0,
    },
  ],
  caption: 'Check out this clip!',
  likeCount: 10,
  commentCount: 2,
  likedByMe: false,
  savedByMe: false,
  timeAgo: '1h ago',
  comments: [],
};

describe('ShareToChatSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAcceptedChats = acceptedChatsFixture;
    mockIsLoading = false;
    mockError = null;
  });

  it('lists only existing accepted chats, filters by search, and allows removing selected chips', () => {
    render(<ShareToChatSheet post={samplePost} isOpen onClose={vi.fn()} />);

    expect(screen.getByText('Alice Carter')).toBeInTheDocument();
    expect(screen.getByText('Bob Smith')).toBeInTheDocument();

    const search = screen.getByLabelText('Search existing chats');
    fireEvent.change(search, { target: { value: 'alice' } });
    expect(screen.getByText('Alice Carter')).toBeInTheDocument();
    expect(screen.queryByText('Bob Smith')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Alice Carter'));
    expect(screen.getByTestId('selected-recipients')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Remove Alice Carter'));
    expect(screen.queryByTestId('selected-recipients')).not.toBeInTheDocument();
  });

  it('retains successful sends and keeps only failed recipients selected for retry', async () => {
    const onClose = vi.fn();
    mockSharePostToChats.mockResolvedValueOnce({
      success: true,
      data: {
        postId: 'post_123',
        shareCount: 3,
        sent: [{ id: 'm_ok', conversationId: 'conv_1' }],
        failed: [
          {
            conversationId: 'conv_2',
            code: 'POST_PRIVATE',
            message: 'Recipient does not have access to this private content',
          },
        ],
      },
    });

    render(<ShareToChatSheet post={samplePost} isOpen onClose={onClose} />);

    fireEvent.click(screen.getByText('Alice Carter'));
    fireEvent.click(screen.getByText('Bob Smith'));
    fireEvent.click(screen.getByLabelText('Share to 2 chats'));

    await waitFor(() => {
      expect(mockSharePostToChats).toHaveBeenCalledWith(
        expect.objectContaining({
          postId: 'post_123',
          conversationIds: ['conv_1', 'conv_2'],
          text: '',
        }),
      );
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Shared to 1 chat. 1 failed');
    expect(screen.getByText('Sent')).toBeInTheDocument();
    expect(screen.getByLabelText('Retry share to 1 failed')).toBeInTheDocument();

    // Retry should only include failed conv_2, never already-sent conv_1
    mockSharePostToChats.mockResolvedValueOnce({
      success: true,
      data: {
        postId: 'post_123',
        shareCount: 4,
        sent: [{ id: 'm_ok2', conversationId: 'conv_2' }],
        failed: [],
      },
    });

    fireEvent.click(screen.getByLabelText('Retry share to 1 failed'));
    await waitFor(() => {
      expect(mockSharePostToChats).toHaveBeenLastCalledWith(
        expect.objectContaining({
          conversationIds: ['conv_2'],
        }),
      );
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows empty state when user has no accepted conversations', () => {
    mockAcceptedChats = [];
    render(<ShareToChatSheet post={samplePost} isOpen onClose={vi.fn()} />);

    expect(screen.getByText('No existing conversations')).toBeInTheDocument();
  });
});

describe('SharedPostMessage & ChatMessageBubble', () => {
  it('renders creator, caption, and links reels to /reels?id= and posts to /posts/', () => {
    const { rerender } = render(
      <SharedPostMessage
        isMe={false}
        sharedPost={{
          id: 'r1',
          available: true,
          type: 'REEL',
          caption: 'Reel caption',
          thumbnailUrl: '/thumb.jpg',
          author: {
            id: 'a1',
            username: 'alex',
            displayName: 'Alex',
            avatarUrl: '/alex.png',
            isVerified: false,
          },
        }}
      />,
    );

    expect(screen.getByTestId('shared-post-card')).toHaveAttribute('href', '/reels?id=r1');
    expect(screen.getByText('Reel')).toBeInTheDocument();
    expect(screen.getByText('Reel caption')).toBeInTheDocument();

    rerender(
      <SharedPostMessage
        isMe={false}
        sharedPost={{
          id: 'p1',
          available: true,
          type: 'IMAGE',
          caption: 'Post caption',
          mediaUrl: '/img.jpg',
          mediaType: 'IMAGE',
          author: {
            id: 'a1',
            username: 'alex',
            displayName: 'Alex',
            avatarUrl: null,
            isVerified: true,
          },
        }}
      />,
    );

    expect(screen.getByTestId('shared-post-card')).toHaveAttribute('href', '/posts/p1');
    expect(screen.getByText('Post')).toBeInTheDocument();
  });

  it('renders Content unavailable fallback when post is unavailable', () => {
    render(
      <ChatMessageBubble
        isMe
        onVotePoll={vi.fn()}
        message={{
          id: 'm1',
          senderId: 'me',
          type: 'SHARED_POST',
          text: 'Check this',
          time: '10:00 AM',
          sharedPost: {
            id: 'deleted_1',
            available: false,
            unavailableReason: 'DELETED',
          },
        }}
      />,
    );

    expect(screen.getByTestId('shared-post-unavailable')).toHaveTextContent(
      'Content unavailable',
    );
    expect(screen.getByText('Check this')).toBeInTheDocument();
  });
});
