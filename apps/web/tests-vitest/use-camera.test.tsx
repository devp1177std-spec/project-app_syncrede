// @vitest-environment jsdom
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { useCamera } from '@/hooks/use-camera';

function createMockStream(label = 'cam') {
  const stop = vi.fn();
  const track = {
    kind: 'video',
    label,
    readyState: 'live',
    stop,
    getCapabilities: () => ({}),
  };
  return {
    getTracks: () => [track],
    getVideoTracks: () => [track],
    getAudioTracks: () => [],
  } as unknown as MediaStream;
}

describe('useCamera', () => {
  let latestCamera: ReturnType<typeof useCamera> | null = null;

  function Harness() {
    latestCamera = useCamera({ autoStart: true, initialFacingMode: 'user' });
    return null;
  }

  beforeEach(() => {
    latestCamera = null;

    const getUserMediaMock = vi.fn().mockImplementation(async (constraints: MediaStreamConstraints) => {
      if (constraints.video) {
        return createMockStream('video-track');
      }
      return {
        getTracks: () => [{ kind: 'audio', stop: vi.fn() }],
        getVideoTracks: () => [],
        getAudioTracks: () => [{ kind: 'audio', stop: vi.fn() }],
      } as unknown as MediaStream;
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    class MockMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = 'video/webm';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start = vi.fn(() => {
        this.state = 'recording';
      });
      stop = vi.fn(() => {
        this.state = 'inactive';
        this.onstop?.();
      });
    }

    (globalThis as any).MediaRecorder = MockMediaRecorder;
    (globalThis as any).MediaStream = class {
      constructor(public tracks: any[] = []) {}
      getTracks() {
        return this.tracks;
      }
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === 'video');
      }
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === 'audio');
      }
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('activates camera under StrictMode and starts recording without requiring camera flip', async () => {
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );

    await waitFor(() => expect(latestCamera?.status).toBe('active'));

    let started = false;
    await act(async () => {
      started = await latestCamera!.startRecording(5000);
    });

    expect(started).toBe(true);
    expect(latestCamera?.isRecording).toBe(true);
  });

  it('keeps new facingMode when toggleFacingMode is called instead of resetting to initialFacingMode', async () => {
    render(<Harness />);

    await waitFor(() => expect(latestCamera?.status).toBe('active'));
    expect(latestCamera?.facingMode).toBe('user');

    await act(async () => {
      await latestCamera!.toggleFacingMode();
    });

    await waitFor(() => expect(latestCamera?.status).toBe('active'));
    expect(latestCamera?.facingMode).toBe('environment');
  });
});
