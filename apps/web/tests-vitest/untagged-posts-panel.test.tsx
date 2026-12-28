import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  UntaggedPostsPanel,
  type UntaggedPostItem,
  type UntaggedTopicOption,
} from '@/components/admin/untagged-posts-panel';

const TOPICS: UntaggedTopicOption[] = Array.from({ length: 10 }, (_, idx) => ({
  id: `t_${idx + 1}`,
  slug: `topic-${idx + 1}`,
  name: `Topic ${idx + 1}`,
}));

const SAMPLE_POSTS: UntaggedPostItem[] = [
  {
    id: 'post_img',
    type: 'IMAGE',
    caption: 'A bright sunset photo over the hills.',
    hashtags: ['sunset', 'nature'],
    createdAt: '2026-12-20T12:00:00.000Z',
    authorUsername: 'alice',
    author: { id: 'u_1', username: 'alice', displayName: 'Alice', avatarUrl: null },
    media: [
      {
        id: 'm_img_1',
        type: 'IMAGE',
        url: 'https://example.com/sunset.jpg',
        thumbnailUrl: 'https://example.com/sunset-thumb.jpg',
        order: 0,
      },
    ],
  },
  {
    id: 'post_vid',
    type: 'VIDEO',
    caption: 'Quick skate clip from the park.',
    durationMs: 75000,
    createdAt: '2026-12-19T12:00:00.000Z',
    authorUsername: 'bob',
    author: { id: 'u_2', username: 'bob', displayName: 'Bob', avatarUrl: null },
    media: [
      {
        id: 'm_vid_1',
        type: 'VIDEO',
        url: 'https://example.com/clip.mp4',
        thumbnailUrl: 'https://example.com/clip-poster.jpg',
        durationMs: 75000,
        order: 0,
      },
    ],
  },
  {
    id: 'post_carousel',
    type: 'ALBUM',
    caption: 'Weekend photo dump',
    createdAt: '2026-12-18T12:00:00.000Z',
    authorUsername: 'carol',
    author: { id: 'u_3', username: 'carol', displayName: 'Carol', avatarUrl: null },
    media: [
      {
        id: 'm_c_1',
        type: 'IMAGE',
        url: 'https://example.com/c1.jpg',
        thumbnailUrl: 'https://example.com/c1-thumb.jpg',
        order: 0,
      },
      {
        id: 'm_c_2',
        type: 'IMAGE',
        url: 'https://example.com/c2.jpg',
        thumbnailUrl: 'https://example.com/c2-thumb.jpg',
        order: 1,
      },
    ],
  },
  {
    id: 'post_text',
    type: 'TEXT',
    caption: 'Full text-only post caption that should render without any thumbnail box.',
    createdAt: '2026-12-17T12:00:00.000Z',
    authorUsername: 'dan',
    author: { id: 'u_4', username: 'dan', displayName: 'Dan', avatarUrl: null },
    media: [],
  },
  {
    id: 'post_broken',
    type: 'IMAGE',
    caption: 'Post with missing media item.',
    createdAt: '2026-12-16T12:00:00.000Z',
    authorUsername: 'eve',
    author: { id: 'u_5', username: 'eve', displayName: 'Eve', avatarUrl: null },
    media: [],
  },
];

describe('UntaggedPostsPanel', () => {
  it('renders image, video (lazy, no <video> until clicked), carousel count, text-only, and broken media placeholder', () => {
    const { container } = render(
      <UntaggedPostsPanel
        posts={SAMPLE_POSTS}
        topics={TOPICS}
        pagination={{ page: 1, limit: 12, total: SAMPLE_POSTS.length, hasMore: false }}
        onPageChange={vi.fn()}
        onSavePostTopics={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    // No <video> elements should be mounted before clicking
    expect(container.querySelectorAll('video')).toHaveLength(0);

    // Video card shows formatted duration 1:15
    const videoCard = screen.getByTestId('untagged-post-card-post_vid');
    expect(within(videoCard).getByText('1:15')).toBeInTheDocument();

    // Carousel card shows item count 2
    const carouselCard = screen.getByTestId('untagged-post-card-post_carousel');
    expect(within(carouselCard).getByText('2')).toBeInTheDocument();

    // Text-only card shows full caption and no media thumbnail button
    const textCard = screen.getByTestId('untagged-post-card-post_text');
    expect(
      within(textCard).getByText(
        'Full text-only post caption that should render without any thumbnail box.',
      ),
    ).toBeInTheDocument();
    expect(within(textCard).queryByLabelText(/Preview post post_text/i)).toBeNull();

    // Broken/missing media card shows placeholder
    const brokenCard = screen.getByTestId('untagged-post-card-post_broken');
    expect(within(brokenCard).getByText('Media unavailable')).toBeInTheDocument();

    // Click video thumbnail -> opens modal and mounts <video controls>
    fireEvent.click(within(videoCard).getByLabelText('Play video for post post_vid'));
    const dialog = screen.getByRole('dialog');
    const videoEl = dialog.querySelector('video');
    expect(videoEl).not.toBeNull();
    expect(videoEl?.getAttribute('controls')).not.toBeNull();
    expect(videoEl?.getAttribute('src')).toBe('https://example.com/clip.mp4');
  });

  it('keeps category chip selections synced between card and modal and supports carousel controls', () => {
    render(
      <UntaggedPostsPanel
        posts={SAMPLE_POSTS}
        topics={TOPICS}
        pagination={{ page: 1, limit: 12, total: SAMPLE_POSTS.length, hasMore: false }}
        onPageChange={vi.fn()}
        onSavePostTopics={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    const card = screen.getByTestId('untagged-post-card-post_carousel');
    fireEvent.click(within(card).getByRole('button', { name: 'Topic 1' }));

    // Open modal
    fireEvent.click(within(card).getByLabelText('Preview post post_carousel'));
    const dialog = screen.getByRole('dialog');

    // Topic 1 should be selected inside modal too
    const modalTopic1 = within(dialog).getByRole('button', { name: /Topic 1$/i });
    expect(modalTopic1.className).toContain('bg-indigo-600');

    // Toggle Topic 2 via modal keyboard shortcut "2" and check card stays synced
    fireEvent.keyDown(window, { key: '2' });
    expect(within(card).getByRole('button', { name: 'Topic 2' }).className).toContain(
      'bg-indigo-600',
    );

    // Carousel prev/next updates slide indicator
    expect(within(dialog).getByText('1 / 2')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('Next media item'));
    expect(within(dialog).getByText('2 / 2')).toBeInTheDocument();

    // Esc closes modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('supports keyboard shortcuts (arrows, 0 for 10th category, Enter to save) and preserves selection on failure', async () => {
    const onSave = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: 'Network error' })
      .mockResolvedValueOnce({ success: true });
    const onNotify = vi.fn();

    render(
      <UntaggedPostsPanel
        posts={SAMPLE_POSTS.slice(0, 2)}
        topics={TOPICS}
        pagination={{ page: 1, limit: 12, total: 2, hasMore: false }}
        onPageChange={vi.fn()}
        onSavePostTopics={onSave}
        onNotify={onNotify}
      />,
    );

    const firstCard = screen.getByTestId('untagged-post-card-post_img');
    fireEvent.click(within(firstCard).getByLabelText('Preview post post_img'));

    // Select 10th category with key "0"
    fireEvent.keyDown(window, { key: '0' });
    expect(within(firstCard).getByRole('button', { name: 'Topic 10' }).className).toContain(
      'bg-indigo-600',
    );

    // First save fails -> selection kept, error notification triggered
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('post_img', ['t_10']));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('error', 'Network error'));
    expect(within(firstCard).getByRole('button', { name: 'Topic 10' }).className).toContain(
      'bg-indigo-600',
    );

    // Second save succeeds -> advances to next post in modal
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(within(screen.getByRole('dialog')).getByText(/@bob/i)).toBeInTheDocument(),
    );

    // ArrowLeft goes back to post_img
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(screen.getByRole('dialog')).getByText(/@alice/i)).toBeInTheDocument();
  });

  it('renders gradient reel, poll reel, and live replay posts', () => {
    const richPosts: UntaggedPostItem[] = [
      {
        id: 'reel_grad',
        type: 'REEL',
        caption: 'how your reels going ?',
        background: {
          type: 'gradient',
          value: 'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
        },
        createdAt: '2026-12-16T17:05:00.000Z',
        authorUsername: 'afiz_initdev',
        media: [],
      },
      {
        id: 'reel_poll',
        type: 'REEL',
        caption: '',
        background: {
          type: 'gradient',
          value: 'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
        },
        poll: {
          id: 'poll_1',
          question: 'tallest building ? for reel',
          options: [
            { id: 'o_1', text: 'eiffel tower', voteCount: 1, order: 0 },
            { id: 'o_2', text: 'Burj khalifa', voteCount: 0, order: 1 },
          ],
        },
        createdAt: '2026-12-16T17:07:00.000Z',
        authorUsername: 'afiz_initdev',
        media: [],
      },
      {
        id: 'live_post',
        type: 'LIVE',
        caption: '',
        liveSession: {
          id: 'ls_1',
          status: 'ENDED',
          thumbnailUrl: null,
          recordingUrl: 'http://localhost:4000/api/storage/files/users/u1/posts/videos/replay.mp4',
        },
        createdAt: '2026-12-17T13:19:00.000Z',
        authorUsername: 'afiz_initdev',
        media: [],
      },
    ];

    render(
      <UntaggedPostsPanel
        posts={richPosts}
        topics={TOPICS}
        pagination={{ page: 1, limit: 12, total: 3, hasMore: false }}
        onPageChange={vi.fn()}
        onSavePostTopics={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    // Gradient reel card shows caption inside preview tile (not "Media unavailable")
    const gradCard = screen.getByTestId('untagged-post-card-reel_grad');
    expect(within(gradCard).queryByText('Media unavailable')).toBeNull();
    expect(within(gradCard).getAllByText('how your reels going ?').length).toBeGreaterThanOrEqual(1);

    // Poll reel card shows poll question
    const pollCard = screen.getByTestId('untagged-post-card-reel_poll');
    expect(within(pollCard).getAllByText('tallest building ? for reel').length).toBeGreaterThanOrEqual(1);

    // Live replay card shows Replay and opens <video> with normalized relative URL
    const liveCard = screen.getByTestId('untagged-post-card-live_post');
    expect(within(liveCard).getByText('Replay')).toBeInTheDocument();
    fireEvent.click(within(liveCard).getByLabelText('Play video for post live_post'));
    const videoEl = screen.getByRole('dialog').querySelector('video');
    expect(videoEl).not.toBeNull();
    expect(videoEl?.getAttribute('src')).toBe('/api/storage/files/users/u1/posts/videos/replay.mp4');
  });
});
