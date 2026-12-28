import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PostCommentDto } from '@social/types';
import { PostCommentsSection } from '@/components/profile/post-comments-section';

const mockGetComments = vi.fn();
const mockAddComment = vi.fn();
const mockDeleteComment = vi.fn();

let mockUser: {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  isVerified: boolean;
} | null = {
  id: 'viewer_1',
  username: 'alex',
  name: 'Alex Morgan',
  avatarUrl: null,
  isVerified: false,
};

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    posts: {
      getComments: (...args: any[]) => mockGetComments(...args),
      addComment: (...args: any[]) => mockAddComment(...args),
      deleteComment: (...args: any[]) => mockDeleteComment(...args),
    },
  },
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({ user: mockUser }),
}));

function makeComment(overrides: Partial<PostCommentDto> = {}): PostCommentDto {
  return {
    id: 'c1',
    postId: 'post_1',
    parentId: null,
    text: 'Beautiful framing!',
    createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    author: {
      id: 'viewer_1',
      username: 'alex',
      displayName: 'Alex Morgan',
      avatarUrl: 'https://example.com/alex.jpg',
      isVerified: false,
    },
    replyCount: 0,
    ...overrides,
  };
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('PostCommentsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = {
      id: 'viewer_1',
      username: 'alex',
      name: 'Alex Morgan',
      avatarUrl: null,
      isVerified: false,
    };
  });

  it('renders comments with profile picture, username, text, and timestamp', async () => {
    mockGetComments.mockResolvedValue({
      success: true,
      data: {
        items: [makeComment()],
        hasMore: false,
      },
    });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={1} />,
    );

    expect(await screen.findByText('Beautiful framing!')).toBeInTheDocument();
    expect(screen.getByText('@alex')).toBeInTheDocument();
    expect(screen.getByAltText('Alex Morgan')).toHaveAttribute(
      'src',
      'https://example.com/alex.jpg',
    );
    expect(screen.getByText(/5m ago/)).toBeInTheDocument();
  });

  it('paginates older comments with Load more comments button', async () => {
    mockGetComments
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [makeComment({ id: 'c1', text: 'First comment' })],
          hasMore: true,
          nextCursor: 'cursor_2',
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [makeComment({ id: 'c2', text: 'Second comment' })],
          hasMore: false,
        },
      });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={2} />,
    );

    expect(await screen.findByText('First comment')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /load more comments/i }));

    expect(await screen.findByText('Second comment')).toBeInTheDocument();
    expect(mockGetComments).toHaveBeenLastCalledWith('post_1', {
      cursor: 'cursor_2',
      limit: 20,
    });
  });

  it('loads and displays nested replies when expanding a comment thread', async () => {
    mockGetComments
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [makeComment({ id: 'c1', text: 'Parent comment', replyCount: 1 })],
          hasMore: false,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [
            makeComment({
              id: 'r1',
              parentId: 'c1',
              text: 'Nested reply!',
              author: {
                id: 'author_1',
                username: 'olivia',
                displayName: 'Olivia',
                avatarUrl: null,
                isVerified: true,
              },
            }),
          ],
          hasMore: false,
        },
      });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={2} />,
    );

    const toggleBtn = await screen.findByRole('button', { name: /view 1 reply/i });
    fireEvent.click(toggleBtn);

    expect(await screen.findByText('Nested reply!')).toBeInTheDocument();
    expect(screen.getByText('@olivia')).toBeInTheDocument();
  });

  it('allows adding a comment optimistically and reconciles with API response', async () => {
    mockGetComments.mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });
    mockAddComment.mockResolvedValue({
      success: true,
      data: makeComment({ id: 'c_new', text: 'Love this!' }),
    });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={0} />,
    );

    await screen.findByTestId('comments-empty');

    const input = screen.getByLabelText('Add a comment');
    fireEvent.change(input, { target: { value: 'Love this!' } });
    fireEvent.click(screen.getByRole('button', { name: /post comment/i }));

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalledWith('post_1', { text: 'Love this!' });
      expect(screen.getByText('Love this!')).toBeInTheDocument();
      expect(screen.getByTestId('comment-item-c_new')).toBeInTheDocument();
    });
  });

  it('shows delete button only for own comments (or post owner) and deletes comment', async () => {
    mockGetComments.mockResolvedValue({
      success: true,
      data: {
        items: [
          makeComment({ id: 'c_own', author: { id: 'viewer_1', username: 'alex', displayName: 'Alex', avatarUrl: null, isVerified: false } }),
          makeComment({ id: 'c_other', text: 'Other user comment', author: { id: 'other_99', username: 'sam', displayName: 'Sam', avatarUrl: null, isVerified: false } }),
        ],
        hasMore: false,
      },
    });
    mockDeleteComment.mockResolvedValue({
      success: true,
      data: { success: true, deletedCommentId: 'c_own' },
    });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={2} />,
    );

    expect(await screen.findByRole('button', { name: /delete comment by @alex/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete comment by @sam/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /delete comment by @alex/i }));
    await waitFor(() => {
      expect(mockDeleteComment).toHaveBeenCalledWith('post_1', 'c_own');
      expect(screen.queryByTestId('comment-item-c_own')).not.toBeInTheDocument();
    });
  });

  it('renders error state and retries on Retry click', async () => {
    mockGetComments
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'SERVER_ERROR', message: 'Failed to load comments' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { items: [makeComment()], hasMore: false },
      });

    renderWithQuery(
      <PostCommentsSection postId="post_1" postAuthorId="author_1" commentCount={1} />,
    );

    await screen.findByTestId('comments-error');
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Beautiful framing!')).toBeInTheDocument();
  });
});
