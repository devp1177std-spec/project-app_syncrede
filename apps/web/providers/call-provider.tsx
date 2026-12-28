'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  SocketEvents,
  type CallDto,
  type CallHandledPayload,
  type CallType,
  type CallUserPreviewDto,
  type GroupCallDto,
  type GroupCallEndedPayload,
  type GroupCallHandledPayload,
  type GroupCallIncomingPayload,
  type GroupCallMediaStatePayload,
  type GroupCallParticipantUpdatedPayload,
  type GroupCallTypeUpgradedPayload,
} from '@social/types';
import { useAuth } from '@/providers/auth-provider';
import { useSocket } from '@/providers/socket-provider';
import { apiClient } from '@/lib/api-client';
import {
  connectToLiveKitCallRoom,
  type CallMediaError,
  type CallMediaSession,
} from '@/lib/livekit-call';
import {
  connectToLiveKitGroupCallRoom,
  type GroupCallMediaSession,
  type GroupRemoteMediaState,
} from '@/lib/livekit-group-call';
import { useCallRingtone } from '@/hooks/use-call-ringtone';

export type CallUiPhase =
  | 'idle'
  | 'calling'
  | 'ringing'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'declined'
  | 'missed'
  | 'cancelled'
  | 'ended'
  | 'failed'
  | 'busy'
  | 'offline';

interface CallContextValue {
  phase: CallUiPhase;
  activeCall: CallDto | null;
  peer: CallUserPreviewDto | null;
  callType: CallType;
  isIncoming: boolean;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isSpeakerMuted: boolean;
  facingMode: 'user' | 'environment';
  hasRemoteVideo: boolean;
  durationSec: number;
  errorMessage: string | null;
  mediaWarning: string | null;
  isFullscreen: boolean;
  startCall: (conversationId: string, peer: CallUserPreviewDto, type: CallType) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  cancelCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  toggleSpeaker: () => void;
  setAudioOutputDevice: (deviceId: string) => Promise<boolean>;
  attachLocalVideo: (el: HTMLVideoElement | null) => void;
  attachRemoteVideo: (el: HTMLVideoElement | null) => void;
  setFullscreen: (value: boolean) => void;
  dismissStatus: () => void;

  // Group calling state & actions
  groupCall: GroupCallDto | null;
  groupCallPhase: 'idle' | 'incoming' | 'outgoing' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'failed';
  groupRemoteMedia: GroupRemoteMediaState[];
  activeSpeakerUserIds: string[];
  groupDurationSec: number;
  groupLayout: 'grid' | 'speaker';
  isGroupMinimized: boolean;
  isGroupParticipantListOpen: boolean;
  groupErrorMessage: string | null;
  groupMediaWarning: string | null;
  startGroupCall: (groupId: string, type: CallType, inviteeIds: string[]) => Promise<boolean>;
  acceptGroupCall: () => Promise<void>;
  declineGroupCall: () => Promise<void>;
  joinGroupCall: (callId: string) => Promise<boolean>;
  inviteGroupCallMembers: (userIds: string[]) => Promise<{ invitedIds: string[]; skippedIds: string[] } | null>;
  leaveGroupCall: () => Promise<void>;
  endGroupCallForAll: () => Promise<void>;
  setGroupLayout: (layout: 'grid' | 'speaker') => void;
  setGroupMinimized: (minimized: boolean) => void;
  setGroupParticipantListOpen: (open: boolean) => void;
  attachGroupParticipantVideo: (userId: string, el: HTMLVideoElement | null) => void;
  dismissGroupStatus: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

const TERMINAL_PHASES = new Set<CallUiPhase>([
  'declined',
  'missed',
  'cancelled',
  'ended',
  'failed',
  'busy',
  'offline',
]);

function getTabDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  const key = 'social_call_device_id';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

const REMOTE_DISCONNECT_GRACE_MS = 12_000;

const SERVER_CLOSED_DISCONNECT_REASONS = new Set<string>([
  '1', // CLIENT_INITIATED
  '4', // ROOM_DELETED
  '5', // PARTICIPANT_REMOVED
  'CLIENT_INITIATED',
  'ROOM_DELETED',
  'PARTICIPANT_REMOVED',
]);

function getFriendlyConnectionError(err: unknown): string {
  const isInsecure =
    typeof window !== 'undefined' &&
    window.isSecureContext === false &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  if (isInsecure) {
    return 'Browser blocked media on plain HTTP. Use HTTPS or enable the Chrome insecure-origin flag for LAN testing.';
  }
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone or camera permission was denied.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone or camera device found.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not connect to the call server. Check your network and try again.';
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { socket } = useSocket();

  const [phase, setPhase] = useState<CallUiPhase>('idle');
  const [activeCall, setActiveCall] = useState<CallDto | null>(null);
  const [peer, setPeer] = useState<CallUserPreviewDto | null>(null);
  const [callType, setCallType] = useState<CallType>('VOICE');
  const [isIncoming, setIsIncoming] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraEnabled, setIsCameraEnabled] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const mediaSessionRef = useRef<CallMediaSession | null>(null);
  const pendingCredentialsRef = useRef<{ url: string; token: string } | null>(null);
  const activeCallRef = useRef<CallDto | null>(null);
  const phaseRef = useRef<CallUiPhase>('idle');
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteDisconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  const isEndingRef = useRef(false);
  const localVideoElRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoElRef = useRef<HTMLVideoElement | null>(null);
  const deviceIdRef = useRef<string>('web');

  // Group call state
  const [groupCall, setGroupCall] = useState<GroupCallDto | null>(null);
  const [groupCallPhase, setGroupCallPhase] = useState<
    'idle' | 'incoming' | 'outgoing' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'failed'
  >('idle');
  const [groupRemoteMedia, setGroupRemoteMedia] = useState<GroupRemoteMediaState[]>([]);
  const [activeSpeakerUserIds, setActiveSpeakerUserIds] = useState<string[]>([]);
  const [groupDurationSec, setGroupDurationSec] = useState(0);
  const [groupLayout, setGroupLayout] = useState<'grid' | 'speaker'>('grid');
  const [isGroupMinimized, setIsGroupMinimized] = useState(false);
  const [isGroupParticipantListOpen, setIsGroupParticipantListOpen] = useState(false);
  const [groupErrorMessage, setGroupErrorMessage] = useState<string | null>(null);
  const [groupMediaWarning, setGroupMediaWarning] = useState<string | null>(null);

  const groupSessionRef = useRef<GroupCallMediaSession | null>(null);
  const groupCallRef = useRef<GroupCallDto | null>(null);
  const groupPhaseRef = useRef<typeof groupCallPhase>('idle');
  const groupDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const groupDurationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const groupAnchorRef = useRef<number | null>(null);

  useEffect(() => {
    groupCallRef.current = groupCall;
  }, [groupCall]);

  useEffect(() => {
    groupPhaseRef.current = groupCallPhase;
  }, [groupCallPhase]);

  useEffect(() => {
    deviceIdRef.current = getTabDeviceId();
  }, []);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const ringtoneMode = useMemo(() => {
    if (phase === 'incoming' || groupCallPhase === 'incoming') return 'incoming';
    if (phase === 'calling' || phase === 'ringing' || groupCallPhase === 'outgoing') return 'outgoing';
    return 'none';
  }, [phase, groupCallPhase]);

  useCallRingtone(ringtoneMode);

  const clearRemoteDisconnectTimer = useCallback(() => {
    if (remoteDisconnectTimerRef.current) {
      clearTimeout(remoteDisconnectTimerRef.current);
      remoteDisconnectTimerRef.current = null;
    }
  }, []);

  const stopDurationTimer = useCallback(() => {
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    connectedAtRef.current = null;
  }, []);

  const startDurationTimer = useCallback(
    (anchorIso?: string | null) => {
      stopDurationTimer();
      const anchor = anchorIso ? new Date(anchorIso).getTime() : Date.now();
      connectedAtRef.current = Number.isFinite(anchor) ? anchor : Date.now();
      const tick = () => {
        if (!connectedAtRef.current) return;
        setDurationSec(Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000)));
      };
      tick();
      durationTimerRef.current = setInterval(tick, 1000);
    },
    [stopDurationTimer],
  );

  const cleanupMedia = useCallback(async () => {
    pendingCredentialsRef.current = null;
    const session = mediaSessionRef.current;
    mediaSessionRef.current = null;
    if (session) {
      try {
        await session.disconnect();
      } catch {
        // ignore
      }
    }
    setHasRemoteVideo(false);
    setIsMuted(false);
    setIsSpeakerMuted(false);
    setMediaWarning(null);
    setIsFullscreen(false);
  }, []);

  const scheduleDismiss = useCallback((delayMs = 2600) => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = setTimeout(() => {
      setPhase('idle');
      setActiveCall(null);
      setPeer(null);
      setErrorMessage(null);
      setMediaWarning(null);
      setDurationSec(0);
      isEndingRef.current = false;
    }, delayMs);
  }, []);

  const transitionToTerminal = useCallback(
    (nextPhase: CallUiPhase, message?: string | null, finalDurationSec?: number | null) => {
      if (TERMINAL_PHASES.has(phaseRef.current) && phaseRef.current === nextPhase) {
        return;
      }
      console.info('[Call] Transitioning to terminal phase:', {
        callId: activeCallRef.current?.id,
        from: phaseRef.current,
        to: nextPhase,
        message: message || null,
      });
      clearRemoteDisconnectTimer();
      stopDurationTimer();
      cleanupMedia().catch(() => {});
      if (typeof finalDurationSec === 'number') {
        setDurationSec(finalDurationSec);
      }
      setErrorMessage(message || null);
      setPhase(nextPhase);
      isEndingRef.current = false;
      scheduleDismiss(nextPhase === 'failed' ? 4200 : 2400);
    },
    [cleanupMedia, clearRemoteDisconnectTimer, scheduleDismiss, stopDurationTimer],
  );

  const dismissStatus = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (TERMINAL_PHASES.has(phaseRef.current)) {
      setPhase('idle');
      setActiveCall(null);
      setPeer(null);
      setErrorMessage(null);
      setDurationSec(0);
    }
  }, []);

  const connectMedia = useCallback(
    async (call: CallDto, url: string, token: string) => {
      clearRemoteDisconnectTimer();
      await cleanupMedia();
      isEndingRef.current = false;
      setPhase('connecting');
      setIsCameraEnabled(call.type === 'VIDEO');
      setMediaWarning(null);

      try {
        const session = await connectToLiveKitCallRoom({
          url,
          token,
          video: call.type === 'VIDEO',
          facingMode,
          onRemoteVideoChanged: (hasVideo) => setHasRemoteVideo(hasVideo),
          onRemoteParticipantConnected: (identity) => {
            console.info('[Call] Peer joined room:', { callId: call.id, identity });
            clearRemoteDisconnectTimer();
            if (
              phaseRef.current === 'connecting' ||
              phaseRef.current === 'ringing' ||
              phaseRef.current === 'reconnecting'
            ) {
              setPhase('connected');
              if (!connectedAtRef.current) {
                startDurationTimer(call.answeredAt || undefined);
              }
              apiClient.calls.markConnected(call.id).catch(() => {});
            }
          },
          onRemoteParticipantDisconnected: (identity) => {
            console.warn('[Call] Peer disconnected; starting grace period', {
              callId: call.id,
              identity,
              graceMs: REMOTE_DISCONNECT_GRACE_MS,
            });
            if (phaseRef.current === 'connected' || phaseRef.current === 'reconnecting') {
              setPhase('reconnecting');
              clearRemoteDisconnectTimer();
              remoteDisconnectTimerRef.current = setTimeout(() => {
                if (phaseRef.current === 'reconnecting' && activeCallRef.current?.id === call.id) {
                  console.info('[Call] Peer did not rejoin within grace period; ending call', {
                    callId: call.id,
                  });
                  apiClient.calls
                    .end(call.id, { status: 'ENDED', reason: 'peer_timeout' })
                    .catch(() => {});
                  transitionToTerminal('ended', 'Connection to participant was lost.');
                }
              }, REMOTE_DISCONNECT_GRACE_MS);
            }
          },
          onReconnecting: () => {
            if (!isEndingRef.current && phaseRef.current === 'connected') {
              setPhase('reconnecting');
            }
          },
          onReconnected: () => {
            clearRemoteDisconnectTimer();
            if (!isEndingRef.current && phaseRef.current === 'reconnecting') {
              setPhase('connected');
            }
          },
          onDisconnected: (reason) => {
            const reasonStr = String(reason ?? '');
            console.info('[Call] LiveKit disconnected callback', {
              callId: call.id,
              reason: reasonStr,
              phase: phaseRef.current,
              isEnding: isEndingRef.current,
            });
            if (isEndingRef.current || TERMINAL_PHASES.has(phaseRef.current)) {
              return;
            }
            if (
              phaseRef.current === 'connected' ||
              phaseRef.current === 'reconnecting' ||
              phaseRef.current === 'connecting'
            ) {
              if (!SERVER_CLOSED_DISCONNECT_REASONS.has(reasonStr)) {
                apiClient.calls
                  .end(call.id, {
                    status: 'FAILED',
                    reason: `livekit_disconnect_${reasonStr || 'unknown'}`.slice(0, 90),
                  })
                  .catch(() => {});
              }
              transitionToTerminal(
                SERVER_CLOSED_DISCONNECT_REASONS.has(reasonStr) ? 'ended' : 'failed',
                SERVER_CLOSED_DISCONNECT_REASONS.has(reasonStr)
                  ? null
                  : 'Connection lost. Please check your network and try again.',
              );
            }
          },
          onMediaError: (mediaErr: CallMediaError) => {
            setMediaWarning(mediaErr.message);
            if (mediaErr.kind === 'audio') {
              setIsMuted(true);
            } else if (mediaErr.kind === 'video') {
              setIsCameraEnabled(false);
            }
          },
        });

        // If user cancelled/ended while connecting, disconnect right away
        if (!activeCallRef.current || activeCallRef.current.id !== call.id || isEndingRef.current) {
          await session.disconnect();
          return;
        }

        mediaSessionRef.current = session;
        if (localVideoElRef.current) session.attachLocalVideo(localVideoElRef.current);
        if (remoteVideoElRef.current) session.attachRemoteVideo(remoteVideoElRef.current);

        setPhase('connected');
        startDurationTimer(call.answeredAt || undefined);
        apiClient.calls.markConnected(call.id).catch(() => {});
      } catch (err) {
        const friendly = getFriendlyConnectionError(err);
        console.error('[Call] Failed to connect to LiveKit room:', {
          callId: call.id,
          error: err instanceof Error ? err.message : err,
        });
        apiClient.calls
          .end(call.id, { status: 'FAILED', reason: 'livekit_connect_failed' })
          .catch(() => {});
        transitionToTerminal('failed', friendly);
      }
    },
    [cleanupMedia, clearRemoteDisconnectTimer, facingMode, startDurationTimer, transitionToTerminal],
  );

  const startCall = useCallback(
    async (conversationId: string, targetPeer: CallUserPreviewDto, type: CallType) => {
      if (phaseRef.current !== 'idle' && !TERMINAL_PHASES.has(phaseRef.current)) {
        return;
      }
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }

      setPeer(targetPeer);
      setCallType(type);
      setIsIncoming(false);
      setErrorMessage(null);
      setDurationSec(0);
      setPhase('calling');
      setIsCameraEnabled(type === 'VIDEO');

      const res = await apiClient.calls.initiate(conversationId, type);
      if (!res.success || !res.data) {
        transitionToTerminal('failed', res.error?.message || 'Unable to start call.');
        return;
      }

      const data = res.data;
      setActiveCall(data.call);

      if (data.offline) {
        transitionToTerminal('offline', `${targetPeer.displayName} is currently offline.`);
        return;
      }

      if (data.busy) {
        transitionToTerminal('busy', `${targetPeer.displayName} is on another call.`);
        return;
      }

      if (data.livekitUrl && data.token) {
        pendingCredentialsRef.current = { url: data.livekitUrl, token: data.token };
      }
    },
    [transitionToTerminal],
  );

  const acceptCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) return;

    setPhase('connecting');
    const res = await apiClient.calls.accept(call.id, deviceIdRef.current);
    if (!res.success || !res.data) {
      transitionToTerminal('failed', res.error?.message || 'Could not accept call.');
      return;
    }

    setActiveCall(res.data.call);
    if (res.data.livekitUrl && res.data.token) {
      await connectMedia(res.data.call, res.data.livekitUrl, res.data.token);
    } else {
      transitionToTerminal('failed', 'Call server is unavailable.');
    }
  }, [connectMedia, transitionToTerminal]);

  const declineCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) {
      setPhase('idle');
      return;
    }
    await apiClient.calls.decline(call.id).catch(() => {});
    transitionToTerminal('declined');
  }, [transitionToTerminal]);

  const cancelCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) {
      setPhase('idle');
      return;
    }
    await apiClient.calls.cancel(call.id).catch(() => {});
    transitionToTerminal('cancelled');
  }, [transitionToTerminal]);

  const endCall = useCallback(async () => {
    if (isEndingRef.current) return;
    isEndingRef.current = true;
    clearRemoteDisconnectTimer();
    const call = activeCallRef.current;
    if (!call) {
      transitionToTerminal('ended');
      return;
    }
    const finalDur = durationSec;
    console.info('[Call] Ending call by local user:', { callId: call.id, durationSec: finalDur });
    const res = await apiClient.calls.end(call.id, { status: 'ENDED' }).catch(() => null);
    transitionToTerminal('ended', null, res?.data?.durationSec ?? finalDur);
  }, [clearRemoteDisconnectTimer, durationSec, transitionToTerminal]);

  const toggleMute = useCallback(async () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (groupSessionRef.current) {
      await groupSessionRef.current.setMicrophoneEnabled(!nextMuted).catch(() => {});
      if (groupCallRef.current?.id) {
        socket?.emit(SocketEvents.GROUP_CALL_MEDIA_STATE, {
          callId: groupCallRef.current.id,
          isMuted: nextMuted,
        });
      }
      return;
    }
    if (mediaSessionRef.current) {
      await mediaSessionRef.current.setMicrophoneEnabled(!nextMuted).catch(() => {});
    }
  }, [isMuted, socket]);

  const toggleCamera = useCallback(async () => {
    const nextEnabled = !isCameraEnabled;
    setIsCameraEnabled(nextEnabled);
    if (groupSessionRef.current) {
      await groupSessionRef.current.setCameraEnabled(nextEnabled).catch(() => {});
      if (groupCallRef.current?.id) {
        socket?.emit(SocketEvents.GROUP_CALL_MEDIA_STATE, {
          callId: groupCallRef.current.id,
          isCameraOn: nextEnabled,
        });
      }
      return;
    }
    if (mediaSessionRef.current) {
      await mediaSessionRef.current.setCameraEnabled(nextEnabled).catch(() => {});
    }
  }, [isCameraEnabled, socket]);

  const switchCamera = useCallback(async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (groupSessionRef.current && isCameraEnabled) {
      await groupSessionRef.current.switchCamera(nextFacing).catch(() => {});
      return;
    }
    if (mediaSessionRef.current && isCameraEnabled) {
      await mediaSessionRef.current.switchCamera(nextFacing).catch(() => {});
    }
  }, [facingMode, isCameraEnabled]);

  const toggleSpeaker = useCallback(() => {
    const next = !isSpeakerMuted;
    setIsSpeakerMuted(next);
    mediaSessionRef.current?.setSpeakerMuted(next);
    groupSessionRef.current?.setSpeakerMuted(next);
  }, [isSpeakerMuted]);

  const setAudioOutputDevice = useCallback(async (deviceId: string) => {
    if (groupSessionRef.current) return groupSessionRef.current.setAudioOutputDevice(deviceId);
    if (!mediaSessionRef.current) return false;
    return mediaSessionRef.current.setAudioOutputDevice(deviceId);
  }, []);

  const attachLocalVideo = useCallback((el: HTMLVideoElement | null) => {
    localVideoElRef.current = el;
    mediaSessionRef.current?.attachLocalVideo(el);
    groupSessionRef.current?.attachLocalVideo(el);
  }, []);

  const attachGroupParticipantVideo = useCallback((userId: string, el: HTMLVideoElement | null) => {
    groupSessionRef.current?.attachParticipantVideo(userId, el);
  }, []);

  // Group call helpers
  const stopGroupDurationTimer = useCallback(() => {
    if (groupDurationTimerRef.current) {
      clearInterval(groupDurationTimerRef.current);
      groupDurationTimerRef.current = null;
    }
    groupAnchorRef.current = null;
  }, []);

  const startGroupDurationTimer = useCallback(
    (anchorIso?: string | null) => {
      stopGroupDurationTimer();
      const anchor = anchorIso ? new Date(anchorIso).getTime() : Date.now();
      groupAnchorRef.current = Number.isFinite(anchor) ? anchor : Date.now();
      const tick = () => {
        if (!groupAnchorRef.current) return;
        setGroupDurationSec(Math.max(0, Math.floor((Date.now() - groupAnchorRef.current) / 1000)));
      };
      tick();
      groupDurationTimerRef.current = setInterval(tick, 1000);
    },
    [stopGroupDurationTimer],
  );

  const cleanupGroupMedia = useCallback(async () => {
    const session = groupSessionRef.current;
    groupSessionRef.current = null;
    if (session) {
      try {
        await session.disconnect();
      } catch {
        // ignore
      }
    }
    setGroupRemoteMedia([]);
    setActiveSpeakerUserIds([]);
    setGroupMediaWarning(null);
    setIsGroupParticipantListOpen(false);
    setIsGroupMinimized(false);
  }, []);

  const finishGroupCallLocal = useCallback(
    (targetPhase: 'ended' | 'failed', message?: string | null) => {
      stopGroupDurationTimer();
      const activeId = groupCallRef.current?.id;
      if (activeId) {
        socket?.emit(SocketEvents.GROUP_CALL_LEAVE_ROOM, { callId: activeId });
      }
      cleanupGroupMedia().catch(() => {});
      setGroupErrorMessage(message || null);
      setGroupCallPhase(targetPhase);
      if (groupDismissTimerRef.current) clearTimeout(groupDismissTimerRef.current);
      groupDismissTimerRef.current = setTimeout(() => {
        setGroupCallPhase('idle');
        setGroupCall(null);
        setGroupErrorMessage(null);
        setGroupDurationSec(0);
      }, targetPhase === 'failed' ? 3800 : 2000);
    },
    [cleanupGroupMedia, socket, stopGroupDurationTimer],
  );

  const dismissGroupStatus = useCallback(() => {
    if (groupDismissTimerRef.current) {
      clearTimeout(groupDismissTimerRef.current);
      groupDismissTimerRef.current = null;
    }
    if (groupPhaseRef.current === 'ended' || groupPhaseRef.current === 'failed') {
      setGroupCallPhase('idle');
      setGroupCall(null);
      setGroupErrorMessage(null);
      setGroupDurationSec(0);
    }
  }, []);

  const connectGroupMedia = useCallback(
    async (call: GroupCallDto, url: string, token: string, initialPhase: 'outgoing' | 'connected') => {
      await cleanupGroupMedia();
      setIsCameraEnabled(call.type === 'VIDEO');
      setIsMuted(false);
      setIsSpeakerMuted(false);
      setGroupMediaWarning(null);
      setGroupErrorMessage(null);
      setGroupLayout('grid');
      setGroupCallPhase(initialPhase === 'outgoing' ? 'outgoing' : 'connecting');

      try {
        const session = await connectToLiveKitGroupCallRoom({
          url,
          token,
          video: call.type === 'VIDEO',
          facingMode,
          onParticipantsChanged: (list) => setGroupRemoteMedia(list),
          onActiveSpeakersChanged: (ids) => setActiveSpeakerUserIds(ids),
          onReconnecting: () => {
            if (groupPhaseRef.current === 'connected') setGroupCallPhase('reconnecting');
          },
          onReconnected: () => {
            if (groupPhaseRef.current === 'reconnecting') setGroupCallPhase('connected');
          },
          onDisconnected: () => {
            if (
              groupPhaseRef.current === 'connected' ||
              groupPhaseRef.current === 'reconnecting' ||
              groupPhaseRef.current === 'outgoing'
            ) {
              finishGroupCallLocal('ended', null);
            }
          },
          onMediaError: (err) => {
            setGroupMediaWarning(err.message);
            if (err.kind === 'audio') setIsMuted(true);
            if (err.kind === 'video') setIsCameraEnabled(false);
          },
        });

        if (!groupCallRef.current || groupCallRef.current.id !== call.id) {
          await session.disconnect();
          return;
        }

        groupSessionRef.current = session;
        if (localVideoElRef.current) session.attachLocalVideo(localVideoElRef.current);
        socket?.emit(SocketEvents.GROUP_CALL_JOIN_ROOM, { callId: call.id });

        if (call.status === 'ACTIVE' || initialPhase === 'connected') {
          setGroupCallPhase('connected');
          startGroupDurationTimer(call.activatedAt || call.startedAt);
        }
      } catch (err) {
        finishGroupCallLocal('failed', getFriendlyConnectionError(err));
      }
    },
    [cleanupGroupMedia, facingMode, finishGroupCallLocal, socket, startGroupDurationTimer],
  );

  const startGroupCall = useCallback(
    async (groupId: string, type: CallType, inviteeIds: string[]): Promise<boolean> => {
      if (phaseRef.current !== 'idle' && !TERMINAL_PHASES.has(phaseRef.current)) return false;
      if (groupPhaseRef.current !== 'idle' && groupPhaseRef.current !== 'ended' && groupPhaseRef.current !== 'failed') {
        return false;
      }
      if (groupDismissTimerRef.current) {
        clearTimeout(groupDismissTimerRef.current);
        groupDismissTimerRef.current = null;
      }

      setGroupErrorMessage(null);
      setGroupDurationSec(0);
      setGroupCallPhase('connecting');

      const res = await apiClient.groupCalls.initiate(groupId, type, inviteeIds);
      if (!res.success || !res.data) {
        finishGroupCallLocal('failed', res.error?.message || 'Unable to start group call.');
        return false;
      }

      setGroupCall(res.data.call);
      if (res.data.livekitUrl && res.data.token) {
        await connectGroupMedia(res.data.call, res.data.livekitUrl, res.data.token, 'outgoing');
      }
      return true;
    },
    [connectGroupMedia, finishGroupCallLocal],
  );

  const acceptGroupCall = useCallback(async () => {
    const call = groupCallRef.current;
    if (!call) return;
    setGroupCallPhase('connecting');
    const res = await apiClient.groupCalls.accept(call.id, deviceIdRef.current);
    if (!res.success || !res.data) {
      finishGroupCallLocal('failed', res.error?.message || 'Could not accept group call.');
      return;
    }
    setGroupCall(res.data.call);
    if (res.data.livekitUrl && res.data.token) {
      await connectGroupMedia(res.data.call, res.data.livekitUrl, res.data.token, 'connected');
    } else {
      finishGroupCallLocal('failed', 'Call server is unavailable.');
    }
  }, [connectGroupMedia, finishGroupCallLocal]);

  const declineGroupCall = useCallback(async () => {
    const call = groupCallRef.current;
    if (!call) {
      setGroupCallPhase('idle');
      return;
    }
    await apiClient.groupCalls.decline(call.id).catch(() => {});
    setGroupCallPhase('idle');
    setGroupCall(null);
  }, []);

  const joinGroupCall = useCallback(
    async (callId: string): Promise<boolean> => {
      if (phaseRef.current !== 'idle' && !TERMINAL_PHASES.has(phaseRef.current)) return false;
      if (groupCallRef.current?.id === callId && (groupPhaseRef.current === 'connected' || groupPhaseRef.current === 'outgoing')) {
        setIsGroupMinimized(false);
        return true;
      }
      setGroupCallPhase('connecting');
      setGroupErrorMessage(null);
      const res = await apiClient.groupCalls.join(callId, deviceIdRef.current);
      if (!res.success || !res.data) {
        finishGroupCallLocal('failed', res.error?.message || 'Unable to join group call.');
        return false;
      }
      setGroupCall(res.data.call);
      if (res.data.livekitUrl && res.data.token) {
        await connectGroupMedia(res.data.call, res.data.livekitUrl, res.data.token, 'connected');
      } else {
        finishGroupCallLocal('failed', 'Call server is unavailable.');
        return false;
      }
      return true;
    },
    [connectGroupMedia, finishGroupCallLocal],
  );

  const inviteGroupCallMembers = useCallback(async (userIds: string[]) => {
    const call = groupCallRef.current;
    if (!call || userIds.length === 0) return null;
    const res = await apiClient.groupCalls.invite(call.id, userIds);
    if (res.success && res.data) {
      setGroupCall(res.data.call);
      return { invitedIds: res.data.invitedIds, skippedIds: res.data.skippedIds };
    }
    return null;
  }, []);

  const leaveGroupCall = useCallback(async () => {
    const call = groupCallRef.current;
    if (!call) {
      finishGroupCallLocal('ended');
      return;
    }
    await apiClient.groupCalls.leave(call.id).catch(() => {});
    finishGroupCallLocal('ended');
  }, [finishGroupCallLocal]);

  const endGroupCallForAll = useCallback(async () => {
    const call = groupCallRef.current;
    if (!call) {
      finishGroupCallLocal('ended');
      return;
    }
    await apiClient.groupCalls.endForAll(call.id).catch(() => {});
    finishGroupCallLocal('ended');
  }, [finishGroupCallLocal]);

  const attachRemoteVideo = useCallback((el: HTMLVideoElement | null) => {
    remoteVideoElRef.current = el;
    mediaSessionRef.current?.attachRemoteVideo(el);
  }, []);

  // Subscribe to real-time call signaling events
  useEffect(() => {
    if (!socket || !user?.id) return;

    const handleIncoming = (payload: { call: CallDto; caller: CallUserPreviewDto }) => {
      if (!payload?.call) return;
      if (phaseRef.current !== 'idle' && !TERMINAL_PHASES.has(phaseRef.current)) {
        return;
      }
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      setActiveCall(payload.call);
      setPeer(payload.caller || payload.call.caller);
      setCallType(payload.call.type);
      setIsIncoming(true);
      setErrorMessage(null);
      setDurationSec(0);
      setPhase('incoming');
      apiClient.calls.markRinging(payload.call.id).catch(() => {});
    };

    const handleRinging = (payload: { callId: string }) => {
      if (activeCallRef.current?.id === payload?.callId && phaseRef.current === 'calling') {
        setPhase('ringing');
      }
    };

    const handleAccepted = (payload: { callId: string }) => {
      const call = activeCallRef.current;
      if (!call || call.id !== payload?.callId) return;
      const creds = pendingCredentialsRef.current;
      if (creds) {
        connectMedia(call, creds.url, creds.token);
      } else {
        apiClient.calls
          .refreshToken(call.id)
          .then((res) => {
            if (res.success && res.data?.livekitUrl && res.data?.token) {
              connectMedia(call, res.data.livekitUrl, res.data.token);
            }
          })
          .catch(() => {});
      }
    };

    const handleDeclined = (payload: { callId: string }) => {
      if (activeCallRef.current?.id === payload?.callId) {
        transitionToTerminal('declined');
      }
    };

    const handleCancelled = (payload: { callId: string }) => {
      if (activeCallRef.current?.id === payload?.callId) {
        transitionToTerminal('cancelled');
      }
    };

    const handleMissed = (payload: { callId: string }) => {
      if (activeCallRef.current?.id === payload?.callId) {
        transitionToTerminal('missed');
      }
    };

    const handleConnected = (payload: { callId: string; answeredAt?: string }) => {
      if (activeCallRef.current?.id === payload?.callId) {
        setPhase('connected');
        startDurationTimer(payload.answeredAt);
      }
    };

    const handleEnded = (payload: {
      callId: string;
      status?: string;
      durationSec?: number | null;
    }) => {
      if (activeCallRef.current?.id === payload?.callId) {
        transitionToTerminal(
          payload.status === 'FAILED' ? 'failed' : 'ended',
          null,
          payload.durationSec,
        );
      }
    };

    const handleHandled = (payload: CallHandledPayload & { deviceId?: string | null }) => {
      if (activeCallRef.current?.id !== payload?.callId) return;
      if (payload.deviceId && payload.deviceId === deviceIdRef.current) return;
      if (phaseRef.current === 'incoming') {
        dismissStatus();
        setPhase('idle');
        setActiveCall(null);
        setPeer(null);
      }
    };

    socket.on(SocketEvents.CALL_INCOMING, handleIncoming);
    socket.on(SocketEvents.CALL_RINGING, handleRinging);
    socket.on(SocketEvents.CALL_ACCEPTED, handleAccepted);
    socket.on(SocketEvents.CALL_DECLINED, handleDeclined);
    socket.on(SocketEvents.CALL_CANCELLED, handleCancelled);
    socket.on(SocketEvents.CALL_MISSED, handleMissed);
    socket.on(SocketEvents.CALL_CONNECTED, handleConnected);
    socket.on(SocketEvents.CALL_ENDED, handleEnded);
    socket.on(SocketEvents.CALL_HANDLED, handleHandled);

    return () => {
      socket.off(SocketEvents.CALL_INCOMING, handleIncoming);
      socket.off(SocketEvents.CALL_RINGING, handleRinging);
      socket.off(SocketEvents.CALL_ACCEPTED, handleAccepted);
      socket.off(SocketEvents.CALL_DECLINED, handleDeclined);
      socket.off(SocketEvents.CALL_CANCELLED, handleCancelled);
      socket.off(SocketEvents.CALL_MISSED, handleMissed);
      socket.off(SocketEvents.CALL_CONNECTED, handleConnected);
      socket.off(SocketEvents.CALL_ENDED, handleEnded);
      socket.off(SocketEvents.CALL_HANDLED, handleHandled);
    };
  }, [socket, user?.id, connectMedia, dismissStatus, startDurationTimer, transitionToTerminal]);

  // Recover any active ringing call on mount
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    apiClient.calls
      .getActive()
      .then((res) => {
        if (cancelled || !res.success || !res.data) return;
        const call = res.data;
        if (phaseRef.current !== 'idle') return;
        if (call.recipientId === user.id && (call.status === 'INITIATING' || call.status === 'RINGING')) {
          setActiveCall(call);
          setPeer(call.caller);
          setCallType(call.type);
          setIsIncoming(true);
          setPhase('incoming');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Subscribe to real-time group call signaling events
  useEffect(() => {
    if (!socket || !user?.id) return;

    const handleGroupIncoming = (payload: GroupCallIncomingPayload) => {
      if (!payload?.call) return;
      if (phaseRef.current !== 'idle' && !TERMINAL_PHASES.has(phaseRef.current)) return;
      if (
        groupPhaseRef.current !== 'idle' &&
        groupPhaseRef.current !== 'ended' &&
        groupPhaseRef.current !== 'failed'
      ) {
        return;
      }
      if (groupDismissTimerRef.current) {
        clearTimeout(groupDismissTimerRef.current);
        groupDismissTimerRef.current = null;
      }
      setGroupCall(payload.call);
      setGroupErrorMessage(null);
      setGroupDurationSec(0);
      setGroupCallPhase('incoming');
      apiClient.groupCalls.markRinging(payload.call.id).catch(() => {});
    };

    const handleGroupParticipantUpdated = (payload: GroupCallParticipantUpdatedPayload) => {
      const current = groupCallRef.current;
      if (!current || current.id !== payload?.callId) return;
      setGroupCall((prev) => {
        if (!prev || prev.id !== payload.callId) return prev;
        const exists = prev.participants.some((p) => p.userId === payload.participant.userId);
        const participants = exists
          ? prev.participants.map((p) =>
              p.userId === payload.participant.userId ? payload.participant : p,
            )
          : [...prev.participants, payload.participant];
        const nextStatus =
          prev.status === 'RINGING' &&
          payload.participant.status === 'JOINED' &&
          payload.participant.userId !== prev.initiatorId
            ? 'ACTIVE'
            : prev.status;
        return {
          ...prev,
          status: nextStatus,
          participants,
          activeParticipantCount: payload.activeParticipantCount,
        };
      });
      if (
        groupPhaseRef.current === 'outgoing' &&
        payload.participant.status === 'JOINED' &&
        payload.participant.userId !== user.id
      ) {
        setGroupCallPhase('connected');
        startGroupDurationTimer();
      }
    };

    const handleGroupMediaState = (payload: GroupCallMediaStatePayload) => {
      const current = groupCallRef.current;
      if (!current || current.id !== payload?.callId) return;
      setGroupCall((prev) => {
        if (!prev || prev.id !== payload.callId) return prev;
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.userId === payload.userId
              ? {
                  ...p,
                  ...(typeof payload.isMuted === 'boolean' ? { isMuted: payload.isMuted } : {}),
                  ...(typeof payload.isCameraOn === 'boolean' ? { isCameraOn: payload.isCameraOn } : {}),
                }
              : p,
          ),
        };
      });
    };

    const handleGroupTypeUpgraded = (payload: GroupCallTypeUpgradedPayload) => {
      const current = groupCallRef.current;
      if (!current || current.id !== payload?.callId) return;
      setGroupCall((prev) => (prev && prev.id === payload.callId ? { ...prev, type: 'VIDEO' } : prev));
    };

    const handleGroupEnded = (payload: GroupCallEndedPayload) => {
      if (groupCallRef.current?.id === payload?.callId) {
        finishGroupCallLocal('ended', null);
      }
    };

    const handleGroupHandled = (payload: GroupCallHandledPayload) => {
      if (groupCallRef.current?.id !== payload?.callId) return;
      if (payload.deviceId && payload.deviceId === deviceIdRef.current) return;
      if (groupPhaseRef.current === 'incoming') {
        setGroupCallPhase('idle');
        setGroupCall(null);
      }
    };

    socket.on(SocketEvents.GROUP_CALL_INCOMING, handleGroupIncoming);
    socket.on(SocketEvents.GROUP_CALL_INVITED, handleGroupIncoming);
    socket.on(SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, handleGroupParticipantUpdated);
    socket.on(SocketEvents.GROUP_CALL_MEDIA_STATE, handleGroupMediaState);
    socket.on(SocketEvents.GROUP_CALL_TYPE_UPGRADED, handleGroupTypeUpgraded);
    socket.on(SocketEvents.GROUP_CALL_ENDED, handleGroupEnded);
    socket.on(SocketEvents.GROUP_CALL_HANDLED, handleGroupHandled);

    return () => {
      socket.off(SocketEvents.GROUP_CALL_INCOMING, handleGroupIncoming);
      socket.off(SocketEvents.GROUP_CALL_INVITED, handleGroupIncoming);
      socket.off(SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, handleGroupParticipantUpdated);
      socket.off(SocketEvents.GROUP_CALL_MEDIA_STATE, handleGroupMediaState);
      socket.off(SocketEvents.GROUP_CALL_TYPE_UPGRADED, handleGroupTypeUpgraded);
      socket.off(SocketEvents.GROUP_CALL_ENDED, handleGroupEnded);
      socket.off(SocketEvents.GROUP_CALL_HANDLED, handleGroupHandled);
    };
  }, [socket, user?.id, finishGroupCallLocal, startGroupDurationTimer]);

  // Recover any active ringing group call on mount
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    apiClient.groupCalls
      .getActive()
      .then((res) => {
        if (cancelled || !res.success || !res.data) return;
        if (phaseRef.current !== 'idle' || groupPhaseRef.current !== 'idle') return;
        const call = res.data;
        const myPart = call.participants.find((p) => p.userId === user.id);
        if (myPart && (myPart.status === 'INVITED' || myPart.status === 'RINGING')) {
          setGroupCall(call);
          setGroupCallPhase('incoming');
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      if (groupDismissTimerRef.current) clearTimeout(groupDismissTimerRef.current);
      clearRemoteDisconnectTimer();
      stopDurationTimer();
      stopGroupDurationTimer();
      cleanupMedia().catch(() => {});
      cleanupGroupMedia().catch(() => {});
    };
  }, [cleanupGroupMedia, cleanupMedia, clearRemoteDisconnectTimer, stopDurationTimer, stopGroupDurationTimer]);

  const value: CallContextValue = {
    phase,
    activeCall,
    peer,
    callType,
    isIncoming,
    isMuted,
    isCameraEnabled,
    isSpeakerMuted,
    facingMode,
    hasRemoteVideo,
    durationSec,
    errorMessage,
    mediaWarning,
    isFullscreen,
    startCall,
    acceptCall,
    declineCall,
    cancelCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    toggleSpeaker,
    setAudioOutputDevice,
    attachLocalVideo,
    attachRemoteVideo,
    setFullscreen: setIsFullscreen,
    dismissStatus,
    groupCall,
    groupCallPhase,
    groupRemoteMedia,
    activeSpeakerUserIds,
    groupDurationSec,
    groupLayout,
    isGroupMinimized,
    isGroupParticipantListOpen,
    groupErrorMessage,
    groupMediaWarning,
    startGroupCall,
    acceptGroupCall,
    declineGroupCall,
    joinGroupCall,
    inviteGroupCallMembers,
    leaveGroupCall,
    endGroupCallForAll,
    setGroupLayout,
    setGroupMinimized: setIsGroupMinimized,
    setGroupParticipantListOpen: setIsGroupParticipantListOpen,
    attachGroupParticipantVideo,
    dismissGroupStatus,
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used inside a CallProvider');
  }
  return ctx;
}
