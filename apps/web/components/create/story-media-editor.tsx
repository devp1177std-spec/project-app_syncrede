'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  Check,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Maximize2,
  Minimize2,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  Undo2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { VideoTrimBar } from './video-trim-bar';
import {
  CROP_PRESET_OPTIONS,
  CropPreset,
  CropRect,
  DEFAULT_MEDIA_EDIT,
  FIT_SOLID_COLOR_SWATCHES,
  MAX_ZOOM,
  MIN_CROP_SIZE,
  MIN_ZOOM,
  StoryMediaEdit,
  cloneMediaEdit,
  computeCropRectForPreset,
  computeMinFillZoom,
  getMediaLayerStyle,
  getPresetAspectRatio,
  isDefaultMediaEdit,
  normalizeMediaEdit,
} from '@/lib/story-media-edit';
import type { TextOverlayData } from './text-overlay-editor';
import type { PollStickerData } from './poll-sticker-modal';

type EditorTool = 'crop' | 'rotate' | 'flip' | 'fit' | 'trim';
type CropHandle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface StoryMediaEditorProps {
  isOpen: boolean;
  mediaSrc: string;
  mediaType: 'image' | 'video';
  initialEdit: StoryMediaEdit;
  textOverlay?: TextOverlayData | null;
  pollSticker?: PollStickerData | null;
  onCancel: () => void;
  onDone: (nextEdit: StoryMediaEdit) => void;
}

const MAX_HISTORY = 40;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function editsEqual(a: StoryMediaEdit, b: StoryMediaEdit): boolean {
  return (
    Math.abs(a.offsetX - b.offsetX) < 0.0005 &&
    Math.abs(a.offsetY - b.offsetY) < 0.0005 &&
    Math.abs(a.zoom - b.zoom) < 0.0005 &&
    a.rotation90 === b.rotation90 &&
    Math.abs(a.fineRotation - b.fineRotation) < 0.05 &&
    a.flipX === b.flipX &&
    a.flipY === b.flipY &&
    a.cropPreset === b.cropPreset &&
    a.fitMode === b.fitMode &&
    a.fitBgType === b.fitBgType &&
    a.fitBgColor === b.fitBgColor &&
    Math.abs(a.crop.x - b.crop.x) < 0.0005 &&
    Math.abs(a.crop.y - b.crop.y) < 0.0005 &&
    Math.abs(a.crop.width - b.crop.width) < 0.0005 &&
    Math.abs(a.crop.height - b.crop.height) < 0.0005 &&
    Math.abs((a.trimStart ?? 0) - (b.trimStart ?? 0)) < 0.02 &&
    Math.abs((a.trimEnd ?? -1) - (b.trimEnd ?? -1)) < 0.02
  );
}

export function StoryMediaEditor({
  isOpen,
  mediaSrc,
  mediaType,
  initialEdit,
  textOverlay,
  pollSticker,
  onCancel,
  onDone,
}: StoryMediaEditorProps) {
  const [activeTool, setActiveTool] = useState<EditorTool>('crop');
  const [draft, setDraft] = useState<StoryMediaEdit>(() => cloneMediaEdit(initialEdit));
  const [undoStack, setUndoStack] = useState<StoryMediaEdit[]>([]);
  const [redoStack, setRedoStack] = useState<StoryMediaEdit[]>([]);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const blurVideoRef = useRef<HTMLVideoElement | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 });
  const [videoDuration, setVideoDuration] = useState<number>(initialEdit.sourceDuration ?? 0);
  const [videoCurrentTime, setVideoCurrentTime] = useState<number>(initialEdit.trimStart ?? 0);
  const [isVideoMuted, setIsVideoMuted] = useState(true);

  // Active gesture refs (kept in refs for 60fps smooth mobile touch without re-render lag)
  const draftRef = useRef<StoryMediaEdit>(draft);
  draftRef.current = draft;

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    baseEdit: StoryMediaEdit;
  } | null>(null);
  const pinchStartRef = useRef<{
    startDist: number;
    baseEdit: StoryMediaEdit;
  } | null>(null);
  const cropDragRef = useRef<{
    handle: CropHandle;
    startX: number;
    startY: number;
    startCrop: CropRect;
    baseEdit: StoryMediaEdit;
  } | null>(null);
  const sliderBaseRef = useRef<StoryMediaEdit | null>(null);

  // Sync draft when editor opens
  useEffect(() => {
    if (isOpen) {
      const cloned = cloneMediaEdit(initialEdit);
      setDraft(cloned);
      setUndoStack([]);
      setRedoStack([]);
      setActiveTool('crop');
    }
  }, [isOpen, initialEdit]);

  // Observe frame dimensions
  useEffect(() => {
    if (!isOpen) return;
    const el = frameRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrameSize({ width: rect.width, height: rect.height });
      }
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  const applyConstraints = useCallback(
    (edit: StoryMediaEdit): StoryMediaEdit => {
      if (mediaSize.width <= 0 || frameSize.width <= 0) return edit;
      return normalizeMediaEdit(edit, mediaSize.width, mediaSize.height, frameSize.width, frameSize.height);
    },
    [mediaSize, frameSize],
  );

  const pushHistory = useCallback((snapshot: StoryMediaEdit) => {
    setUndoStack((prev) => {
      const next = [...prev, cloneMediaEdit(snapshot)];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    setRedoStack([]);
  }, []);

  const commitEdit = useCallback(
    (updater: (prev: StoryMediaEdit) => StoryMediaEdit) => {
      const prev = draftRef.current;
      const next = applyConstraints(updater(cloneMediaEdit(prev)));
      if (!editsEqual(prev, next)) {
        pushHistory(prev);
        setDraft(next);
      }
    },
    [applyConstraints, pushHistory],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r, cloneMediaEdit(draftRef.current)]);
      setDraft(cloneMediaEdit(previous));
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, cloneMediaEdit(draftRef.current)]);
      setDraft(cloneMediaEdit(next));
      return prev.slice(0, -1);
    });
  }, []);

  // Keyboard shortcuts: Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleUndo, handleRedo, onCancel]);

  // --- Pointer gestures for Pan & Pinch Zoom on the media frame ---
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cropDragRef.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pts = Array.from(activePointersRef.current.values());
    if (pts.length === 1) {
      panStartRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        baseEdit: cloneMediaEdit(draftRef.current),
      };
      pinchStartRef.current = null;
    } else if (pts.length === 2) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = {
        startDist: Math.max(10, dist),
        baseEdit: cloneMediaEdit(draftRef.current),
      };
      panStartRef.current = null;
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cropDragRef.current) return;
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pts = Array.from(activePointersRef.current.values());
    if (pts.length >= 2 && pinchStartRef.current) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scaleFactor = dist / pinchStartRef.current.startDist;
      const base = pinchStartRef.current.baseEdit;
      const next = applyConstraints({
        ...base,
        zoom: base.zoom * scaleFactor,
      });
      setDraft(next);
      return;
    }

    if (pts.length === 1 && panStartRef.current && panStartRef.current.pointerId === e.pointerId) {
      const fw = Math.max(1, frameSize.width);
      const fh = Math.max(1, frameSize.height);
      const dx = (e.clientX - panStartRef.current.startX) / fw;
      const dy = (e.clientY - panStartRef.current.startY) / fh;
      const base = panStartRef.current.baseEdit;
      const next = applyConstraints({
        ...base,
        offsetX: base.offsetX + dx,
        offsetY: base.offsetY + dy,
      });
      setDraft(next);
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    const remaining = activePointersRef.current.size;

    if (pinchStartRef.current && remaining < 2) {
      const base = pinchStartRef.current.baseEdit;
      if (!editsEqual(base, draftRef.current)) {
        pushHistory(base);
      }
      pinchStartRef.current = null;
    }

    if (panStartRef.current && remaining === 0) {
      const base = panStartRef.current.baseEdit;
      if (!editsEqual(base, draftRef.current)) {
        pushHistory(base);
      }
      panStartRef.current = null;
    }
  };

  // --- Mouse wheel zoom on desktop ---
  const wheelHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelBaseRef = useRef<StoryMediaEdit | null>(null);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!wheelBaseRef.current) {
      wheelBaseRef.current = cloneMediaEdit(draftRef.current);
    }
    const factor = e.deltaY < 0 ? 1.07 : 1 / 1.07;
    const next = applyConstraints({
      ...draftRef.current,
      zoom: draftRef.current.zoom * factor,
    });
    setDraft(next);

    if (wheelHistoryTimerRef.current) clearTimeout(wheelHistoryTimerRef.current);
    wheelHistoryTimerRef.current = setTimeout(() => {
      if (wheelBaseRef.current && !editsEqual(wheelBaseRef.current, draftRef.current)) {
        pushHistory(wheelBaseRef.current);
      }
      wheelBaseRef.current = null;
    }, 250);
  };

  // --- Crop handle dragging ---
  const handleCropHandlePointerDown = (handle: CropHandle, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    cropDragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...draftRef.current.crop },
      baseEdit: cloneMediaEdit(draftRef.current),
    };
  };

  const handleCropHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = cropDragRef.current;
    if (!drag || frameSize.width <= 0 || frameSize.height <= 0) return;
    e.stopPropagation();

    const dx = (e.clientX - drag.startX) / frameSize.width;
    const dy = (e.clientY - drag.startY) / frameSize.height;
    const s = drag.startCrop;

    let left = s.x;
    let top = s.y;
    let right = s.x + s.width;
    let bottom = s.y + s.height;

    const movesW = drag.handle.includes('w');
    const movesE = drag.handle.includes('e');
    const movesN = drag.handle.includes('n');
    const movesS = drag.handle.includes('s');

    if (movesW) left = clamp(s.x + dx, 0, right - MIN_CROP_SIZE);
    if (movesE) right = clamp(s.x + s.width + dx, left + MIN_CROP_SIZE, 1);
    if (movesN) top = clamp(s.y + dy, 0, bottom - MIN_CROP_SIZE);
    if (movesS) bottom = clamp(s.y + s.height + dy, top + MIN_CROP_SIZE, 1);

    const presetAspect = getPresetAspectRatio(draftRef.current.cropPreset);
    if (presetAspect && frameSize.width > 0 && frameSize.height > 0) {
      // Keep aspect ratio locked when dragging corners/edges under a fixed preset
      const normRatio = presetAspect / (frameSize.width / frameSize.height); // (w/h) in normalized coords
      let w = right - left;
      let h = bottom - top;

      if ((movesW || movesE) && !(movesN || movesS)) {
        h = w / normRatio;
        const centerY = (top + bottom) / 2;
        top = centerY - h / 2;
        bottom = centerY + h / 2;
      } else if ((movesN || movesS) && !(movesW || movesE)) {
        w = h * normRatio;
        const centerX = (left + right) / 2;
        left = centerX - w / 2;
        right = centerX + w / 2;
      } else {
        // Corner drag: drive from whichever axis moved proportionally more
        if (Math.abs(dx) >= Math.abs(dy)) {
          h = w / normRatio;
          if (movesN) top = bottom - h;
          else bottom = top + h;
        } else {
          w = h * normRatio;
          if (movesW) left = right - w;
          else right = left + w;
        }
      }

      // Fit locked crop inside [0, 1] x [0, 1]
      if (left < 0) {
        right = Math.min(1, right - left);
        left = 0;
      }
      if (right > 1) {
        left = Math.max(0, left - (right - 1));
        right = 1;
      }
      if (top < 0) {
        bottom = Math.min(1, bottom - top);
        top = 0;
      }
      if (bottom > 1) {
        top = Math.max(0, top - (bottom - 1));
        bottom = 1;
      }
      const clampedW = right - left;
      const clampedH = bottom - top;
      const maxHFromW = clampedW / normRatio;
      const maxWFromH = clampedH * normRatio;
      if (maxHFromW <= clampedH + 0.001) {
        const finalH = Math.max(MIN_CROP_SIZE, Math.min(clampedH, maxHFromW));
        const cy = (top + bottom) / 2;
        top = clamp(cy - finalH / 2, 0, 1 - finalH);
        bottom = top + finalH;
      } else {
        const finalW = Math.max(MIN_CROP_SIZE, Math.min(clampedW, maxWFromH));
        const cx = (left + right) / 2;
        left = clamp(cx - finalW / 2, 0, 1 - finalW);
        right = left + finalW;
      }
    }

    setDraft({
      ...draftRef.current,
      crop: {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      },
    });
  };

  const handleCropHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    if (!editsEqual(drag.baseEdit, draftRef.current)) {
      pushHistory(drag.baseEdit);
    }
    cropDragRef.current = null;
  };

  // --- Tool actions ---
  const handleSelectPreset = (preset: CropPreset) => {
    commitEdit((prev) => ({
      ...prev,
      cropPreset: preset,
      crop: computeCropRectForPreset(
        preset,
        frameSize.width || 9,
        frameSize.height || 16,
      ),
    }));
  };

  const handleRotate90 = () => {
    commitEdit((prev) => ({
      ...prev,
      rotation90: (prev.rotation90 + 90) % 360,
    }));
  };

  const handleSliderStart = () => {
    sliderBaseRef.current = cloneMediaEdit(draftRef.current);
  };

  const handleSliderEnd = () => {
    if (sliderBaseRef.current && !editsEqual(sliderBaseRef.current, draftRef.current)) {
      pushHistory(sliderBaseRef.current);
    }
    sliderBaseRef.current = null;
  };

  const handleFineRotationChange = (value: number) => {
    setDraft(
      applyConstraints({
        ...draftRef.current,
        fineRotation: value,
      }),
    );
  };

  const handleZoomSliderChange = (value: number) => {
    setDraft(
      applyConstraints({
        ...draftRef.current,
        zoom: value,
      }),
    );
  };

  const handleToggleFlip = (axis: 'x' | 'y') => {
    commitEdit((prev) => ({
      ...prev,
      flipX: axis === 'x' ? !prev.flipX : prev.flipX,
      flipY: axis === 'y' ? !prev.flipY : prev.flipY,
    }));
  };

  const handleSetFitMode = (mode: 'fill' | 'fit') => {
    commitEdit((prev) => ({
      ...prev,
      fitMode: mode,
      zoom: mode === 'fit' ? 1 : prev.zoom,
      offsetX: mode === 'fit' ? 0 : prev.offsetX,
      offsetY: mode === 'fit' ? 0 : prev.offsetY,
    }));
  };

  const handleReset = () => {
    if (isDefaultMediaEdit(draftRef.current)) return;
    commitEdit(() => ({
      ...cloneMediaEdit(DEFAULT_MEDIA_EDIT),
      ...(mediaType === 'video' && videoDuration > 0
        ? {
            trimStart: 0,
            trimEnd: videoDuration,
            sourceDuration: videoDuration,
          }
        : {}),
    }));
  };

  const handleVideoLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    if (v.videoWidth > 0 && v.videoHeight > 0) {
      setMediaSize({ width: v.videoWidth, height: v.videoHeight });
    }
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (dur > 0) {
      setVideoDuration(dur);
      setDraft((prev) => ({
        ...prev,
        sourceDuration: dur,
        trimStart: typeof prev.trimStart === 'number' ? Math.max(0, Math.min(prev.trimStart, dur - 0.1)) : 0,
        trimEnd:
          typeof prev.trimEnd === 'number' && prev.trimEnd > 0
            ? Math.min(prev.trimEnd, dur)
            : dur,
      }));
      if (typeof draftRef.current.trimStart === 'number' && draftRef.current.trimStart > 0) {
        v.currentTime = draftRef.current.trimStart;
      }
    }
  };

  const handleVideoTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const start = typeof draftRef.current.trimStart === 'number' ? draftRef.current.trimStart : 0;
    const end =
      typeof draftRef.current.trimEnd === 'number' && draftRef.current.trimEnd > start
        ? draftRef.current.trimEnd
        : v.duration || 0;

    if (end > start && (v.currentTime < start - 0.05 || v.currentTime >= end)) {
      v.currentTime = start;
    }

    setVideoCurrentTime(v.currentTime);
    if (blurVideoRef.current && Math.abs(blurVideoRef.current.currentTime - v.currentTime) > 0.2) {
      blurVideoRef.current.currentTime = v.currentTime;
    }
  };

  const handleTrimChange = (nextStart: number, nextEnd: number) => {
    setDraft({
      ...draftRef.current,
      trimStart: nextStart,
      trimEnd: nextEnd,
      sourceDuration: videoDuration || draftRef.current.sourceDuration,
    });
  };

  const handleScrub = (timeSec: number) => {
    setVideoCurrentTime(timeSec);
    if (videoRef.current) {
      videoRef.current.currentTime = timeSec;
    }
    if (blurVideoRef.current) {
      blurVideoRef.current.currentTime = timeSec;
    }
  };

  if (!isOpen) return null;

  const minZoomForCurrent =
    draft.fitMode === 'fill' && mediaSize.width > 0 && frameSize.width > 0
      ? computeMinFillZoom(
          mediaSize.width,
          mediaSize.height,
          frameSize.width,
          frameSize.height,
          draft.rotation90,
          draft.fineRotation,
        )
      : MIN_ZOOM;

  const mediaStyle = getMediaLayerStyle(
    draft,
    mediaSize.width,
    mediaSize.height,
    frameSize.width,
    frameSize.height,
  );

  const showBlurBg = draft.fitMode === 'fit' && draft.fitBgType === 'blur';
  const solidBgColor = draft.fitMode === 'fit' ? draft.fitBgColor : '#000000';
  const totalRotation = draft.rotation90 + draft.fineRotation;

  const cropBoxStyle: React.CSSProperties = {
    left: `${draft.crop.x * 100}%`,
    top: `${draft.crop.y * 100}%`,
    width: `${draft.crop.width * 100}%`,
    height: `${draft.crop.height * 100}%`,
  };

  return (
    <div
      className="absolute inset-0 z-50 bg-[#0b0d10] text-white flex flex-col justify-between select-none touch-none overscroll-contain animate-in fade-in duration-150"
      role="dialog"
      aria-label="Edit story media"
    >
      {/* Top Bar: Cancel | Undo / Redo | Done */}
      <div className="relative z-30 flex items-center justify-between px-3 xs:px-4 pt-3 pt-safe pb-2.5 bg-[#0b0d10] border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] active:scale-95 text-xs font-semibold text-white flex items-center gap-1 transition"
          aria-label="Cancel edits"
        >
          <X className="w-3.5 h-3.5" />
          <span>Cancel</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] active:scale-95 flex items-center justify-center transition disabled:opacity-30 disabled:pointer-events-none"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4 text-white" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] active:scale-95 flex items-center justify-center transition disabled:opacity-30 disabled:pointer-events-none"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
          >
            <Redo2 className="w-4 h-4 text-white" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onDone(applyConstraints(cloneMediaEdit(draft)))}
          className="px-4 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 text-xs font-bold text-white flex items-center gap-1 shadow-md shadow-blue-600/30 transition"
          aria-label="Apply edits"
        >
          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Done</span>
        </button>
      </div>

      {/* Interactive Stage: matches exact 9:16 Story frame */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden px-3 py-2 min-h-0">
        <div
          ref={frameRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onWheel={handleWheel}
          className="relative h-full max-h-full aspect-[9/16] max-w-full rounded-2xl overflow-hidden shadow-2xl border border-white/10 cursor-grab active:cursor-grabbing touch-none"
          style={{ backgroundColor: showBlurBg ? '#000000' : solidBgColor }}
        >
          {/* Blurred Background Layer (Fit mode) */}
          {showBlurBg &&
            (mediaType === 'video' ? (
              <video
                ref={blurVideoRef}
                src={mediaSrc}
                autoPlay
                loop
                muted
                playsInline
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-[0.65] pointer-events-none select-none"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={mediaSrc}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-[0.65] pointer-events-none select-none"
              />
            ))}

          {/* Transformed Foreground Media */}
          {mediaType === 'video' ? (
            <video
              ref={videoRef}
              src={mediaSrc}
              autoPlay
              loop
              muted={isVideoMuted}
              playsInline
              onLoadedMetadata={handleVideoLoadedMetadata}
              onTimeUpdate={handleVideoTimeUpdate}
              style={mediaStyle}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaSrc}
              alt="Editable preview"
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setMediaSize({ width: img.naturalWidth, height: img.naturalHeight });
                }
              }}
              style={mediaStyle}
            />
          )}

          {/* Read-only Text Overlay kept in exact user-placed position */}
          {textOverlay && (
            <div
              className="absolute z-10 max-w-[85%] px-4 py-2 rounded-2xl pointer-events-none opacity-85"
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

          {/* Read-only Poll Sticker kept in exact user-placed position */}
          {pollSticker?.isActive && (
            <div
              className="absolute z-10 w-[200px] bg-white/90 text-slate-800 p-2.5 rounded-2xl shadow-lg pointer-events-none opacity-85"
              style={{
                top: `${pollSticker.y ?? 58}%`,
                left: `${pollSticker.x ?? 50}%`,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="flex items-center justify-center gap-1.5 mb-1.5 font-semibold text-[11px] text-slate-900">
                <BarChart2 className="w-3 h-3 text-blue-600 shrink-0" />
                <span className="truncate">{pollSticker.question}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-center text-[10px] font-medium">
                <div className="py-1 px-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 truncate">
                  {pollSticker.optionA}
                </div>
                <div className="py-1 px-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 truncate">
                  {pollSticker.optionB}
                </div>
              </div>
            </div>
          )}

          {/* Crop Box + Rule-of-Thirds Grid + Draggable Handles */}
          {activeTool === 'crop' && (
            <div className="absolute inset-0 z-20 pointer-events-none">
              <div
                className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]"
                style={cropBoxStyle}
              >
                {/* 3x3 Rule-of-Thirds Grid Overlay */}
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="border-[0.5px] border-white/40"
                    />
                  ))}
                </div>

                {/* Corner Handles */}
                {(['nw', 'ne', 'sw', 'se'] as CropHandle[]).map((handle) => {
                  const posClass =
                    handle === 'nw'
                      ? '-top-2 -left-2 border-t-4 border-l-4 rounded-tl-md cursor-nwse-resize'
                      : handle === 'ne'
                        ? '-top-2 -right-2 border-t-4 border-r-4 rounded-tr-md cursor-nesw-resize'
                        : handle === 'sw'
                          ? '-bottom-2 -left-2 border-b-4 border-l-4 rounded-bl-md cursor-nesw-resize'
                          : '-bottom-2 -right-2 border-b-4 border-r-4 rounded-br-md cursor-nwse-resize';

                  return (
                    <button
                      key={handle}
                      type="button"
                      aria-label={`Resize crop ${handle}`}
                      onPointerDown={(e) => handleCropHandlePointerDown(handle, e)}
                      onPointerMove={handleCropHandlePointerMove}
                      onPointerUp={handleCropHandlePointerUp}
                      onPointerCancel={handleCropHandlePointerUp}
                      className={`pointer-events-auto absolute w-7 h-7 border-white touch-none ${posClass}`}
                    />
                  );
                })}

                {/* Edge Handles */}
                <button
                  type="button"
                  aria-label="Resize crop top edge"
                  onPointerDown={(e) => handleCropHandlePointerDown('n', e)}
                  onPointerMove={handleCropHandlePointerMove}
                  onPointerUp={handleCropHandlePointerUp}
                  onPointerCancel={handleCropHandlePointerUp}
                  className="pointer-events-auto absolute -top-2.5 left-1/2 -translate-x-1/2 w-12 h-5 flex items-center justify-center cursor-ns-resize touch-none"
                >
                  <span className="w-8 h-1 rounded-full bg-white shadow" />
                </button>
                <button
                  type="button"
                  aria-label="Resize crop bottom edge"
                  onPointerDown={(e) => handleCropHandlePointerDown('s', e)}
                  onPointerMove={handleCropHandlePointerMove}
                  onPointerUp={handleCropHandlePointerUp}
                  onPointerCancel={handleCropHandlePointerUp}
                  className="pointer-events-auto absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-12 h-5 flex items-center justify-center cursor-ns-resize touch-none"
                >
                  <span className="w-8 h-1 rounded-full bg-white shadow" />
                </button>
                <button
                  type="button"
                  aria-label="Resize crop left edge"
                  onPointerDown={(e) => handleCropHandlePointerDown('w', e)}
                  onPointerMove={handleCropHandlePointerMove}
                  onPointerUp={handleCropHandlePointerUp}
                  onPointerCancel={handleCropHandlePointerUp}
                  className="pointer-events-auto absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-12 flex items-center justify-center cursor-ew-resize touch-none"
                >
                  <span className="w-1 h-8 rounded-full bg-white shadow" />
                </button>
                <button
                  type="button"
                  aria-label="Resize crop right edge"
                  onPointerDown={(e) => handleCropHandlePointerDown('e', e)}
                  onPointerMove={handleCropHandlePointerMove}
                  onPointerUp={handleCropHandlePointerUp}
                  onPointerCancel={handleCropHandlePointerUp}
                  className="pointer-events-auto absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-12 flex items-center justify-center cursor-ew-resize touch-none"
                >
                  <span className="w-1 h-8 rounded-full bg-white shadow" />
                </button>
              </div>
            </div>
          )}

          {/* Mute / Unmute toggle for video preview while editing */}
          {mediaType === 'video' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsVideoMuted((prev) => !prev);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-3 right-3 z-30 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 flex items-center justify-center active:scale-95 transition"
              aria-label={isVideoMuted ? 'Unmute video' : 'Mute video'}
            >
              {isVideoMuted ? (
                <VolumeX className="w-4 h-4 text-white" />
              ) : (
                <Volume2 className="w-4 h-4 text-white" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Controls: Contextual Tool Panel + Toolbar */}
      <div className="relative z-30 bg-[#111419] border-t border-white/[0.08] px-3 xs:px-4 pt-3 pb-3 pb-safe space-y-3 shrink-0">
        {/* Contextual Panel */}
        <div className="min-h-[68px] flex flex-col justify-center gap-2.5">
          {activeTool === 'crop' && (
            <>
              <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar">
                {CROP_PRESET_OPTIONS.map((preset) => {
                  const isActive = draft.cropPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition shrink-0 active:scale-95 ${
                        isActive
                          ? 'bg-white text-[#0f172a] border-white shadow-sm'
                          : 'bg-[#181d24] text-white/75 border-white/10 hover:text-white hover:bg-[#222933]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2.5 px-1">
                <ZoomOut className="w-3.5 h-3.5 text-white/50 shrink-0" />
                <input
                  type="range"
                  min={minZoomForCurrent}
                  max={MAX_ZOOM}
                  step={0.01}
                  value={clamp(draft.zoom, minZoomForCurrent, MAX_ZOOM)}
                  onPointerDown={handleSliderStart}
                  onPointerUp={handleSliderEnd}
                  onChange={(e) => handleZoomSliderChange(parseFloat(e.target.value))}
                  aria-label="Zoom"
                  className="flex-1 accent-blue-500 h-1.5 bg-white/20 rounded-lg cursor-pointer"
                />
                <ZoomIn className="w-3.5 h-3.5 text-white/50 shrink-0" />
                <span className="text-[11px] font-mono text-white/75 w-10 text-right shrink-0">
                  {draft.zoom.toFixed(1)}×
                </span>
              </div>
            </>
          )}

          {activeTool === 'rotate' && (
            <>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleRotate90}
                  className="px-4 py-1.5 rounded-full bg-[#181d24] hover:bg-[#222933] border border-white/15 active:scale-95 text-xs font-semibold text-white flex items-center gap-1.5 transition"
                >
                  <RotateCw className="w-3.5 h-3.5 text-blue-400" />
                  <span>Rotate 90°</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitEdit((prev) => ({
                      ...prev,
                      fineRotation: 0,
                    }))
                  }
                  disabled={Math.abs(draft.fineRotation) < 0.05}
                  className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-white/80 transition disabled:opacity-35"
                >
                  {totalRotation.toFixed(1)}°
                </button>
              </div>
              <div className="flex items-center gap-2.5 px-1">
                <span className="text-[10px] font-mono text-white/50 w-7 text-left shrink-0">
                  -45°
                </span>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={draft.fineRotation}
                  onPointerDown={handleSliderStart}
                  onPointerUp={handleSliderEnd}
                  onChange={(e) => handleFineRotationChange(parseFloat(e.target.value))}
                  aria-label="Fine rotation angle"
                  className="flex-1 accent-blue-500 h-1.5 bg-white/20 rounded-lg cursor-pointer"
                />
                <span className="text-[10px] font-mono text-white/50 w-7 text-right shrink-0">
                  +45°
                </span>
              </div>
            </>
          )}

          {activeTool === 'flip' && (
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handleToggleFlip('x')}
                className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 active:scale-95 transition ${
                  draft.flipX
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md shadow-blue-600/25'
                    : 'bg-[#181d24] border-white/12 text-white/85 hover:bg-[#222933]'
                }`}
              >
                <FlipHorizontal2 className="w-4 h-4" />
                <span>Flip Horizontal</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleFlip('y')}
                className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 active:scale-95 transition ${
                  draft.flipY
                    ? 'bg-blue-600 border-blue-500 text-white shadow-md shadow-blue-600/25'
                    : 'bg-[#181d24] border-white/12 text-white/85 hover:bg-[#222933]'
                }`}
              >
                <FlipVertical2 className="w-4 h-4" />
                <span>Flip Vertical</span>
              </button>
            </div>
          )}

          {activeTool === 'fit' && (
            <>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSetFitMode('fill')}
                  className={`px-4 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition ${
                    draft.fitMode === 'fill'
                      ? 'bg-white text-[#0f172a] border-white'
                      : 'bg-[#181d24] border-white/12 text-white/80 hover:bg-[#222933]'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fill</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetFitMode('fit')}
                  className={`px-4 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition ${
                    draft.fitMode === 'fit'
                      ? 'bg-white text-[#0f172a] border-white'
                      : 'bg-[#181d24] border-white/12 text-white/80 hover:bg-[#222933]'
                  }`}
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Fit</span>
                </button>
              </div>

              {draft.fitMode === 'fit' && (
                <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar px-1">
                  <button
                    type="button"
                    onClick={() => commitEdit((prev) => ({ ...prev, fitBgType: 'blur' }))}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition shrink-0 ${
                      draft.fitBgType === 'blur'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-[#181d24] text-white/70 border-white/10 hover:text-white'
                    }`}
                  >
                    Blur
                  </button>
                  <span className="h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />
                  {FIT_SOLID_COLOR_SWATCHES.map((hex) => {
                    const selected = draft.fitBgType === 'solid' && draft.fitBgColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          commitEdit((prev) => ({
                            ...prev,
                            fitBgType: 'solid',
                            fitBgColor: hex,
                          }))
                        }
                        aria-label={`Background color ${hex}`}
                        className={`w-6 h-6 rounded-full border-2 shrink-0 transition active:scale-90 ${
                          selected ? 'border-blue-400 scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeTool === 'trim' && mediaType === 'video' && (
            <VideoTrimBar
              videoSrc={mediaSrc}
              duration={videoDuration || draft.sourceDuration || 0}
              trimStart={draft.trimStart ?? 0}
              trimEnd={draft.trimEnd ?? videoDuration}
              currentTime={videoCurrentTime}
              onTrimStart={handleSliderStart}
              onTrimChange={handleTrimChange}
              onTrimEnd={handleSliderEnd}
              onScrub={handleScrub}
            />
          )}
        </div>

        {/* Bottom Toolbar: Crop, Rotate, Flip, Fit/Fill, (Trim for video), Reset */}
        <div
          className={`grid gap-1.5 bg-[#181d24] border border-white/[0.08] rounded-2xl p-1.5 ${
            mediaType === 'video' ? 'grid-cols-6' : 'grid-cols-5'
          }`}
        >
          {(
            [
              { id: 'crop', label: 'Crop', icon: Crop },
              { id: 'rotate', label: 'Rotate', icon: RotateCw },
              { id: 'flip', label: 'Flip', icon: FlipHorizontal2 },
              { id: 'fit', label: 'Fit/Fill', icon: Maximize2 },
              ...(mediaType === 'video'
                ? [{ id: 'trim' as const, label: 'Trim', icon: Scissors }]
                : []),
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const isActive = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTool(id)}
                className={`flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[10px] font-semibold transition active:scale-95 ${
                  isActive
                    ? 'bg-white/[0.14] text-white'
                    : 'text-white/60 hover:text-white/90 hover:bg-white/[0.05]'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-blue-400' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleReset}
            disabled={isDefaultMediaEdit(draft)}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[10px] font-semibold text-white/60 hover:text-white hover:bg-white/[0.05] transition active:scale-95 disabled:opacity-30 disabled:pointer-events-none"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  );
}
