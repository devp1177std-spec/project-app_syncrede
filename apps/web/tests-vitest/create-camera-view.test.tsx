// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateCameraView } from '@/components/create/create-camera-view';
import { apiClient } from '@/lib/api-client';

const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), back: vi.fn() }),
}));

vi.mock('@/providers/socket-provider', () => ({
  useSocket: () => ({ socket: null, isConnected: false }),
}));

vi.mock('@/hooks/use-camera', () => ({
  useCamera: () => ({
    status: 'ready',
    errorMessage: null,
    facingMode: 'user',
    isFlashOn: false,
    isSoundEnabled: true,
    isScreenFlashing: false,
    isRecording: false,
    recordingDurationMs: 0,
    videoRef: { current: null },
    toggleFacingMode: vi.fn(),
    toggleFlash: vi.fn(),
    toggleSound: vi.fn(),
    captureFrame: vi.fn(),
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
    extractVideoThumbnail: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@/lib/drafts-service', () => ({
  saveStoryDraft: vi.fn().mockResolvedValue(undefined),
  getStoryDraft: vi.fn().mockResolvedValue(null),
  clearStoryDraft: vi.fn().mockResolvedValue(undefined),
}));

describe('CreateCameraView M5 Wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Text only & Poll only pills on Story, Post, and Reels, and hides them on Live', () => {
    render(<CreateCameraView initialTab="story" />);

    expect(screen.getByRole('button', { name: 'Text only story' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only story' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Post' }));
    expect(screen.getByRole('button', { name: 'Text only post' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only post' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Reels' }));
    expect(screen.getByRole('button', { name: 'Text only reel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only reel' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Live' }));
    expect(screen.queryByRole('button', { name: 'Text only post' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Poll only post' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Text only story' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Poll only story' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Text only reel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Poll only reel' })).toBeNull();
  });

  it('publishes a Story-tab text-only story via apiClient.stories.create (not posts.create)', async () => {
    const createStorySpy = vi.spyOn(apiClient.stories, 'create').mockResolvedValue({
      success: true,
      data: { id: 'story-txt-1' } as any,
    });
    const createPostSpy = vi.spyOn(apiClient.posts, 'create');

    render(<CreateCameraView initialTab="story" />);

    fireEvent.click(screen.getByRole('button', { name: 'Text only story' }));
    expect(screen.queryByRole('button', { name: 'Text' })).toBeNull();
    const textarea = screen.getByPlaceholderText('Tap to type your story...');
    fireEvent.change(textarea, { target: { value: 'Hello from Story tab!' } });

    fireEvent.click(screen.getByRole('button', { name: /Share Story/i }));

    await waitFor(() =>
      expect(createStorySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mediaUrl: null,
          caption: 'Hello from Story tab!',
          textOverlays: undefined,
          background: expect.objectContaining({ type: 'gradient' }),
          duration: 5000,
        }),
      ),
    );
    expect(createPostSpy).not.toHaveBeenCalled();
  });

  it('publishes a Story-tab poll-only story via apiClient.stories.create (not posts.create)', async () => {
    const createStorySpy = vi.spyOn(apiClient.stories, 'create').mockResolvedValue({
      success: true,
      data: { id: 'story-poll-1' } as any,
    });
    const createPostSpy = vi.spyOn(apiClient.posts, 'create');

    render(<CreateCameraView initialTab="story" />);

    fireEvent.click(screen.getByRole('button', { name: 'Poll only story' }));
    expect(screen.getByText('Create Poll Story')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Poll Question'), {
      target: { value: 'Night or morning?' },
    });
    fireEvent.change(screen.getByLabelText('Option 1'), {
      target: { value: 'Night' },
    });
    fireEvent.change(screen.getByLabelText('Option 2'), {
      target: { value: 'Morning' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Story/i }));

    await waitFor(() =>
      expect(createStorySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          mediaUrl: null,
          textOverlays: undefined,
          background: expect.objectContaining({ type: 'gradient' }),
          duration: 5000,
          poll: {
            question: 'Night or morning?',
            optionA: 'Night',
            optionB: 'Morning',
          },
        }),
      ),
    );
    expect(createPostSpy).not.toHaveBeenCalled();
  });

  it('publishes a Post-tab text-only post via apiClient.posts.create (not stories.create)', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-txt-1', processingStatus: 'READY' } as any,
    });
    const createStorySpy = vi.spyOn(apiClient.stories, 'create');

    render(<CreateCameraView initialTab="post" />);

    fireEvent.click(screen.getByRole('button', { name: 'Text only post' }));
    expect(screen.queryByRole('button', { name: 'Text' })).toBeNull();
    const textarea = screen.getByPlaceholderText("What's on your mind?");
    fireEvent.change(textarea, { target: { value: 'Hello from Post tab!' } });

    fireEvent.click(screen.getByRole('button', { name: /Share Post/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TEXT',
          caption: 'Hello from Post tab!',
          visibility: 'PUBLIC',
          textOverlays: undefined,
          background: expect.objectContaining({ type: 'gradient' }),
        }),
      ),
    );
    expect(createStorySpy).not.toHaveBeenCalled();
  });

  it('clears camera text overlay when switching to Text only post on Post tab', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-txt-2', processingStatus: 'READY' } as any,
    });

    render(<CreateCameraView initialTab="story" />);

    // Open camera Text overlay editor on Story tab and save an overlay
    fireEvent.click(screen.getByRole('button', { name: 'Text' }));
    const overlayInput = screen.getByPlaceholderText('Type your text...');
    fireEvent.change(overlayInput, { target: { value: 'Camera overlay text' } });
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    expect(screen.getByText('Camera overlay text')).toBeTruthy();

    // Switch to Post tab and click Text only post — overlay text should disappear and not be sent
    fireEvent.click(screen.getByRole('tab', { name: 'Post' }));
    expect(screen.queryByRole('button', { name: 'Text' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Text only post' }));
    expect(screen.queryByText('Camera overlay text')).toBeNull();
    expect(screen.getByText('Text-Only Post')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Camera' })).toBeTruthy();

    const textarea = screen.getByPlaceholderText("What's on your mind?");
    fireEvent.change(textarea, { target: { value: 'Clean text post for home' } });
    fireEvent.click(screen.getByRole('button', { name: /Share Post/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TEXT',
          caption: 'Clean text post for home',
          textOverlays: undefined,
        }),
      ),
    );
  });

  it('opens Create Poll Post page on Post tab and publishes POLL post to home feed', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-poll-1', processingStatus: 'READY' } as any,
    });

    render(<CreateCameraView initialTab="post" />);

    expect(screen.queryByRole('button', { name: 'Poll' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Poll only post' }));

    expect(screen.getByText('Create Poll Post')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Camera' })).toBeTruthy();

    // Returning to camera should NOT leave a poll overlay on the camera
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    expect(screen.queryByText('Yes')).toBeNull();
    expect(screen.queryByText('No')).toBeNull();

    // Re-open Create Poll Post and publish
    fireEvent.click(screen.getByRole('button', { name: 'Poll only post' }));

    fireEvent.change(screen.getByLabelText('Poll Question'), {
      target: { value: 'Best frontend framework?' },
    });
    fireEvent.change(screen.getByLabelText('Option 1'), {
      target: { value: 'Next.js' },
    });
    fireEvent.change(screen.getByLabelText('Option 2'), {
      target: { value: 'Remix' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Post/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'POLL',
          visibility: 'PUBLIC',
          textOverlays: undefined,
          poll: {
            question: 'Best frontend framework?',
            options: ['Next.js', 'Remix'],
          },
        }),
      ),
    );
  });

  it('publishes a Reels-tab text-only reel with type REEL via apiClient.posts.create', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-reel-txt', processingStatus: 'READY' } as any,
    });

    render(<CreateCameraView initialTab="reels" />);

    fireEvent.click(screen.getByRole('button', { name: 'Text only reel' }));
    expect(screen.queryByRole('button', { name: 'Text' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Write your text reel...'), {
      target: { value: 'Reels tab text update' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Reel/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'REEL',
          caption: 'Reels tab text update',
          textOverlays: undefined,
          background: expect.objectContaining({ type: 'gradient' }),
        }),
      ),
    );
  });

  it('publishes a Reels-tab poll-only reel with type REEL via apiClient.posts.create', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-reel-poll', processingStatus: 'READY' } as any,
    });

    render(<CreateCameraView initialTab="reels" />);

    fireEvent.click(screen.getByRole('button', { name: 'Poll only reel' }));
    expect(screen.getByText('Create Poll Reel')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Poll Question'), {
      target: { value: 'Best reel format?' },
    });
    fireEvent.change(screen.getByLabelText('Option 1'), {
      target: { value: 'Text' },
    });
    fireEvent.change(screen.getByLabelText('Option 2'), {
      target: { value: 'Video' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Reel/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'REEL',
          textOverlays: undefined,
          background: expect.objectContaining({ type: 'gradient' }),
          poll: {
            question: 'Best reel format?',
            options: ['Text', 'Video'],
          },
        }),
      ),
    );
  });

  it('uploads Reel video with purpose="reel" and submits REEL post with durationMs', async () => {
    const uploadSpy = vi.spyOn(apiClient.storage, 'uploadFile').mockResolvedValue({
      success: true,
      publicUrl: 'http://localhost:4000/api/storage/files/users/u1/reels/videos/clip.mp4',
      fileKey: 'users/u1/reels/videos/clip.mp4',
      mimetype: 'video/mp4',
      size: 2048,
    });
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'reel-1', processingStatus: 'PROCESSING' } as any,
    });

    const originalFileReader = globalThis.FileReader;
    class MockFileReader {
      result: string | ArrayBuffer | null = 'data:video/mp4;base64,AAAA';
      onload: (() => void) | null = null;
      readAsDataURL() {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    (globalThis as any).FileReader = MockFileReader;

    const origCreateElement = document.createElement.bind(document);
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = origCreateElement(tag);
      if (tag === 'video') {
        Object.defineProperty(el, 'duration', { value: 5, configurable: true });
        setTimeout(() => (el as any).onloadedmetadata?.(), 0);
      }
      return el;
    });

    try {
      const { container } = render(<CreateCameraView initialTab="reels" />);
      const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
      const videoFile = new File(['fake-mp4'], 'clip.mp4', { type: 'video/mp4' });
      fireEvent.change(fileInput, { target: { files: [videoFile] } });

      const shareBtn = await screen.findByRole('button', { name: /Share Reel/i });
      fireEvent.click(shareBtn);

      await waitFor(() =>
        expect(uploadSpy).toHaveBeenCalledWith(
          videoFile,
          expect.stringMatching(/^reels-.*\.mp4$/),
          'video/mp4',
          expect.any(Function),
          'reel',
        ),
      );
      await waitFor(() =>
        expect(createPostSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'REEL',
            durationMs: 30000,
            media: [
              expect.objectContaining({
                url: 'http://localhost:4000/api/storage/files/users/u1/reels/videos/clip.mp4',
                path: 'users/u1/reels/videos/clip.mp4',
                type: 'VIDEO',
              }),
            ],
          }),
        ),
      );
    } finally {
      (globalThis as any).FileReader = originalFileReader;
      createElementSpy.mockRestore();
    }
  });

  it('starts and ends a Live stream via apiClient.live on the Live tab', async () => {
    const startSpy = vi.spyOn(apiClient.live, 'start').mockResolvedValue({
      success: true,
      data: {
        session: {
          id: 'live-session-1',
          hostId: 'u1',
          host: {
            id: 'u1',
            username: 'host',
            displayName: 'Host',
            avatarUrl: null,
            isVerified: false,
          },
          status: 'LIVE',
          roomName: 'live_u1_1',
          provider: 'mock',
          viewerCount: 0,
          peakViewerCount: 0,
          startedAt: new Date().toISOString(),
        },
        livekitUrl: null,
        token: 'mock-pub',
      },
    });
    const endSpy = vi.spyOn(apiClient.live, 'end').mockResolvedValue({
      success: true,
      data: { id: 'live-session-1', status: 'ENDED' } as any,
    });

    render(<CreateCameraView initialTab="live" />);

    const shutter = screen.getByRole('button', { name: /start live stream/i });
    fireEvent.click(shutter);

    await waitFor(() => expect(startSpy).toHaveBeenCalledWith({}));

    const endBtn = await screen.findByRole('button', { name: /stop live stream/i });
    fireEvent.click(endBtn);

    await waitFor(() => expect(endSpy).toHaveBeenCalledWith('live-session-1'));
  });

  it('does not render blue placeholder background or portrait silhouette image on create camera views', () => {
    const { container } = render(<CreateCameraView initialTab="story" />);

    expect(container.innerHTML).not.toContain('#4b5868');
    expect(container.innerHTML).not.toContain('portrait-silhouette.svg');

    fireEvent.click(screen.getByRole('tab', { name: 'Post' }));
    expect(container.innerHTML).not.toContain('#4b5868');

    fireEvent.click(screen.getByRole('tab', { name: 'Reels' }));
    expect(container.innerHTML).not.toContain('#4b5868');

    fireEvent.click(screen.getByRole('tab', { name: 'Live' }));
    expect(container.innerHTML).not.toContain('#4b5868');
  });

  it('shows a loading circle when switching from one camera tab to another', async () => {
    vi.useFakeTimers();
    try {
      render(<CreateCameraView initialTab="story" />);

      expect(screen.queryByRole('status', { name: 'Loading camera' })).toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Post' }));
      expect(screen.getByRole('status', { name: 'Loading camera' })).toBeTruthy();

      await React.act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(screen.queryByRole('status', { name: 'Loading camera' })).toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Reels' }));
      expect(screen.getByRole('status', { name: 'Loading camera' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders Post camera page with full-screen viewfinder like other camera pages', () => {
    const { container } = render(<CreateCameraView initialTab="post" />);

    expect(container.innerHTML).not.toContain('square-crop-frame.svg');
    expect(container.innerHTML).not.toContain('aspect-square');
    expect(container.innerHTML).toContain('viewfinder-grid.svg');
  });

  it('publishes a Post-tab video via apiClient.posts.create (not stories.create) and navigates to home page', async () => {
    const uploadSpy = vi.spyOn(apiClient.storage, 'uploadFile').mockResolvedValue({
      success: true,
      publicUrl: 'https://cdn.example.com/post-video.mp4',
      fileKey: 'posts/post-video.mp4',
      mimetype: 'video/mp4',
      size: 2048,
    });
    const postSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-video-1', type: 'VIDEO', processingStatus: 'PROCESSING' } as never,
    });
    const storySpy = vi.spyOn(apiClient.stories, 'create');

    const { container } = render(<CreateCameraView initialTab="story" />);

    // Switch to Post camera tab
    fireEvent.click(screen.getByRole('tab', { name: 'Post' }));

    // Upload/attach a video on Post tab
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const videoFile = new File(['video-bytes'], 'recorded.mp4', { type: 'video/mp4' });
    fireEvent.change(fileInput, { target: { files: [videoFile] } });

    const shareButton = await screen.findByRole('button', { name: /Share Post/i });
    fireEvent.click(shareButton);

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith(
        expect.any(File),
        expect.stringMatching(/^post-\d+\.mp4$/),
        'video/mp4',
        expect.any(Function),
        'post',
      );
      expect(postSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'VIDEO',
          visibility: 'PUBLIC',
          media: [
            expect.objectContaining({
              url: 'https://cdn.example.com/post-video.mp4',
              type: 'VIDEO',
            }),
          ],
        }),
      );
    });

    expect(storySpy).not.toHaveBeenCalled();

    await waitFor(
      () => {
        expect(mockPush).toHaveBeenCalledWith('/');
      },
      { timeout: 2000 },
    );
  });
});
