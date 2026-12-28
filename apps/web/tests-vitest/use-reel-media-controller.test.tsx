// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useReelMediaController } from '@/hooks/use-reel-media-controller';

interface MockMediaElement {
  element: HTMLVideoElement;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
  listeners: Map<string, Set<EventListenerOrEventListenerObject>>;
  trigger: (event: string) => void;
  setPaused: (value: boolean) => void;
}

function createMockVideo(): MockMediaElement {
  const element = document.createElement('video');
  let isPaused = true;
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  const origAdd = element.addEventListener.bind(element);
  const origRemove = element.removeEventListener.bind(element);

  element.addEventListener = vi.fn((type, listener, options) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(listener);
    origAdd(type, listener, options);
  });

  element.removeEventListener = vi.fn((type, listener, options) => {
    listeners.get(type)?.delete(listener);
    origRemove(type, listener, options);
  });

  Object.defineProperty(element, 'paused', {
    configurable: true,
    get: () => isPaused,
  });

  Object.defineProperty(element, 'readyState', {
    configurable: true,
    get: () => 4,
  });

  const play = vi.fn(() => {
    isPaused = false;
    return Promise.resolve();
  });

  const pause = vi.fn(() => {
    isPaused = true;
  });

  const load = vi.fn();

  element.play = play as unknown as () => Promise<void>;
  element.pause = pause;
  element.load = load;

  return {
    element,
    play,
    pause,
    load,
    listeners,
    trigger: (event: string) => {
      element.dispatchEvent(new Event(event));
    },
    setPaused: (value: boolean) => {
      isPaused = value;
    },
  };
}

interface MockAudioInstance {
  src: string;
  loop: boolean;
  preload: string;
  muted: boolean;
  volume: number;
  currentTime: number;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
  removeAttribute: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  trigger: (event: string) => void;
}

describe('useReelMediaController', () => {
  let audioInstances: MockAudioInstance[];
  const originalAudio = globalThis.Audio;

  beforeEach(() => {
    audioInstances = [];
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });

    globalThis.Audio = vi.fn(function MockAudio() {
      const eventMap = new Map<string, Set<EventListener>>();
      const instance: MockAudioInstance = {
        src: '',
        loop: false,
        preload: '',
        muted: false,
        volume: 1,
        currentTime: 0,
        play: vi.fn(() => Promise.resolve()),
        pause: vi.fn(),
        load: vi.fn(),
        removeAttribute: vi.fn((attr: string) => {
          if (attr === 'src') instance.src = '';
        }),
        addEventListener: vi.fn((type: string, cb: EventListener) => {
          if (!eventMap.has(type)) eventMap.set(type, new Set());
          eventMap.get(type)!.add(cb);
        }),
        removeEventListener: vi.fn((type: string, cb: EventListener) => {
          eventMap.get(type)?.delete(cb);
        }),
        trigger: (type: string) => {
          eventMap.get(type)?.forEach((cb) => cb(new Event(type)));
        },
      };
      audioInstances.push(instance);
      return instance;
    }) as unknown as typeof Audio;
  });

  afterEach(() => {
    globalThis.Audio = originalAudio;
    vi.restoreAllMocks();
  });

  it('plays only the active reel and keeps inactive reels paused and muted', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();

    const { result } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });

    expect(vA.play).toHaveBeenCalled();
    expect(vA.element.muted).toBe(false);
    expect(vB.play).not.toHaveBeenCalled();
    expect(vB.pause).toHaveBeenCalled();
    expect(vB.element.muted).toBe(true);
  });

  it('stops and mutes the previous reel BEFORE starting the next reel', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();
    const callOrder: string[] = [];

    vA.pause.mockImplementation(() => {
      callOrder.push(`pause-A:muted=${vA.element.muted}`);
      vA.setPaused(true);
    });
    vB.play.mockImplementation(() => {
      callOrder.push(`play-B:muted=${vB.element.muted}`);
      vB.setPaused(false);
      return Promise.resolve();
    });

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });
    callOrder.length = 0;

    rerender({ activeReelId: 'reel-b', isPaused: false, isMuted: false });

    const pauseAIdx = callOrder.findIndex((c) => c.startsWith('pause-A'));
    const playBIdx = callOrder.findIndex((c) => c.startsWith('play-B'));
    expect(pauseAIdx).toBeGreaterThanOrEqual(0);
    expect(playBIdx).toBeGreaterThan(pauseAIdx);
    expect(callOrder[pauseAIdx]).toBe('pause-A:muted=true');
    expect(callOrder[playBIdx]).toBe('play-B:muted=false');
  });

  it('prevents stale delayed play() promises from restarting an inactive reel during rapid scrolling', async () => {
    const vA = createMockVideo();
    const vB = createMockVideo();
    const vC = createMockVideo();

    let resolvePlayA!: () => void;
    vA.play.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePlayA = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
      result.current.registerVideo('reel-c', vC.element);
    });

    // Rapidly scroll A -> B -> C before A's play() promise settles
    rerender({ activeReelId: 'reel-b', isPaused: false, isMuted: false });
    rerender({ activeReelId: 'reel-c', isPaused: false, isMuted: false });

    vA.pause.mockClear();

    // Now stale play() promise for A resolves
    await act(async () => {
      resolvePlayA();
      await Promise.resolve();
    });

    expect(vA.pause).toHaveBeenCalled();
    expect(vA.element.muted).toBe(true);
    expect(vC.play).toHaveBeenCalled();
    expect(vC.element.muted).toBe(false);
  });

  it('handles AbortError and NotAllowedError safely without invoking onPlaybackError', async () => {
    const vA = createMockVideo();
    const onPlaybackError = vi.fn();

    const abortErr = new Error('The play() request was interrupted');
    abortErr.name = 'AbortError';
    vA.play.mockRejectedValueOnce(abortErr);

    const { result } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
          onPlaybackError,
        },
      },
    );

    await act(async () => {
      result.current.registerVideo('reel-a', vA.element);
      await Promise.resolve();
    });

    expect(onPlaybackError).not.toHaveBeenCalled();
  });

  it('preserves user mute preference when scrolling across reels', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: true,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });
    expect(vA.element.muted).toBe(true);

    // User unmutes
    rerender({ activeReelId: 'reel-a', isPaused: false, isMuted: false });
    expect(vA.element.muted).toBe(false);

    // Scroll to B — unmuted preference persists
    rerender({ activeReelId: 'reel-b', isPaused: false, isMuted: false });
    expect(vA.element.muted).toBe(true);
    expect(vB.element.muted).toBe(false);

    // User mutes again and scrolls back to A — muted preference persists
    rerender({ activeReelId: 'reel-b', isPaused: false, isMuted: true });
    rerender({ activeReelId: 'reel-a', isPaused: false, isMuted: true });
    expect(vA.element.muted).toBe(true);
  });

  it('pauses on pause state and resumes on resume', () => {
    const vA = createMockVideo();

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
    });
    vA.play.mockClear();
    vA.pause.mockClear();

    rerender({ activeReelId: 'reel-a', isPaused: true, isMuted: false });
    expect(vA.pause).toHaveBeenCalled();

    rerender({ activeReelId: 'reel-a', isPaused: false, isMuted: false });
    expect(vA.play).toHaveBeenCalled();
  });

  it('stops audio when tab becomes hidden and resumes active reel when visible', () => {
    const vA = createMockVideo();

    const { result } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
    });
    vA.pause.mockClear();
    vA.play.mockClear();

    // Hide tab
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(vA.pause).toHaveBeenCalled();
    expect(vA.element.muted).toBe(true);

    // Show tab again
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(vA.play).toHaveBeenCalled();
    expect(vA.element.muted).toBe(false);
  });

  it('stops all media and removes all event listeners on unmount', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();

    const { result, unmount } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          activeAudioUrl: 'https://example.com/track-1.mp3' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });

    const audio = audioInstances[0];
    expect(audio).toBeDefined();
    vA.pause.mockClear();
    vB.pause.mockClear();
    audio.pause.mockClear();

    unmount();

    expect(vA.pause).toHaveBeenCalled();
    expect(vB.pause).toHaveBeenCalled();
    expect(audio.pause).toHaveBeenCalled();
    expect(vA.listeners.get('play')?.size ?? 0).toBe(0);
    expect(vB.listeners.get('play')?.size ?? 0).toBe(0);
  });

  it('guards against native play events firing unexpectedly on inactive videos', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();

    const { result } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });

    vB.pause.mockClear();
    vB.element.muted = false;
    act(() => {
      vB.trigger('play');
    });

    expect(vB.pause).toHaveBeenCalled();
    expect(vB.element.muted).toBe(true);
  });

  it('uses a single shared audio element and mutes video when a separate audioUrl is active', () => {
    const vA = createMockVideo();
    const vB = createMockVideo();

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          activeAudioUrl: 'https://example.com/a.mp3' as string | null,
          activeAudioVolume: 80,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-b', vB.element);
    });

    expect(audioInstances).toHaveLength(1);
    expect(audioInstances[0].src).toBe('https://example.com/a.mp3');
    expect(audioInstances[0].volume).toBeCloseTo(0.8);
    expect(audioInstances[0].play).toHaveBeenCalled();
    expect(vA.element.muted).toBe(true);

    // Switch to reel B with a different audio source
    rerender({
      activeReelId: 'reel-b',
      activeAudioUrl: 'https://example.com/b.mp3',
      activeAudioVolume: 50,
      isPaused: false,
      isMuted: false,
    });

    expect(audioInstances).toHaveLength(1);
    expect(audioInstances[0].src).toBe('https://example.com/b.mp3');
    expect(audioInstances[0].volume).toBeCloseTo(0.5);
    expect(vB.element.muted).toBe(true);
  });

  it('does not attach duplicate listeners when the same element is registered twice', () => {
    const vA = createMockVideo();

    const { result } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
      result.current.registerVideo('reel-a', vA.element);
    });

    expect(vA.listeners.get('play')?.size).toBe(1);
    expect(vA.listeners.get('error')?.size).toBe(1);
    expect(vA.listeners.get('loadeddata')?.size).toBe(1);
  });

  it('stops errored video and avoids retrying play on subsequent non-recovery updates', () => {
    const vA = createMockVideo();

    const { result, rerender } = renderHook(
      (props) => useReelMediaController(props),
      {
        initialProps: {
          activeReelId: 'reel-a' as string | null,
          isPaused: false,
          isMuted: false,
        },
      },
    );

    act(() => {
      result.current.registerVideo('reel-a', vA.element);
    });
    vA.play.mockClear();
    vA.pause.mockClear();

    act(() => {
      vA.trigger('error');
    });
    expect(vA.pause).toHaveBeenCalled();

    rerender({ activeReelId: 'reel-a', isPaused: false, isMuted: true });
    expect(vA.play).not.toHaveBeenCalled();
  });
});
