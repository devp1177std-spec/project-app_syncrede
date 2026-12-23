import type { Room, RemoteTrack } from 'livekit-client';

export async function publishToLiveKitRoom(params: {
  url: string;
  token: string;
  micEnabled?: boolean;
}): Promise<Room> {
  const { Room } = await import('livekit-client');
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
  });

  await room.connect(params.url, params.token);
  await room.localParticipant.setCameraEnabled(true);
  await room.localParticipant.setMicrophoneEnabled(params.micEnabled !== false);
  return room;
}

export async function subscribeToLiveKitRoom(params: {
  url: string;
  token: string;
  videoEl: HTMLVideoElement | null;
  onTrackReady?: () => void;
  onDisconnected?: () => void;
}): Promise<Room> {
  const { Room, RoomEvent, Track } = await import('livekit-client');
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
  });

  const attachedAudioEls: HTMLMediaElement[] = [];

  const attachTrack = (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Video && params.videoEl) {
      track.attach(params.videoEl);
      params.onTrackReady?.();
    } else if (track.kind === Track.Kind.Audio) {
      const audioEl = track.attach();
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

  room.on(RoomEvent.Disconnected, () => {
    for (const el of attachedAudioEls) {
      el.remove();
    }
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

  return room;
}
