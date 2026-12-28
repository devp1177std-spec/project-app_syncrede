import type { Room, RemoteTrack } from 'livekit-client';

const BENIGN_DATA_CHANNEL_PATTERNS = [
  /^DataChannel error on (?:lossy|reliable): User-Initiated Abort/,
  /^publisher data channel '(?:LOSSY|RELIABLE|DATA_TRACK_LOSSY)' closed unexpectedly$/,
];

let logFilterInstalled = false;

/**
 * Downgrade known LiveKit SCTP teardown noise (`User-Initiated Abort` and
 * simultaneous publisher data channel closes during remote close/abort) from
 * `error` to `warn` so Next.js dev overlay does not treat normal disconnects as
 * console errors. See livekit/client-sdk-js#1953.
 */
export function installLiveKitBenignErrorFilter(
  getLogger: typeof import('livekit-client').getLogger,
  engineLoggerName: string,
): void {
  if (logFilterInstalled) return;
  logFilterInstalled = true;

  const logger = getLogger(engineLoggerName);
  const originalFactory = logger.methodFactory;

  logger.methodFactory = (methodName, logLevel, loggerName) => {
    const rawMethod = originalFactory(methodName, logLevel, loggerName);
    if (methodName !== 'error') {
      return rawMethod;
    }
    return (...args: unknown[]) => {
      const msg = typeof args[0] === 'string' ? args[0] : '';
      if (BENIGN_DATA_CHANNEL_PATTERNS.some((re) => re.test(msg))) {
        console.warn(...args);
        return;
      }
      rawMethod(...args);
    };
  };

  logger.setLevel(logger.getLevel());
}

export async function publishToLiveKitRoom(params: {
  url: string;
  token: string;
  micEnabled?: boolean;
}): Promise<Room> {
  const { Room, getLogger, LoggerNames } = await import('livekit-client');
  installLiveKitBenignErrorFilter(getLogger, LoggerNames.Engine);
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
  });

  await room.connect(params.url, params.token);
  await room.localParticipant.setCameraEnabled(true);
  await room.localParticipant.setMicrophoneEnabled(params.micEnabled !== false);
  return room;
}

export interface LiveKitSubscription {
  disconnect: () => Promise<void>;
  setMuted: (muted: boolean) => void;
}

export async function subscribeToLiveKitRoom(params: {
  url: string;
  token: string;
  videoEl: HTMLVideoElement | null;
  muted?: boolean;
  onTrackReady?: () => void;
  onReconnecting?: () => void;
  onReconnected?: () => void;
  onDisconnected?: () => void;
}): Promise<LiveKitSubscription> {
  const { Room, RoomEvent, Track, getLogger, LoggerNames } = await import('livekit-client');
  installLiveKitBenignErrorFilter(getLogger, LoggerNames.Engine);
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
  });

  const attachedAudioEls: HTMLMediaElement[] = [];
  let isMuted = params.muted ?? false;
  let isDisconnecting = false;

  const cleanupAudio = () => {
    for (const el of attachedAudioEls) {
      el.remove();
    }
    attachedAudioEls.length = 0;
  };

  const attachTrack = (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Video && params.videoEl) {
      track.attach(params.videoEl);
      params.onTrackReady?.();
    } else if (track.kind === Track.Kind.Audio) {
      const audioEl = track.attach();
      audioEl.muted = isMuted;
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);
      attachedAudioEls.push(audioEl);
    }
  };

  room.on(RoomEvent.TrackSubscribed, (track) => {
    attachTrack(track);
  });

  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach();
  });

  room.on(RoomEvent.Reconnecting, () => {
    params.onReconnecting?.();
  });

  room.on(RoomEvent.Reconnected, () => {
    params.onReconnected?.();
  });

  room.on(RoomEvent.Disconnected, () => {
    cleanupAudio();
    params.onDisconnected?.();
  });

  await room.connect(params.url, params.token);

  for (const participant of room.remoteParticipants.values()) {
    for (const pub of participant.trackPublications.values()) {
      if (pub.track) {
        attachTrack(pub.track);
      }
    }
  }

  return {
    disconnect: async () => {
      if (isDisconnecting) return;
      isDisconnecting = true;
      cleanupAudio();
      await room.disconnect();
    },
    setMuted: (muted: boolean) => {
      isMuted = muted;
      for (const el of attachedAudioEls) {
        el.muted = muted;
      }
    },
  };
}
