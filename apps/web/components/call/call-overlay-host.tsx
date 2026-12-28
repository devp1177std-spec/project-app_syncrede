'use client';

import React from 'react';
import { useAuth } from '@/providers/auth-provider';
import { useCall } from '@/providers/call-provider';
import { IncomingCallBanner } from './incoming-call-banner';
import { OutgoingCallModal } from './outgoing-call-modal';
import { ActiveVoiceCallView } from './active-voice-call-view';
import { ActiveVideoCallView } from './active-video-call-view';
import { CallStatusScreen } from './call-status-screen';
import { GroupIncomingCallBanner } from './group-incoming-call-banner';
import { GroupOutgoingCallScreen } from './group-outgoing-call-screen';
import { GroupCallView } from './group-call-view';
import { FloatingCallWidget } from './floating-call-widget';

export function CallOverlayHost() {
  const { user } = useAuth();
  const call = useCall();

  // Render group call overlays first when a group call is active
  if (call.groupCallPhase !== 'idle') {
    if (call.groupCallPhase === 'incoming' && call.groupCall) {
      return (
        <GroupIncomingCallBanner
          call={call.groupCall}
          onAccept={call.acceptGroupCall}
          onDecline={call.declineGroupCall}
        />
      );
    }

    if (call.groupCallPhase === 'outgoing' && call.groupCall) {
      return (
        <GroupOutgoingCallScreen
          call={call.groupCall}
          onCancel={call.endGroupCallForAll}
        />
      );
    }

    if (
      (call.groupCallPhase === 'connecting' ||
        call.groupCallPhase === 'connected' ||
        call.groupCallPhase === 'reconnecting') &&
      call.groupCall &&
      user
    ) {
      if (call.isGroupMinimized) {
        return (
          <FloatingCallWidget
            call={call.groupCall}
            durationSec={call.groupDurationSec}
            participantCount={Math.max(call.groupRemoteMedia.length + 1, call.groupCall.activeParticipantCount)}
            isMuted={call.isMuted}
            onToggleMute={call.toggleMute}
            onExpand={() => call.setGroupMinimized(false)}
            onLeave={call.leaveGroupCall}
          />
        );
      }

      const canEndForAll = call.groupCall.initiatorId === user.id;

      return (
        <GroupCallView
          call={call.groupCall}
          phase={call.groupCallPhase}
          currentUser={{ id: user.id, name: user.name || user.username || 'You', image: user.avatarUrl || null }}
          remoteMedia={call.groupRemoteMedia}
          activeSpeakerUserIds={call.activeSpeakerUserIds}
          durationSec={call.groupDurationSec}
          isMuted={call.isMuted}
          isCameraEnabled={call.isCameraEnabled}
          isSpeakerMuted={call.isSpeakerMuted}
          facingMode={call.facingMode}
          layout={call.groupLayout}
          isParticipantListOpen={call.isGroupParticipantListOpen}
          canEndForAll={canEndForAll}
          mediaWarning={call.groupMediaWarning}
          onToggleMute={call.toggleMute}
          onToggleCamera={call.toggleCamera}
          onSwitchCamera={call.switchCamera}
          onToggleSpeaker={call.toggleSpeaker}
          onToggleLayout={() =>
            call.setGroupLayout(call.groupLayout === 'grid' ? 'speaker' : 'grid')
          }
          onToggleParticipantList={() =>
            call.setGroupParticipantListOpen(!call.isGroupParticipantListOpen)
          }
          onMinimize={() => call.setGroupMinimized(true)}
          onLeave={call.leaveGroupCall}
          onEndForAll={call.endGroupCallForAll}
          onInviteMembers={call.inviteGroupCallMembers}
          onAttachLocalVideo={call.attachLocalVideo}
          onAttachRemoteVideo={call.attachGroupParticipantVideo}
        />
      );
    }

    if (call.groupCallPhase === 'failed' || call.groupCallPhase === 'ended') {
      return (
        <div
          role="status"
          aria-live="polite"
          onClick={call.dismissGroupStatus}
          className="fixed top-16 md:top-5 left-1/2 -translate-x-1/2 z-[75] px-4 py-2.5 rounded-2xl bg-slate-900/95 text-white text-xs font-medium shadow-xl border border-white/10 cursor-pointer"
        >
          {call.groupErrorMessage || (call.groupCallPhase === 'failed' ? 'Group call failed' : 'Group call ended')}
        </div>
      );
    }
  }

  if (call.phase === 'idle') {
    return null;
  }

  if (call.phase === 'incoming' && call.peer) {
    return (
      <IncomingCallBanner
        caller={call.peer}
        callType={call.callType}
        onAccept={call.acceptCall}
        onDecline={call.declineCall}
      />
    );
  }

  if (
    (call.phase === 'calling' || call.phase === 'ringing' || (call.phase === 'connecting' && !call.isIncoming && !call.activeCall)) &&
    call.peer
  ) {
    return (
      <OutgoingCallModal
        peer={call.peer}
        callType={call.callType}
        status={call.phase === 'connecting' ? 'connecting' : call.phase}
        onCancel={call.cancelCall}
      />
    );
  }

  if (
    (call.phase === 'connecting' || call.phase === 'connected' || call.phase === 'reconnecting') &&
    call.peer
  ) {
    const warningBanner = call.mediaWarning ? (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] max-w-sm w-[calc(100vw-2rem)] bg-amber-500/95 text-slate-950 text-xs font-medium px-3.5 py-2 rounded-xl shadow-lg text-center"
      >
        {call.mediaWarning}
      </div>
    ) : null;

    if (call.callType === 'VIDEO') {
      return (
        <>
          {warningBanner}
          <ActiveVideoCallView
            peer={call.peer}
            phase={call.phase}
            durationSec={call.durationSec}
            isMuted={call.isMuted}
            isCameraEnabled={call.isCameraEnabled}
            facingMode={call.facingMode}
            hasRemoteVideo={call.hasRemoteVideo}
            isFullscreen={call.isFullscreen}
            onToggleMute={call.toggleMute}
            onToggleCamera={call.toggleCamera}
            onSwitchCamera={call.switchCamera}
            onToggleFullscreen={() => call.setFullscreen(!call.isFullscreen)}
            onAttachLocalVideo={call.attachLocalVideo}
            onAttachRemoteVideo={call.attachRemoteVideo}
            onEndCall={call.endCall}
          />
        </>
      );
    }

    return (
      <>
        {warningBanner}
        <ActiveVoiceCallView
          peer={call.peer}
          phase={call.phase}
          durationSec={call.durationSec}
          isMuted={call.isMuted}
          isSpeakerMuted={call.isSpeakerMuted}
          onToggleMute={call.toggleMute}
          onToggleSpeaker={call.toggleSpeaker}
          onSetAudioOutputDevice={call.setAudioOutputDevice}
          onEndCall={call.endCall}
        />
      </>
    );
  }

  return (
    <CallStatusScreen
      peer={call.peer}
      phase={call.phase}
      durationSec={call.durationSec}
      errorMessage={call.errorMessage}
      onDismiss={call.dismissStatus}
    />
  );
}
