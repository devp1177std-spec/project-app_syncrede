'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  Zap,
  ZapOff,
  Volume2,
  VolumeX,
  MessageSquare,
  BarChart2,
  RefreshCw,
  RotateCcw,
  Send,
  Check,
  AlertCircle,
  Sparkles,
  Image as ImageIcon,
  Crop,
  Type,
  Camera,
  Palette,
} from 'lucide-react';
import { useCamera } from '@/hooks/use-camera';
import { apiClient } from '@/lib/api-client';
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

const GRADIENT_PRESETS = [
  'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)',
  'linear-gradient(135deg, #f97316 0%, #f43f5e 50%, #d946ef 100%)',
  'linear-gradient(135deg, #06b6d4 0%, #3b82f6 50%, #6366f1 100%)',
  'linear-gradient(135deg, #10b981 0%, #14b8a6 50%, #06b6d4 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #d946ef 50%, #f43f5e 100%)',
  'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
];

export function CreateCameraView() {
  const router = useRouter();

  // Mode: camera vs text-only
  const [activeMode, setActiveMode] = useState<'camera' | 'text'>('camera');
  const [selectedGradientIndex, setSelectedGradientIndex] = useState(0);
  const [textStoryContent, setTextStoryContent] = useState('');

  // Camera hook
  const {
    status,
    errorMessage,
    facingMode,
    isFlashOn,
    isSoundEnabled,
    isScreenFlashing,
    isRecording,
    recordingDurationMs,
    maxVideoDurationMs,
    videoRef,
    startCamera,
    stopTracks,
    toggleFacingMode,
    toggleFlash,
    toggleSound,
    captureFrame,
    startRecording,
    stopRecording,
    extractVideoThumbnail,
  } = useCamera({ autoStart: true, initialFacingMode: 'user', maxVideoDurationMs: 15000 });

  // Captured media state
  const [capturedMedia, setCapturedMedia] = useState<{
    blob: Blob;
    dataUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);

  // Gallery thumbnail preview
  const [galleryThumbnail, setGalleryThumbnail] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Modals & sheets state
  const [isAudioSheetOpen, setIsAudioSheetOpen] = useState(false);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<AudioTrack | null>(null);

  const [isTextEditorOpen, setIsTextEditorOpen] = useState(false);
  const [textOverlay, setTextOverlay] = useState<TextOverlayData | null>(null);

  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [messageSticker, setMessageSticker] = useState<MessageStickerData>({
    prompt: 'text message button',
    isActive: true,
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
    isActive: true,
    x: 75,
    y: 80,
  });

  // Image editing modal
  const [isImageEditorOpen, setIsImageEditorOpen] = useState(false);

  // Drafts & confirm exit
  const [existingDraft, setExistingDraft] = useState<StoryDraft | null>(null);
  const [isConfirmExitOpen, setIsConfirmExitOpen] = useState(false);

  // Dragging state for overlays
  const [draggingItem, setDraggingItem] = useState<'text' | 'message' | 'poll' | null>(null);

  // Publishing & status feedback
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Check for saved draft on mount
  useEffect(() => {
    getStoryDraft().then((draft) => {
      if (draft && (draft.mediaBlob || draft.background || draft.textOverlays?.length)) {
        setExistingDraft(draft);
      }
    });
  }, []);

  // Restore draft handler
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

  // Back button handler: prompt save draft if unsaved changes exist
  const handleBack = () => {
    if (capturedMedia) {
      // In review mode, return to live camera
      setCapturedMedia(null);
      return;
    }

    const hasUnsavedWork =
      (activeMode === 'text' && textStoryContent.trim().length > 0) ||
      Boolean(textOverlay) ||
      Boolean(selectedAudioTrack);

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
      textOverlays: textOverlay ? [textOverlay as any] : null,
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

  // Shutter tap -> still photo capture
  const handleCapture = async () => {
    const result = await captureFrame();
    if (result) {
      setCapturedMedia({
        blob: result.blob,
        dataUrl: result.dataUrl,
        mediaType: 'image',
      });
      setGalleryThumbnail(result.dataUrl);
    }
  };

  // Shutter press and hold -> video recording
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleShutterPointerDown = () => {
    holdTimerRef.current = setTimeout(async () => {
      // Long press started -> start video recording
      await startRecording();
    }, 280);
  };

  const handleShutterPointerUp = async () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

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
    }
  };

  // Gallery file select handler with validation
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate size (< 50MB)
    if (file.size > 50 * 1024 * 1024) {
      showToast('File exceeds 50MB maximum size limit.', 'error');
      e.target.value = '';
      return;
    }

    const isVideo = file.type.startsWith('video/');
    const reader = new FileReader();

    reader.onload = async () => {
      const dataUrl = reader.result as string;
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

  // Pointer drag handler for overlays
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

  // Publish / Share Story
  const handlePublish = async () => {
    if (isPublishing) return;
    setIsPublishing(true);
    setUploadProgress(0);

    try {
      let mediaUrl: string | null = null;
      let mediaPath: string | null = null;
      let mediaSize: number | null = null;
      let mediaMimeType: string | null = null;

      // 1. Upload media to local storage if photo/video exists
      if (capturedMedia) {
        const rawMime = capturedMedia.blob.type?.split(';')[0]?.trim().toLowerCase() || '';
        const isVideo = capturedMedia.mediaType === 'video';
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
        const filename = `story-${Date.now()}.${ext}`;

        const uploadResult = await apiClient.storage.uploadFile(
          capturedMedia.blob,
          filename,
          contentType,
          (percent) => {
            setUploadProgress(percent);
          },
          'story',
        );

        if (!uploadResult.success || !uploadResult.publicUrl) {
          showToast(uploadResult.error || 'Failed to upload media to storage.', 'error');
          setIsPublishing(false);
          return;
        }

        mediaUrl = uploadResult.publicUrl;
        mediaPath = uploadResult.filePath || uploadResult.fileKey || null;
        mediaSize = uploadResult.size || capturedMedia.blob.size;
        mediaMimeType = uploadResult.mimetype || contentType;
      }

      // 2. Prepare caption & structured overlays
      let caption = textOverlay?.text || '';
      if (activeMode === 'text' && textStoryContent.trim()) {
        caption = textStoryContent.trim();
      }
      if (selectedAudioTrack) {
        caption += ` 🎵 ${selectedAudioTrack.title} - ${selectedAudioTrack.artist}`;
      }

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

      const stickersPayload = messageSticker.isActive
        ? [
            {
              id: `sticker-msg-${Date.now()}`,
              type: 'message' as const,
              prompt: messageSticker.prompt,
              x: messageSticker.x ?? 75,
              y: messageSticker.y ?? 72,
              scale: 1,
            },
          ]
        : undefined;

      const audioPayload = selectedAudioTrack
        ? {
            trackId: selectedAudioTrack.id,
            title: selectedAudioTrack.title,
            artist: selectedAudioTrack.artist,
            audioUrl: selectedAudioTrack.audioUrl,
            volume: selectedAudioTrack.volume,
          }
        : undefined;

      const backgroundPayload =
        activeMode === 'text'
          ? {
              type: 'gradient' as const,
              value: GRADIENT_PRESETS[selectedGradientIndex],
            }
          : undefined;

      const pollPayload = pollSticker.isActive
        ? {
            question: pollSticker.question,
            optionA: pollSticker.optionA,
            optionB: pollSticker.optionB,
          }
        : undefined;

      // 3. Call backend story creation endpoint
      const createRes = await apiClient.stories.create({
        mediaUrl,
        mediaPath,
        mediaSize,
        mediaMimeType,
        mediaType: capturedMedia?.mediaType === 'video' ? 'VIDEO' : 'IMAGE',
        duration: capturedMedia?.mediaType === 'video' ? 15000 : 5000,
        caption: caption || undefined,
        textOverlays: textOverlaysPayload,
        stickers: stickersPayload,
        audio: audioPayload,
        background: backgroundPayload,
        poll: pollPayload,
      });

      if (!createRes.success) {
        showToast(createRes.error?.message || 'Failed to publish story.', 'error');
        setIsPublishing(false);
        return;
      }

      // Clear draft on success
      await clearStoryDraft();
      showToast('Story published successfully!');
      setTimeout(() => {
        router.push('/');
      }, 900);
    } catch (err: any) {
      console.error('Publish error:', err);
      showToast(err.message || 'An unexpected error occurred while publishing.', 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative w-full h-full flex flex-col justify-between overflow-hidden select-none bg-black text-white"
    >
      {/* Hidden File Input for Gallery Selection */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 1. Camera Viewfinder / Text Mode / Review Preview */}
      <div className="absolute inset-0 z-0 bg-black flex items-center justify-center overflow-hidden">
        {capturedMedia ? (
          capturedMedia.mediaType === 'video' ? (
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
          // Text-Only Create Mode Canvas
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
        ) : (
          // Live Camera Feed
          <div className="relative w-full h-full bg-black flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                facingMode === 'user' ? '-scale-x-100' : ''
              } ${status === 'active' ? 'opacity-100' : 'opacity-0'}`}
            />

            {status === 'requesting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/70 gap-3">
                <Spinner size="lg" tone="white" label="Starting camera" />
                <span className="text-xs font-medium">Starting camera...</span>
              </div>
            )}

            {status === 'denied' && (
              <div className="absolute top-28 left-4 right-4 z-20 bg-slate-900/95 border border-slate-700/80 rounded-2xl p-4 text-center shadow-xl backdrop-blur-md">
                <AlertCircle className="w-6 h-6 text-amber-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-100 mb-1">Camera Permission Denied</p>
                <p className="text-xs text-slate-400 mb-3 leading-relaxed">
                  Allow camera access in your browser or select media from your gallery.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-full text-xs font-semibold text-white shadow-md active:scale-95 transition"
                >
                  Choose From Gallery
                </button>
              </div>
            )}

            {(status === 'unsupported' || status === 'error') && (
              <div className="absolute top-28 left-4 right-4 z-20 bg-slate-900/95 border border-slate-700/80 rounded-2xl p-4 text-center shadow-xl backdrop-blur-md">
                <AlertCircle className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-100 mb-1">Camera Unavailable</p>
                <p className="text-xs text-slate-400 mb-3 leading-relaxed">
                  {errorMessage || 'Unable to access camera on this device.'}
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-full text-xs font-semibold text-white shadow-md active:scale-95 transition"
                >
                  Choose From Gallery
                </button>
              </div>
            )}
          </div>
        )}

        {/* Screen Flash Flare Effect */}
        {isScreenFlashing && (
          <div className="absolute inset-0 z-40 bg-white pointer-events-none animate-out fade-out duration-200" />
        )}

        {/* Rule-of-Thirds Grid Lines */}
        {!capturedMedia && activeMode === 'camera' && (
          <div className="absolute inset-0 pointer-events-none z-10 grid grid-cols-3 grid-rows-3 opacity-30">
            <div className="border-r border-b border-white" />
            <div className="border-r border-b border-white" />
            <div className="border-b border-white" />
            <div className="border-r border-b border-white" />
            <div className="border-r border-b border-white" />
            <div className="border-b border-white" />
            <div className="border-r border-white" />
            <div className="border-r border-white" />
            <div />
          </div>
        )}

        {/* Active Draggable Text Overlay on Preview */}
        {textOverlay && (
          <div
            onPointerDown={() => handlePointerDown('text')}
            onClick={() => setIsTextEditorOpen(true)}
            className="absolute z-20 max-w-[85%] px-4 py-2 rounded-2xl cursor-pointer shadow-lg active:scale-98 transition-transform touch-none"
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
      </div>

      {/* Floating Restore Draft Banner */}
      {existingDraft && (
        <div className="absolute top-16 xs:top-20 left-3 right-3 xs:left-4 xs:right-4 max-w-md mx-auto z-50 bg-slate-900/95 border border-blue-500/50 rounded-2xl p-3 shadow-2xl flex items-center justify-between gap-2 backdrop-blur-md animate-in fade-in slide-in-from-top-3">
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

      {/* 2. Top Controls Header */}
      <div className="relative z-20 px-3 xs:px-4 pt-3 xs:pt-4 pt-safe pb-3 flex items-center justify-between gap-2">
        {/* Top-Left Back Button */}
        <button
          type="button"
          onClick={handleBack}
          className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg active:scale-95 transition shrink-0"
          aria-label="Go back"
        >
          <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
        </button>

        {/* Top-Center Audio Pill Button */}
        <button
          type="button"
          onClick={() => setIsAudioSheetOpen(true)}
          className="bg-black/60 hover:bg-black/80 backdrop-blur-md px-3 xs:px-3.5 py-1.5 rounded-full border border-white/10 flex items-center gap-2 text-white text-xs font-medium cursor-pointer shadow-lg active:scale-95 transition max-w-[140px] xs:max-w-[180px] min-w-0"
          aria-label="Select background audio"
        >
          <div className="flex items-center gap-0.5 h-3 shrink-0">
            <span className="w-0.5 h-2 bg-pink-500 rounded-full animate-pulse" />
            <span className="w-0.5 h-3 bg-yellow-400 rounded-full animate-bounce delay-75" />
            <span className="w-0.5 h-1.5 bg-cyan-400 rounded-full animate-pulse delay-150" />
            <span className="w-0.5 h-3 bg-emerald-400 rounded-full animate-bounce delay-100" />
            <span className="w-0.5 h-2 bg-purple-500 rounded-full animate-pulse" />
          </div>
          <span className="truncate text-[11px] font-semibold">
            {selectedAudioTrack ? selectedAudioTrack.title : 'background audio'}
          </span>
        </button>

        {/* Top-Right Controls */}
        <div className="flex items-center gap-1.5 xs:gap-2 shrink-0">
          {activeMode === 'camera' && (
            <>
              <button
                type="button"
                onClick={toggleFlash}
                className={`w-9 h-9 rounded-full backdrop-blur-md border border-white/10 flex items-center justify-center active:scale-95 transition ${
                  isFlashOn
                    ? 'bg-amber-400 text-slate-900 shadow-amber-400/50 shadow-md'
                    : 'bg-black/50 text-white hover:bg-black/70'
                }`}
                aria-label="Toggle camera flash"
              >
                {isFlashOn ? <Zap className="w-4 h-4 fill-current" /> : <ZapOff className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={toggleSound}
                className={`w-9 h-9 rounded-full backdrop-blur-md border border-white/10 flex items-center justify-center active:scale-95 transition ${
                  isSoundEnabled ? 'bg-black/50 text-white hover:bg-black/70' : 'bg-red-600/60 text-white'
                }`}
                aria-label="Toggle camera sound"
              >
                {isSoundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </>
          )}

          {activeMode === 'text' && (
            <button
              type="button"
              onClick={() => setSelectedGradientIndex((prev) => (prev + 1) % GRADIENT_PRESETS.length)}
              className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 border border-white/10 flex items-center justify-center active:scale-95 transition"
              title="Change background gradient"
            >
              <Palette className="w-4 h-4 text-white" />
            </button>
          )}
        </div>
      </div>

      {/* 3. Upper-Right "Text" & "Edit" Tool Buttons */}
      <div className="relative z-20 px-4 flex justify-end gap-2">
        {capturedMedia && capturedMedia.mediaType === 'image' && (
          <button
            type="button"
            onClick={() => setIsImageEditorOpen(true)}
            className="bg-white/20 hover:bg-white/30 backdrop-blur-md active:scale-95 text-white font-semibold text-xs px-3 py-1.5 rounded-xl border border-white/15 flex items-center gap-1.5 transition"
          >
            <Crop className="w-3.5 h-3.5" />
            <span>Crop</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsTextEditorOpen(true)}
          className="bg-white hover:bg-slate-100 active:scale-95 text-slate-900 font-bold text-xs px-4 py-1.5 rounded-xl shadow-lg transition"
        >
          Text
        </button>
      </div>

      <div className="flex-1" />

      {/* 4. Lower Floating Stickers (Draggable) */}
      <div className="relative z-20 px-4 pb-2 flex flex-col items-end gap-2.5">
        {messageSticker.isActive && (
          <div
            onPointerDown={() => handlePointerDown('message')}
            onClick={() => setIsMessageModalOpen(true)}
            className="bg-white/90 hover:bg-white active:scale-95 backdrop-blur-md text-slate-800 text-xs font-semibold px-4 py-2 rounded-2xl flex items-center gap-2 shadow-lg transition max-w-[210px] cursor-pointer touch-none"
          >
            <MessageSquare className="w-4 h-4 text-slate-700 shrink-0" />
            <span className="truncate">{messageSticker.prompt}</span>
          </div>
        )}

        {pollSticker.isActive && (
          <div
            onPointerDown={() => handlePointerDown('poll')}
            onClick={() => setIsPollModalOpen(true)}
            className="bg-white/90 hover:bg-white active:scale-95 backdrop-blur-md text-slate-800 text-xs font-semibold px-4 py-2 rounded-2xl flex items-center gap-2 shadow-lg transition max-w-[210px] cursor-pointer touch-none"
          >
            <BarChart2 className="w-4 h-4 text-slate-700 shrink-0" />
            <span className="truncate">{pollSticker.question}</span>
          </div>
        )}
      </div>

      {/* Mode Switcher Pill (Normal vs Create/Text Mode) */}
      {!capturedMedia && (
        <div className="relative z-20 flex justify-center pb-2">
          <div className="bg-black/50 backdrop-blur-md border border-white/15 rounded-full p-1 flex items-center gap-1 shadow-lg">
            <button
              type="button"
              onClick={() => setActiveMode('camera')}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition ${
                activeMode === 'camera' ? 'bg-white text-black' : 'text-white/60 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Camera</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('text')}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition ${
                activeMode === 'text' ? 'bg-white text-black' : 'text-white/60 hover:text-white'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Text</span>
            </button>
          </div>
        </div>
      )}

      {/* 5. Bottom Control Bar */}
      <div className="relative z-20 px-4 xs:px-6 pb-5 pb-safe pt-1">
        {capturedMedia || activeMode === 'text' ? (
          // Post-Capture / Text Mode Action Bar
          <div className="flex items-center justify-between gap-4">
            {capturedMedia && (
              <button
                type="button"
                onClick={() => setCapturedMedia(null)}
                className="flex-1 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-98 backdrop-blur-md font-semibold text-xs text-white border border-white/15 flex items-center justify-center gap-2 transition"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Retake</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePublish}
              disabled={isPublishing}
              className="flex-2 w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-98 text-white font-bold text-xs shadow-lg shadow-blue-600/40 flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              {isPublishing ? (
                <>
                  <Spinner size="sm" tone="white" label="Publishing story" />
                  <span>
                    {uploadProgress > 0 && uploadProgress < 100
                      ? `Uploading ${uploadProgress}%...`
                      : 'Publishing...'}
                  </span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Share Story</span>
                </>
              )}
            </button>
          </div>
        ) : (
          // Live Viewfinder Action Bar: Gallery, Shutter, Flip
          <div className="flex items-center justify-between">
            {/* Gallery Thumbnail Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-12 h-12 rounded-xl overflow-hidden border-2 border-white/80 shadow-lg relative active:scale-95 transition bg-slate-800 shrink-0 flex items-center justify-center"
              aria-label="Open device photo gallery"
            >
              {galleryThumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={galleryThumbnail}
                  alt="Gallery thumbnail"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-slate-800 flex items-center justify-center text-white/70">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
            </button>

            {/* Center Shutter Button: Tap for photo, hold for video */}
            <div className="relative flex items-center justify-center">
              {/* Radial Recording Progress Ring */}
              {isRecording && (
                <svg className="absolute -inset-2.5 w-24 h-24 -rotate-90 pointer-events-none">
                  <circle
                    cx="48"
                    cy="48"
                    r="40"
                    stroke="rgba(255, 255, 255, 0.2)"
                    strokeWidth="4"
                    fill="none"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="40"
                    stroke="#ef4444"
                    strokeWidth="4"
                    fill="none"
                    strokeDasharray={2 * Math.PI * 40}
                    strokeDashoffset={
                      2 * Math.PI * 40 * (1 - Math.min(1, recordingDurationMs / maxVideoDurationMs))
                    }
                    className="transition-all duration-100"
                  />
                </svg>
              )}

              <button
                type="button"
                onClick={handleCapture}
                onPointerDown={handleShutterPointerDown}
                onPointerUp={handleShutterPointerUp}
                className={`w-20 h-20 rounded-full border-[3px] border-white p-1.5 flex items-center justify-center active:scale-95 transition shrink-0 shadow-2xl ${
                  isRecording ? 'border-red-500 scale-105' : ''
                }`}
                aria-label="Capture photo"
              >
                <div
                  className={`w-full h-full rounded-full transition-all shadow-md ${
                    isRecording ? 'bg-red-500 rounded-lg scale-75 animate-pulse' : 'bg-white'
                  }`}
                />
              </button>
            </div>

            {/* Camera Flip Button */}
            <button
              type="button"
              onClick={toggleFacingMode}
              className="w-12 h-12 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/10 flex items-center justify-center text-white active:scale-95 transition shadow-lg shrink-0"
              aria-label="Switch camera"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>

      {/* Confirmation Bottom Sheet on Exit */}
      {isConfirmExitOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-end md:justify-center items-center p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-[#1c1c1e] border border-white/10 rounded-3xl p-5 space-y-3 text-center shadow-2xl">
            <h3 className="font-bold text-base text-white">Save your story as a draft?</h3>
            <p className="text-xs text-white/60 leading-relaxed">
              You can resume editing this story anytime within the next 48 hours.
            </p>
            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={handleSaveDraftAndExit}
                className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-2xl active:scale-98 transition shadow-lg"
              >
                Save Draft & Exit
              </button>
              <button
                type="button"
                onClick={handleDiscardAndExit}
                className="w-full py-3 bg-red-600/20 hover:bg-red-600/30 text-red-400 font-semibold text-xs rounded-2xl active:scale-98 transition border border-red-500/20"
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

      {/* 6. Sub-sheets and Modals */}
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
