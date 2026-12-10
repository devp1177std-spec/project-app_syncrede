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

    expect(screen.getByRole('button', { name: 'Text only post' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only post' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Post' }));
    expect(screen.getByRole('button', { name: 'Text only post' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only post' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Reels' }));
    expect(screen.getByRole('button', { name: 'Text only post' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Poll only post' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Live' }));
    expect(screen.queryByRole('button', { name: 'Text only post' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Poll only post' })).toBeNull();
  });

  it('publishes a Post-tab text-only post via apiClient.posts.create (not stories.create)', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-txt-1', processingStatus: 'READY' } as any,
    });
    const createStorySpy = vi.spyOn(apiClient.stories, 'create');

    render(<CreateCameraView initialTab="post" />);

    fireEvent.click(screen.getByRole('button', { name: 'Text only post' }));
    const textarea = screen.getByPlaceholderText('Tap to type your story...');
    fireEvent.change(textarea, { target: { value: 'Hello from Post tab!' } });

    fireEvent.click(screen.getByRole('button', { name: /Share Post/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TEXT',
          caption: 'Hello from Post tab!',
          visibility: 'PUBLIC',
          background: expect.objectContaining({ type: 'gradient' }),
        }),
      ),
    );
    expect(createStorySpy).not.toHaveBeenCalled();
  });

  it('publishes a Reels-tab text-only post via apiClient.posts.create', async () => {
    const createPostSpy = vi.spyOn(apiClient.posts, 'create').mockResolvedValue({
      success: true,
      data: { id: 'post-reel-txt', processingStatus: 'READY' } as any,
    });

    render(<CreateCameraView initialTab="reels" />);

    fireEvent.click(screen.getByRole('button', { name: 'Text only post' }));
    fireEvent.change(screen.getByPlaceholderText('Tap to type your story...'), {
      target: { value: 'Reels tab text update' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Share Reel/i }));

    await waitFor(() =>
      expect(createPostSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TEXT',
          caption: 'Reels tab text update',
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
});
