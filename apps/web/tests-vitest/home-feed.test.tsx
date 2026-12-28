// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FeedPostDto } from '@social/types';

function render(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}
import { HomeFeedClient } from '@/components/home-feed-client';
import { api } from '@/lib/api-client';
import * as eventsTracker from '@/lib/events-tracker';
import { formatLiveEndedTimestamp } from '@/types/post';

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

const { mockSubscribeToLiveKitRoom } = vi.hoisted(() => ({
  mockSubscribeToLiveKitRoom: vi.fn(),
}));

vi.mock('@/lib/livekit-browser', () => ({
  subscribeToLiveKitRoom: mockSubscribeToLiveKitRoom,
}));

  vi.mock('@/providers/socket-provider', () => ({
    useSocket: () => ({ socket: mockSocket, isConnected: Boolean(mockSocket) }),
  }));

  vi.mock('@/providers/message-request-provider', () => ({
    useMessageRequests: () => ({
      acceptedChats: [],
      isLoadingConversations: false,
      conversationsError: null,
      refreshConversations: vi.fn(),
      getPeerForChat: () => undefined,
      sharePostToChats: vi.fn().mockResolvedValue({ sent: [], failed: [] }),
    }),
  }));

  function mockNextBatchResponse(items: FeedPostDto[], hasMore = false) {
    return vi.spyOn(api.feed, 'getNextBatch').mockResolvedValue({
      success: true,
      data: {
        items,
        hasMore,
        batchId: null,
        exhaustionLevel: 'NONE',
        exhaustion: {
          type: 'NONE',
          level: 'NONE',
          surface: 'HOME',
          feedType: 'ALL',
          batchId: null,
          message: '',
          exhaustedTopics: [],
          exhaustedHashtags: [],
          remainingRelatedCount: items.length,
          remainingPoolCount: items.length,
          remainingEligibleCount: items.length,
          canContinueWithRemaining: false,
        },
        configId: 'home',
        configVersion: 1,
      },
    });
  }

const socketHandlers = new Map<string, Set<(payload: any) => void>>();
const mockSocket = {
  on: vi.fn((event: string, cb: (payload: any) => void) => {
    if (!socketHandlers.has(event)) socketHandlers.set(event, new Set());
    socketHandlers.get(event)!.add(cb);
  }),
  off: vi.fn((event: string, cb: (payload: any) => void) => {
    socketHandlers.get(event)?.delete(cb);
  }),
  emit: vi.fn(),
};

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
    const getNextBatchSpy = vi
      .spyOn(api.feed, 'getNextBatch')
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'SERVER_ERROR', message: 'Backend unavailable' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [],
          hasMore: false,
          batchId: null,
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: null,
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 0,
            remainingEligibleCount: 0,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      });

    render(<HomeFeedClient hasSessionCookie={true} />);

    expect(await screen.findByTestId('feed-error-state')).toBeTruthy();
    expect(screen.getByText('Backend unavailable')).toBeTruthy();
    expect(screen.queryByText(/oliviamartinez/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByTestId('feed-empty-state')).toBeTruthy();
    expect(getNextBatchSpy).toHaveBeenCalledTimes(2);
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

    const getNextBatchSpy = vi
      .spyOn(api.feed, 'getNextBatch')
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [textPost, openPollPost, closedPollPost],
          hasMore: true,
          batchId: 'b1',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b1',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 3,
            remainingPoolCount: 3,
            remainingEligibleCount: 3,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [ownerProcessingReel, otherReadyReel, secondReadyReel],
          hasMore: false,
          batchId: 'b2',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b2',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 0,
            remainingEligibleCount: 0,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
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
    expect(getNextBatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'HOME', limit: 3, triggerReason: 'INITIAL' }),
      expect.anything(),
    );

    // Load second batch of 3 posts (reels)
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    await waitFor(() => expect(getNextBatchSpy).toHaveBeenCalledTimes(2));
    expect(getNextBatchSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ surface: 'HOME', limit: 3, triggerReason: 'PAGINATION' }),
      undefined,
    );
    await screen.findByTestId('owner-status-badge-reel-owner-proc');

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

    // User can change their vote after voting on an open poll
    voteSpy.mockResolvedValueOnce({
      success: true,
      data: {
        ...openPollPost.poll!,
        totalVotes: 3,
        userVotedOptionId: 'opt-b',
        options: [
          { id: 'opt-a', text: 'Coffee', order: 0, voteCount: 1 },
          { id: 'opt-b', text: 'Tea', order: 1, voteCount: 2 },
        ],
      },
    });
    const changeToTeaBtn = screen.getByRole('button', {
      name: /Poll option Tea: 33% \(1 votes\), click to change vote/i,
    }) as HTMLButtonElement;
    expect(changeToTeaBtn.disabled).toBe(false);
    fireEvent.click(changeToTeaBtn);
    await waitFor(() => expect(voteSpy).toHaveBeenCalledWith('post-poll-open', 'opt-b'));
    expect(
      await screen.findByRole('button', {
        name: /Poll option Tea: 67% \(2 votes\), selected/i,
      }),
    ).toBeTruthy();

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
    mockNextBatchResponse([]);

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
    mockNextBatchResponse([
      makeFeedPostDto({ id: 'post-rep-1', type: 'TEXT', caption: 'Reportable post' }),
    ]);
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

  it('renders active and ended LIVE stream posts with LIVE badge and Ended at [Time] · [Date]', async () => {
    const endedAtIso = '2026-12-17T12:30:00.000Z';
    const expectedEndedText = formatLiveEndedTimestamp(endedAtIso)!;

    mockNextBatchResponse([
      makeFeedPostDto({
        id: 'post-live-active',
        type: 'LIVE',
        caption: 'Morning Jam Session',
        liveSession: {
          id: 'live-active-1',
          hostId: 'user-other',
          title: 'Morning Jam Session',
          status: 'LIVE',
          roomName: 'live_room_1',
          provider: 'mock',
          thumbnailUrl: null,
          viewerCount: 12,
          peakViewerCount: 12,
          startedAt: '2026-12-17T12:00:00.000Z',
          endedAt: null,
        },
      }),
      makeFeedPostDto({
        id: 'post-live-ended',
        type: 'LIVE',
        caption: 'Afternoon Q&A',
        liveSession: {
          id: 'live-ended-1',
          hostId: 'user-other',
          title: 'Afternoon Q&A',
          status: 'ENDED',
          roomName: 'live_room_2',
          provider: 'mock',
          thumbnailUrl: null,
          viewerCount: 0,
          peakViewerCount: 40,
          startedAt: '2026-12-17T11:00:00.000Z',
          endedAt: endedAtIso,
        },
      }),
    ]);

    render(<HomeFeedClient hasSessionCookie={true} />);

    // Active live post
    const activeBadge = await screen.findByTestId('post-live-badge-post-live-active');
    expect(activeBadge.textContent).toContain('LIVE');
    expect(screen.getByText(/Streaming now · 12 watching/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Watch Live' })).toBeTruthy();

    // Ended live post retains LIVE badge and shows Ended at [Time] · [Date]
    const endedBadge = screen.getByTestId('post-live-badge-post-live-ended');
    expect(endedBadge.textContent).toContain('LIVE');
    const endedTimestampEl = screen.getByTestId('post-live-ended-at-post-live-ended');
    expect(endedTimestampEl.textContent).toBe(expectedEndedText);
    expect(endedTimestampEl.textContent).toMatch(/^Ended at .+ · .+$/);
  });

  it('transitions a LIVE post from active to ended via Socket.IO without creating duplicates', async () => {
    socketHandlers.clear();
    mockNextBatchResponse([]);

    render(<HomeFeedClient hasSessionCookie={true} />);
    await waitFor(() => expect(socketHandlers.has('live:started')).toBe(true));

    const liveSessionPayload = {
      id: 'live-rt-1',
      postId: 'post-rt-1',
      hostId: 'user-other',
      host: {
        id: 'user-other',
        username: 'alice',
        displayName: 'Alice',
        avatarUrl: '/avatar.png',
        isVerified: true,
      },
      title: 'Realtime Stream',
      status: 'LIVE',
      roomName: 'live_rt_room',
      provider: 'mock',
      thumbnailUrl: null,
      viewerCount: 3,
      peakViewerCount: 3,
      startedAt: '2026-12-17T12:00:00.000Z',
      endedAt: null,
    };

    act(() => {
      socketHandlers.get('live:started')?.forEach((cb) => cb(liveSessionPayload));
      // Emit duplicate LIVE_STARTED to verify deduplication
      socketHandlers.get('live:started')?.forEach((cb) => cb(liveSessionPayload));
    });

    expect(await screen.findAllByTestId('post-card-post-rt-1')).toHaveLength(1);
    expect(screen.getByTestId('post-live-badge-post-rt-1').textContent).toContain('LIVE');

    const endedAtIso = '2026-12-17T12:45:00.000Z';
    act(() => {
      socketHandlers
        .get('live:ended')
        ?.forEach((cb) => cb({ id: 'live-rt-1', endedAt: endedAtIso }));
    });

    const endedTimestampEl = await screen.findByTestId('post-live-ended-at-post-rt-1');
    expect(endedTimestampEl.textContent).toBe(formatLiveEndedTimestamp(endedAtIso));
    expect(screen.getByTestId('post-live-badge-post-rt-1').textContent).toContain('LIVE');
  });

  it('plays inline LiveKit video inside active LIVE post and displays replay video when recordingUrl is persisted', async () => {
    const disconnectSpy = vi.fn().mockResolvedValue(undefined);
    const setMutedSpy = vi.fn();
    mockSubscribeToLiveKitRoom.mockImplementation(async ({ onTrackReady }: any) => {
      onTrackReady?.();
      return { disconnect: disconnectSpy, setMuted: setMutedSpy };
    });

    const getTokenSpy = vi.spyOn(api.live, 'getToken').mockResolvedValue({
      success: true,
      data: {
        liveId: 'live-lk-1',
        roomName: 'live_lk_room',
        provider: 'livekit',
        livekitUrl: 'ws://localhost:7880',
        token: 'lk-viewer-token',
      },
    });

    const replayUrl = 'http://localhost:4000/api/storage/files/users/u1/posts/videos/replay.webm';
    const endedAtIso = '2026-12-17T13:00:00.000Z';

    mockNextBatchResponse([
      makeFeedPostDto({
        id: 'post-lk-active',
        type: 'LIVE',
        caption: 'LiveKit Inline Stream',
        liveSession: {
          id: 'live-lk-1',
          hostId: 'user-other',
          title: 'LiveKit Inline Stream',
          status: 'LIVE',
          roomName: 'live_lk_room',
          provider: 'livekit',
          thumbnailUrl: null,
          playbackUrl: 'ws://localhost:7880',
          recordingUrl: null,
          viewerCount: 5,
          peakViewerCount: 5,
          startedAt: '2026-12-17T12:50:00.000Z',
          endedAt: null,
        },
      }),
      makeFeedPostDto({
        id: 'post-lk-replay',
        type: 'LIVE',
        caption: 'Recorded Live Replay',
        liveSession: {
          id: 'live-lk-2',
          hostId: 'user-other',
          title: 'Recorded Live Replay',
          status: 'ENDED',
          roomName: 'live_lk_room_2',
          provider: 'livekit',
          thumbnailUrl: null,
          playbackUrl: 'ws://localhost:7880',
          recordingUrl: replayUrl,
          viewerCount: 0,
          peakViewerCount: 22,
          startedAt: '2026-12-17T12:00:00.000Z',
          endedAt: endedAtIso,
        },
      }),
    ]);

    render(<HomeFeedClient hasSessionCookie={true} />);

    // Inline LiveKit video element is rendered and connected directly inside the feed post
    const liveVideo = await screen.findByTestId('post-live-video-post-lk-active');
    expect(liveVideo.tagName).toBe('VIDEO');
    await waitFor(() => expect(getTokenSpy).toHaveBeenCalledWith('live-lk-1'));
    await waitFor(() => expect(mockSubscribeToLiveKitRoom).toHaveBeenCalled());

    // Mute/Unmute control works inline
    const unmuteBtn = screen.getByRole('button', { name: 'Unmute live stream' });
    fireEvent.click(unmuteBtn);
    expect(setMutedSpy).toHaveBeenCalledWith(false);

    // Ended post with recordingUrl renders inline replay <video> and Ended at [Time] · [Date]
    const replayVideo = screen.getByTestId('post-live-replay-post-lk-replay') as HTMLVideoElement;
    expect(replayVideo.tagName).toBe('VIDEO');
    expect(replayVideo.getAttribute('src')).toBe(replayUrl);
    expect(screen.getByTestId('post-live-ended-at-post-lk-replay').textContent).toBe(
      formatLiveEndedTimestamp(endedAtIso),
    );
  });

  it('optimistically updates author follower count on follow/unfollow and rolls back on failure', async () => {
    const post = makeFeedPostDto({
      id: 'post-follow-sync',
      author: {
        id: 'user-alice',
        username: 'alice',
        displayName: 'Alice',
        avatarUrl: '/avatar.png',
        isVerified: true,
        location: 'NYC',
        isFollowing: false,
        followerCount: 10,
      },
    });

    mockNextBatchResponse([post]);

    const followSpy = vi.spyOn(api.users, 'follow').mockResolvedValueOnce({
      success: true,
      data: {
        status: 'FOLLOWING',
        relationship: { isFollowing: true, requested: false },
        followerCount: 11,
      },
    });

    const unfollowSpy = vi.spyOn(api.users, 'unfollow').mockResolvedValueOnce({
      success: false,
      error: { code: 'ERR', message: 'Failed to unfollow' },
    });

    render(<HomeFeedClient hasSessionCookie={true} />);

    expect(await screen.findByTestId('post-author-followers-post-follow-sync')).toBeTruthy();
    expect(screen.getByTestId('post-author-followers-post-follow-sync').textContent).toBe(
      '10 followers',
    );

    const postCard = screen.getByTestId('post-card-post-follow-sync');
    const followBtn = within(postCard).getByRole('button', { name: '+ Follow' });
    fireEvent.click(followBtn);

    await waitFor(() => {
      expect(screen.getByTestId('post-author-followers-post-follow-sync').textContent).toBe(
        '11 followers',
      );
      expect(within(postCard).getByRole('button', { name: 'Following' })).toBeTruthy();
    });
    expect(followSpy).toHaveBeenCalledWith('alice');

    // Attempt unfollow that fails -> rolls back to Following and 11 followers
    fireEvent.click(within(postCard).getByRole('button', { name: 'Following' }));

    await waitFor(() => expect(unfollowSpy).toHaveBeenCalledWith('alice'));
    await waitFor(() => {
      expect(screen.getByTestId('post-author-followers-post-follow-sync').textContent).toBe(
        '11 followers',
      );
      expect(within(postCard).getByRole('button', { name: 'Following' })).toBeTruthy();
    });
  });

  it('uses limit=3 for initial/pagination/continue and defers INTEREST_SHIFT until next batch is needed', async () => {
    let rerankCb: (() => void) | null = null;
    vi.spyOn(eventsTracker, 'onRerankSuggested').mockImplementation((cb) => {
      rerankCb = cb;
      return () => {
        rerankCb = null;
      };
    });

    const p1 = makeFeedPostDto({ id: 'p1', caption: 'Post one' });
    const p2 = makeFeedPostDto({ id: 'p2', caption: 'Post two' });
    const p3 = makeFeedPostDto({ id: 'p3', caption: 'Post three' });
    const p4 = makeFeedPostDto({ id: 'p4', caption: 'Post four' });
    const p5 = makeFeedPostDto({ id: 'p5', caption: 'Post five' });
    const p6 = makeFeedPostDto({ id: 'p6', caption: 'Post six' });
    const p7 = makeFeedPostDto({ id: 'p7', caption: 'Remaining seven' });

    const getNextBatchSpy = vi
      .spyOn(api.feed, 'getNextBatch')
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [p1, p2, p3],
          hasMore: true,
          batchId: 'b1',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b1',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 3,
            remainingPoolCount: 3,
            remainingEligibleCount: 4,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [p4, p5, p6],
          hasMore: false,
          batchId: 'b2',
          exhaustionLevel: 'CANDIDATE_POOL_LOW',
          exhaustion: {
            type: 'RELATED_CONTENT_FINISHED',
            level: 'CANDIDATE_POOL_LOW',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b2',
            message: 'Related finished',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 1,
            remainingEligibleCount: 1,
            canContinueWithRemaining: true,
          },
          configId: 'home',
          configVersion: 1,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [p7],
          hasMore: false,
          batchId: 'b3',
          exhaustionLevel: 'GLOBAL_EXHAUSTED',
          exhaustion: {
            type: 'ALL_CONTENT_FINISHED',
            level: 'GLOBAL_EXHAUSTED',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b3',
            message: 'All done',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 0,
            remainingEligibleCount: 0,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      });

    render(<HomeFeedClient hasSessionCookie={true} />);
    await screen.findByText('Post one');
    expect(getNextBatchSpy).toHaveBeenCalledTimes(1);
    expect(getNextBatchSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ limit: 3, surface: 'HOME', triggerReason: 'INITIAL', batchIndex: 0 }),
      expect.anything(),
    );

    // Signal INTEREST_SHIFT while user hasn't requested next batch -> must NOT fetch eagerly
    act(() => {
      rerankCb?.();
    });
    expect(getNextBatchSpy).toHaveBeenCalledTimes(1);

    // Next batch is requested -> uses INTEREST_SHIFT with limit=3 and preserves p1..p3
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    await screen.findByText('Post four');
    expect(getNextBatchSpy).toHaveBeenCalledTimes(2);
    expect(getNextBatchSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        limit: 3,
        surface: 'HOME',
        triggerReason: 'INTEREST_SHIFT',
        batchIndex: 1,
        excludePostIds: ['p1', 'p2', 'p3'],
      }),
      undefined,
    );
    expect(screen.getByText('Post one')).toBeTruthy();

    // Continue with remaining -> uses limit=3 and includeRemaining=true
    fireEvent.click(screen.getByRole('button', { name: /Continue with remaining contents/i }));
    await screen.findByText('Remaining seven');
    expect(getNextBatchSpy).toHaveBeenCalledTimes(3);
    expect(getNextBatchSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        limit: 3,
        surface: 'HOME',
        triggerReason: 'EXHAUSTION_EXPAND',
        includeRemaining: true,
        batchIndex: 2,
        excludePostIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
      }),
    );

    // ALL_CONTENT_FINISHED renders "Browse seen posts" which requests includeSeen=true
    const seenReplay = makeFeedPostDto({ id: 'p_seen_replay', caption: 'Seen replay post' });
    getNextBatchSpy.mockResolvedValueOnce({
      success: true,
      data: {
        items: [seenReplay],
        hasMore: false,
        batchId: 'b4',
        exhaustionLevel: 'NONE',
        exhaustion: {
          type: 'NONE',
          level: 'NONE',
          surface: 'HOME',
          feedType: 'ALL',
          batchId: 'b4',
          message: '',
          exhaustedTopics: [],
          exhaustedHashtags: [],
          remainingRelatedCount: 0,
          remainingPoolCount: 0,
          remainingEligibleCount: 0,
          canContinueWithRemaining: false,
        },
        configId: 'home',
        configVersion: 1,
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Browse seen posts/i }));
    await screen.findByText('Seen replay post');
    expect(getNextBatchSpy).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        limit: 3,
        surface: 'HOME',
        includeRemaining: true,
        includeSeen: true,
        batchIndex: 3,
      }),
    );
  });

  it('preserves displayed posts on pagination error without auto-retrying in a loop and keeps Home Reels filter at limit=15', async () => {
    const p1 = makeFeedPostDto({ id: 'e1', caption: 'Stay visible one' });
    const p2 = makeFeedPostDto({ id: 'e2', caption: 'Stay visible two' });
    const p3 = makeFeedPostDto({ id: 'e3', caption: 'Stay visible three' });
    const p4 = makeFeedPostDto({ id: 'e4', caption: 'Recovered four' });

    const getNextBatchSpy = vi
      .spyOn(api.feed, 'getNextBatch')
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [p1, p2, p3],
          hasMore: true,
          batchId: 'b1',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b1',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 1,
            remainingPoolCount: 1,
            remainingEligibleCount: 1,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      })
      .mockResolvedValueOnce({
        success: false,
        error: { code: 'TIMEOUT', message: 'Network hiccup' },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [p4],
          hasMore: false,
          batchId: 'b2',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'ALL',
            batchId: 'b2',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 0,
            remainingEligibleCount: 0,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          items: [],
          hasMore: false,
          batchId: 'br',
          exhaustionLevel: 'NONE',
          exhaustion: {
            type: 'NONE',
            level: 'NONE',
            surface: 'HOME',
            feedType: 'REEL',
            batchId: 'br',
            message: '',
            exhaustedTopics: [],
            exhaustedHashtags: [],
            remainingRelatedCount: 0,
            remainingPoolCount: 0,
            remainingEligibleCount: 0,
            canContinueWithRemaining: false,
          },
          configId: 'home',
          configVersion: 1,
        },
      });

    render(<HomeFeedClient hasSessionCookie={true} />);
    await screen.findByText('Stay visible one');

    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    const errBox = await screen.findByTestId('feed-load-more-error');
    expect(errBox.textContent).toContain('Network hiccup');
    expect(screen.getByText('Stay visible one')).toBeTruthy();
    expect(getNextBatchSpy).toHaveBeenCalledTimes(2);

    // Retry succeeds without resetting displayed posts
    fireEvent.click(within(errBox).getByRole('button', { name: /retry/i }));
    await screen.findByText('Recovered four');
    expect(screen.getByText('Stay visible one')).toBeTruthy();
    expect(getNextBatchSpy).toHaveBeenCalledTimes(3);

    // Switching to Home Reels filter chip keeps existing limit=15
    fireEvent.click(screen.getByRole('tab', { name: 'Reels' }));
    await waitFor(() => expect(getNextBatchSpy).toHaveBeenCalledTimes(4));
    expect(getNextBatchSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ surface: 'HOME', type: 'REEL', limit: 15 }),
      expect.anything(),
    );
  });
});
