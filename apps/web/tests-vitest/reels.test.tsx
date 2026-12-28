// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ReelsFeedClient } from '@/components/reels/reels-feed-client';
import { formatReelCount, INITIAL_REELS } from '@/lib/reels-data';
import { api } from '@/lib/api-client';
import type { FeedPostDto } from '@social/types';

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    fill: _fill,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    priority?: boolean;
    fill?: boolean;
  }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

function makeFeedPostDto(id: string, username: string): FeedPostDto {
  return {
    id,
    author: {
      id: `user-${id}`,
      username,
      displayName: username,
      avatarUrl: '/images/avatars/avatar-rosy.jpg',
      isVerified: false,
      isFollowing: false,
    },
    type: 'REEL',
    caption: `Reel caption ${id}`,
    media: [
      {
        id: `m-${id}`,
        url: `/videos/${id}.mp4`,
        type: 'VIDEO',
      },
    ],
    likeCount: 10,
    commentCount: 2,
    shareCount: 0,
    likedByMe: false,
    savedByMe: false,
    createdAt: new Date().toISOString(),
  } as unknown as FeedPostDto;
}

describe('Reels Page & Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(api.feed, 'getFeed').mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });
  });

  it('formats reel engagement counts cleanly', () => {
    expect(formatReelCount(51)).toBe('51');
    expect(formatReelCount(823_000)).toBe('823k');
    expect(formatReelCount(1_500_000)).toBe('1.5m');
    expect(formatReelCount(2_000_000)).toBe('2m');
  });

  it('renders the Reels header, camera link, creator metadata, and action rail', () => {
    render(<ReelsFeedClient initialReels={INITIAL_REELS} />);

    expect(screen.getByRole('heading', { name: 'Reels' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create new reel' })).toHaveAttribute(
      'href',
      '/create?tab=reels',
    );
    expect(screen.getByText('eloears')).toBeInTheDocument();
    expect(screen.getByText('823k')).toBeInTheDocument();
    expect(screen.getByText('51')).toBeInTheDocument();
    expect(screen.getByText('Wiz Kid · Essence (feat. Tems)')).toBeInTheDocument();
  });

  it('toggles like, follow, and caption expansion on the active reel', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    const likeBtn = screen.getByRole('button', { name: 'Like reel' });
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(likeBtn);
    expect(screen.getByRole('button', { name: 'Unlike reel' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const followBtn = screen.getByRole('button', { name: 'Follow' });
    expect(followBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(followBtn);
    expect(screen.getByRole('button', { name: 'Following' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const moreBtn = screen.getByRole('button', { name: '...more' });
    fireEvent.click(moreBtn);
    expect(screen.getByRole('button', { name: 'less' })).toBeInTheDocument();
  });

  it('opens the comments drawer and posts a new comment', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Comments (51)' }));
    expect(screen.getByRole('dialog', { name: 'Reel comments' })).toBeInTheDocument();
    expect(screen.getByText('Comments (51)')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('Add a comment for @eloears...');
    fireEvent.change(input, { target: { value: 'Love this warm minimal shot!' } });
    fireEvent.submit(input.closest('form')!);

    expect(screen.getByText('Love this warm minimal shot!')).toBeInTheDocument();
    expect(screen.getByText('Comments (52)')).toBeInTheDocument();
  });

  it('opens the more options sheet and removes a reel via Not interested', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: 'More reel options' }));
    expect(screen.getByRole('dialog', { name: 'Reel options' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Not interested' }));
    expect(screen.getByText('No more reels right now')).toBeInTheDocument();
  });

  it('docks comments as a side panel on xl+ viewports (1280px+)', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(min-width: 1280px)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

      fireEvent.click(screen.getByRole('button', { name: 'Comments (51)' }));
      expect(screen.getByRole('complementary', { name: 'Reel comments' })).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Reel comments' })).not.toBeInTheDocument();

      const input = screen.getByPlaceholderText('Add a comment for @eloears...');
      fireEvent.change(input, { target: { value: 'Great desktop layout!' } });
      fireEvent.submit(input.closest('form')!);

      expect(screen.getByText('Great desktop layout!')).toBeInTheDocument();
      expect(screen.getByText('Comments (52)')).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('stops the previous video reel when navigating to the next reel and on unmount', () => {
    const videoReels = [
      { ...INITIAL_REELS[0], id: 'v-1', mediaType: 'video' as const, mediaUrl: '/videos/one.mp4' },
      { ...INITIAL_REELS[1], id: 'v-2', mediaType: 'video' as const, mediaUrl: '/videos/two.mp4' },
    ];

    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
    const originalScrollTo = HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollTo = vi.fn();

    try {
      const { container, unmount } = render(<ReelsFeedClient initialReels={videoReels} />);
      const videos = container.querySelectorAll('video');
      expect(videos).toHaveLength(2);

      // Unmute audio first
      fireEvent.click(screen.getByRole('button', { name: 'Unmute audio' }));
      expect(videos[0].muted).toBe(false);
      expect(videos[1].muted).toBe(true);

      playSpy.mockClear();
      pauseSpy.mockClear();

      // Navigate to next reel via Next reel button
      fireEvent.click(screen.getByRole('button', { name: 'Next reel' }));
      expect(pauseSpy).toHaveBeenCalled();
      expect(videos[0].muted).toBe(true);
      expect(videos[1].muted).toBe(false);

      // Unmount stops active reel audio/video
      pauseSpy.mockClear();
      unmount();
      expect(pauseSpy).toHaveBeenCalled();
      expect(videos[1].muted).toBe(true);
    } finally {
      playSpy.mockRestore();
      pauseSpy.mockRestore();
      HTMLElement.prototype.scrollTo = originalScrollTo;
    }
  });

  it('shows error state and retries when initial fetch fails with empty reels', async () => {
    const getFeedSpy = vi
      .spyOn(api.feed, 'getFeed')
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'NETWORK_ERROR', message: 'Offline right now' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [makeFeedPostDto('r-100', 'freshcreator')],
          hasMore: false,
        },
      });

    render(<ReelsFeedClient initialReels={[]} />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Offline right now')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('freshcreator')).toBeInTheDocument();
    expect(getFeedSpy).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight feed request when component unmounts', () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(api.feed, 'getFeed').mockImplementation((_params, options) => {
      capturedSignal = options?.signal;
      return new Promise(() => {});
    });

    const { unmount } = render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal!.aborted).toBe(false);

    unmount();
    expect(capturedSignal!.aborted).toBe(true);
  });

  it('shows non-blocking retry banner when refresh fails with existing fallback reels', async () => {
    vi.spyOn(api.feed, 'getFeed').mockResolvedValueOnce({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Server busy' },
    });

    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    // Fallback reel stays visible while banner offers Retry
    expect(screen.getByText('eloears')).toBeInTheDocument();
    expect(await screen.findByText('Server busy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('loads next page with cursor and deduplicates items', async () => {
    const getFeedSpy = vi
      .spyOn(api.feed, 'getFeed')
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [
            makeFeedPostDto('p-1', 'creatorone'),
            makeFeedPostDto('p-2', 'creatortwo'),
          ],
          nextCursor: 'cursor-page-2',
          hasMore: true,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [
            makeFeedPostDto('p-2', 'creatortwo'), // duplicate should be ignored
            makeFeedPostDto('p-3', 'creatorthree'),
          ],
          hasMore: false,
        },
      });

    render(<ReelsFeedClient initialReels={[]} />);

    await waitFor(() => {
      expect(getFeedSpy).toHaveBeenCalledWith(
        { type: 'REEL', limit: 20, cursor: 'cursor-page-2' },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await screen.findByText('creatorthree')).toBeInTheDocument();
    expect(screen.getAllByText('creatortwo')).toHaveLength(1);
  });

  it('aborts prior request and refreshes on social:content-published event', async () => {
    const signals: AbortSignal[] = [];
    vi.spyOn(api.feed, 'getFeed').mockImplementation((_params, options) => {
      if (options?.signal) signals.push(options.signal);
      // Keep the first request in-flight so we can verify it is aborted on refresh.
      if (signals.length === 1) {
        return new Promise(() => {});
      }
      return Promise.resolve({
        success: true,
        data: {
          items: [makeFeedPostDto(`r-${signals.length}`, `author${signals.length}`)],
          hasMore: false,
        },
      });
    });

    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('social:content-published', { detail: { kind: 'reel' } }),
      );
    });

    expect(signals.length).toBeGreaterThanOrEqual(2);
    expect(signals[0].aborted).toBe(true);
    expect(await screen.findByText('author2')).toBeInTheDocument();
  });
});
