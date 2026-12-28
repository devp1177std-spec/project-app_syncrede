'use client';

import React from 'react';
import {
  LayoutGrid,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  SquareUser,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface GroupCallControlToolbarProps {
  isVideoCall: boolean;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isSpeakerMuted: boolean;
  layout: 'grid' | 'speaker';
  canEndForAll: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onToggleSpeaker: () => void;
  onToggleLayout: () => void;
  onToggleParticipants: () => void;
  onLeave: () => void;
  onEndForAll: () => void;
}

export function GroupCallControlToolbar({
  isVideoCall,
  isMuted,
  isCameraEnabled,
  isSpeakerMuted,
  layout,
  canEndForAll,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleSpeaker,
  onToggleLayout,
  onToggleParticipants,
  onLeave,
  onEndForAll,
}: GroupCallControlToolbarProps) {
  return (
    <div className="px-3 py-4 sm:py-5 bg-gradient-to-t from-black/85 via-black/50 to-transparent flex items-center justify-center flex-wrap gap-2 sm:gap-3">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition active:scale-95 ${
          isMuted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25 text-white'
        }`}
      >
        {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
      </button>

      <button
        type="button"
        onClick={onToggleCamera}
        aria-label={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        title={isCameraEnabled ? 'Turn off camera' : 'Turn on camera'}
        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition active:scale-95 ${
          isCameraEnabled ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-white text-slate-900'
        }`}
      >
        {isCameraEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
      </button>

      {isCameraEnabled && (
        <button
          type="button"
          onClick={onSwitchCamera}
          aria-label="Switch camera"
          className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition active:scale-95"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
      )}

      <button
        type="button"
        onClick={onToggleSpeaker}
        aria-label={isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition active:scale-95 ${
          isSpeakerMuted ? 'bg-white text-slate-900' : 'bg-white/15 hover:bg-white/25 text-white'
        }`}
      >
        {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
      </button>

      {isVideoCall && (
        <button
          type="button"
          onClick={onToggleLayout}
          aria-label={layout === 'grid' ? 'Switch to speaker layout' : 'Switch to grid layout'}
          className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition active:scale-95"
        >
          {layout === 'grid' ? <SquareUser className="w-5 h-5" /> : <LayoutGrid className="w-5 h-5" />}
        </button>
      )}

      <button
        type="button"
        onClick={onToggleParticipants}
        aria-label="Toggle participant list"
        className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition active:scale-95"
      >
        <Users className="w-5 h-5" />
      </button>

      <button
        type="button"
        onClick={onLeave}
        aria-label="Leave call"
        title="Leave call"
        className="h-11 sm:h-12 px-4 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-lg transition"
      >
        <PhoneOff className="w-4 h-4" />
        <span>Leave</span>
      </button>

      {canEndForAll && (
        <button
          type="button"
          onClick={onEndForAll}
          aria-label="End call for everyone"
          title="End call for everyone"
          className="h-11 sm:h-12 px-3.5 rounded-full bg-rose-900/90 hover:bg-rose-800 border border-rose-500/40 active:scale-95 text-rose-100 text-xs font-semibold transition"
        >
          End all
        </button>
      )}
    </div>
  );
}
