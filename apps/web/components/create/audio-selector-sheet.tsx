'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, Play, Pause, Check, Music2, Volume2, VolumeX } from 'lucide-react';

export interface AudioTrack {
  id: string;
  title: string;
  artist: string;
  duration: string;
  genre: string;
  audioUrl: string;
  volume: number; // 0-100
}

export const SAMPLE_AUDIO_TRACKS: AudioTrack[] = [
  {
    id: 'track-1',
    title: 'Golden Hour Aesthetic',
    artist: 'Nova Beats',
    duration: '0:30',
    genre: 'Lo-Fi',
    audioUrl: 'https://cdn.freesound.org/previews/655/655385_11861866-lq.mp3',
    volume: 80,
  },
  {
    id: 'track-2',
    title: 'Sunset Boulevard Groove',
    artist: 'Leon Rivers',
    duration: '0:45',
    genre: 'Indie Pop',
    audioUrl: 'https://cdn.freesound.org/previews/568/568778_11861866-lq.mp3',
    volume: 80,
  },
  {
    id: 'track-3',
    title: 'Cyberpunk Neon Pulse',
    artist: 'KAIROS',
    duration: '0:30',
    genre: 'Electronic',
    audioUrl: 'https://cdn.freesound.org/previews/681/681944_11861866-lq.mp3',
    volume: 80,
  },
  {
    id: 'track-4',
    title: 'Morning Coffee Chill',
    artist: 'Aura Collective',
    duration: '0:30',
    genre: 'Acoustic',
    audioUrl: 'https://cdn.freesound.org/previews/665/665181_11861866-lq.mp3',
    volume: 80,
  },
  {
    id: 'track-5',
    title: 'Midnight City Drive',
    artist: 'Velvet Horizon',
    duration: '0:40',
    genre: 'Synthwave',
    audioUrl: 'https://cdn.freesound.org/previews/612/612648_11861866-lq.mp3',
    volume: 80,
  },
];

interface AudioSelectorSheetProps {
  isOpen: boolean;
  selectedTrack: AudioTrack | null;
  onSelectTrack: (track: AudioTrack | null) => void;
  onClose: () => void;
}

export function AudioSelectorSheet({
  isOpen,
  selectedTrack,
  onSelectTrack,
  onClose,
}: AudioSelectorSheetProps) {
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [volume, setVolume] = useState<number>(selectedTrack?.volume ?? 80);
  const audioElemRef = useRef<HTMLAudioElement | null>(null);
  const synthOscRef = useRef<any[]>([]);

  // Stop playback when closed
  useEffect(() => {
    if (!isOpen) {
      stopPlayback();
    }
  }, [isOpen]);

  const stopPlayback = () => {
    if (audioElemRef.current) {
      audioElemRef.current.pause();
      audioElemRef.current.src = '';
    }
    // Clean up synth oscillators
    synthOscRef.current.forEach((osc) => {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    });
    synthOscRef.current = [];
    setPlayingTrackId(null);
  };

  // Play synthetic preview fallback if network audio blocked
  const playSynthPreview = (trackId: string) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = trackId === 'track-3' ? [330, 392, 493, 659] : [261, 329, 392, 523];
      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime((volume / 100) * 0.15, ctx.currentTime);
      gainNode.connect(ctx.destination);

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.25);
        osc.connect(gainNode);
        osc.start(ctx.currentTime + idx * 0.25);
        osc.stop(ctx.currentTime + 4);
        synthOscRef.current.push(osc);
      });
    } catch {
      // AudioContext autoplay policy
    }
  };

  const togglePreview = (track: AudioTrack) => {
    if (playingTrackId === track.id) {
      stopPlayback();
      return;
    }

    stopPlayback();
    setPlayingTrackId(track.id);

    try {
      if (!audioElemRef.current) {
        audioElemRef.current = new Audio();
      }
      const audio = audioElemRef.current;
      audio.src = track.audioUrl;
      audio.volume = Math.max(0, Math.min(1, volume / 100));
      audio.play().catch(() => {
        // Fallback to Web Audio synth preview if remote mp3 blocked
        playSynthPreview(track.id);
      });
      audio.onended = () => {
        setPlayingTrackId(null);
      };
    } catch {
      playSynthPreview(track.id);
    }
  };

  const handleSelect = (track: AudioTrack | null) => {
    stopPlayback();
    if (track) {
      onSelectTrack({ ...track, volume });
    } else {
      onSelectTrack(null);
    }
    onClose();
  };

  const handleVolumeChange = (newVol: number) => {
    setVolume(newVol);
    if (audioElemRef.current) {
      audioElemRef.current.volume = Math.max(0, Math.min(1, newVol / 100));
    }
    if (selectedTrack) {
      onSelectTrack({ ...selectedTrack, volume: newVol });
    }
  };

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 z-50 bg-black/70 backdrop-blur-md flex flex-col justify-end animate-in fade-in duration-200">
      {/* Tap backdrop to close */}
      <div className="flex-1" onClick={onClose} />

      <div className="bg-[#1c1c1e] border-t border-white/10 rounded-t-3xl max-h-[85%] flex flex-col overflow-hidden text-white shadow-2xl animate-in slide-in-from-bottom duration-200 pb-safe">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-600/30 text-blue-400 flex items-center justify-center">
              <Music2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Background Audio</h3>
              <p className="text-[11px] text-white/50">Add trending soundtrack with volume mix</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Volume Mix Slider */}
        <div className="px-5 py-3 bg-white/5 border-b border-white/10 flex items-center gap-3">
          <Volume2 className="w-4 h-4 text-white/60 shrink-0" />
          <div className="flex-1 flex flex-col">
            <div className="flex items-center justify-between text-[11px] font-medium text-white/70 mb-1">
              <span>Soundtrack Volume</span>
              <span>{volume}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={volume}
              onChange={(e) => handleVolumeChange(parseInt(e.target.value, 10))}
              className="accent-blue-500 h-1.5 bg-white/20 rounded-lg cursor-pointer"
            />
          </div>
        </div>

        {/* Tracks List */}
        <div className="p-4 overflow-y-auto no-scrollbar space-y-2">
          {/* Option: No Audio */}
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className={`w-full flex items-center justify-between p-3 rounded-2xl border transition ${
              selectedTrack === null
                ? 'bg-blue-600/20 border-blue-500/60'
                : 'bg-white/5 border-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white/60">
                <VolumeX className="w-4 h-4" />
              </div>
              <div className="text-left">
                <p className="text-xs font-semibold">No Audio</p>
                <p className="text-[10px] text-white/50">Mute background soundtrack</p>
              </div>
            </div>
            {selectedTrack === null && <Check className="w-4 h-4 text-blue-400" />}
          </button>

          {/* List of sample audio tracks */}
          {SAMPLE_AUDIO_TRACKS.map((track) => {
            const isSelected = selectedTrack?.id === track.id;
            const isPlaying = playingTrackId === track.id;

            return (
              <div
                key={track.id}
                className={`flex items-center justify-between p-3 rounded-2xl border transition ${
                  isSelected
                    ? 'bg-blue-600/20 border-blue-500/60'
                    : 'bg-white/5 border-white/5 hover:bg-white/10'
                }`}
              >
                <div
                  className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                  onClick={() => handleSelect(track)}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePreview(track);
                    }}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shadow-md active:scale-95 transition shrink-0 ${
                      isPlaying ? 'bg-amber-500 text-slate-900' : 'bg-blue-600 text-white'
                    }`}
                    aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>

                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{track.title}</p>
                    <div className="flex items-center gap-2 text-[10px] text-white/50">
                      <span>{track.artist}</span>
                      <span>•</span>
                      <span>{track.duration}</span>
                      <span>•</span>
                      <span className="px-1.5 py-0.2 bg-white/10 rounded text-[9px]">{track.genre}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pl-2 shrink-0">
                  {isSelected && <Check className="w-4 h-4 text-blue-400" />}
                  <button
                    type="button"
                    onClick={() => handleSelect(track)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                      isSelected
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {isSelected ? 'Selected' : 'Use'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
