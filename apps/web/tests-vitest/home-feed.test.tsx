// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type { FeedPostDto } from '@social/types';
import { HomeFeedClient } from '@/components/home-feed-client';
import { api } from '@/lib/api-client';

let mockAuthState: {
  user: {
    id: string;
    username: string;
    name?: string | null;
    avatarUrl?: string | null;
  } | null;
  isLoading: boolean;
} = {
  user: {
    id: 'user-owner',
    username: 'owneruser',
    name: 'Owner User',
    avatarUrl: '/avatar.png',
  },
  isLoading: false,
};

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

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
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean; fill?: boolean }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/providers/socket-provider', () => ({
  useSocket: () => ({ socket: null, isConnected: false }),
}));

// IntersectionObserver mock for one-at-a-time REEL playback
type IOEntry = { target: Element; isIntersecting: boolean; intersectionRatio: number };
const observerInstances: Array<{
  callback: (entries: IOEntry[]) => void;
  targets: Element[];
}> = [];

class MockIntersectionObserver {
  private record: { callback: (entries: IOEntry[]) => void; targets: Element[] };
  constructor(callback: (entries: IOEntry[]) => void) {
    this.record = { callback, targets: [] };
    observerInstances.push(this.record);
  }
  observe(el: Element) {
    this.record.targets.push(el);
  }
  unobserve() {}
  disconnect() {
    this.record.targets = [];
  }
}

function makeFeedPostDto(overrides: Partial<FeedPostDto> = {}): FeedPostDto {
  return {
    id: 'p1',
    authorId: 'user-other',
    author: {
      id: 'user-other',
      username: 'alice',
      displayName: 'Alice',
      avatarUrl: '/avatar.png',
      isVerified: true,
      location: 'NYC',
      isFollowing: false,
    },
    type: 'TEXT',
    visibility: 'PUBLIC',
    caption: 'Hello mixed feed!',
    location: 'NYC',
    tags: ['#hello'],
    media: [],
    processingStatus: 'READY',
    likeCount: 5,
    commentCount: 0,
    shareCount: 0,
    viewCount: 10,
    likedByMe: false,
    savedByMe: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('HomeFeedClient & PostCard M4 Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    observerInstances.length = 0;
    (globalThis as any).IntersectionObserver = MockIntersectionObserver;
    mockAuthState = {
      user: {
        id: 'user-owner',
        username: 'owneruser',
        name: 'Owner User',
        avatarUrl: '/avatar.png',
      },
      isLoading: false,
    };
    vi.spyOn(api.stories, 'getFeed').mockResolvedValue({ success: true, data: [] });
    vi.spyOn(api.live, 'getActive').mockResolvedValue({ success: true, data: [] });
  });

  it('renders error state with Retry button on API failure and recovers on Retry (no INITIAL_POSTS)', async () => {
    const getFeedSpy = vi
      .spyOn(api.feed, 'getFeed')
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'SERVER_ERROR', message: 'Backend unavailable' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { items: [], hasMore: false },
      });

    render(<HomeFeedClient hasSessionCookie={true} />);

    expect(await screen.findByTestId('feed-error-state')).toBeTruthy();
    expect(screen.getByText('Backend unavailable')).toBeTruthy();
    expect(screen.queryByText(/oliviamartinez/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByTestId('feed-empty-state')).toBeTruthy();
    expect(getFeedSpy).toHaveBeenCalledTimes(2);
  });

  it('does not call tab=following API when logged out', async () => {
    mockAuthState = { user: null, isLoading: false };
    const getFeedSpy = vi.spyOn(api.feed, 'getFeed').mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });

    render(<HomeFeedClient hasSessionCookie={false} />);
    await waitFor(() => expect(getFeedSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Following' }));

    expect(await screen.findByText('Sign in for Following')).toBeTruthy();
    expect(getFeedSpy).toHaveBeenCalledTimes(1);
    expect(getFeedSpy).not.toHaveBeenCalledWith(expect.objectContaining({ tab: 'following' }));
  });

  it('renders TEXT, open & closed POLL with ARIA labels, owner-only PROCESSING badge, and plays 1 REEL at a time', async () => {
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});

    const textPost = makeFeedPostDto({
      id: 'post-text',
      type: 'TEXT',
      caption: 'Thought of the day from backend',
    });

    const openPollPost = makeFeedPostDto({
      id: 'post-poll-open',
      type: 'POLL',
      caption: '',
      poll: {
        id: 'poll-1',
        postId: 'post-poll-open',
        question: 'Best drink?',
        isClosed: false,
        expiresAt: null,
        totalVotes: 2,
        userVotedOptionId: null,
        options: [
          { id: 'opt-a', text: 'Coffee', order: 0, voteCount: 1 },
          { id: 'opt-b', text: 'Tea', order: 1, voteCount: 1 },
        ],
      },
    });

    const closedPollPost = makeFeedPostDto({
      id: 'post-poll-closed',
      type: 'POLL',
      caption: '',
      poll: {
        id: 'poll-2',
        postId: 'post-poll-closed',
        question: 'Expired Poll?',
        isClosed: true,
        expiresAt: new Date(Date.now() - 10000).toISOString(),
        totalVotes: 4,
        userVotedOptionId: null,
        options: [
          { id: 'opt-c1', text: 'Yes', order: 0, voteCount: 3 },
          { id: 'opt-c2', text: 'No', order: 1, voteCount: 1 },
        ],
      },
    });

    const ownerProcessingReel = makeFeedPostDto({
      id: 'reel-owner-proc',
      authorId: 'user-owner',
      type: 'REEL',
      processingStatus: 'PROCESSING',
      media: [
        {
          id: 'm-proc',
          url: '/raw.mp4',
          type: 'VIDEO',
          processingStatus: 'PROCESSING',
          order: 0,
        },
      ],
    });

    const otherReadyReel = makeFeedPostDto({
      id: 'reel-other-ready',
      authorId: 'user-other',
      type: 'REEL',
      processingStatus: 'READY',
      caption: 'Other reel',
      media: [
        {
          id: 'm-other',
          url: '/other.mp4',
          thumbnailUrl: '/other-poster.jpg',
          type: 'VIDEO',
          processingStatus: 'READY',
          order: 0,
        },
      ],
    });

    const secondReadyReel = makeFeedPostDto({
      id: 'reel-second-ready',
      authorId: 'user-third',
      type: 'REEL',
      processingStatus: 'READY',
      caption: 'Second reel',
      media: [
        {
          id: 'm-second',
          url: '/second.mp4',
          thumbnailUrl: '/second-poster.jpg',
          type: 'VIDEO',
          processingStatus: 'READY',
          order: 0,
        },
      ],
    });

    vi.spyOn(api.feed, 'getFeed').mockResolvedValue({
      success: true,
      data: {
        items: [
          textPost,
          openPollPost,
          closedPollPost,
          ownerProcessingReel,
          otherReadyReel,
          secondReadyReel,
        ],
        hasMore: false,
      },
    });

    const voteSpy = vi.spyOn(api.posts, 'votePoll').mockResolvedValue({
      success: true,
      data: {
        ...openPollPost.poll!,
        totalVotes: 3,
        userVotedOptionId: 'opt-a',
        options: [
          { id: 'opt-a', text: 'Coffee', order: 0, voteCount: 2 },
          { id: 'opt-b', text: 'Tea', order: 1, voteCount: 1 },
        ],
      },
    });

    render(<HomeFeedClient hasSessionCookie={true} />);

    expect(await screen.findByText('Thought of the day from backend')).toBeTruthy();

    // Owner sees Processing... badge; non-owner ready/failed has no owner badge
    expect(screen.getByTestId('owner-status-badge-reel-owner-proc')).toBeTruthy();
    expect(screen.queryByTestId('owner-status-badge-reel-other-ready')).toBeNull();

    // Closed poll has Closed state and disabled option buttons with ARIA labels
    expect(screen.getByText('Closed')).toBeTruthy();
    const closedOptBtn = screen.getByRole('button', {
      name: /Poll option Yes: 75% \(3 votes\)/i,
    }) as HTMLButtonElement;
    expect(closedOptBtn.disabled).toBe(true);

    // Vote on open poll via ARIA-labeled button
    const coffeeBtn = screen.getByRole('button', { name: 'Vote for Coffee' });
    fireEvent.click(coffeeBtn);
    await waitFor(() => expect(voteSpy).toHaveBeenCalledWith('post-poll-open', 'opt-a'));
    expect(await screen.findByText('3 votes')).toBeTruthy();

    // Video preload="metadata" + poster attribute check
    const videos = document.querySelectorAll('video');
    expect(videos.length).toBe(2);
    expect(videos[0].getAttribute('preload')).toBe('metadata');
    expect(videos[0].getAttribute('poster')).toBe('/other-poster.jpg');

    // Simulate both ready reels becoming visible; only one plays at a time
    const readyObservers = observerInstances.filter((obs) =>
      obs.targets.some((t) => t.closest('[data-testid="post-card-reel-other-ready"]') || t.closest('[data-testid="post-card-reel-second-ready"]')),
    );
    expect(readyObservers.length).toBeGreaterThanOrEqual(2);

    playSpy.mockClear();
    pauseSpy.mockClear();

    await act(async () => {
      for (const obs of readyObservers) {
        if (obs.targets[0]) {
          obs.callback([{ target: obs.targets[0], isIntersecting: true, intersectionRatio: 0.8 }]);
        }
      }
    });

    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('hides Live Now strip when nobody is live and renders it above Stories when active lives exist', async () => {
    const getActiveSpy = vi.spyOn(api.live, 'getActive').mockResolvedValueOnce({
      success: true,
      data: [],
    });
    vi.spyOn(api.feed, 'getFeed').mockResolvedValue({
      success: true,
      data: { items: [], hasMore: false },
    });

    const { unmount } = render(<HomeFeedClient hasSessionCookie={true} />);
    await waitFor(() => expect(getActiveSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('live-now-strip')).toBeNull();
    unmount();

    getActiveSpy.mockResolvedValueOnce({
      success: true,
      data: [
        {
          id: 'live-1',
          hostId: 'host-1',
          host: {
            id: 'host-1',
            username: 'livecreator',
            displayName: 'Live Creator',
            avatarUrl: '/avatar.png',
            isVerified: true,
          },
          title: 'Live Studio Session',
          status: 'LIVE',
          roomName: 'live_host-1_123',
          provider: 'mock',
          viewerCount: 9,
          peakViewerCount: 9,
          startedAt: new Date().toISOString(),
          endedAt: null,
        },
      ],
    });
    vi.spyOn(api.live, 'getComments').mockResolvedValue({ success: true, data: [] });

    render(<HomeFeedClient hasSessionCookie={true} />);
    const strip = await screen.findByTestId('live-now-strip');
    expect(strip).toBeTruthy();
    expect(screen.getByText('9 watching')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Join @livecreator live stream/i }));
    expect(await screen.findByText('Live Stream Active (Mock Provider)')).toBeTruthy();
  });

  it('submits a post report via api.reports.create from PostCard menu', async () => {
    vi.spyOn(api.feed, 'getFeed').mockResolvedValue({
      success: true,
      data: {
        items: [makeFeedPostDto({ id: 'post-rep-1', type: 'TEXT', caption: 'Reportable post' })],
        hasMore: false,
      },
    });
    const reportSpy = vi.spyOn(api.reports, 'create').mockResolvedValue({
      success: true,
      data: {
        id: 'rep-1',
        reporterId: 'user-owner',
        targetType: 'POST',
        targetId: 'post-rep-1',
        reason: 'Spam link',
        status: 'PENDING',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    render(<HomeFeedClient hasSessionCookie={true} />);
    await screen.findByText('Reportable post');

    fireEvent.click(screen.getByRole('button', { name: 'Post actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Report Content/i }));

    const textarea = await screen.findByLabelText(/Reason for reporting/i);
    fireEvent.change(textarea, { target: { value: 'Spam link' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    await waitFor(() =>
      expect(reportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: 'POST',
          targetId: 'post-rep-1',
          reason: 'Spam link',
        }),
      ),
    );
  });
});
