'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BarChart2,
  Check,
  Crop,
  Palette,
  RotateCcw,
  Send,
  Sparkles,
  VolumeX,
} from 'lucide-react';
import { useCamera } from '@/hooks/use-camera';
import { apiClient } from '@/lib/api-client';
import { publishToLiveKitRoom } from '@/lib/livekit-browser';
import { useSocket } from '@/providers/socket-provider';
import { SocketEvents, type LiveCommentDto } from '@social/types';
import { Spinner } from '@/components/ui/spinner';
import { ToastBanner } from '@/components/ui/toast-banner';
import { AudioSelectorSheet, AudioTrack } from './audio-selector-sheet';
import { TextOverlayEditor, TextOverlayData } from './text-overlay-editor';
import { MessageStickerModal, MessageStickerData } from './message-sticker-modal';
import { PollStickerModal, PollStickerData } from './poll-sticker-modal';
import { StoryImageEditor } from './story-image-editor';
import {
  saveStoryDraft,
  getStoryDraft,
  clearStoryDraft,
  StoryDraft,
} from '@/lib/drafts-service';

export type CreateTabMode = 'story' | 'post' | 'reels' | 'live';

const CREATE_TABS: { id: CreateTabMode; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'post', label: 'Post' },
  { id: 'reels', label: 'Reels' },
  { id: 'live', label: 'Live' },
];

const GRADIENT_PRESETS = [
  'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
  'linear-gradient(135deg, #f97316 0%, #f43f5e 50%, #d946ef 100%)',
  'linear-gradient(135deg, #06b6d4 0%, #3b82f6 50%, #6366f1 100%)',
  'linear-gradient(135deg, #10b981 0%, #14b8a6 50%, #06b6d4 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #d946ef 50%, #f43f5e 100%)',
  'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
];

const REELS_WAVEFORM_BARS = [
  6, 8, 12, 8, 16, 10, 22, 14, 28, 18, 12, 34, 20, 40, 26, 14, 32, 22, 16, 36, 24, 14,
  28, 38, 22, 16, 30, 20, 12, 26, 18, 14, 24, 16, 10, 18, 12, 8, 14, 10, 6, 8, 6, 4,
];

const LIVE_SKELETON_ROWS = [
  { topW: 'w-[156px]', bottomW: 'w-[96px]', topOp: 'bg-white/[0.38]', botOp: 'bg-white/25', avatarOp: 'bg-white/40' },
  { topW: 'w-[124px]', bottomW: 'w-[74px]', topOp: 'bg-white/[0.46]', botOp: 'bg-white/30', avatarOp: 'bg-white/45' },
  { topW: 'w-[142px]', bottomW: 'w-[88px]', topOp: 'bg-white/[0.56]', botOp: 'bg-white/[0.36]', avatarOp: 'bg-white/50' },
];

const SIMULATED_LIVE_MESSAGES = [
  { id: '1', user: 'olivia.m', text: 'Love the lighting here!' },
  { id: '2', user: 'tharn28', text: 'Joining from Tokyo 🔥' },
  { id: '3', user: 'clayclare', text: 'Can you show the setup?' },
];

function formatLiveTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function ReelsAudioWaveform({ active }: { active: boolean }) {
  return (
    <div
      className="flex h-[44px] w-full items-center justify-center gap-[5px] overflow-hidden px-4"
      aria-label="Audio waveform"
    >
      {REELS_WAVEFORM_BARS.map((height, idx) => {
        const isEdge = idx < 5 || idx >= REELS_WAVEFORM_BARS.length - 5;
        return (
          <span
            key={idx}
            className={`w-[2.5px] shrink-0 rounded-[1.25px] transition-all duration-300 ${
              isEdge ? 'bg-white/[0.35]' : 'bg-white/[0.85]'
            } ${active ? 'animate-pulse' : ''}`}
            style={{
              height: `${height}px`,
              animationDelay: active ? `${(idx % 6) * 100}ms` : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

function LiveChatOverlay({
  isStreaming,
  messages,
}: {
  isStreaming: boolean;
  messages: Array<{ id: string; user: string; text: string }>;
}) {
  if (isStreaming) {
    if (messages.length === 0) {
      return (
        <div className="px-4 pb-3">
          <span className="inline-block bg-black/35 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10 text-xs text-white/75">
            Live chat is open — waiting for comments...
          </span>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-2.5 items-start px-4 pb-3 max-h-40 overflow-y-auto no-scrollbar">
        {messages.map((msg) => (
          <div key={msg.id} className="flex items-center gap-2.5 bg-black/35 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10">
            <div className="w-6 h-6 rounded-full bg-blue-500/80 flex items-center justify-center text-[10px] font-bold text-white shrink-0">
              {msg.user[0].toUpperCase()}
            </div>
            <div className="text-xs leading-tight">
              <span className="font-semibold text-white mr-1.5">{msg.user}</span>
              <span className="text-white/85">{msg.text}</span>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[14px] items-start px-4 pb-3" aria-hidden="true">
      {LIVE_SKELETON_ROWS.map((row, idx) => (
        <div key={idx} className="flex items-center gap-[10px]">
          <div className={`w-[28px] h-[28px] rounded-full ${row.avatarOp} shrink-0`} />
          <div className="flex flex-col gap-[5px] items-start">
            <div className={`h-[6px] rounded-[3px] ${row.topW} ${row.topOp}`} />
            <div className={`h-[6px] rounded-[3px] ${row.bottomW} ${row.botOp}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CreateCameraView({
  initialTab = 'story',
}: {
  initialTab?: CreateTabMode;
}) {
  const router = useRouter();

  const [createTab, setCreateTab] = useState<CreateTabMode>(initialTab);
  const [activeMode, setActiveMode] = useState<'camera' | 'text'>('camera');
  const [selectedGradientIndex, setSelectedGradientIndex] = useState(0);
  const [textStoryContent, setTextStoryContent] = useState('');

  // Reels controls
  const [reelsDurationSec, setReelsDurationSec] = useState<15 | 30>(30);
  const [timerDelaySec, setTimerDelaySec] = useState<0 | 3 | 10>(0);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);

  // Live controls
  const { socket } = useSocket();
  const [isLiveStreaming, setIsLiveStreaming] = useState(false);
  const [activeLiveId, setActiveLiveId] = useState<string | null>(null);
  const [isLiveMicMuted, setIsLiveMicMuted] = useState(false);
  const [liveViewerCount, setLiveViewerCount] = useState(0);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [liveComments, setLiveComments] = useState<Array<{ id: string; user: string; text: string }>>([]);
  const livekitRoomRef = useRef<{ disconnect: () => Promise<void>; localParticipant?: { setMicrophoneEnabled: (enabled: boolean) => Promise<unknown> } } | null>(null);

  const activeMaxDurationMs = createTab === 'reels' ? reelsDurationSec * 1000 : 15000;

  const {
    status,
    errorMessage,
    facingMode,
    isFlashOn,
    isSoundEnabled,
    isScreenFlashing,
    isRecording,
    recordingDurationMs,
    videoRef,
    toggleFacingMode,
    toggleFlash,
    toggleSound,
    captureFrame,
    startRecording,
    stopRecording,
    extractVideoThumbnail,
  } = useCamera({
    autoStart: true,
    initialFacingMode: 'user',
    maxVideoDurationMs: activeMaxDurationMs,
  });

  const [capturedMedia, setCapturedMedia] = useState<{
    blob: Blob;
    dataUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);

  const [galleryThumbnail, setGalleryThumbnail] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Sheets & modals
  const [isAudioSheetOpen, setIsAudioSheetOpen] = useState(false);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<AudioTrack | null>(null);

  const [isTextEditorOpen, setIsTextEditorOpen] = useState(false);
  const [textOverlay, setTextOverlay] = useState<TextOverlayData | null>(null);

  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [messageSticker, setMessageSticker] = useState<MessageStickerData>({
    prompt: 'text message button',
    isActive: false,
    x: 75,
    y: 72,
  });

  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [pollSticker, setPollSticker] = useState<PollStickerData>({
    question: 'Poll button',
    optionA: 'Yes',
    optionB: 'No',
    votesA: 0,
    votesB: 0,
    isActive: false,
    x: 50,
    y: 72,
  });

  const [isImageEditorOpen, setIsImageEditorOpen] = useState(false);

  // Drafts & confirm exit
  const [existingDraft, setExistingDraft] = useState<StoryDraft | null>(null);
  const [isConfirmExitOpen, setIsConfirmExitOpen] = useState(false);

  // Dragging state for overlays
  const [draggingItem, setDraggingItem] = useState<'text' | 'message' | 'poll' | null>(null);

  // Publishing & toast feedback
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // Load draft on mount
  useEffect(() => {
    getStoryDraft().then((draft) => {
      if (draft && (draft.mediaBlob || draft.background || draft.textOverlays?.length)) {
        setExistingDraft(draft);
      }
    });
  }, []);

  // Keyboard Escape closes active sheets/modals on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isAudioSheetOpen) setIsAudioSheetOpen(false);
      else if (isTextEditorOpen) setIsTextEditorOpen(false);
      else if (isMessageModalOpen) setIsMessageModalOpen(false);
      else if (isPollModalOpen) setIsPollModalOpen(false);
      else if (isImageEditorOpen) setIsImageEditorOpen(false);
      else if (isConfirmExitOpen) setIsConfirmExitOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isAudioSheetOpen,
    isTextEditorOpen,
    isMessageModalOpen,
    isPollModalOpen,
    isImageEditorOpen,
    isConfirmExitOpen,
  ]);

  // Live elapsed timer when live stream is active
  useEffect(() => {
    if (!isLiveStreaming) {
      setLiveElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setLiveElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isLiveStreaming]);

  // Real-time viewer count & live chat over Socket.IO while broadcasting
  useEffect(() => {
    if (!isLiveStreaming || !activeLiveId || !socket) return;

    socket.emit(SocketEvents.LIVE_JOIN, { liveId: activeLiveId }, (ack?: { viewerCount?: number }) => {
      if (typeof ack?.viewerCount === 'number') {
        setLiveViewerCount(ack.viewerCount);
      }
    });

    const hbTimer = setInterval(() => {
      socket.emit(SocketEvents.LIVE_HEARTBEAT, { liveId: activeLiveId });
    }, 20000);

    const onViewerCount = (payload: { liveId: string; viewerCount: number }) => {
      if (payload.liveId === activeLiveId) {
        setLiveViewerCount(payload.viewerCount);
      }
    };

    const onNewComment = (comment: LiveCommentDto) => {
      if (comment.liveSessionId !== activeLiveId) return;
      setLiveComments((prev) =>
        prev.some((c) => c.id === comment.id)
          ? prev
          : [...prev, { id: comment.id, user: comment.username, text: comment.text }],
      );
    };

    socket.on(SocketEvents.LIVE_VIEWER_COUNT, onViewerCount);
    socket.on(SocketEvents.LIVE_NEW_COMMENT, onNewComment);

    return () => {
      clearInterval(hbTimer);
      socket.emit(SocketEvents.LIVE_LEAVE, { liveId: activeLiveId });
      socket.off(SocketEvents.LIVE_VIEWER_COUNT, onViewerCount);
      socket.off(SocketEvents.LIVE_NEW_COMMENT, onNewComment);
    };
  }, [isLiveStreaming, activeLiveId, socket]);

  // Countdown timer effect for Reels
  useEffect(() => {
    if (countdownRemaining === null) return;
    if (countdownRemaining === 0) {
      setCountdownRemaining(null);
      startRecording(activeMaxDurationMs);
      return;
    }
    const t = setTimeout(() => {
      setCountdownRemaining((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(t);
  }, [countdownRemaining, startRecording, activeMaxDurationMs]);

  const handleTabSwitch = (nextTab: CreateTabMode) => {
    if (isRecording || isLiveStreaming || countdownRemaining !== null) return;
    setCreateTab(nextTab);
    if (nextTab === 'live' && activeMode === 'text') {
      setActiveMode('camera');
    }
  };

  const handleRestoreDraft = () => {
    if (!existingDraft) return;

    if (existingDraft.mediaBlob) {
      const dataUrl = URL.createObjectURL(existingDraft.mediaBlob);
      setCapturedMedia({
        blob: existingDraft.mediaBlob,
        dataUrl,
        mediaType: existingDraft.mediaType === 'video' ? 'video' : 'image',
      });
      setGalleryThumbnail(dataUrl);
    } else if (existingDraft.mediaType === 'text') {
      setCreateTab('story');
      setActiveMode('text');
      if (existingDraft.background?.value) {
        const idx = GRADIENT_PRESETS.indexOf(existingDraft.background.value);
        if (idx !== -1) setSelectedGradientIndex(idx);
      }
    }

    if (existingDraft.textOverlays && existingDraft.textOverlays.length > 0) {
      setTextOverlay(existingDraft.textOverlays[0]);
    }
    if (existingDraft.stickers) {
      const msg = existingDraft.stickers.find((s) => s.type === 'message');
      if (msg) {
        setMessageSticker({
          prompt: msg.prompt || 'text message button',
          isActive: true,
          x: msg.x,
          y: msg.y,
        });
      }
    }
    if (existingDraft.poll) {
      setPollSticker({
        question: existingDraft.poll.question,
        optionA: existingDraft.poll.optionA,
        optionB: existingDraft.poll.optionB,
        votesA: 0,
        votesB: 0,
        isActive: true,
      });
    }
    if (existingDraft.audio) {
      setSelectedAudioTrack({
        id: existingDraft.audio.trackId,
        title: existingDraft.audio.title,
        artist: existingDraft.audio.artist,
        audioUrl: existingDraft.audio.audioUrl,
        volume: existingDraft.audio.volume,
        duration: '0:30',
        genre: 'Selected',
      });
    }

    setExistingDraft(null);
    showToast('Draft restored');
  };

  const handleDiscardDraftPrompt = async () => {
    await clearStoryDraft();
    setExistingDraft(null);
  };

  const handleBack = () => {
    if (isLiveStreaming) {
      setIsLiveStreaming(false);
      showToast('Live stream ended');
      return;
    }

    if (capturedMedia) {
      setCapturedMedia(null);
      return;
    }

    if (activeMode === 'text') {
      setActiveMode('camera');
      return;
    }

    const hasUnsavedWork =
      textStoryContent.trim().length > 0 ||
      Boolean(textOverlay) ||
      Boolean(selectedAudioTrack) ||
      pollSticker.isActive;

    if (hasUnsavedWork) {
      setIsConfirmExitOpen(true);
    } else {
      router.back();
    }
  };

  const handleSaveDraftAndExit = async () => {
    await saveStoryDraft({
      mediaBlob: capturedMedia?.blob || null,
      mediaType: activeMode === 'text' ? 'text' : capturedMedia?.mediaType || 'image',
      textOverlays: textOverlay ? [textOverlay as StoryDraft['textOverlays'] extends (infer U)[] | null | undefined ? U : never] : null,
      stickers: messageSticker.isActive
        ? [{ id: 'msg-1', type: 'message', prompt: messageSticker.prompt, x: messageSticker.x ?? 75, y: messageSticker.y ?? 72 }]
        : null,
      audio: selectedAudioTrack
        ? {
            trackId: selectedAudioTrack.id,
            title: selectedAudioTrack.title,
            artist: selectedAudioTrack.artist,
            audioUrl: selectedAudioTrack.audioUrl,
            volume: selectedAudioTrack.volume,
          }
        : null,
      background:
        activeMode === 'text'
          ? { type: 'gradient', value: GRADIENT_PRESETS[selectedGradientIndex] }
          : null,
      poll: pollSticker.isActive
        ? { question: pollSticker.question, optionA: pollSticker.optionA, optionB: pollSticker.optionB }
        : null,
      savedAt: Date.now(),
    });

    setIsConfirmExitOpen(false);
    router.back();
  };

  const handleDiscardAndExit = async () => {
    await clearStoryDraft();
    setIsConfirmExitOpen(false);
    router.back();
  };

  // Shutter interactions
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didLongPressRef = useRef(false);

  const handleCapture = async () => {
    if (createTab === 'live') {
      if (isLiveStreaming) {
        if (livekitRoomRef.current) {
          await livekitRoomRef.current.disconnect().catch(() => {});
          livekitRoomRef.current = null;
        }
        if (activeLiveId) {
          await apiClient.live.end(activeLiveId);
        }
        setIsLiveStreaming(false);
        setActiveLiveId(null);
        setLiveComments([]);
        showToast('Live stream ended');
      } else {
        const res = await apiClient.live.start({});
        if (!res.success || !res.data) {
          showToast(res.error?.message || 'Unable to start live stream.', 'error');
          return;
        }
        setActiveLiveId(res.data.session.id);
        setIsLiveStreaming(true);
        setLiveViewerCount(res.data.session.viewerCount ?? 0);
        setLiveComments([]);

        if (
          res.data.session.provider === 'livekit' &&
          res.data.livekitUrl &&
          res.data.token
        ) {
          publishToLiveKitRoom({
            url: res.data.livekitUrl,
            token: res.data.token,
            micEnabled: !isLiveMicMuted,
          })
            .then((room) => {
              livekitRoomRef.current = room;
            })
            .catch(() => {
              showToast('LiveKit media connection unavailable — chat & room remain active.', 'error');
            });
        }

        showToast('You are now LIVE!');
      }
      return;
    }

    if (createTab === 'reels') {
      if (isRecording) {
        const result = await stopRecording();
        if (result) {
          setCapturedMedia({
            blob: result.blob,
            dataUrl: result.dataUrl,
            mediaType: 'video',
          });
          const thumb = await extractVideoThumbnail(result.dataUrl);
          if (thumb) setGalleryThumbnail(thumb);
        }
        return;
      }

      if (status !== 'active') {
        showToast('Camera not active — choose a video from Upload.', 'error');
        return;
      }

      if (timerDelaySec > 0) {
        setCountdownRemaining(timerDelaySec);
      } else {
        await startRecording(activeMaxDurationMs);
      }
      return;
    }

    // Story or Post still capture
    const cropMode = createTab === 'post' ? 'square' : 'full';
    const result = await captureFrame(cropMode);
    if (result) {
      setCapturedMedia({
        blob: result.blob,
        dataUrl: result.dataUrl,
        mediaType: 'image',
      });
      setGalleryThumbnail(result.dataUrl);
    }
  };

  const handleShutterPointerDown = () => {
    if (createTab === 'live' || createTab === 'reels') return;
    didLongPressRef.current = false;
    holdTimerRef.current = setTimeout(async () => {
      didLongPressRef.current = true;
      await startRecording(activeMaxDurationMs);
    }, 280);
  };

  const handleShutterPointerUp = async () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    if (createTab !== 'live' && createTab !== 'reels' && isRecording) {
      const result = await stopRecording();
      if (result) {
        setCapturedMedia({
          blob: result.blob,
          dataUrl: result.dataUrl,
          mediaType: 'video',
        });
        const thumb = await extractVideoThumbnail(result.dataUrl);
        if (thumb) setGalleryThumbnail(thumb);
      }
    }
  };

  const handleShutterClick = async () => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    await handleCapture();
  };

  // Gallery upload handler
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      showToast('File exceeds 50MB maximum size limit.', 'error');
      e.target.value = '';
      return;
    }

    const isVideo = file.type.startsWith('video/');
    if (createTab === 'reels' && !isVideo) {
      showToast('Reels require a video file.', 'error');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();

    reader.onload = async () => {
      const dataUrl = reader.result as string;

      if (isVideo && createTab === 'reels' && typeof document !== 'undefined') {
        const probeVideo = document.createElement('video');
        probeVideo.preload = 'metadata';
        const durationSec = await new Promise<number | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 1500);
          probeVideo.onloadedmetadata = () => {
            clearTimeout(timer);
            resolve(Number.isFinite(probeVideo.duration) ? probeVideo.duration : null);
          };
          probeVideo.onerror = () => {
            clearTimeout(timer);
            resolve(null);
          };
          probeVideo.src = dataUrl;
        });

        if (durationSec !== null && durationSec > reelsDurationSec + 1) {
          showToast(`Reel video exceeds ${reelsDurationSec}s maximum duration.`, 'error');
          return;
        }
      }

      setCapturedMedia({
        blob: file,
        dataUrl,
        mediaType: isVideo ? 'video' : 'image',
      });

      if (isVideo) {
        const thumb = await extractVideoThumbnail(dataUrl);
        if (thumb) setGalleryThumbnail(thumb);
      } else {
        setGalleryThumbnail(dataUrl);
      }
    };

    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Overlay drag handlers
  const handlePointerDown = (item: 'text' | 'message' | 'poll') => {
    setDraggingItem(item);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingItem || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(5, Math.min(92, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(8, Math.min(90, Math.round(((e.clientY - rect.top) / rect.height) * 100)));

    if (draggingItem === 'text' && textOverlay) {
      setTextOverlay((prev) => (prev ? { ...prev, x, y } : null));
    } else if (draggingItem === 'message') {
      setMessageSticker((prev) => ({ ...prev, x, y }));
    } else if (draggingItem === 'poll') {
      setPollSticker((prev) => ({ ...prev, x, y }));
    }
  };

  const handlePointerUp = () => {
    setDraggingItem(null);
  };

  const cycleReelsTimer = () => {
    setTimerDelaySec((prev) => (prev === 0 ? 3 : prev === 3 ? 10 : 0));
  };

  const handlePublish = async () => {
    if (isPublishing) return;
    setIsPublishing(true);
    setUploadProgress(0);

    try {
      const rawMime = capturedMedia?.blob.type?.split(';')[0]?.trim().toLowerCase() || '';
      const isVideo = capturedMedia?.mediaType === 'video';
      const contentType = rawMime || (isVideo ? 'video/mp4' : 'image/jpeg');
      const ext =
        contentType === 'video/webm'
          ? 'webm'
          : contentType === 'video/quicktime'
            ? 'mov'
            : isVideo
              ? 'mp4'
              : contentType === 'image/png'
                ? 'png'
                : contentType === 'image/webp'
                  ? 'webp'
                  : 'jpg';

      const audioPayload = selectedAudioTrack
        ? {
            trackId: selectedAudioTrack.id,
            title: selectedAudioTrack.title,
            artist: selectedAudioTrack.artist,
            audioUrl: selectedAudioTrack.audioUrl,
            volume: selectedAudioTrack.volume,
          }
        : undefined;

      const textOverlaysPayload = textOverlay
        ? [
            {
              id: textOverlay.id || `txt-${Date.now()}`,
              text: textOverlay.text,
              color: textOverlay.color,
              bgColor: textOverlay.bgColor,
              alignment: textOverlay.alignment,
              x: textOverlay.x ?? 50,
              y: textOverlay.y ?? 42,
              scale: textOverlay.scale ?? 1,
              rotation: textOverlay.rotation ?? 0,
            },
          ]
        : undefined;

      const backgroundPayload =
        activeMode === 'text'
          ? { type: 'gradient' as const, value: GRADIENT_PRESETS[selectedGradientIndex] }
          : undefined;

      // Post & Reels tabs -> POST /api/posts (via storage purpose 'post' | 'reel')
      if (createTab === 'post' || createTab === 'reels') {
        const trimmedBody =
          activeMode === 'text' && textStoryContent.trim()
            ? textStoryContent.trim()
            : textOverlay?.text?.trim() || '';

        if (!capturedMedia && !trimmedBody && !pollSticker.isActive) {
          showToast('Please add media, text, or a poll before publishing.', 'error');
          return;
        }

        const postType = capturedMedia
          ? createTab === 'reels' && isVideo
            ? 'REEL'
            : isVideo
              ? 'VIDEO'
              : 'IMAGE'
          : pollSticker.isActive && !trimmedBody
            ? 'POLL'
            : 'TEXT';

        let uploadedMediaItem:
          | {
              url: string;
              path?: string;
              type: 'IMAGE' | 'VIDEO';
              mimeType: string;
              size: number;
              durationMs?: number;
              order: number;
            }
          | undefined;

        if (capturedMedia) {
          const filename = `${createTab}-${Date.now()}.${ext}`;
          const uploadPurpose = createTab === 'reels' ? 'reel' : 'post';
          const uploadResult = await apiClient.storage.uploadFile(
            capturedMedia.blob,
            filename,
            contentType,
            (percent) => setUploadProgress(percent),
            uploadPurpose,
          );

          if (!uploadResult.success || !uploadResult.publicUrl) {
            showToast(uploadResult.error || 'Failed to upload media.', 'error');
            return;
          }

          uploadedMediaItem = {
            url: uploadResult.publicUrl,
            path: uploadResult.fileKey || uploadResult.filePath || undefined,
            type: isVideo ? 'VIDEO' : 'IMAGE',
            mimeType: uploadResult.mimetype || contentType,
            size: uploadResult.size || capturedMedia.blob.size,
            durationMs:
              isVideo && createTab === 'reels' ? reelsDurationSec * 1000 : undefined,
            order: 0,
          };
        }

        const createRes = await apiClient.posts.create({
          type: postType,
          caption: trimmedBody || undefined,
          visibility: 'PUBLIC',
          media: uploadedMediaItem ? [uploadedMediaItem] : undefined,
          textOverlays: textOverlaysPayload,
          audio: audioPayload,
          background: backgroundPayload,
          durationMs: postType === 'REEL' ? reelsDurationSec * 1000 : undefined,
          poll: pollSticker.isActive
            ? {
                question: pollSticker.question,
                options: [pollSticker.optionA, pollSticker.optionB].filter((o) =>
                  Boolean(o?.trim()),
                ),
              }
            : undefined,
        });

        if (!createRes.success) {
          showToast(createRes.error?.message || 'Failed to publish post.', 'error');
          return;
        }

        await clearStoryDraft();
        const isProcessing = createRes.data?.processingStatus === 'PROCESSING';
        showToast(
          postType === 'REEL' || isProcessing
            ? 'Published! Video is processing and will appear shortly.'
            : `${createTab === 'reels' ? 'Reel' : 'Post'} published successfully!`,
        );
        setTimeout(() => {
          router.push('/');
        }, 900);
        return;
      }

      // Story tab -> POST /api/stories
      let mediaUrl: string | null = null;
      let mediaPath: string | null = null;
      let mediaSize: number | null = null;
      let mediaMimeType: string | null = null;

      if (capturedMedia) {
        const filename = `story-${Date.now()}.${ext}`;
        const uploadResult = await apiClient.storage.uploadFile(
          capturedMedia.blob,
          filename,
          contentType,
          (percent) => setUploadProgress(percent),
          'story',
        );

        if (!uploadResult.success || !uploadResult.publicUrl) {
          showToast(uploadResult.error || 'Failed to upload story media.', 'error');
          return;
        }

        mediaUrl = uploadResult.publicUrl;
        mediaPath = uploadResult.filePath || uploadResult.fileKey || null;
        mediaSize = uploadResult.size || capturedMedia.blob.size;
        mediaMimeType = uploadResult.mimetype || contentType;
      }

      let caption = textOverlay?.text || '';
      if (activeMode === 'text' && textStoryContent.trim()) {
        caption = textStoryContent.trim();
      }
      if (selectedAudioTrack) {
        caption += ` 🎵 ${selectedAudioTrack.title} - ${selectedAudioTrack.artist}`;
      }

      const createRes = await apiClient.stories.create({
        mediaUrl,
        mediaPath,
        mediaSize,
        mediaMimeType,
        mediaType: isVideo ? 'VIDEO' : 'IMAGE',
        duration: isVideo ? 15000 : 5000,
        caption: caption || undefined,
        textOverlays: textOverlaysPayload,
        stickers: messageSticker.isActive
          ? [
              {
                id: `sticker-msg-${Date.now()}`,
                type: 'message',
                prompt: messageSticker.prompt,
                x: messageSticker.x ?? 75,
                y: messageSticker.y ?? 72,
                scale: 1,
              },
            ]
          : undefined,
        audio: audioPayload,
        background: backgroundPayload,
        poll: pollSticker.isActive
          ? {
              question: pollSticker.question,
              optionA: pollSticker.optionA,
              optionB: pollSticker.optionB,
            }
          : undefined,
      });

      if (!createRes.success) {
        showToast(createRes.error?.message || 'Failed to publish story.', 'error');
        return;
      }

      await clearStoryDraft();
      showToast('Story published successfully!');
      setTimeout(() => {
        router.push('/');
      }, 900);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred while publishing.';
      showToast(msg, 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  const publishLabel =
    createTab === 'post' ? 'Share Post' : createTab === 'reels' ? 'Share Reel' : 'Share Story';

  const shutterAsset =
    createTab === 'story'
      ? '/images/create/shutter-story.svg'
      : createTab === 'live'
        ? '/images/create/shutter-live.svg'
        : '/images/create/shutter-capture.svg';

  const isPostSquareMode = createTab === 'post' && activeMode !== 'text';

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative w-full h-full flex flex-col justify-between overflow-hidden select-none bg-[#4b5868] text-white"
    >
      {/* Hidden File Input for Gallery Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 1. Viewfinder & Camera Layer */}
      <div className="relative flex-1 flex flex-col overflow-hidden bg-[#4b5868]">
        {/* Background Media / Camera / Text Canvas */}
        <div className="absolute inset-0 z-0 flex flex-col overflow-hidden">
          {capturedMedia ? (
            isPostSquareMode ? (
              <div className="flex-1 flex flex-col bg-[#111419]">
                <div className="flex-1 bg-[#111419]" />
                <div className="relative aspect-square w-full overflow-hidden bg-black shrink-0">
                  {capturedMedia.mediaType === 'video' ? (
                    <video
                      src={capturedMedia.dataUrl}
                      autoPlay
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={capturedMedia.dataUrl}
                      alt="Captured preview"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="flex-1 bg-[#111419]" />
              </div>
            ) : capturedMedia.mediaType === 'video' ? (
              <video
                src={capturedMedia.dataUrl}
                autoPlay
                loop
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={capturedMedia.dataUrl}
                alt="Captured preview"
                className="w-full h-full object-cover"
              />
            )
          ) : activeMode === 'text' ? (
            <div
              className="w-full h-full flex flex-col items-center justify-center p-6 text-center transition-all duration-500"
              style={{ background: GRADIENT_PRESETS[selectedGradientIndex] }}
            >
              <textarea
                value={textStoryContent}
                onChange={(e) => setTextStoryContent(e.target.value)}
                placeholder="Tap to type your story..."
                rows={4}
                maxLength={280}
                className="w-full max-w-xs bg-transparent border-none outline-none font-extrabold text-2xl text-white placeholder:text-white/40 drop-shadow-md resize-none text-center leading-snug"
              />
            </div>
          ) : isPostSquareMode ? (
            /* 02 | Post Page — Letterboxed 1:1 Square Crop Frame */
            <div className="flex-1 flex flex-col justify-center bg-[#111419] overflow-hidden pt-[96px] pb-[78px] xs:py-[72px]">
              <div className="relative aspect-square w-full max-h-full mx-auto bg-[#4b5868] overflow-hidden shrink-0">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover transition-opacity duration-300 ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  } ${status === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />
                {/* 1:1 Square Crop Grid & Reticle SVG */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/create/square-crop-frame.svg"
                  alt=""
                  width={393}
                  height={393}
                  className="pointer-events-none absolute inset-0 w-full h-full object-contain"
                />
              </div>
            </div>
          ) : (
            /* 01 Story / 03 Reels / 04 Live — Full Viewfinder */
            <div className="relative w-full h-full bg-[#4b5868] flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transition-opacity duration-300 ${
                  facingMode === 'user' ? '-scale-x-100' : ''
                } ${status === 'active' ? 'opacity-100' : 'opacity-0'}`}
              />

              {/* Viewfinder Rule-of-Thirds & Diagonal Grid */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/create/viewfinder-grid.svg"
                  alt=""
                  width={393}
                  height={756}
                  className="w-full h-full object-cover opacity-90"
                />
              </div>

              {/* Story Portrait Silhouette & Face Detection Frame */}
              {createTab === 'story' && (
                <div className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-[min(340px,86%)] aspect-[340/444] flex items-end justify-center">
                  {status !== 'active' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src="/images/create/portrait-silhouette.svg"
                      alt=""
                      width={340}
                      height={444}
                      className="w-full h-full object-contain"
                    />
                  )}
                  <div
                    className={`pointer-events-none absolute left-1/2 top-[5%] -translate-x-1/2 w-[49.4%] aspect-[168/196] rounded-[10px] border-[1.5px] border-dashed ${
                      status === 'active' ? 'border-white/35' : 'border-white/65'
                    }`}
                    aria-hidden="true"
                  />
                </div>
              )}
            </div>
          )}

          {/* Screen Flash Flare */}
          {isScreenFlashing && (
            <div className="absolute inset-0 z-40 bg-white pointer-events-none animate-out fade-out duration-200" />
          )}

          {/* Countdown Overlay for Reels Timer */}
          {countdownRemaining !== null && countdownRemaining > 0 && (
            <div className="absolute inset-0 z-30 bg-black/40 backdrop-blur-[2px] flex items-center justify-center pointer-events-none">
              <span className="text-7xl font-bold text-white drop-shadow-2xl animate-pulse">
                {countdownRemaining}
              </span>
            </div>
          )}

          {/* Draggable Text Overlay */}
          {textOverlay && (
            <div
              onPointerDown={() => handlePointerDown('text')}
              onClick={() => setIsTextEditorOpen(true)}
              className="absolute z-20 max-w-[85%] px-4 py-2 rounded-2xl cursor-pointer shadow-lg active:scale-[0.98] transition-transform touch-none"
              style={{
                top: `${textOverlay.y ?? 42}%`,
                left: `${textOverlay.x ?? 50}%`,
                transform: `translate(-50%, -50%) rotate(${textOverlay.rotation ?? 0}deg) scale(${textOverlay.scale ?? 1})`,
                backgroundColor: textOverlay.bgColor,
                textAlign: textOverlay.alignment,
              }}
            >
              <p
                className="text-base font-bold leading-snug drop-shadow-md break-words"
                style={{ color: textOverlay.color }}
              >
                {textOverlay.text}
              </p>
            </div>
          )}

          {/* Draggable Poll Sticker Preview (when activated) */}
          {pollSticker.isActive && (
            <div
              onPointerDown={() => handlePointerDown('poll')}
              onClick={() => setIsPollModalOpen(true)}
              className="absolute z-20 w-[220px] bg-white/95 backdrop-blur-md text-slate-800 p-3 rounded-2xl shadow-xl cursor-pointer touch-none"
              style={{
                top: `${pollSticker.y ?? 58}%`,
                left: `${pollSticker.x ?? 50}%`,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="flex items-center justify-center gap-1.5 mb-2 font-semibold text-xs text-slate-900">
                <BarChart2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate">{pollSticker.question}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-center text-[11px] font-medium">
                <div className="py-1.5 px-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 truncate">
                  {pollSticker.optionA}
                </div>
                <div className="py-1.5 px-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 truncate">
                  {pollSticker.optionB}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Floating Restore Draft Banner */}
        {existingDraft && (
          <div className="absolute top-16 left-3 right-3 max-w-md mx-auto z-50 bg-slate-900/95 border border-blue-500/50 rounded-2xl p-3 shadow-2xl flex items-center justify-between gap-2 backdrop-blur-md">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs text-white/90 font-medium truncate">Unfinished story draft found</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleRestoreDraft}
                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-full text-[11px] font-semibold active:scale-95 transition"
              >
                Restore
              </button>
              <button
                type="button"
                onClick={handleDiscardDraftPrompt}
                className="px-2 py-1 text-white/50 hover:text-white text-[11px] transition"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {toastMessage && (
          <ToastBanner
            message={toastMessage}
            icon={
              toastType === 'success' ? (
                <Check className="w-4 h-4 text-emerald-400 stroke-[2.5] shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-400 stroke-[2.5] shrink-0" />
              )
            }
            className={
              toastType === 'success'
                ? 'bg-slate-900/95 border border-emerald-500/60'
                : 'bg-red-950/95 border border-red-500/60'
            }
          />
        )}

        {/* 2. Create / Top Controls Bar */}
        <div className="relative z-20 px-3 xs:px-4 pt-3 xs:pt-3.5 pt-safe pb-2 flex items-center justify-between gap-2">
          {/* Back Button */}
          <button
            type="button"
            onClick={handleBack}
            className="w-[36px] h-[36px] rounded-[18px] bg-white flex items-center justify-center shadow-sm active:scale-95 transition shrink-0"
            aria-label="Go back"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/create/icon-back.svg" alt="" width={18} height={18} />
          </button>

          {/* Center Audio Pill */}
          {createTab === 'live' ? (
            <button
              type="button"
              onClick={() => {
                setIsLiveMicMuted((prev) => !prev);
                showToast(isLiveMicMuted ? 'Live Audio unmuted' : 'Live Audio muted');
              }}
              className={`bg-[#181d24] border border-white/[0.14] rounded-[18px] px-3 xs:px-[14px] py-[8px] flex items-center gap-[7px] text-xs font-medium text-white active:scale-95 transition ${
                isLiveMicMuted ? 'opacity-70' : ''
              }`}
              aria-label="Toggle live audio microphone"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/create/icon-live-mic.svg" alt="" width={14} height={14} />
              <span className="text-[12px] font-medium whitespace-nowrap">
                {isLiveMicMuted ? 'Mic Muted' : 'Live Audio'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAudioSheetOpen(true)}
              className="bg-[#181d24] hover:bg-[#1f2630] border border-white/[0.14] rounded-[18px] px-3 xs:px-[14px] py-[8px] flex items-center gap-[7px] text-white active:scale-95 transition max-w-[155px] xs:max-w-[195px] min-w-0"
              aria-label="Select background music"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/create/icon-music.svg" alt="" width={14} height={14} className="shrink-0" />
              <span className="truncate text-[12px] font-medium whitespace-nowrap">
                {selectedAudioTrack ? selectedAudioTrack.title : 'Background Music'}
              </span>
            </button>
          )}

          {/* Top-Right Flash & Audio Controls */}
          <div className="flex items-center gap-[8px] shrink-0">
            {activeMode === 'camera' && (
              <>
                <button
                  type="button"
                  onClick={toggleFlash}
                  className={`w-[36px] h-[36px] rounded-[18px] border flex items-center justify-center active:scale-95 transition ${
                    isFlashOn
                      ? 'bg-amber-400 border-amber-300 shadow-md shadow-amber-400/30'
                      : 'bg-[#181d24] border-white/[0.14] hover:bg-[#1f2630]'
                  }`}
                  aria-label="Toggle camera flash"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/create/icon-flash.svg"
                    alt=""
                    width={16}
                    height={16}
                    className={isFlashOn ? 'brightness-0' : ''}
                  />
                </button>

                <button
                  type="button"
                  onClick={toggleSound}
                  className={`w-[36px] h-[36px] rounded-[18px] border flex items-center justify-center active:scale-95 transition ${
                    isSoundEnabled
                      ? 'bg-[#181d24] border-white/[0.14] hover:bg-[#1f2630]'
                      : 'bg-red-600/80 border-red-400/40'
                  }`}
                  aria-label="Toggle camera sound"
                >
                  {isSoundEnabled ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src="/images/create/icon-sound.svg" alt="" width={16} height={16} />
                  ) : (
                    <VolumeX className="w-4 h-4 text-white" />
                  )}
                </button>
              </>
            )}

            {activeMode === 'text' && (
              <button
                type="button"
                onClick={() => setSelectedGradientIndex((prev) => (prev + 1) % GRADIENT_PRESETS.length)}
                className="w-[36px] h-[36px] rounded-[18px] bg-[#181d24] border border-white/[0.14] hover:bg-[#1f2630] flex items-center justify-center active:scale-95 transition"
                title="Change background gradient"
                aria-label="Change background gradient"
              >
                <Palette className="w-4 h-4 text-white" />
              </button>
            )}
          </div>
        </div>

        {/* 3. Mode-Specific Sub-Header Row */}
        {createTab === 'live' ? (
          /* 04 | Live Status Row */
          <div className="relative z-20 px-4 pt-2 flex items-center justify-between">
            <div className="bg-[#181d24] rounded-[8px] pl-[9px] pr-[10px] py-[5px] flex items-center gap-[6px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/create/icon-live-viewers.svg" alt="" width={14} height={14} />
              <span className="text-[11px] font-semibold text-white">
                {isLiveStreaming ? liveViewerCount : 24}
              </span>
            </div>

            <div className="bg-[#ef4444] rounded-[6px] pl-[9px] pr-[10px] py-[5px] flex items-center gap-[5px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/create/icon-live-dot.svg"
                alt=""
                width={6}
                height={6}
                className={isLiveStreaming ? 'animate-pulse' : ''}
              />
              <span className="text-[11px] font-bold text-white leading-none">
                {isLiveStreaming ? `LIVE · ${formatLiveTime(liveElapsedSec)}` : 'LIVE'}
              </span>
            </div>
          </div>
        ) : (
          /* Story / Post / Reels — Right Action Tools */
          <div
            className={`relative z-20 px-3 xs:px-4 pt-2 xs:pt-3 flex gap-2 xs:gap-[10px] ${
              isPostSquareMode ? 'flex-row justify-end xs:flex-col xs:items-end' : 'flex-col items-end'
            }`}
          >
            {/* Row 1: Text pill (+ Story helper label) */}
            <div className="flex items-center gap-[8px]">
              {!capturedMedia && (
                <button
                  type="button"
                  onClick={() => setActiveMode((prev) => (prev === 'text' ? 'camera' : 'text'))}
                  className={`px-[10px] py-[5px] rounded-[8px] text-[11px] font-medium text-white transition active:scale-95 ${
                    activeMode === 'text'
                      ? 'bg-blue-600'
                      : 'bg-[#181d24] hover:bg-[#222933]'
                  }`}
                >
                  Text only post
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsTextEditorOpen(true)}
                className="bg-white hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)] flex gap-[6px] items-center pl-[10px] pr-[12px] py-[7px] rounded-[10px] active:scale-95 transition"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/create/icon-text-pill.svg" alt="" width={16} height={16} />
                <span className="text-[12px] font-semibold text-[#0f172a] leading-none">Text</span>
              </button>
            </div>

            {/* Row 2: Poll pill (+ Story helper label) */}
            <div className="flex items-center gap-[8px]">
              {!capturedMedia && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveMode('text');
                    setIsPollModalOpen(true);
                  }}
                  className="bg-[#181d24] hover:bg-[#222933] px-[10px] py-[5px] rounded-[8px] text-[11px] font-medium text-white transition active:scale-95"
                >
                  Poll only post
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsPollModalOpen(true)}
                className="bg-white hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)] flex gap-[6px] items-center pl-[10px] pr-[12px] py-[7px] rounded-[10px] active:scale-95 transition"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/create/icon-poll-pill.svg" alt="" width={16} height={16} />
                <span className="text-[12px] font-semibold text-[#0f172a] leading-none">Poll</span>
              </button>
            </div>

            {/* Crop button when reviewing an image */}
            {capturedMedia && capturedMedia.mediaType === 'image' && (
              <button
                type="button"
                onClick={() => setIsImageEditorOpen(true)}
                className="bg-white/20 hover:bg-white/30 backdrop-blur-md active:scale-95 text-white font-semibold text-xs px-3 py-1.5 rounded-[10px] border border-white/15 flex items-center gap-1.5 transition"
              >
                <Crop className="w-3.5 h-3.5" />
                <span>Crop</span>
              </button>
            )}

            {/* Reels Duration & Timer Controls */}
            {createTab === 'reels' && !capturedMedia && (
              <div className="bg-[#181d24] border border-white/[0.14] flex flex-col gap-[12px] items-center px-[6px] py-[10px] rounded-[20px]">
                <button
                  type="button"
                  onClick={() => setReelsDurationSec(15)}
                  className={`rounded-full flex items-center justify-center text-[10px] text-white transition active:scale-95 ${
                    reelsDurationSec === 15
                      ? 'w-[28px] h-[28px] border-[1.8px] border-white font-bold'
                      : 'w-[26px] h-[26px] border-[1.2px] border-white/[0.28] font-medium'
                  }`}
                  aria-label="15 second reel duration"
                >
                  15
                </button>
                <button
                  type="button"
                  onClick={() => setReelsDurationSec(30)}
                  className={`rounded-full flex items-center justify-center text-[10px] text-white transition active:scale-95 ${
                    reelsDurationSec === 30
                      ? 'w-[28px] h-[28px] border-[1.8px] border-white font-bold'
                      : 'w-[26px] h-[26px] border-[1.2px] border-white/[0.28] font-medium'
                  }`}
                  aria-label="30 second reel duration"
                >
                  30
                </button>
                <button
                  type="button"
                  onClick={cycleReelsTimer}
                  className="relative flex items-center justify-center w-[26px] h-[26px] active:scale-95 transition"
                  title={timerDelaySec > 0 ? `Countdown: ${timerDelaySec}s` : 'Enable countdown timer'}
                  aria-label="Toggle countdown timer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/create/icon-timer.svg" alt="" width={20} height={20} />
                  {timerDelaySec > 0 && (
                    <span className="absolute -bottom-1 -right-1 bg-blue-600 text-white text-[8px] font-bold px-1 rounded-full leading-tight">
                      {timerDelaySec}s
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Camera Permission / Status Helper Pill (Non-blocking, top-left aligned) */}
        {!capturedMedia &&
          activeMode === 'camera' &&
          (status === 'denied' || status === 'unsupported' || status === 'error') && (
            <div
              className={`absolute left-3 xs:left-4 z-20 ${
                createTab === 'live' ? 'top-[104px]' : 'top-[62px] xs:top-[72px]'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  createTab === 'live'
                    ? showToast(errorMessage || 'Camera unavailable in this browser.', 'error')
                    : fileInputRef.current?.click()
                }
                className="bg-[#181d24]/90 hover:bg-[#181d24] border border-white/15 px-2.5 xs:px-3 py-1 xs:py-1.5 rounded-full text-[10px] xs:text-[11px] font-medium text-white/85 flex items-center gap-1.5 shadow-md active:scale-95 transition"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  {createTab === 'live' ? (
                    'Camera unavailable'
                  ) : (
                    <>
                      Camera off<span className="hidden xs:inline"> · Upload media</span>
                    </>
                  )}
                </span>
              </button>
            </div>
          )}

        <div className="flex-1" />

        {/* 4. Lower Viewfinder Content */}
        {createTab === 'reels' && !capturedMedia && (
          <div className="relative z-20 pb-2">
            <ReelsAudioWaveform active={isRecording || Boolean(selectedAudioTrack)} />
          </div>
        )}

        {createTab === 'live' && (
          <div className="relative z-20">
            <LiveChatOverlay isStreaming={isLiveStreaming} messages={liveComments} />
          </div>
        )}

        {/* 5. Capture Controls Bar */}
        <div className="relative z-20 px-5 xs:px-[32px] pb-4 pt-1 flex items-center justify-between min-h-[86px]">
          {capturedMedia || activeMode === 'text' ? (
            <div className="flex items-center justify-between gap-3 w-full">
              {capturedMedia && (
                <button
                  type="button"
                  onClick={() => setCapturedMedia(null)}
                  className="flex-1 py-3.5 rounded-2xl bg-[#181d24]/90 hover:bg-[#222933] active:scale-[0.98] backdrop-blur-md font-semibold text-xs text-white border border-white/15 flex items-center justify-center gap-2 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePublish}
                disabled={isPublishing}
                className="flex-[2] w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white font-bold text-xs shadow-lg shadow-blue-600/40 flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                {isPublishing ? (
                  <>
                    <Spinner size="sm" tone="white" label="Publishing" />
                    <span>
                      {uploadProgress > 0 && uploadProgress < 100
                        ? `Uploading ${uploadProgress}%...`
                        : 'Publishing...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>{publishLabel}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <>
              {/* Left: Upload Thumbnail (Story/Post/Reels) or Spacer (Live) */}
              {createTab === 'live' ? (
                <div className="w-[44px] h-[44px] shrink-0" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-col gap-[5px] items-center active:scale-95 transition shrink-0"
                  aria-label="Upload from device gallery"
                >
                  <div className="w-[44px] h-[44px] rounded-[10px] border-[1.5px] border-white/45 overflow-hidden relative bg-[#181d24]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={galleryThumbnail || '/images/create/gallery-preview.png'}
                      alt="Upload preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="text-[10px] font-medium text-white leading-none">Upload</span>
                </button>
              )}

              {/* Center: Shutter Button */}
              <div className="relative flex items-center justify-center w-[74px] h-[74px]">
                {isRecording && (
                  <svg className="absolute -inset-2 w-[90px] h-[90px] -rotate-90 pointer-events-none">
                    <circle
                      cx="45"
                      cy="45"
                      r="40"
                      stroke="rgba(255, 255, 255, 0.22)"
                      strokeWidth="3.5"
                      fill="none"
                    />
                    <circle
                      cx="45"
                      cy="45"
                      r="40"
                      stroke="#ef4444"
                      strokeWidth="3.5"
                      fill="none"
                      strokeDasharray={2 * Math.PI * 40}
                      strokeDashoffset={
                        2 * Math.PI * 40 * (1 - Math.min(1, recordingDurationMs / activeMaxDurationMs))
                      }
                      className="transition-all duration-100"
                    />
                  </svg>
                )}

                <button
                  type="button"
                  onClick={handleShutterClick}
                  onPointerDown={handleShutterPointerDown}
                  onPointerUp={handleShutterPointerUp}
                  className={`relative w-[74px] h-[74px] flex items-center justify-center active:scale-95 transition shrink-0 ${
                    isRecording || isLiveStreaming ? 'scale-105' : ''
                  }`}
                  aria-label={
                    createTab === 'live'
                      ? isLiveStreaming
                        ? 'Stop live stream'
                        : 'Start live stream'
                      : createTab === 'reels'
                        ? isRecording
                          ? 'Stop reel recording'
                          : 'Record reel'
                        : 'Capture'
                  }
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shutterAsset} alt="" width={74} height={74} />
                </button>
              </div>

              {/* Right: Flip Camera Button */}
              <button
                type="button"
                onClick={toggleFacingMode}
                className="w-[44px] h-[44px] rounded-[22px] bg-[#181d24] hover:bg-[#222933] border border-white/[0.18] flex items-center justify-center active:scale-95 transition shrink-0"
                aria-label="Flip camera"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/create/icon-flip-camera.svg" alt="" width={20} height={20} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* 6. Create / Bottom Tab Bar */}
      {!capturedMedia && (
        <div className="bg-[#0b0d10] pt-4 xs:pt-[18px] pb-4 xs:pb-[20px] pb-safe px-3 xs:px-4 flex items-center justify-center shrink-0 z-20">
          <div className="flex gap-1.5 xs:gap-[14px] items-center justify-center" role="tablist" aria-label="Create mode">
            {CREATE_TABS.map((tab) => {
              const isActive = createTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabSwitch(tab.id)}
                  className={`px-3 xs:px-[16px] py-[7px] rounded-[16px] text-[13px] leading-none transition ${
                    isActive
                      ? 'bg-white/[0.16] font-semibold text-white'
                      : 'font-medium text-[#94a3b8] hover:text-white/80'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Exit Draft Confirmation Sheet */}
      {isConfirmExitOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-end md:justify-center items-center p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-[#181d24] border border-white/10 rounded-3xl p-5 space-y-3 text-center shadow-2xl">
            <h3 className="font-bold text-base text-white">Save your story as a draft?</h3>
            <p className="text-xs text-white/60 leading-relaxed">
              You can resume editing this story anytime within the next 48 hours.
            </p>
            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={handleSaveDraftAndExit}
                className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-2xl active:scale-[0.98] transition shadow-lg"
              >
                Save Draft &amp; Exit
              </button>
              <button
                type="button"
                onClick={handleDiscardAndExit}
                className="w-full py-3 bg-red-600/20 hover:bg-red-600/30 text-red-400 font-semibold text-xs rounded-2xl active:scale-[0.98] transition border border-red-500/20"
              >
                Discard Story
              </button>
              <button
                type="button"
                onClick={() => setIsConfirmExitOpen(false)}
                className="w-full py-2.5 text-white/50 hover:text-white text-xs font-medium transition"
              >
                Keep Editing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-sheets & Modals */}
      <AudioSelectorSheet
        isOpen={isAudioSheetOpen}
        selectedTrack={selectedAudioTrack}
        onSelectTrack={setSelectedAudioTrack}
        onClose={() => setIsAudioSheetOpen(false)}
      />

      <TextOverlayEditor
        isOpen={isTextEditorOpen}
        initialData={textOverlay}
        onSave={setTextOverlay}
        onClose={() => setIsTextEditorOpen(false)}
      />

      <MessageStickerModal
        isOpen={isMessageModalOpen}
        initialData={messageSticker}
        onSave={setMessageSticker}
        onClose={() => setIsMessageModalOpen(false)}
      />

      <PollStickerModal
        isOpen={isPollModalOpen}
        initialData={pollSticker}
        onSave={setPollSticker}
        onClose={() => setIsPollModalOpen(false)}
      />

      {capturedMedia && capturedMedia.mediaType === 'image' && (
        <StoryImageEditor
          isOpen={isImageEditorOpen}
          imageSrc={capturedMedia.dataUrl}
          aspectRatio={createTab === 'post' ? '1:1' : '9:16'}
          onClose={() => setIsImageEditorOpen(false)}
          onApply={(blob, dataUrl) => {
            setCapturedMedia({
              blob,
              dataUrl,
              mediaType: 'image',
            });
            setGalleryThumbnail(dataUrl);
          }}
        />
      )}
    </div>
  );
}
