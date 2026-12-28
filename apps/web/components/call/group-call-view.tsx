'use client';

import React, { useMemo, useState } from 'react';
import { Minimize2, WifiOff } from 'lucide-react';
import type { GroupCallDto } from '@social/types';
import type { GroupRemoteMediaState } from '@/lib/livekit-group-call';
import { formatCallDuration } from './call-utils';
import { GroupParticipantTile } from './group-participant-tile';
import { GroupCallControlToolbar } from './group-call-control-toolbar';
import { GroupParticipantListDrawer } from './group-participant-list-drawer';
import { InviteGroupMembersModal } from './invite-group-members-modal';

interface GroupCallViewProps {
  call: GroupCallDto;
  phase: 'connecting' | 'connected' | 'reconnecting';
  currentUser: { id: string; name: string; image?: string | null };
  remoteMedia: GroupRemoteMediaState[];
  activeSpeakerUserIds: string[];
  durationSec: number;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isSpeakerMuted: boolean;
  facingMode: 'user' | 'environment';
  layout: 'grid' | 'speaker';
  isParticipantListOpen: boolean;
  canEndForAll: boolean;
  mediaWarning: string | null;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onToggleSpeaker: () => void;
  onToggleLayout: () => void;
  onToggleParticipantList: () => void;
  onMinimize: () => void;
  onLeave: () => void;
  onEndForAll: () => void;
  onInviteMembers: (userIds: string[]) => Promise<unknown>;
  onAttachLocalVideo: (el: HTMLVideoElement | null) => void;
  onAttachRemoteVideo: (userId: string, el: HTMLVideoElement | null) => void;
}

export function GroupCallView({
  call,
  phase,
  currentUser,
  remoteMedia,
  activeSpeakerUserIds,
  durationSec,
  isMuted,
  isCameraEnabled,
  isSpeakerMuted,
  facingMode,
  layout,
  isParticipantListOpen,
  canEndForAll,
  mediaWarning,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleSpeaker,
  onToggleLayout,
  onToggleParticipantList,
  onMinimize,
  onLeave,
  onEndForAll,
  onInviteMembers,
  onAttachLocalVideo,
  onAttachRemoteVideo,
}: GroupCallViewProps) {
  const [showInviteModal, setShowInviteModal] = useState(false);

  const tiles = useMemo(() => {
    const selfTile = {
      userId: currentUser.id,
      displayName: currentUser.name,
      avatar: currentUser.image ?? null,
      isLocal: true,
      isMuted,
      isCameraOn: isCameraEnabled,
      isSpeaking: activeSpeakerUserIds.includes(currentUser.id),
      isMirrored: facingMode === 'user',
    };
    const remoteTiles = remoteMedia.map((r) => ({
      userId: r.userId,
      displayName: r.displayName,
      avatar: r.avatar,
      isLocal: false,
      isMuted: r.isMuted,
      isCameraOn: r.isCameraEnabled,
      isSpeaking: r.isSpeaking || activeSpeakerUserIds.includes(r.userId),
      isMirrored: false,
    }));
    return [selfTile, ...remoteTiles];
  }, [currentUser, isMuted, isCameraEnabled, facingMode, remoteMedia, activeSpeakerUserIds]);

  const speakerTile = useMemo(() => {
    const active = tiles.find((t) => t.isSpeaking && !t.isLocal) || tiles.find((t) => !t.isLocal);
    return active || tiles[0];
  }, [tiles]);

  const gridColsClass =
    tiles.length <= 1
      ? 'grid-cols-1'
      : tiles.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : tiles.length <= 4
          ? 'grid-cols-2'
          : tiles.length <= 6
            ? 'grid-cols-2 md:grid-cols-3'
            : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

  const alreadyJoinedIds = useMemo(
    () => call.participants.filter((p) => p.status === 'JOINED').map((p) => p.userId),
    [call.participants],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Group ${call.type === 'VIDEO' ? 'video' : 'voice'} call in ${call.group.name}`}
      className="fixed inset-0 z-[70] bg-slate-950 text-white flex flex-col overflow-hidden select-none"
    >
      {/* Top header */}
      <div className="px-4 py-3 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between gap-3 shrink-0 z-10">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold truncate">{call.group.name}</h2>
          <p className="text-xs text-slate-300 tabular-nums flex items-center gap-2">
            {phase === 'reconnecting' ? (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <WifiOff className="w-3.5 h-3.5" />
                Reconnecting…
              </span>
            ) : phase === 'connecting' ? (
              <span>Connecting…</span>
            ) : (
              <span>{formatCallDuration(durationSec)}</span>
            )}
            <span className="text-slate-400">· {tiles.length} in call</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize call"
          title="Minimize call to continue browsing or chatting"
          className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition shrink-0"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
      </div>

      {mediaWarning && (
        <div
          role="status"
          aria-live="polite"
          className="mx-4 mb-2 bg-amber-500/95 text-slate-950 text-xs font-medium px-3.5 py-2 rounded-xl text-center shrink-0"
        >
          {mediaWarning}
        </div>
      )}

      {/* Stage */}
      <div className={`flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto ${isParticipantListOpen ? 'md:mr-80' : ''}`}>
        {call.type === 'VIDEO' && layout === 'speaker' && speakerTile ? (
          <div className="h-full flex flex-col gap-3">
            <div className="flex-1 min-h-0">
              <GroupParticipantTile
                {...speakerTile}
                onAttachVideo={(_uid, el) =>
                  speakerTile.isLocal ? onAttachLocalVideo(el) : onAttachRemoteVideo(speakerTile.userId, el)
                }
              />
            </div>
            {tiles.length > 1 && (
              <div className="h-24 sm:h-28 flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
                {tiles
                  .filter((t) => t.userId !== speakerTile.userId)
                  .map((t) => (
                    <div key={t.userId} className="w-28 sm:w-36 h-full shrink-0">
                      <GroupParticipantTile
                        {...t}
                        compact
                        onAttachVideo={(_uid, el) =>
                          t.isLocal ? onAttachLocalVideo(el) : onAttachRemoteVideo(t.userId, el)
                        }
                      />
                    </div>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <div className={`grid ${gridColsClass} gap-2.5 sm:gap-3 h-full auto-rows-fr`}>
            {tiles.map((t) => (
              <div key={t.userId} className="min-h-[140px]">
                <GroupParticipantTile
                  {...t}
                  onAttachVideo={(_uid, el) =>
                    t.isLocal ? onAttachLocalVideo(el) : onAttachRemoteVideo(t.userId, el)
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom control toolbar */}
      <div className={`shrink-0 ${isParticipantListOpen ? 'md:mr-80' : ''}`}>
        <GroupCallControlToolbar
          isVideoCall={call.type === 'VIDEO'}
          isMuted={isMuted}
          isCameraEnabled={isCameraEnabled}
          isSpeakerMuted={isSpeakerMuted}
          layout={layout}
          canEndForAll={canEndForAll}
          onToggleMute={onToggleMute}
          onToggleCamera={onToggleCamera}
          onSwitchCamera={onSwitchCamera}
          onToggleSpeaker={onToggleSpeaker}
          onToggleLayout={() => onToggleLayout()}
          onToggleParticipants={onToggleParticipantList}
          onLeave={onLeave}
          onEndForAll={onEndForAll}
        />
      </div>

      {isParticipantListOpen && (
        <GroupParticipantListDrawer
          participants={call.participants}
          activeSpeakerUserIds={activeSpeakerUserIds}
          currentUserId={currentUser.id}
          onOpenInvite={() => setShowInviteModal(true)}
          onClose={onToggleParticipantList}
        />
      )}

      {showInviteModal && (
        <InviteGroupMembersModal
          groupId={call.groupId}
          alreadyJoinedUserIds={alreadyJoinedIds}
          onInvite={async (ids) => {
            await onInviteMembers(ids);
          }}
          onClose={() => setShowInviteModal(false)}
        />
      )}
    </div>
  );
}
