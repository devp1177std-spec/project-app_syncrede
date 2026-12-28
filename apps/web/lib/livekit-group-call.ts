import type {
  DisconnectReason,
  LocalVideoTrack,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  Room,
} from 'livekit-client';
import { installLiveKitBenignErrorFilter } from './livekit-browser';
import {
  classifyMediaError,
  resolveLiveKitClientUrl,
  type CallMediaError,
} from './livekit-call';

export interface GroupRemoteMediaState {
  userId: string;
  identity: string;
  displayName: string;
  avatar: string | null;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isSpeaking: boolean;
  videoTrack: RemoteTrack | null;
  audioTrack: RemoteTrack | null;
}

export interface GroupCallMediaSession {
  room: Room;
  setMicrophoneEnabled: (enabled: boolean) => Promise<void>;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  switchCamera: (facingMode: 'user' | 'environment') => Promise<void>;
  setSpeakerMuted: (muted: boolean) => void;
  setAudioOutputDevice: (deviceId: string) => Promise<boolean>;
  getLocalVideoTrack: () => LocalVideoTrack | null;
  attachLocalVideo: (el: HTMLVideoElement | null) => void;
  attachParticipantVideo: (userId: string, el: HTMLVideoElement | null) => void;
  disconnect: () => Promise<void>;
}

export interface ConnectGroupCallParams {
  url: string;
  token: string;
  video: boolean;
  facingMode?: 'user' | 'environment';
  onParticipantsChanged?: (participants: GroupRemoteMediaState[]) => void;
  onActiveSpeakersChanged?: (speakerUserIds: string[]) => void;
  onReconnecting?: () => void;
  onReconnected?: () => void;
  onDisconnected?: (reason?: DisconnectReason | string) => void;
  onMediaError?: (error: CallMediaError) => void;
}

function parseParticipantMeta(p: Participant): {
  userId: string;
  displayName: string;
  avatar: string | null;
} {
  let userId = p.identity;
  let avatar: string | null = null;
  if (p.metadata) {
    try {
      const parsed = JSON.parse(p.metadata);
      if (typeof parsed?.userId === 'string' && parsed.userId) {
        userId = parsed.userId;
      }
      if (typeof parsed?.avatar === 'string' && parsed.avatar) {
        avatar = parsed.avatar;
      }
    } catch {
      // ignore invalid metadata
    }
  }
  return {
    userId,
    displayName: p.name || userId,
    avatar,
  };
}

export async function connectToLiveKitGroupCallRoom(
  params: ConnectGroupCallParams,
): Promise<GroupCallMediaSession> {
  const { Room, RoomEvent, Track, getLogger, LoggerNames } = await import('livekit-client');
  installLiveKitBenignErrorFilter(getLogger, LoggerNames.Engine);

  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    disconnectOnPageLeave: true,
  });

  const remoteMap = new Map<string, GroupRemoteMediaState>();
  const remoteAudioEls = new Map<string, HTMLAudioElement>();
  const boundVideoEls = new Map<string, HTMLVideoElement>();
  let localVideoEl: HTMLVideoElement | null = null;
  let isSpeakerMuted = false;
  let isDisconnecting = false;
  let activeSpeakerUserIds = new Set<string>();

  const emitSnapshot = () => {
    params.onParticipantsChanged?.(Array.from(remoteMap.values()));
  };

  const ensureRemoteState = (p: RemoteParticipant): GroupRemoteMediaState => {
    const meta = parseParticipantMeta(p);
    let existing = remoteMap.get(meta.userId);
    if (!existing) {
      existing = {
        userId: meta.userId,
        identity: p.identity,
        displayName: meta.displayName,
        avatar: meta.avatar,
        isMuted: !p.isMicrophoneEnabled,
        isCameraEnabled: p.isCameraEnabled,
        isSpeaking: activeSpeakerUserIds.has(meta.userId),
        videoTrack: null,
        audioTrack: null,
      };
      remoteMap.set(meta.userId, existing);
    } else {
      existing.identity = p.identity;
      existing.displayName = meta.displayName;
      existing.avatar = meta.avatar;
      existing.isMuted = !p.isMicrophoneEnabled;
      existing.isCameraEnabled = p.isCameraEnabled;
      existing.isSpeaking = activeSpeakerUserIds.has(meta.userId);
    }
    return existing;
  };

  const attachAudioTrack = (userId: string, track: RemoteTrack) => {
    const prevEl = remoteAudioEls.get(userId);
    if (prevEl) {
      prevEl.remove();
      remoteAudioEls.delete(userId);
    }
    const audioEl = track.attach() as HTMLAudioElement;
    audioEl.muted = isSpeakerMuted;
    audioEl.autoplay = true;
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);
    remoteAudioEls.set(userId, audioEl);
    audioEl.play().catch((err) => {
      console.warn('[GroupCall/LiveKit] Remote audio autoplay blocked:', err?.message || err);
    });
  };

  const detachAudioTrack = (userId: string, track?: RemoteTrack | null) => {
    track?.detach();
    const el = remoteAudioEls.get(userId);
    if (el) {
      el.remove();
      remoteAudioEls.delete(userId);
    }
  };

  const syncBoundVideo = (userId: string, track: RemoteTrack | null) => {
    const el = boundVideoEls.get(userId);
    if (!el || !track) return;
    track.attach(el);
  };

  const getLocalVideoTrack = (): LocalVideoTrack | null => {
    const pub = Array.from(room.localParticipant.videoTrackPublications.values())[0];
    return (pub?.videoTrack as LocalVideoTrack) || null;
  };

  const cleanupAllAudio = () => {
    for (const el of remoteAudioEls.values()) {
      el.remove();
    }
    remoteAudioEls.clear();
  };

  room.on(RoomEvent.ParticipantConnected, (participant) => {
    ensureRemoteState(participant);
    emitSnapshot();
  });

  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    const meta = parseParticipantMeta(participant);
    const existing = remoteMap.get(meta.userId);
    if (existing?.videoTrack) existing.videoTrack.detach();
    detachAudioTrack(meta.userId, existing?.audioTrack);
    remoteMap.delete(meta.userId);
    emitSnapshot();
  });

  room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
    const state = ensureRemoteState(participant);
    if (track.kind === Track.Kind.Video) {
      state.videoTrack = track;
      state.isCameraEnabled = true;
      syncBoundVideo(state.userId, track);
    } else if (track.kind === Track.Kind.Audio) {
      state.audioTrack = track;
      state.isMuted = false;
      attachAudioTrack(state.userId, track);
    }
    emitSnapshot();
  });

  room.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
    const state = ensureRemoteState(participant);
    if (track.kind === Track.Kind.Video) {
      track.detach();
      if (state.videoTrack === track) state.videoTrack = null;
      state.isCameraEnabled = false;
    } else if (track.kind === Track.Kind.Audio) {
      detachAudioTrack(state.userId, track);
      if (state.audioTrack === track) state.audioTrack = null;
    }
    emitSnapshot();
  });

  room.on(RoomEvent.TrackMuted, (pub, participant) => {
    if (participant === room.localParticipant) return;
    const state = ensureRemoteState(participant as RemoteParticipant);
    if (pub.kind === Track.Kind.Audio) state.isMuted = true;
    if (pub.kind === Track.Kind.Video) state.isCameraEnabled = false;
    emitSnapshot();
  });

  room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
    if (participant === room.localParticipant) return;
    const state = ensureRemoteState(participant as RemoteParticipant);
    if (pub.kind === Track.Kind.Audio) state.isMuted = false;
    if (pub.kind === Track.Kind.Video) state.isCameraEnabled = true;
    emitSnapshot();
  });

  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    const next = new Set<string>();
    for (const sp of speakers) {
      next.add(parseParticipantMeta(sp).userId);
    }
    activeSpeakerUserIds = next;
    for (const [uid, st] of remoteMap.entries()) {
      st.isSpeaking = next.has(uid);
    }
    params.onActiveSpeakersChanged?.(Array.from(next));
    emitSnapshot();
  });

  room.on(RoomEvent.Reconnecting, () => params.onReconnecting?.());
  room.on(RoomEvent.Reconnected, () => params.onReconnected?.());
  room.on(RoomEvent.Disconnected, (reason) => {
    cleanupAllAudio();
    params.onDisconnected?.(reason);
  });

  const resolvedUrl = resolveLiveKitClientUrl(params.url);
  await room.connect(resolvedUrl, params.token);

  // Seed already-connected remote participants
  for (const participant of room.remoteParticipants.values()) {
    const state = ensureRemoteState(participant);
    for (const pub of participant.trackPublications.values()) {
      if (pub.track) {
        if (pub.track.kind === Track.Kind.Video) {
          state.videoTrack = pub.track as RemoteTrack;
          state.isCameraEnabled = !pub.isMuted;
          syncBoundVideo(state.userId, pub.track as RemoteTrack);
        } else if (pub.track.kind === Track.Kind.Audio) {
          state.audioTrack = pub.track as RemoteTrack;
          state.isMuted = pub.isMuted;
          attachAudioTrack(state.userId, pub.track as RemoteTrack);
        }
      }
    }
  }
  emitSnapshot();

  // Publish mic and camera independently so denials degrade gracefully
  try {
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch (err) {
    params.onMediaError?.(classifyMediaError('audio', err));
  }

  if (params.video) {
    try {
      await room.localParticipant.setCameraEnabled(true, {
        facingMode: params.facingMode || 'user',
      });
      const track = getLocalVideoTrack();
      if (track && localVideoEl) track.attach(localVideoEl);
    } catch (err) {
      params.onMediaError?.(classifyMediaError('video', err));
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
        if (localVideoEl) track.attach(localVideoEl);
      }
    },
    setSpeakerMuted: (muted: boolean) => {
      isSpeakerMuted = muted;
      for (const el of remoteAudioEls.values()) {
        el.muted = muted;
      }
    },
    setAudioOutputDevice: async (deviceId: string) => {
      let applied = false;
      for (const el of remoteAudioEls.values()) {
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
    getLocalVideoTrack,
    attachLocalVideo: (el: HTMLVideoElement | null) => {
      localVideoEl = el;
      const track = getLocalVideoTrack();
      if (track && el) track.attach(el);
    },
    attachParticipantVideo: (userId: string, el: HTMLVideoElement | null) => {
      if (!el) {
        boundVideoEls.delete(userId);
        return;
      }
      boundVideoEls.set(userId, el);
      const state = remoteMap.get(userId);
      if (state?.videoTrack) {
        state.videoTrack.attach(el);
      }
    },
    disconnect: async () => {
      if (isDisconnecting) return;
      isDisconnecting = true;
      cleanupAllAudio();
      for (const state of remoteMap.values()) {
        state.videoTrack?.detach();
      }
      remoteMap.clear();
      boundVideoEls.clear();
      await room.disconnect();
    },
  };
}
