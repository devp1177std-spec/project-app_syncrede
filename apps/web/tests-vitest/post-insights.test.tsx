import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FeedPostDto } from '@social/types';
import { PostInsightsModal } from '@/components/profile/post-insights-modal';

const mockGetById = vi.fn();
const mockRecordView = vi.fn();
const mockLike = vi.fn();
const mockUnlike = vi.fn();
const mockGetComments = vi.fn();
const mockAddComment = vi.fn();
const mockDeleteComment = vi.fn();

let mockUser: { id: string; username?: string; name?: string; avatarUrl?: string | null } | null = {
  id: 'author_1',
  username: 'olivia',
  name: 'Olivia Martinez',
  avatarUrl: null,
};

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    posts: {
      getById: (...args: any[]) => mockGetById(...args),
      recordView: (...args: any[]) => mockRecordView(...args),
      like: (...args: any[]) => mockLike(...args),
      unlike: (...args: any[]) => mockUnlike(...args),
      getComments: (...args: any[]) => mockGetComments(...args),
      addComment: (...args: any[]) => mockAddComment(...args),
      deleteComment: (...args: any[]) => mockDeleteComment(...args),
    },
  },
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({ user: mockUser }),
}));

function makePost(overrides: Partial<FeedPostDto> = {}): FeedPostDto {
  return {
    id: 'post_123',
    authorId: 'author_1',
    author: {
      id: 'author_1',
      username: 'olivia',
      displayName: 'Olivia Martinez',
      avatarUrl: null,
      isVerified: true,
      location: 'San Francisco',
      isFollowing: false,
      isPrivate: false,
    },
    type: 'IMAGE',
    visibility: 'PUBLIC',
    caption: 'Golden hour at the bay.',
    location: 'SF',
    tags: [],
    media: [
      {
        id: 'm1',
        url: 'https://example.com/photo.jpg',
        thumbnailUrl: null,
        type: 'IMAGE',
        processingStatus: 'READY',
        order: 0,
      },
    ],
    processingStatus: 'READY',
    likeCount: 124,
    commentCount: 18,
    shareCount: 4,
    viewCount: 1520,
    likedByMe: false,
    savedByMe: false,
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T12:00:00.000Z',
    ...overrides,
  };
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('PostInsightsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { id: 'author_1' };
    mockRecordView.mockResolvedValue({
      success: true,
      data: { postId: 'post_123', viewCount: 1521, counted: true },
    });
    mockGetComments.mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });
  });

  it('shows loading skeleton while fetching post details', () => {
    mockGetById.mockReturnValue(new Promise(() => {}));

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    expect(screen.getByTestId('post-insights-loading')).toBeInTheDocument();
  });

  it('renders actual Views, Likes, and Comments below the post content', async () => {
    mockGetById.mockResolvedValue({ success: true, data: makePost() });

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Golden hour at the bay.')).toBeInTheDocument();
    });

    expect(screen.getByTestId('insight-views')).toHaveTextContent('1,520');
    expect(screen.getByTestId('insight-views')).toHaveTextContent('Views');
    expect(screen.getByTestId('insight-likes')).toHaveTextContent('124');
    expect(screen.getByTestId('insight-likes')).toHaveTextContent('Likes');
    expect(screen.getByTestId('insight-comments')).toHaveTextContent('18');
    expect(screen.getByTestId('insight-comments')).toHaveTextContent('Comments');

    // Owner opening their own post should not trigger a view increment
    expect(mockRecordView).not.toHaveBeenCalled();
  });

  it('records a view when a non-owner opens a READY post and updates the count', async () => {
    mockUser = { id: 'viewer_99' };
    mockGetById.mockResolvedValue({ success: true, data: makePost() });

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(mockRecordView).toHaveBeenCalledWith('post_123');
    });

    await waitFor(() => {
      expect(screen.getByTestId('insight-views')).toHaveTextContent('1,521');
    });
  });

  it('updates like count when toggling like inside the insights view', async () => {
    mockGetById.mockResolvedValue({ success: true, data: makePost({ likedByMe: false, likeCount: 124 }) });
    mockLike.mockResolvedValue({ success: true, data: { liked: true, likeCount: 125 } });

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    const likeButton = await screen.findByTestId('insight-likes');
    fireEvent.click(likeButton);

    await waitFor(() => {
      expect(mockLike).toHaveBeenCalledWith('post_123');
      expect(screen.getByTestId('insight-likes')).toHaveTextContent('125');
    });
  });

  it('renders error state and retries on Retry click', async () => {
    mockGetById
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'SERVER_ERROR', message: 'Network unavailable' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: makePost(),
      });

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('post-insights-error')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByTestId('insight-views')).toHaveTextContent('1,520');
    });
  });

  it('rolls back optimistic like count if the API request fails', async () => {
    mockGetById.mockResolvedValue({ success: true, data: makePost({ likedByMe: false, likeCount: 124 }) });
    mockLike.mockResolvedValue({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Failed to like' },
    });

    renderWithQuery(
      <PostInsightsModal postId="post_123" profileUsername="olivia" onClose={vi.fn()} />,
    );

    const likeButton = await screen.findByTestId('insight-likes');
    fireEvent.click(likeButton);

    await waitFor(() => {
      expect(mockLike).toHaveBeenCalledWith('post_123');
      expect(screen.getByTestId('insight-likes')).toHaveTextContent('124');
    });
  });
});
