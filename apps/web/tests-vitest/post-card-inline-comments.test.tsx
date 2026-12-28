import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PostCard } from '@/components/post-card';
import { apiClient } from '@/lib/api-client';
import type { Post } from '@/types/post';

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} onClick={onClick} {...props}>
      {children}
    </a>
  ),
}));

const makePost = (overrides: Partial<Post> = {}): Post => ({
  id: 'post_1',
  type: 'IMAGE',
  author: {
    id: 'author_1',
    username: 'afto',
    displayName: 'Afto',
    avatarUrl: '',
    isVerified: false,
    location: 'Vellore',
    isFollowing: true,
    followerCount: 10,
  },
  mediaUrl: '/images/post-building.png',
  mediaAlt: 'Van view',
  caption: 'Sunset from the van',
  tags: [],
  likeCount: 1,
  commentCount: 4,
  likedByMe: false,
  savedByMe: false,
  timeAgo: '1h ago',
  processingStatus: 'READY',
  comments: [
    { id: 'c1', user: 'alice', text: 'First latest!', timeAgo: '2m ago', avatarUrl: null },
    { id: 'c2', user: 'bob', text: 'Amazing light', timeAgo: '5m ago', avatarUrl: null },
    { id: 'c3', user: 'carol', text: 'Love this setup', timeAgo: '10m ago', avatarUrl: null },
    { id: 'c4', user: 'dave', text: 'Older hidden comment', timeAgo: '20m ago', avatarUrl: null },
  ],
  ...overrides,
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('PostCard inline comments & navigation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders up to 3 latest inline comments and shows View all comments only when more exist', () => {
    renderWithQuery(
      <PostCard
        post={makePost()}
        isAuthenticated
        showInlineComments
        animatingHeart={false}
        onToggleLike={vi.fn()}
        onDoubleTap={vi.fn()}
        onToggleSave={vi.fn()}
        onShare={vi.fn()}
        onToggleFollow={vi.fn()}
        onOpenComments={vi.fn()}
        onSearchTag={vi.fn()}
        onReport={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText('First latest!')).toBeInTheDocument();
    expect(screen.getByText('Amazing light')).toBeInTheDocument();
    expect(screen.getByText('Love this setup')).toBeInTheDocument();
    expect(screen.queryByText('Older hidden comment')).not.toBeInTheDocument();
    expect(screen.getByTestId('view-all-comments-post_1')).toHaveTextContent('View all 4 comments');
  });

  it('hides View all comments when all comments are already shown inline', () => {
    renderWithQuery(
      <PostCard
        post={makePost({
          commentCount: 2,
          comments: [
            { id: 'c1', user: 'alice', text: 'One', timeAgo: '1m ago' },
            { id: 'c2', user: 'bob', text: 'Two', timeAgo: '2m ago' },
          ],
        })}
        isAuthenticated
        showInlineComments
        animatingHeart={false}
        onToggleLike={vi.fn()}
        onDoubleTap={vi.fn()}
        onToggleSave={vi.fn()}
        onShare={vi.fn()}
        onToggleFollow={vi.fn()}
        onOpenComments={vi.fn()}
        onSearchTag={vi.fn()}
        onReport={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('view-all-comments-post_1')).not.toBeInTheDocument();
  });

  it('opens comments for the exact post and stops event propagation on comment icon and View all comments', () => {
    const onOpenComments = vi.fn();
    const onParentClick = vi.fn();
    const post = makePost();

    renderWithQuery(
      <div onClick={onParentClick}>
        <PostCard
          post={post}
          isAuthenticated
          showInlineComments
          animatingHeart={false}
          onToggleLike={vi.fn()}
          onDoubleTap={vi.fn()}
          onToggleSave={vi.fn()}
          onShare={vi.fn()}
          onToggleFollow={vi.fn()}
          onOpenComments={onOpenComments}
          onSearchTag={vi.fn()}
          onReport={vi.fn()}
          onRemove={vi.fn()}
        />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Comment on post' }));
    expect(onOpenComments).toHaveBeenCalledWith(post);
    expect(onParentClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('view-all-comments-post_1'));
    expect(onOpenComments).toHaveBeenCalledTimes(2);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it('submits an inline comment optimistically, prevents empty input, and rolls back on failure', async () => {
    const addSpy = vi
      .spyOn(apiClient.posts, 'addComment')
      .mockResolvedValueOnce({
        success: true,
        data: {
          id: 'c_new',
          postId: 'post_1',
          parentId: null,
          text: 'Nice view!',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          author: {
            id: 'u1',
            username: 'afiz',
            displayName: 'Afiz',
            avatarUrl: null,
            isVerified: false,
          },
        },
      })
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'ERR', message: 'Failed to save comment' },
      });

    const onCommentAdded = vi.fn();
    renderWithQuery(
      <PostCard
        post={makePost({ commentCount: 1, comments: [{ id: 'c1', user: 'alice', text: 'Existing', timeAgo: '1m ago' }] })}
        isAuthenticated
        showInlineComments
        animatingHeart={false}
        onToggleLike={vi.fn()}
        onDoubleTap={vi.fn()}
        onToggleSave={vi.fn()}
        onShare={vi.fn()}
        onToggleFollow={vi.fn()}
        onOpenComments={vi.fn()}
        onSearchTag={vi.fn()}
        onReport={vi.fn()}
        onRemove={vi.fn()}
        onCommentAdded={onCommentAdded}
      />,
    );

    const input = screen.getByLabelText('Add a comment');
    const submitBtn = screen.getByLabelText('Send comment');

    // Whitespace-only input keeps button disabled
    fireEvent.change(input, { target: { value: '   ' } });
    expect(submitBtn).toBeDisabled();

    // Successful submit
    fireEvent.change(input, { target: { value: 'Nice view!' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith('post_1', { text: 'Nice view!' });
      expect(onCommentAdded).toHaveBeenCalled();
    });
    expect(screen.getByText('Nice view!')).toBeInTheDocument();

    // Failing submit rolls back and shows alert
    fireEvent.change(input, { target: { value: 'Will fail' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to save comment');
    });
  });

  it('keeps comments isolated between different posts', () => {
    renderWithQuery(
      <>
        <PostCard
          post={makePost({
            id: 'post_a',
            commentCount: 1,
            comments: [{ id: 'ca1', user: 'alice', text: 'Comment for A', timeAgo: '1m ago' }],
          })}
          isAuthenticated
          showInlineComments
          animatingHeart={false}
          onToggleLike={vi.fn()}
          onDoubleTap={vi.fn()}
          onToggleSave={vi.fn()}
          onShare={vi.fn()}
          onToggleFollow={vi.fn()}
          onOpenComments={vi.fn()}
          onSearchTag={vi.fn()}
          onReport={vi.fn()}
          onRemove={vi.fn()}
        />
        <PostCard
          post={makePost({
            id: 'post_b',
            commentCount: 1,
            comments: [{ id: 'cb1', user: 'bob', text: 'Comment for B', timeAgo: '2m ago' }],
          })}
          isAuthenticated
          showInlineComments
          animatingHeart={false}
          onToggleLike={vi.fn()}
          onDoubleTap={vi.fn()}
          onToggleSave={vi.fn()}
          onShare={vi.fn()}
          onToggleFollow={vi.fn()}
          onOpenComments={vi.fn()}
          onSearchTag={vi.fn()}
          onReport={vi.fn()}
          onRemove={vi.fn()}
        />
      </>,
    );

    const containerA = screen.getByTestId('post-inline-comments-post_a');
    const containerB = screen.getByTestId('post-inline-comments-post_b');
    expect(containerA).toHaveTextContent('Comment for A');
    expect(containerA).not.toHaveTextContent('Comment for B');
    expect(containerB).toHaveTextContent('Comment for B');
    expect(containerB).not.toHaveTextContent('Comment for A');
  });

  it('hides inline comments and composer by default (Home feed behavior) while keeping View all comments link', () => {
    renderWithQuery(
      <PostCard
        post={makePost()}
        isAuthenticated
        animatingHeart={false}
        onToggleLike={vi.fn()}
        onDoubleTap={vi.fn()}
        onToggleSave={vi.fn()}
        onShare={vi.fn()}
        onToggleFollow={vi.fn()}
        onOpenComments={vi.fn()}
        onSearchTag={vi.fn()}
        onReport={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('post-inline-comments-post_1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Add a comment')).not.toBeInTheDocument();
    expect(screen.getByTestId('view-all-comments-post_1')).toHaveTextContent('View all 4 comments');
  });
});
