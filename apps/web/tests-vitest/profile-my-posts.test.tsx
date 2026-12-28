import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { UserGridPostItem } from '@social/types';
import { ProfileContentTabs } from '@/components/profile/profile-content-tabs';
import { ProfileSortChips } from '@/components/profile/profile-sort-chips';
import { ProfilePostsGrid } from '@/components/profile/profile-posts-grid';
import { formatDurationMs } from '@/components/profile/profile-post-preview-card';

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

const baseItem: Omit<UserGridPostItem, 'id' | 'type'> = {
  thumbUrl: 'https://cdn.example.com/thumb.jpg',
  mediaCount: 1,
  likeCount: 120,
  commentCount: 14,
  shareCount: 5,
  viewCount: 980,
  createdAt: '2026-10-06T10:00:00.000Z',
  caption: 'Sample caption',
  durationMs: null,
  background: null,
  poll: null,
  liveSession: null,
};

describe('Profile My Posts components', () => {
  it('formats durations cleanly for seconds, minutes, and hours', () => {
    expect(formatDurationMs(null)).toBeNull();
    expect(formatDurationMs(0)).toBeNull();
    expect(formatDurationMs(18000)).toBe('0:18');
    expect(formatDurationMs(125000)).toBe('2:05');
    expect(formatDurationMs(3661000)).toBe('1:01:01');
  });

  it('renders all 6 category tabs with accessible roles and fires change callback', () => {
    const onCategoryChange = vi.fn();
    render(
      <ProfileContentTabs
        activeCategory="ALL"
        onCategoryChange={onCategoryChange}
      />,
    );

    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Video' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Reels' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Polls' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Text Posts' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Live' })).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(screen.getByRole('tab', { name: 'Polls' }));
    expect(onCategoryChange).toHaveBeenCalledWith('POLL');
  });

  it('renders Latest, Popular, and Oldest sort chips', () => {
    const onSortChange = vi.fn();
    render(<ProfileSortChips sort="popular" onSortChange={onSortChange} />);

    expect(screen.getByRole('button', { name: 'Popular' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Oldest' }));
    expect(onSortChange).toHaveBeenCalledWith('oldest');
  });

  it('renders loading skeleton without dummy posts', () => {
    render(
      <ProfilePostsGrid
        items={[]}
        category="VIDEO"
        isLoading
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByTestId('profile-posts-loading')).toBeInTheDocument();
  });

  it('renders category-specific empty states with no mock content', () => {
    render(
      <ProfilePostsGrid
        items={[]}
        category="POLL"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByTestId('profile-posts-empty-POLL')).toBeInTheDocument();
    expect(screen.getByText('No polls yet')).toBeInTheDocument();
  });

  it('renders error state with retry button and no mock content', () => {
    const onRetry = vi.fn();
    render(
      <ProfilePostsGrid
        items={[]}
        category="LIVE"
        isLoading={false}
        isError
        errorMessage="Network unavailable"
        onFetchNextPage={vi.fn()}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByTestId('profile-posts-error')).toBeInTheDocument();
    expect(screen.getByText('Network unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders Poll preview with options and voting percentages', () => {
    const pollPost: UserGridPostItem = {
      ...baseItem,
      id: 'poll_1',
      type: 'POLL',
      thumbUrl: null,
      mediaCount: 0,
      poll: {
        id: 'p1',
        postId: 'poll_1',
        question: 'Best facade material?',
        expiresAt: null,
        isClosed: true,
        totalVotes: 10,
        options: [
          { id: 'o1', text: 'Glass', order: 0, voteCount: 7 },
          { id: 'o2', text: 'Stone', order: 1, voteCount: 3 },
        ],
        userVotedOptionId: 'o1',
      },
    };

    render(
      <ProfilePostsGrid
        items={[pollPost]}
        category="POLL"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText('Best facade material?')).toBeInTheDocument();
    expect(screen.getByText('Glass')).toBeInTheDocument();
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(screen.getByText('Stone')).toBeInTheDocument();
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(screen.getByText('10 votes')).toBeInTheDocument();
    expect(screen.getByText('Closed')).toBeInTheDocument();
  });

  it('distinguishes active Live broadcasts from ended broadcasts with replay badge', () => {
    const activeLive: UserGridPostItem = {
      ...baseItem,
      id: 'live_active',
      type: 'LIVE',
      liveSession: {
        id: 'ls_active',
        hostId: 'u1',
        title: 'Live Studio Q&A',
        status: 'LIVE',
        roomName: 'room_1',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: null,
        recordingUrl: null,
        viewerCount: 42,
        peakViewerCount: 55,
        startedAt: '2026-10-06T10:00:00.000Z',
        endedAt: null,
      },
    };

    const endedLive: UserGridPostItem = {
      ...baseItem,
      id: 'live_ended',
      type: 'LIVE',
      liveSession: {
        id: 'ls_ended',
        hostId: 'u1',
        title: 'Evening Walk Replay',
        status: 'ENDED',
        roomName: 'room_2',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: null,
        recordingUrl: 'https://cdn.example.com/replay.mp4',
        viewerCount: 0,
        peakViewerCount: 120,
        startedAt: '2026-10-05T10:00:00.000Z',
        endedAt: '2026-10-05T11:00:00.000Z',
      },
    };

    render(
      <ProfilePostsGrid
        items={[activeLive, endedLive]}
        category="LIVE"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText('Live Studio Q&A')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('42 watching')).toBeInTheDocument();

    expect(screen.getByText('Evening Walk Replay')).toBeInTheDocument();
    expect(screen.getByText('Ended')).toBeInTheDocument();
    expect(screen.getByText('Replay')).toBeInTheDocument();
  });

  it('triggers onPostClick on preview click and separates Insights action on own profile', () => {
    const onPostClick = vi.fn();
    const onInspectClick = vi.fn();
    const videoPost: UserGridPostItem = {
      ...baseItem,
      id: 'vid_1',
      type: 'VIDEO',
      caption: 'Concrete atrium walkthrough',
      durationMs: 18000,
    };

    render(
      <ProfilePostsGrid
        items={[videoPost]}
        category="VIDEO"
        isOwnProfile
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
        onPostClick={onPostClick}
        onInspectClick={onInspectClick}
      />,
    );

    expect(screen.getByText('0:18')).toBeInTheDocument();
    expect(screen.getByText('Concrete atrium walkthrough')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('post-insights-btn-vid_1'));
    expect(onInspectClick).toHaveBeenCalledWith(videoPost);
    expect(onPostClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Play video: Concrete atrium walkthrough/i }));
    expect(onPostClick).toHaveBeenCalledWith(videoPost);
  });

  it('renders Text Post and all supported post types inside ALL view', () => {
    const items: UserGridPostItem[] = [
      { ...baseItem, id: 'img_1', type: 'IMAGE' },
      { ...baseItem, id: 'alb_1', type: 'ALBUM', mediaCount: 3 },
      { ...baseItem, id: 'vid_1', type: 'VIDEO', durationMs: 9000 },
      { ...baseItem, id: 'reel_1', type: 'REEL', durationMs: 30000 },
      {
        ...baseItem,
        id: 'txt_1',
        type: 'TEXT',
        thumbUrl: null,
        caption: 'Minimalism is clarity.',
        background: { type: 'gradient', value: 'linear-gradient(135deg, #2563eb, #1e293b)' },
      },
    ];

    render(
      <ProfilePostsGrid
        items={items}
        category="ALL"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByTestId('profile-post-card-img_1')).toBeInTheDocument();
    expect(screen.getByTestId('profile-post-card-alb_1')).toBeInTheDocument();
    expect(screen.getByTestId('profile-post-card-vid_1')).toBeInTheDocument();
    expect(screen.getByTestId('profile-post-card-reel_1')).toBeInTheDocument();
    expect(screen.getByTestId('profile-post-card-txt_1')).toBeInTheDocument();
    expect(screen.getByText('Minimalism is clarity.')).toBeInTheDocument();
  });

  it('renders multiple active Live posts and ended Live posts with/without recordings and missing thumbnails', () => {
    const live1: UserGridPostItem = {
      ...baseItem,
      id: 'live_a',
      type: 'LIVE',
      thumbUrl: null,
      liveSession: {
        id: 'ls_a',
        hostId: 'u1',
        title: 'First Active Stream',
        status: 'LIVE',
        roomName: 'r1',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: 'ws://localhost:7880',
        recordingUrl: null,
        viewerCount: 15,
        peakViewerCount: 20,
        startedAt: '2026-10-06T10:00:00.000Z',
        endedAt: null,
      },
    };
    const live2: UserGridPostItem = {
      ...baseItem,
      id: 'live_b',
      type: 'LIVE',
      thumbUrl: 'https://cdn.example.com/live2.jpg',
      liveSession: {
        id: 'ls_b',
        hostId: 'u1',
        title: 'Second Active Stream',
        status: 'LIVE',
        roomName: 'r2',
        provider: 'livekit',
        thumbnailUrl: 'https://cdn.example.com/live2.jpg',
        playbackUrl: 'ws://localhost:7880',
        recordingUrl: null,
        viewerCount: 9,
        peakViewerCount: 12,
        startedAt: '2026-10-06T10:05:00.000Z',
        endedAt: null,
      },
    };
    const endedWithRecordingNoThumb: UserGridPostItem = {
      ...baseItem,
      id: 'live_c',
      type: 'LIVE',
      thumbUrl: null,
      liveSession: {
        id: 'ls_c',
        hostId: 'u1',
        title: 'Recorded Stream No Thumb',
        status: 'ENDED',
        roomName: 'r3',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: 'ws://localhost:7880',
        recordingUrl: 'http://localhost:4000/api/storage/files/users/u1/posts/videos/replay.mp4',
        viewerCount: 0,
        peakViewerCount: 30,
        startedAt: '2026-10-05T10:00:00.000Z',
        endedAt: '2026-10-05T11:00:00.000Z',
      },
    };
    const endedNoRecordingNoThumb: UserGridPostItem = {
      ...baseItem,
      id: 'live_d',
      type: 'LIVE',
      thumbUrl: null,
      liveSession: {
        id: 'ls_d',
        hostId: 'u1',
        title: 'Ended Without Recording',
        status: 'ENDED',
        roomName: 'r4',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: 'ws://localhost:7880',
        recordingUrl: null,
        viewerCount: 0,
        peakViewerCount: 5,
        startedAt: '2026-10-04T10:00:00.000Z',
        endedAt: '2026-10-04T11:00:00.000Z',
      },
    };

    const { container } = render(
      <ProfilePostsGrid
        items={[live1, live2, endedWithRecordingNoThumb, endedNoRecordingNoThumb]}
        category="LIVE"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText('First Active Stream')).toBeInTheDocument();
    expect(screen.getByText('15 watching')).toBeInTheDocument();
    expect(screen.getByText('Second Active Stream')).toBeInTheDocument();
    expect(screen.getByText('9 watching')).toBeInTheDocument();

    const videoPreview = container.querySelector('video');
    expect(videoPreview).toBeInTheDocument();
    expect(videoPreview?.getAttribute('src')).toBe(
      '/api/storage/files/users/u1/posts/videos/replay.mp4',
    );
    expect(screen.getByText('Replay')).toBeInTheDocument();
    expect(screen.getByText('Ended Without Recording')).toBeInTheDocument();
  });

  it('renders Live compact square tile inside ALL category without losing badges', () => {
    const liveEnded: UserGridPostItem = {
      ...baseItem,
      id: 'live_all',
      type: 'LIVE',
      thumbUrl: null,
      liveSession: {
        id: 'ls_all',
        hostId: 'u1',
        title: 'ALL View Live',
        status: 'ENDED',
        roomName: 'r_all',
        provider: 'livekit',
        thumbnailUrl: null,
        playbackUrl: 'ws://localhost:7880',
        recordingUrl: 'http://localhost:4000/api/storage/files/users/u1/posts/videos/replay.mp4',
        viewerCount: 0,
        peakViewerCount: 10,
        startedAt: '2026-10-05T10:00:00.000Z',
        endedAt: '2026-10-05T11:00:00.000Z',
      },
    };

    render(
      <ProfilePostsGrid
        items={[liveEnded]}
        category="ALL"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    const card = screen.getByTestId('profile-post-card-live_all');
    expect(card.className).toContain('aspect-square');
    expect(screen.getByText('ALL View Live')).toBeInTheDocument();
    expect(screen.getByText('Ended')).toBeInTheDocument();
    expect(screen.getByText('Replay')).toBeInTheDocument();
  });

  it('renders media-less Poll Reels and Text/Gradient Reels instead of blank placeholders', () => {
    const pollReel: UserGridPostItem = {
      ...baseItem,
      id: 'reel_poll',
      type: 'REEL',
      thumbUrl: null,
      mediaCount: 0,
      caption: null,
      background: {
        type: 'gradient',
        value: 'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
      },
      poll: {
        id: 'rp1',
        postId: 'reel_poll',
        question: 'tallest building ? for reel',
        expiresAt: null,
        isClosed: false,
        totalVotes: 1,
        options: [
          { id: 'o1', text: 'eiffel tower', order: 0, voteCount: 1 },
          { id: 'o2', text: 'Burj khalifa', order: 1, voteCount: 0 },
        ],
        userVotedOptionId: null,
      },
    };

    const textReel: UserGridPostItem = {
      ...baseItem,
      id: 'reel_text',
      type: 'REEL',
      thumbUrl: null,
      mediaCount: 0,
      caption: 'how your reels going ?',
      background: {
        type: 'gradient',
        value: 'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
      },
      poll: null,
    };

    render(
      <ProfilePostsGrid
        items={[pollReel, textReel]}
        category="REEL"
        isLoading={false}
        isError={false}
        onFetchNextPage={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText('Reel Poll')).toBeInTheDocument();
    expect(screen.getByText('tallest building ? for reel')).toBeInTheDocument();
    expect(screen.getByText('eiffel tower')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('how your reels going ?')).toBeInTheDocument();
  });
});
