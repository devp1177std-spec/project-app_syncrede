'use client';

import React, { useState, useRef, useEffect, useCallback, useContext } from 'react';
import { useRouter } from 'next/navigation';
import { publishContentSync } from '@/lib/content-sync';
import { QueryClientContext } from '@tanstack/react-query';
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
import { SocketEvents, type LiveCommentDto, type TopicDto } from '@social/types';
import { extractHashtags, MAX_POST_TOPICS } from '@social/validation';
import { Spinner } from '@/components/ui/spinner';
import { ToastBanner } from '@/components/ui/toast-banner';
import { PublishPostSheet, type PublishPhase } from './publish-post-sheet';
import { AudioSelectorSheet, AudioTrack } from './audio-selector-sheet';
import { TextOverlayEditor, TextOverlayData } from './text-overlay-editor';
import { MessageStickerModal, MessageStickerData } from './message-sticker-modal';
import { PollStickerModal, PollStickerData } from './poll-sticker-modal';
import { StoryMediaEditor } from './story-media-editor';
import { StoryEditedMediaPreview } from './story-edited-media-preview';
import {
  DEFAULT_MEDIA_EDIT,
  StoryMediaEdit,
  cloneMediaEdit,
  exportEditedPhotoBlob,
  isDefaultMediaEdit,
} from '@/lib/story-media-edit';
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
  const queryClient = useContext(QueryClientContext);

  const invalidateContentQueries = useCallback(
    (kind: 'post' | 'reel' | 'story' | 'live', postId?: string) => {
      if (queryClient) {
        if (kind === 'story') {
          void queryClient.invalidateQueries({ queryKey: ['stories'] });
          void queryClient.invalidateQueries({ queryKey: ['profile'] });
        } else {
          void queryClient.invalidateQueries({ queryKey: ['user-posts'] });
          void queryClient.invalidateQueries({ queryKey: ['profile'] });
          void queryClient.invalidateQueries({ queryKey: ['feed'] });
          if (kind === 'reel') {
            void queryClient.invalidateQueries({ queryKey: ['reels'] });
          }
          if (kind === 'live') {
            void queryClient.invalidateQueries({ queryKey: ['live'] });
          }
          if (postId) {
            void queryClient.invalidateQueries({ queryKey: ['post-detail', postId] });
          }
        }
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('social:content-published', { detail: { kind, postId } }),
        );
        if (kind !== 'story') {
          publishContentSync({
            kind: 'post_created',
            postId,
            postType: kind === 'reel' ? 'REEL' : kind === 'live' ? 'LIVE' : undefined,
          });
        }
      }
    },
    [queryClient],
  );

  const [createTab, setCreateTab] = useState<CreateTabMode>(initialTab);
  useEffect(() => {
    setCreateTab(initialTab);
  }, [initialTab]);
  const [isSwitchingTab, setIsSwitchingTab] = useState(false);
  const tabSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeMode, setActiveMode] = useState<'camera' | 'text' | 'poll'>('camera');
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

  useEffect(() => {
    return () => {
      livekitRoomRef.current?.disconnect().catch(() => {});
      livekitRoomRef.current = null;
    };
  }, []);

  const activeMaxDurationMs = createTab === 'reels' ? reelsDurationSec * 1000 : 15000;
  const extractVideoThumbnailRef = useRef<((videoSrc: string) => Promise<string | null>) | null>(null);

  const [capturedMedia, setCapturedMedia] = useState<{
    blob: Blob;
    dataUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);

  const [galleryThumbnail, setGalleryThumbnail] = useState<string | null>(null);

  const handleRecordingAutoStop = useCallback((result: {
    blob: Blob;
    dataUrl: string;
    mediaType: 'image' | 'video';
  }) => {
    setCapturedMedia({
      blob: result.blob,
      dataUrl: result.dataUrl,
      mediaType: result.mediaType,
    });
    setMediaEdit(cloneMediaEdit(DEFAULT_MEDIA_EDIT));
    if (result.mediaType === 'video') {
      extractVideoThumbnailRef.current?.(result.dataUrl).then((thumb) => {
        if (thumb) setGalleryThumbnail(thumb);
      });
    }
  }, []);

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
    onAutoStop: handleRecordingAutoStop,
  });

  extractVideoThumbnailRef.current = extractVideoThumbnail;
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
  const [mediaEdit, setMediaEdit] = useState<StoryMediaEdit>(() =>
    cloneMediaEdit(DEFAULT_MEDIA_EDIT),
  );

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

  // Post / Reel publish details screen (description, topics 1-3, parsed hashtags)
  const [showPublishSheet, setShowPublishSheet] = useState(false);
  const [publishDescription, setPublishDescription] = useState('');
  const [topics, setTopics] = useState<TopicDto[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [publishPhase, setPublishPhase] = useState<PublishPhase>('editing');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedTargetRoute, setPublishedTargetRoute] = useState<'/' | '/reels'>('/');

  useEffect(() => {
    if (!showPublishSheet || topics.length > 0 || topicsLoading) return;
    setTopicsLoading(true);
    apiClient.topics
      .list()
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          setTopics(res.data);
        }
      })
      .catch(() => {})
      .finally(() => setTopicsLoading(false));
  }, [showPublishSheet, topics.length, topicsLoading]);

  const handleToggleTopic = useCallback((topicId: string) => {
    setSelectedTopicIds((prev) => {
      if (prev.includes(topicId)) {
        return prev.filter((id) => id !== topicId);
      }
      if (prev.length >= MAX_POST_TOPICS) return prev;
      return [...prev, topicId];
    });
  }, []);

  const handleOpenPublishSheet = useCallback(() => {
    const defaultCaption =
      activeMode === 'text' && textStoryContent.trim()
        ? textStoryContent.trim()
        : activeMode === 'camera'
          ? textOverlay?.text?.trim() || ''
          : '';
    setPublishDescription((prev) => (prev.trim() ? prev : defaultCaption));
    setPublishPhase('editing');
    setPublishError(null);
    setShowPublishSheet(true);
  }, [activeMode, textStoryContent, textOverlay]);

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

  useEffect(() => {
    return () => {
      if (tabSwitchTimerRef.current) {
        clearTimeout(tabSwitchTimerRef.current);
      }
    };
  }, []);

  const handleToggleTextOnlyMode = () => {
    setActiveMode((prev) => {
      const next = prev === 'text' ? 'camera' : 'text';
      if (next === 'text') {
        setTextOverlay(null);
        setIsTextEditorOpen(false);
        setIsPollModalOpen(false);
      }
      return next;
    });
  };

  const handleTogglePollOnlyMode = () => {
    setActiveMode((prev) => {
      const next = prev === 'poll' ? 'camera' : 'poll';
      if (next === 'poll') {
        setTextOverlay(null);
        setIsTextEditorOpen(false);
        setIsPollModalOpen(false);
        setPollSticker((current) => ({
          ...current,
          question: current.question === 'Poll button' ? '' : current.question,
          isActive: true,
        }));
      } else {
        setPollSticker((current) => ({ ...current, isActive: false }));
      }
      return next;
    });
  };

  const handleTabSwitch = (nextTab: CreateTabMode) => {
    if (isRecording || isLiveStreaming || countdownRemaining !== null) return;
    if (nextTab !== createTab) {
      if (tabSwitchTimerRef.current) {
        clearTimeout(tabSwitchTimerRef.current);
      }
      setIsSwitchingTab(true);
      tabSwitchTimerRef.current = setTimeout(() => {
        setIsSwitchingTab(false);
        tabSwitchTimerRef.current = null;
      }, 250);
    }
    setCreateTab(nextTab);
    if (nextTab === 'live' && activeMode !== 'camera') {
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

  const endActiveLiveStream = async () => {
    if (livekitRoomRef.current) {
      await livekitRoomRef.current.disconnect().catch(() => {});
      livekitRoomRef.current = null;
    }

    let recordingUrl: string | undefined;
    if (isRecording) {
      try {
        const recorded = await stopRecording();
        if (recorded?.blob) {
          const mimeType = recorded.blob.type || 'video/webm';
          const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
          const uploadRes = await apiClient.storage.uploadFile(
            recorded.blob,
            `live-replay-${Date.now()}.${ext}`,
            mimeType,
            undefined,
            'post',
          );
          if (uploadRes.success && uploadRes.publicUrl) {
            recordingUrl = uploadRes.publicUrl;
          }
        }
      } catch {
        // Non-fatal: still end the live session even if replay upload fails
      }
    }

    if (activeLiveId) {
      const endPromise = recordingUrl
        ? apiClient.live.end(activeLiveId, { recordingUrl })
        : apiClient.live.end(activeLiveId);
      await endPromise.catch(() => {});
      invalidateContentQueries('live');
    }
    setIsLiveStreaming(false);
    setActiveLiveId(null);
    setLiveComments([]);
    showToast('Live stream ended');
  };

  const handleBack = () => {
    if (isLiveStreaming) {
      void endActiveLiveStream();
      return;
    }

    if (capturedMedia) {
      setCapturedMedia(null);
      setMediaEdit(cloneMediaEdit(DEFAULT_MEDIA_EDIT));
      return;
    }

    if (activeMode !== 'camera') {
      if (activeMode === 'poll') {
        setPollSticker((current) => ({ ...current, isActive: false }));
      }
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
  const isPressingShutterRef = useRef(false);

  const handleCapture = async () => {
    if (createTab === 'live') {
      if (isLiveStreaming) {
        await endActiveLiveStream();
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
        invalidateContentQueries('live', res.data.session.postId ?? undefined);

        if (status === 'active' && typeof MediaRecorder !== 'undefined') {
          startRecording(60 * 60 * 1000).catch(() => {});
        }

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
    const result = await captureFrame('full');
    if (result) {
      setCapturedMedia({
        blob: result.blob,
        dataUrl: result.dataUrl,
        mediaType: 'image',
      });
      setMediaEdit(cloneMediaEdit(DEFAULT_MEDIA_EDIT));
      setGalleryThumbnail(result.dataUrl);
    }
  };

  const handleShutterPointerDown = () => {
    if (createTab === 'live' || createTab === 'reels') return;
    isPressingShutterRef.current = true;
    didLongPressRef.current = false;
    holdTimerRef.current = setTimeout(async () => {
      if (!isPressingShutterRef.current) return;
      const started = await startRecording(activeMaxDurationMs);
      if (started) {
        didLongPressRef.current = true;
        if (!isPressingShutterRef.current) {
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
      }
    }, 280);
  };

  const handleShutterPointerUp = async () => {
    isPressingShutterRef.current = false;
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
      setMediaEdit(cloneMediaEdit(DEFAULT_MEDIA_EDIT));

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
        activeMode === 'text' ||
        ((createTab === 'story' || createTab === 'reels') && activeMode === 'poll')
          ? { type: 'gradient' as const, value: GRADIENT_PRESETS[selectedGradientIndex] }
          : undefined;

      // Post & Reels tabs -> POST /api/posts (via storage purpose 'post' | 'reel')
      if (createTab === 'post' || createTab === 'reels') {
        if (selectedTopicIds.length === 0) {
          setPublishError('Please select 1–3 topics before publishing.');
          setPublishPhase('failed');
          showToast('Please select 1–3 topics before publishing.', 'error');
          return;
        }

        const trimmedBody =
          publishDescription.trim() ||
          (activeMode === 'text' && textStoryContent.trim()
            ? textStoryContent.trim()
            : activeMode === 'camera'
              ? textOverlay?.text?.trim() || ''
              : '');

        if (activeMode === 'poll') {
          const validOptions = [pollSticker.optionA, pollSticker.optionB].filter((o) =>
            Boolean(o?.trim()),
          );
          if (!pollSticker.question.trim() || validOptions.length < 2) {
            setPublishError('Please enter a poll question and two options.');
            setPublishPhase('failed');
            showToast('Please enter a poll question and two options.', 'error');
            return;
          }
        }

        if (!capturedMedia && !trimmedBody && !pollSticker.isActive && activeMode !== 'poll') {
          setPublishError('Please add media, text, or a poll before publishing.');
          setPublishPhase('failed');
          showToast('Please add media, text, or a poll before publishing.', 'error');
          return;
        }

        setPublishError(null);
        setPublishPhase('uploading');

        const postType =
          createTab === 'reels'
            ? 'REEL'
            : capturedMedia
              ? isVideo
                ? 'VIDEO'
                : 'IMAGE'
              : activeMode === 'poll' || (pollSticker.isActive && !trimmedBody)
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
          let uploadBlob: Blob = capturedMedia.blob;
          let uploadContentType = contentType;
          let uploadExt = ext;

          // Bake edits (crop, zoom, pan, rotation, flip, fit/fill) before uploading Post photos
          if (!isVideo && createTab === 'post' && !isDefaultMediaEdit(mediaEdit)) {
            const exported = await exportEditedPhotoBlob(
              capturedMedia.dataUrl,
              mediaEdit,
              1080,
              1920,
              0.94,
              true, // extract cropped region at its exact aspect ratio for the home feed
            );
            uploadBlob = exported.blob;
            uploadContentType = 'image/jpeg';
            uploadExt = 'jpg';
          }

          const filename = `${createTab}-${Date.now()}.${uploadExt}`;
          const uploadPurpose = createTab === 'reels' ? 'reel' : 'post';
          const uploadResult = await apiClient.storage.uploadFile(
            uploadBlob,
            filename,
            uploadContentType,
            (percent) => setUploadProgress(percent),
            uploadPurpose,
          );

          if (!uploadResult.success || !uploadResult.publicUrl) {
            const uploadErr = uploadResult.error || 'Failed to upload media.';
            setPublishError(uploadErr);
            setPublishPhase('failed');
            showToast(uploadErr, 'error');
            return;
          }

          uploadedMediaItem = {
            url: uploadResult.publicUrl,
            path: uploadResult.fileKey || uploadResult.filePath || undefined,
            type: isVideo ? 'VIDEO' : 'IMAGE',
            mimeType: uploadResult.mimetype || uploadContentType,
            size: uploadResult.size || uploadBlob.size,
            durationMs:
              isVideo && createTab === 'reels' ? reelsDurationSec * 1000 : undefined,
            order: 0,
          };
        }

        const parsedHashtags = extractHashtags(trimmedBody);
        const createRes = await apiClient.posts.create({
          type: postType,
          caption: trimmedBody || undefined,
          visibility: 'PUBLIC',
          topicIds: selectedTopicIds,
          hashtags: parsedHashtags.length > 0 ? parsedHashtags : undefined,
          media: uploadedMediaItem ? [uploadedMediaItem] : undefined,
          textOverlays:
            activeMode !== 'camera' ||
            postType === 'TEXT' ||
            postType === 'POLL' ||
            (postType === 'REEL' && !capturedMedia)
              ? undefined
              : textOverlaysPayload,
          audio: audioPayload,
          background: backgroundPayload,
          durationMs: postType === 'REEL' ? reelsDurationSec * 1000 : undefined,
          poll:
            activeMode === 'poll' || pollSticker.isActive
              ? {
                  question: pollSticker.question.trim() || 'Poll',
                  options: [pollSticker.optionA, pollSticker.optionB]
                    .map((o) => o?.trim())
                    .filter((o): o is string => Boolean(o)),
                }
              : undefined,
        });

        if (!createRes.success) {
          const errMsg = createRes.error?.message || 'Failed to publish post.';
          setPublishError(errMsg);
          setPublishPhase('failed');
          showToast(errMsg, 'error');
          return;
        }

        await clearStoryDraft();
        invalidateContentQueries(
          createTab === 'reels' ? 'reel' : 'post',
          createRes.data?.id,
        );
        const isProcessing =
          createRes.data?.processingStatus === 'PROCESSING' ||
          (postType === 'REEL' && Boolean(capturedMedia));
        setPublishedTargetRoute(createTab === 'reels' ? '/reels' : '/');
        setPublishPhase(isProcessing ? 'processing' : 'published');
        showToast(
          isProcessing
            ? 'Published! Video is processing and will appear shortly.'
            : `${createTab === 'reels' ? 'Reel' : 'Post'} published successfully!`,
        );
        return;
      }

      // Story tab -> POST /api/stories
      if (activeMode === 'text' && !textStoryContent.trim()) {
        showToast('Please type your story text before publishing.', 'error');
        return;
      }

      if (activeMode === 'poll') {
        const validOptions = [pollSticker.optionA, pollSticker.optionB].filter((o) =>
          Boolean(o?.trim()),
        );
        if (!pollSticker.question.trim() || validOptions.length < 2) {
          showToast('Please enter a poll question and two options.', 'error');
          return;
        }
      }

      let mediaUrl: string | null = null;
      let mediaPath: string | null = null;
      let mediaSize: number | null = null;
      let mediaMimeType: string | null = null;

      if (capturedMedia) {
        let uploadBlob: Blob = capturedMedia.blob;
        let uploadContentType = contentType;
        let uploadExt = ext;

        // Non-destructive photo export: bake transforms/crop/fit-bg only on upload
        if (!isVideo && !isDefaultMediaEdit(mediaEdit)) {
          const exported = await exportEditedPhotoBlob(
            capturedMedia.dataUrl,
            mediaEdit,
            1080,
            1920,
            0.94,
          );
          uploadBlob = exported.blob;
          uploadContentType = 'image/jpeg';
          uploadExt = 'jpg';
        }

        const filename = `story-${Date.now()}.${uploadExt}`;
        const uploadResult = await apiClient.storage.uploadFile(
          uploadBlob,
          filename,
          uploadContentType,
          (percent) => setUploadProgress(percent),
          'story',
        );

        if (!uploadResult.success || !uploadResult.publicUrl) {
          showToast(uploadResult.error || 'Failed to upload story media.', 'error');
          return;
        }

        mediaUrl = uploadResult.publicUrl;
        mediaPath = uploadResult.filePath || uploadResult.fileKey || null;
        mediaSize = uploadResult.size || uploadBlob.size;
        mediaMimeType = uploadResult.mimetype || uploadContentType;
      }

      let caption = activeMode === 'camera' ? textOverlay?.text || '' : '';
      if (activeMode === 'text' && textStoryContent.trim()) {
        caption = textStoryContent.trim();
      }
      if (selectedAudioTrack && activeMode !== 'poll') {
        caption += `${caption ? ' ' : ''}🎵 ${selectedAudioTrack.title} - ${selectedAudioTrack.artist}`;
      }

      const trimmedDurationMs = (() => {
        if (!isVideo) return 5000;
        const start = typeof mediaEdit.trimStart === 'number' ? mediaEdit.trimStart : 0;
        const end =
          typeof mediaEdit.trimEnd === 'number' && mediaEdit.trimEnd > start
            ? mediaEdit.trimEnd
            : typeof mediaEdit.sourceDuration === 'number' && mediaEdit.sourceDuration > start
              ? mediaEdit.sourceDuration
              : 15;
        return Math.max(1000, Math.min(60000, Math.round((end - start) * 1000)));
      })();

      const createRes = await apiClient.stories.create({
        mediaUrl,
        mediaPath,
        mediaSize,
        mediaMimeType,
        mediaType: isVideo ? 'VIDEO' : 'IMAGE',
        duration: trimmedDurationMs,
        caption: caption || undefined,
        textOverlays: activeMode !== 'camera' ? undefined : textOverlaysPayload,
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
        mediaEdit: isVideo && !isDefaultMediaEdit(mediaEdit) ? mediaEdit : undefined,
        poll:
          activeMode === 'poll' || pollSticker.isActive
            ? {
                question: pollSticker.question.trim() || 'Poll',
                optionA: pollSticker.optionA.trim() || 'Yes',
                optionB: pollSticker.optionB.trim() || 'No',
              }
            : undefined,
      });

      if (!createRes.success) {
        showToast(createRes.error?.message || 'Failed to publish story.', 'error');
        return;
      }

      await clearStoryDraft();
      invalidateContentQueries('story');
      showToast('Story published successfully!');
      setTimeout(() => {
        router.push('/');
        router.refresh?.();
      }, 900);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred while publishing.';
      if (createTab === 'post' || createTab === 'reels') {
        setPublishError(msg);
        setPublishPhase('failed');
      }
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

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative w-full h-full flex flex-col justify-between overflow-hidden select-none bg-[#111419] text-white"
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
      <div className="relative flex-1 flex flex-col overflow-hidden bg-[#111419]">
        {/* Background Media / Camera / Text Canvas */}
        <div className="absolute inset-0 z-0 flex flex-col overflow-hidden">
          {capturedMedia ? (
            <StoryEditedMediaPreview
              mediaSrc={capturedMedia.dataUrl}
              mediaType={capturedMedia.mediaType}
              edit={mediaEdit}
            />
          ) : activeMode === 'text' ? (
            <div
              className="w-full h-full flex flex-col items-center justify-center p-6 text-center transition-all duration-500"
              style={{ background: GRADIENT_PRESETS[selectedGradientIndex] }}
            >
              {createTab === 'post' && (
                <span className="mb-4 px-3 py-1 rounded-full bg-black/25 border border-white/15 text-[11px] font-semibold tracking-wide uppercase text-white/90">
                  Text-Only Post
                </span>
              )}
              <textarea
                value={textStoryContent}
                onChange={(e) => setTextStoryContent(e.target.value)}
                placeholder={
                  createTab === 'post'
                    ? "What's on your mind?"
                    : createTab === 'reels'
                      ? 'Write your text reel...'
                      : 'Tap to type your story...'
                }
                aria-label={createTab === 'post' ? 'Text only post content' : 'Text content'}
                autoFocus={createTab === 'post'}
                rows={5}
                maxLength={280}
                className="w-full max-w-xs bg-transparent border-none outline-none font-extrabold text-2xl text-white placeholder:text-white/50 drop-shadow-md resize-none text-center leading-snug"
              />
            </div>
          ) : activeMode === 'poll' ? (
            <div
              className="w-full h-full flex flex-col items-center justify-center px-5 py-16 overflow-y-auto transition-all duration-500"
              style={{
                background:
                  createTab === 'story' || createTab === 'reels'
                    ? GRADIENT_PRESETS[selectedGradientIndex]
                    : '#111419',
              }}
            >
              <div className="w-full max-w-sm bg-[#181d24]/95 backdrop-blur-md border border-white/10 rounded-3xl p-5 shadow-2xl space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
                    <BarChart2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white leading-tight">
                      {createTab === 'story'
                        ? 'Create Poll Story'
                        : createTab === 'reels'
                          ? 'Create Poll Reel'
                          : 'Create Poll Post'}
                    </h2>
                    <p className="text-[11px] text-white/55">
                      {createTab === 'story'
                        ? 'Ask followers to vote on your story'
                        : createTab === 'reels'
                          ? 'Ask followers to vote on your reel'
                          : 'Ask followers to vote on your home feed'}
                    </p>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="poll-post-question"
                    className="text-xs font-semibold text-white/80 block mb-1.5"
                  >
                    Poll Question
                  </label>
                  <input
                    id="poll-post-question"
                    type="text"
                    value={pollSticker.question}
                    onChange={(e) =>
                      setPollSticker((prev) => ({
                        ...prev,
                        question: e.target.value,
                        isActive: true,
                      }))
                    }
                    placeholder="Ask a question..."
                    maxLength={120}
                    autoFocus
                    className="w-full bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="poll-post-option-1"
                      className="text-[11px] font-medium text-white/70 block mb-1"
                    >
                      Option 1
                    </label>
                    <input
                      id="poll-post-option-1"
                      type="text"
                      value={pollSticker.optionA}
                      onChange={(e) =>
                        setPollSticker((prev) => ({
                          ...prev,
                          optionA: e.target.value,
                          isActive: true,
                        }))
                      }
                      placeholder="Yes"
                      maxLength={40}
                      className="w-full bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="poll-post-option-2"
                      className="text-[11px] font-medium text-white/70 block mb-1"
                    >
                      Option 2
                    </label>
                    <input
                      id="poll-post-option-2"
                      type="text"
                      value={pollSticker.optionB}
                      onChange={(e) =>
                        setPollSticker((prev) => ({
                          ...prev,
                          optionB: e.target.value,
                          isActive: true,
                        }))
                      }
                      placeholder="No"
                      maxLength={40}
                      className="w-full bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Story / Post / Reels / Live — Full Viewfinder */
            <div className="relative w-full h-full bg-[#111419] flex items-center justify-center overflow-hidden">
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

              {/* Story Face Detection Frame */}
              {createTab === 'story' && (
                <div className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-[min(340px,86%)] aspect-[340/444] flex items-end justify-center">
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

          {/* Camera Initializing / Tab Transition Loading Circle */}
          {!capturedMedia &&
            activeMode === 'camera' &&
            (isSwitchingTab || status === 'idle' || status === 'requesting') && (
              <div
                className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center ${
                  isSwitchingTab ? 'bg-[#111419]/80' : 'bg-[#111419]'
                }`}
              >
                <Spinner size="lg" tone="white" label="Loading camera" />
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

          {/* Draggable Text Overlay (camera / media mode only, never in text-only or poll-only mode) */}
          {textOverlay && activeMode === 'camera' && (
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

          {/* Draggable Poll Sticker Preview (Story/Reels or captured media only, never on Post camera or poll page) */}
          {pollSticker.isActive &&
            activeMode !== 'poll' &&
            (createTab !== 'post' || Boolean(capturedMedia)) && (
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

        {/* 2. Create / Top Controls Bar (hidden in Edit mode) */}
        {!isImageEditorOpen && (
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

            {(activeMode === 'text' ||
              ((createTab === 'story' || createTab === 'reels') && activeMode === 'poll')) && (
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
        )}

        {/* 3. Mode-Specific Sub-Header Row (hidden in Edit mode) */}
        {!isImageEditorOpen && (createTab === 'live' ? (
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
          <div className="relative z-20 px-3 xs:px-4 pt-2 xs:pt-3 flex flex-col items-end gap-2 xs:gap-[10px]">
            {/* Row 1: Text-only post toggle (+ Text overlay pill for Story/Reels or captured Post media) */}
            {activeMode !== 'poll' && (
              <div className="flex items-center gap-[8px]">
                {!capturedMedia && (
                  <button
                    type="button"
                    onClick={handleToggleTextOnlyMode}
                    className={`px-[12px] py-[7px] rounded-[10px] text-[12px] font-semibold transition active:scale-95 ${
                      activeMode === 'text'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                        : createTab === 'post' || createTab === 'reels'
                          ? 'bg-white text-[#0f172a] hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)]'
                          : 'bg-[#181d24] hover:bg-[#222933] text-white'
                    }`}
                  >
                    {createTab === 'story'
                      ? 'Text only story'
                      : createTab === 'reels'
                        ? 'Text only reel'
                        : 'Text only post'}
                  </button>
                )}
                {activeMode === 'camera' &&
                  ((createTab !== 'post' && createTab !== 'reels') || Boolean(capturedMedia)) && (
                  <button
                    type="button"
                    onClick={() => setIsTextEditorOpen(true)}
                    className="bg-white hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)] flex gap-[6px] items-center pl-[10px] pr-[12px] py-[7px] rounded-[10px] active:scale-95 transition"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/images/create/icon-text-pill.svg" alt="" width={16} height={16} />
                    <span className="text-[12px] font-semibold text-[#0f172a] leading-none">Text</span>
                  </button>
                )}
              </div>
            )}

            {/* Row 2: Poll pill (hidden in dedicated text-only composer on Post/Reels tab) */}
            {!((createTab === 'post' || createTab === 'reels') && activeMode === 'text') && (
              <div className="flex items-center gap-[8px]">
                {!capturedMedia && (
                  <button
                    type="button"
                    onClick={handleTogglePollOnlyMode}
                    className={`px-[12px] py-[7px] rounded-[10px] text-[12px] font-semibold transition active:scale-95 ${
                      activeMode === 'poll'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                        : createTab === 'post' || createTab === 'reels'
                          ? 'bg-white text-[#0f172a] hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)]'
                          : 'bg-[#181d24] hover:bg-[#222933] text-white'
                    }`}
                  >
                    {createTab === 'story'
                      ? 'Poll only story'
                      : createTab === 'reels'
                        ? 'Poll only reel'
                        : 'Poll only post'}
                  </button>
                )}
                {activeMode === 'camera' &&
                  ((createTab !== 'post' && createTab !== 'reels') || Boolean(capturedMedia)) && (
                  <button
                    type="button"
                    onClick={() => setIsPollModalOpen(true)}
                    className="bg-white hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)] flex gap-[6px] items-center pl-[10px] pr-[12px] py-[7px] rounded-[10px] active:scale-95 transition"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/images/create/icon-poll-pill.svg" alt="" width={16} height={16} />
                    <span className="text-[12px] font-semibold text-[#0f172a] leading-none">Poll</span>
                  </button>
                )}
              </div>
            )}

            {/* Crop / Edit button when reviewing captured photo or video */}
            {capturedMedia && !isImageEditorOpen && (
              <button
                type="button"
                onClick={() => setIsImageEditorOpen(true)}
                className="bg-white hover:bg-slate-100 drop-shadow-[0px_2px_4px_rgba(0,0,0,0.25)] active:scale-95 text-[#0f172a] font-semibold text-[12px] pl-[10px] pr-[12px] py-[7px] rounded-[10px] flex items-center gap-[6px] leading-none transition"
                aria-label="Edit media"
              >
                <Crop className="w-4 h-4 text-[#0f172a] stroke-[2.2]" />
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
        ))}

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

        {/* 5. Capture Controls Bar (hidden in Edit mode) */}
        {!isImageEditorOpen && (
        <div className="relative z-20 px-5 xs:px-[32px] pb-4 pt-1 flex items-center justify-between min-h-[86px]">
          {capturedMedia || activeMode !== 'camera' ? (
            <div className="flex items-center justify-between gap-3 w-full">
              {capturedMedia ? (
                <button
                  type="button"
                  onClick={() => {
                    setCapturedMedia(null);
                    setMediaEdit(cloneMediaEdit(DEFAULT_MEDIA_EDIT));
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-[#181d24]/90 hover:bg-[#222933] active:scale-[0.98] backdrop-blur-md font-semibold text-xs text-white border border-white/15 flex items-center justify-center gap-2 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>
              ) : activeMode !== 'camera' ? (
                <button
                  type="button"
                  onClick={activeMode === 'poll' ? handleTogglePollOnlyMode : handleToggleTextOnlyMode}
                  className="flex-1 py-3.5 rounded-2xl bg-[#181d24]/90 hover:bg-[#222933] active:scale-[0.98] backdrop-blur-md font-semibold text-xs text-white border border-white/15 flex items-center justify-center gap-2 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Camera</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  if (createTab === 'post' || createTab === 'reels') {
                    handleOpenPublishSheet();
                  } else {
                    void handlePublish();
                  }
                }}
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
                {isRecording && createTab !== 'live' && (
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
        )}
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

      {capturedMedia && (
        <StoryMediaEditor
          isOpen={isImageEditorOpen}
          mediaSrc={capturedMedia.dataUrl}
          mediaType={capturedMedia.mediaType}
          initialEdit={mediaEdit}
          textOverlay={activeMode === 'camera' ? textOverlay : null}
          pollSticker={pollSticker.isActive ? pollSticker : null}
          onCancel={() => setIsImageEditorOpen(false)}
          onDone={(nextEdit) => {
            setMediaEdit(nextEdit);
            setIsImageEditorOpen(false);
          }}
        />
      )}

      {(createTab === 'post' || createTab === 'reels') && (
        <PublishPostSheet
          open={showPublishSheet}
          kind={createTab}
          previewUrl={capturedMedia?.dataUrl ?? null}
          isVideo={capturedMedia?.mediaType === 'video'}
          description={publishDescription}
          onDescriptionChange={setPublishDescription}
          topics={topics}
          topicsLoading={topicsLoading}
          selectedTopicIds={selectedTopicIds}
          onToggleTopic={handleToggleTopic}
          phase={publishPhase}
          uploadProgress={uploadProgress}
          errorMessage={publishError}
          onClose={() => {
            if (publishPhase === 'uploading') return;
            setShowPublishSheet(false);
          }}
          onPublish={() => void handlePublish()}
          onRetry={() => {
            setPublishError(null);
            setPublishPhase('editing');
          }}
          onDone={() => {
            setShowPublishSheet(false);
            router.push(publishedTargetRoute);
            router.refresh?.();
          }}
        />
      )}
    </div>
  );
}
