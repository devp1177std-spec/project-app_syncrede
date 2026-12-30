import type { Room, RemoteTrack, LocalVideoTrack, DisconnectReason } from 'livekit-client';
import { installLiveKitBenignErrorFilter } from './livekit-browser';

export type CallMediaErrorCode =
  | 'insecure_context'
  | 'mic_permission_denied'
  | 'camera_permission_denied'
  | 'device_not_found'
  | 'media_publish_failed';

export interface CallMediaError {
  kind: 'audio' | 'video';
  code: CallMediaErrorCode;
  message: string;
}

export interface CallMediaSession {
  room: Room;
  setMicrophoneEnabled: (enabled: boolean) => Promise<void>;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  switchCamera: (facingMode: 'user' | 'environment') => Promise<void>;
  setAudioOutputDevice: (deviceId: string) => Promise<boolean>;
  setSpeakerMuted: (muted: boolean) => void;
  attachLocalVideo: (el: HTMLVideoElement | null) => void;
  attachRemoteVideo: (el: HTMLVideoElement | null) => void;
  disconnect: () => Promise<void>;
}

export interface ConnectCallRoomParams {
  url: string;
  token: string;
  video: boolean;
  facingMode?: 'user' | 'environment';
  onRemoteVideoChanged?: (hasVideo: boolean) => void;
  onRemoteAudioChanged?: (hasAudio: boolean) => void;
  onRemoteParticipantConnected?: (identity: string) => void;
  onRemoteParticipantDisconnected?: (identity: string) => void;
  onReconnecting?: () => void;
  onReconnected?: () => void;
  onDisconnected?: (reason?: DisconnectReason | string) => void;
  onConnectionStateChanged?: (state: string) => void;
  onMediaError?: (error: CallMediaError) => void;
}

export function classifyMediaError(kind: 'audio' | 'video', err: unknown): CallMediaError {
  const isInsecure =
    typeof window !== 'undefined' &&
    window.isSecureContext === false &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  if (isInsecure) {
    return {
      kind,
      code: 'insecure_context',
      message:
        'Browser blocked microphone/camera on HTTP. Use HTTPS or enable Chrome insecure-origin flag for LAN testing.',
    };
  }

  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      kind,
      code: kind === 'audio' ? 'mic_permission_denied' : 'camera_permission_denied',
      message:
        kind === 'audio'
          ? 'Microphone permission denied. You can still listen to this call.'
          : 'Camera permission denied. Continuing with audio only.',
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      kind,
      code: 'device_not_found',
      message:
        kind === 'audio'
          ? 'No microphone detected on this device.'
          : 'No camera detected on this device.',
    };
  }

  const fallbackMsg = err instanceof Error && err.message ? err.message : 'Unable to start device.';
  return {
    kind,
    code: 'media_publish_failed',
    message:
      kind === 'audio'
        ? `Could not access microphone: ${fallbackMsg}`
        : `Could not access camera: ${fallbackMsg}`,
  };
}

export function resolveLiveKitClientUrl(configuredUrl?: string | null): string {
  const fallback = (configuredUrl || process.env.NEXT_PUBLIC_LIVEKIT_URL || 'ws://localhost:7880').trim();
  if (typeof window === 'undefined') return fallback;

  try {
    const parsed = new URL(fallback);
    const isLoopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
    const currentHost = window.location.hostname;
    const isBrowserLoopback =
      currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost === '::1';

    if (isLoopback && !isBrowserLoopback) {
      if (window.location.protocol === 'https:') {
        // Avoid preserving dev port :7880 behind TLS reverse proxies
        return `wss://${currentHost}`;
      }
      parsed.hostname = currentHost;
      parsed.protocol = 'ws:';
      return parsed.toString().replace(/\/$/, '');
    }
  } catch {
    // Keep fallback URL
  }
  return fallback;
}

export async function connectToLiveKitCallRoom(
  params: ConnectCallRoomParams,
): Promise<CallMediaSession> {
  const { Room, RoomEvent, Track, getLogger, LoggerNames } = await import('livekit-client');
  installLiveKitBenignErrorFilter(getLogger, LoggerNames.Engine);

  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    disconnectOnPageLeave: true,
  });

  const remoteAudioEls: HTMLAudioElement[] = [];
  let remoteVideoEl: HTMLVideoElement | null = null;
  let localVideoEl: HTMLVideoElement | null = null;
  let activeRemoteVideoTrack: RemoteTrack | null = null;
  let isSpeakerMuted = false;
  let isDisconnecting = false;

  const attachRemoteTrack = (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Video) {
      activeRemoteVideoTrack = track;
      if (remoteVideoEl) {
        track.attach(remoteVideoEl);
      }
      console.info('[Call/LiveKit] Remote video track attached', { sid: track.sid });
      params.onRemoteVideoChanged?.(true);
    } else if (track.kind === Track.Kind.Audio) {
      const audioEl = track.attach() as HTMLAudioElement;
      audioEl.muted = isSpeakerMuted;
      audioEl.autoplay = true;
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);
      remoteAudioEls.push(audioEl);
      audioEl.play().catch((playErr) => {
        console.warn('[Call/LiveKit] Remote audio autoplay blocked:', playErr?.message || playErr);
      });
      console.info('[Call/LiveKit] Remote audio track attached', { sid: track.sid });
      params.onRemoteAudioChanged?.(true);
    }
  };

  const detachRemoteTrack = (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Video) {
      track.detach();
      if (activeRemoteVideoTrack === track) {
        activeRemoteVideoTrack = null;
        params.onRemoteVideoChanged?.(false);
      }
    } else if (track.kind === Track.Kind.Audio) {
      const detached = track.detach();
      for (const el of detached) {
        const idx = remoteAudioEls.indexOf(el as HTMLAudioElement);
        if (idx >= 0) remoteAudioEls.splice(idx, 1);
        el.remove();
      }
      params.onRemoteAudioChanged?.(remoteAudioEls.length > 0);
    }
  };

  const cleanupAudio = () => {
    for (const el of remoteAudioEls) {
      el.remove();
    }
    remoteAudioEls.length = 0;
  };

  const getLocalVideoTrack = (): LocalVideoTrack | null => {
    const pub = Array.from(room.localParticipant.videoTrackPublications.values())[0];
    return (pub?.videoTrack as LocalVideoTrack) || null;
  };

  const attachLocalVideo = (el: HTMLVideoElement | null) => {
    localVideoEl = el;
    const track = getLocalVideoTrack();
    if (track && el) {
      track.attach(el);
    }
  };

  const attachRemoteVideo = (el: HTMLVideoElement | null) => {
    remoteVideoEl = el;
    if (activeRemoteVideoTrack && el) {
      activeRemoteVideoTrack.attach(el);
    }
  };

  room.on(RoomEvent.ConnectionStateChanged, (state) => {
    console.info('[Call/LiveKit] Connection state changed:', state);
    params.onConnectionStateChanged?.(String(state));
  });

  room.on(RoomEvent.LocalTrackPublished, (pub) => {
    console.info('[Call/LiveKit] Local track published:', {
      kind: pub.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
  });

  room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
    console.info('[Call/LiveKit] Track subscribed:', {
      kind: track.kind,
      sid: pub.trackSid,
      participant: participant.identity,
    });
    attachRemoteTrack(track);
  });

  room.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
    console.info('[Call/LiveKit] Track unsubscribed:', {
      kind: track.kind,
      sid: pub.trackSid,
      participant: participant.identity,
    });
    detachRemoteTrack(track);
  });

  room.on(RoomEvent.ParticipantConnected, (participant) => {
    console.info('[Call/LiveKit] Remote participant connected:', participant.identity);
    params.onRemoteParticipantConnected?.(participant.identity);
  });

  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    console.info('[Call/LiveKit] Remote participant disconnected:', participant.identity);
    params.onRemoteParticipantDisconnected?.(participant.identity);
  });

  room.on(RoomEvent.Reconnecting, () => {
    console.warn('[Call/LiveKit] Reconnecting to room...');
    params.onReconnecting?.();
  });

  room.on(RoomEvent.Reconnected, () => {
    console.info('[Call/LiveKit] Reconnected to room');
    params.onReconnected?.();
  });

  room.on(RoomEvent.Disconnected, (reason) => {
    console.info('[Call/LiveKit] Disconnected from room:', { reason });
    cleanupAudio();
    params.onDisconnected?.(reason);
  });

  const resolvedUrl = resolveLiveKitClientUrl(params.url);
  console.info('[Call/LiveKit] Connecting to room', {
    url: resolvedUrl,
    video: params.video,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : true,
  });

  await room.connect(resolvedUrl, params.token);
  console.info('[Call/LiveKit] Connected successfully', {
    roomName: room.name,
    localParticipant: room.localParticipant.identity,
    remoteCount: room.remoteParticipants.size,
  });

  // Publish microphone and camera independently so a permission denial or
  // HTTP insecure-context block warns the user instead of tearing down the call.
  try {
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch (err) {
    const mediaErr = classifyMediaError('audio', err);
    console.warn('[Call/LiveKit] Microphone publish failed (continuing call):', mediaErr.code, err);
    params.onMediaError?.(mediaErr);
  }

  if (params.video) {
    try {
      await room.localParticipant.setCameraEnabled(true, {
        facingMode: params.facingMode || 'user',
      });
      const track = getLocalVideoTrack();
      if (track && localVideoEl) {
        track.attach(localVideoEl);
      }
    } catch (err) {
      const mediaErr = classifyMediaError('video', err);
      console.warn('[Call/LiveKit] Camera publish failed (continuing audio-only):', mediaErr.code, err);
      params.onMediaError?.(mediaErr);
    }
  }

  for (const participant of room.remoteParticipants.values()) {
    params.onRemoteParticipantConnected?.(participant.identity);
    for (const pub of participant.trackPublications.values()) {
      if (pub.track) {
        attachRemoteTrack(pub.track);
      }
    }
  }

  return {
    room,
    setMicrophoneEnabled: async (enabled: boolean) => {
      await room.localParticipant.setMicrophoneEnabled(enabled);
    },
    setCameraEnabled: async (enabled: boolean) => {
      await room.localParticipant.setCameraEnabled(enabled);
      const track = getLocalVideoTrack();
      if (enabled && track && localVideoEl) {
        track.attach(localVideoEl);
      }
    },
    switchCamera: async (facingMode: 'user' | 'environment') => {
      const track = getLocalVideoTrack();
      if (track && typeof track.restartTrack === 'function') {
        await track.restartTrack({ facingMode });
        if (localVideoEl) {
          track.attach(localVideoEl);
        }
      }
    },
    setAudioOutputDevice: async (deviceId: string) => {
      let applied = false;
      for (const el of remoteAudioEls) {
        const sinkable = el as HTMLAudioElement & {
          setSinkId?: (id: string) => Promise<void>;
        };
        if (typeof sinkable.setSinkId === 'function') {
          try {
            await sinkable.setSinkId(deviceId);
            applied = true;
          } catch {
            // ignore unsupported sinkId error
          }
        }
      }
      return applied;
    },
    setSpeakerMuted: (muted: boolean) => {
      isSpeakerMuted = muted;
      for (const el of remoteAudioEls) {
        el.muted = muted;
      }
    },
    attachLocalVideo,
    attachRemoteVideo,
    disconnect: async () => {
      if (isDisconnecting) return;
      isDisconnecting = true;
      console.info('[Call/LiveKit] Disconnecting room session');
      cleanupAudio();
      activeRemoteVideoTrack?.detach();
      activeRemoteVideoTrack = null;
      await room.disconnect();
    },
  };
}
