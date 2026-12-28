'use client';

export type CropPreset = '9:16' | '4:5' | '1:1' | '16:9' | 'free';
export type FitMode = 'fill' | 'fit';
export type FitBackgroundType = 'blur' | 'solid';

export interface CropRect {
  /** Normalized left coordinate relative to the story frame (0..1). */
  x: number;
  /** Normalized top coordinate relative to the story frame (0..1). */
  y: number;
  /** Normalized width relative to the story frame (0..1). */
  width: number;
  /** Normalized height relative to the story frame (0..1). */
  height: number;
}

export interface StoryMediaEdit {
  /** Pan offset X as a fraction of frame width (0 = centered). */
  offsetX: number;
  /** Pan offset Y as a fraction of frame height (0 = centered). */
  offsetY: number;
  /** Zoom multiplier on top of the base fit/fill scale (>= 1 in fill mode). */
  zoom: number;
  /** Discrete 90-degree rotation step (0, 90, 180, 270). */
  rotation90: number;
  /** Fine rotation adjustment in degrees (-45..45). */
  fineRotation: number;
  /** Horizontal mirror flag. */
  flipX: boolean;
  /** Vertical mirror flag. */
  flipY: boolean;
  /** Normalized crop rectangle within the story frame. */
  crop: CropRect;
  /** Active crop preset identifier. */
  cropPreset: CropPreset;
  /** Fill covers the full frame; Fit shows the entire media over a background. */
  fitMode: FitMode;
  /** Background style used behind media in Fit mode or outside non-full crops. */
  fitBgType: FitBackgroundType;
  /** Solid background hex color when fitBgType === 'solid'. */
  fitBgColor: string;
  /** Video trim start time in seconds (unused for photos). */
  trimStart?: number;
  /** Video trim end time in seconds (unused for photos). */
  trimEnd?: number;
  /** Original video duration in seconds (unused for photos). */
  sourceDuration?: number;
}

export const FIT_SOLID_COLOR_SWATCHES = [
  '#000000',
  '#181d24',
  '#0f172a',
  '#ffffff',
  '#1e3a8a',
  '#7c2d12',
  '#14532d',
  '#581c87',
] as const;

export const CROP_PRESET_OPTIONS: { id: CropPreset; label: string }[] = [
  { id: '9:16', label: '9:16' },
  { id: '4:5', label: '4:5' },
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: 'free', label: 'Free' },
];

export const DEFAULT_CROP_RECT: CropRect = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
};

export const DEFAULT_MEDIA_EDIT: StoryMediaEdit = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  rotation90: 0,
  fineRotation: 0,
  flipX: false,
  flipY: false,
  crop: { ...DEFAULT_CROP_RECT },
  cropPreset: '9:16',
  fitMode: 'fill',
  fitBgType: 'blur',
  fitBgColor: '#000000',
};

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;
export const MIN_CROP_SIZE = 0.15;

export function cloneMediaEdit(edit: StoryMediaEdit): StoryMediaEdit {
  return {
    ...edit,
    crop: { ...edit.crop },
  };
}

export function getTotalRotationDeg(edit: Pick<StoryMediaEdit, 'rotation90' | 'fineRotation'>): number {
  return edit.rotation90 + edit.fineRotation;
}

export function isFullCrop(crop: CropRect): boolean {
  const eps = 0.002;
  return (
    Math.abs(crop.x) < eps &&
    Math.abs(crop.y) < eps &&
    Math.abs(crop.width - 1) < eps &&
    Math.abs(crop.height - 1) < eps
  );
}

export function isDefaultMediaEdit(edit: StoryMediaEdit): boolean {
  const hasTrim =
    (typeof edit.trimStart === 'number' && edit.trimStart > 0.05) ||
    (typeof edit.trimEnd === 'number' &&
      typeof edit.sourceDuration === 'number' &&
      edit.sourceDuration > 0 &&
      edit.trimEnd < edit.sourceDuration - 0.05);

  return (
    Math.abs(edit.offsetX) < 0.001 &&
    Math.abs(edit.offsetY) < 0.001 &&
    Math.abs(edit.zoom - 1) < 0.001 &&
    edit.rotation90 % 360 === 0 &&
    Math.abs(edit.fineRotation) < 0.01 &&
    !edit.flipX &&
    !edit.flipY &&
    isFullCrop(edit.crop) &&
    edit.fitMode === 'fill' &&
    edit.fitBgType === 'blur' &&
    edit.fitBgColor === '#000000' &&
    !hasTrim
  );
}

/**
 * Returns the numeric aspect ratio (width / height) for a crop preset,
 * or null for 'free'.
 */
export function getPresetAspectRatio(preset: CropPreset): number | null {
  switch (preset) {
    case '9:16':
      return 9 / 16;
    case '4:5':
      return 4 / 5;
    case '1:1':
      return 1;
    case '16:9':
      return 16 / 9;
    case 'free':
    default:
      return null;
  }
}

/**
 * Computes the largest centered normalized crop rect matching `preset` inside
 * a frame of dimensions (frameW, frameH).
 */
export function computeCropRectForPreset(
  preset: CropPreset,
  frameW: number,
  frameH: number,
): CropRect {
  const targetAspect = getPresetAspectRatio(preset);
  if (!targetAspect || frameW <= 0 || frameH <= 0) {
    return { ...DEFAULT_CROP_RECT };
  }

  const frameAspect = frameW / frameH;
  if (Math.abs(targetAspect - frameAspect) < 0.005) {
    return { ...DEFAULT_CROP_RECT };
  }

  if (targetAspect > frameAspect) {
    // Wider than frame: use full width, reduce height
    const w = 1;
    const h = Math.min(1, frameAspect / targetAspect);
    return {
      x: 0,
      y: (1 - h) / 2,
      width: w,
      height: h,
    };
  } else {
    // Taller than frame: use full height, reduce width
    const h = 1;
    const w = Math.min(1, targetAspect / frameAspect);
    return {
      x: (1 - w) / 2,
      y: 0,
      width: w,
      height: h,
    };
  }
}

/**
 * Computes the un-zoomed base scale factor that maps natural media dimensions
 * (mediaW x mediaH) into the frame (frameW x frameH) for the given fitMode
 * and discrete 90-degree rotation.
 */
export function computeBaseScale(
  mediaW: number,
  mediaH: number,
  frameW: number,
  frameH: number,
  fitMode: FitMode,
  rotation90: number,
): number {
  if (mediaW <= 0 || mediaH <= 0 || frameW <= 0 || frameH <= 0) return 1;
  const swapped = Math.abs(rotation90) % 180 === 90;
  const effW = swapped ? mediaH : mediaW;
  const effH = swapped ? mediaW : mediaH;

  if (fitMode === 'fill') {
    return Math.max(frameW / effW, frameH / effH);
  }
  return Math.min(frameW / effW, frameH / effH);
}

/**
 * Computes the exact minimum zoom factor required so a rotated media rectangle
 * completely covers the frame (frameW x frameH) with zero empty corner gaps.
 */
export function computeMinFillZoom(
  mediaW: number,
  mediaH: number,
  frameW: number,
  frameH: number,
  rotation90: number,
  fineRotation: number,
): number {
  if (mediaW <= 0 || mediaH <= 0 || frameW <= 0 || frameH <= 0) return 1;

  const baseScale = computeBaseScale(mediaW, mediaH, frameW, frameH, 'fill', rotation90);
  const baseW = mediaW * baseScale;
  const baseH = mediaH * baseScale;

  const rad = ((rotation90 + fineRotation) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));

  // Bounding box of the frame projected onto the media's rotated local axes
  const reqW = frameW * c + frameH * s;
  const reqH = frameW * s + frameH * c;

  return Math.max(1, reqW / baseW, reqH / baseH);
}

/**
 * Clamps normalized offset (offsetX, offsetY) in Fill mode so all 4 corners of
 * the frame stay strictly inside the rotated, zoomed media rectangle.
 */
export function clampOffsetForFill(
  offsetX: number,
  offsetY: number,
  mediaW: number,
  mediaH: number,
  frameW: number,
  frameH: number,
  zoom: number,
  rotation90: number,
  fineRotation: number,
): { offsetX: number; offsetY: number; zoom: number } {
  if (mediaW <= 0 || mediaH <= 0 || frameW <= 0 || frameH <= 0) {
    return { offsetX: 0, offsetY: 0, zoom: Math.max(1, zoom) };
  }

  const minZoom = computeMinFillZoom(mediaW, mediaH, frameW, frameH, rotation90, fineRotation);
  const clampedZoom = Math.min(MAX_ZOOM, Math.max(minZoom, zoom));

  const baseScale = computeBaseScale(mediaW, mediaH, frameW, frameH, 'fill', rotation90);
  const drawW = mediaW * baseScale * clampedZoom;
  const drawH = mediaH * baseScale * clampedZoom;

  const rad = ((rotation90 + fineRotation) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  // Frame half-extents projected onto the media's local axes
  const frameHalfU = (frameW * absCos + frameH * absSin) / 2;
  const frameHalfV = (frameW * absSin + frameH * absCos) / 2;

  const maxU = Math.max(0, drawW / 2 - frameHalfU);
  const maxV = Math.max(0, drawH / 2 - frameHalfV);

  const tx = offsetX * frameW;
  const ty = offsetY * frameH;

  // Transform frame-space offset into media local axes
  let u = tx * cos + ty * sin;
  let v = -tx * sin + ty * cos;

  u = Math.max(-maxU, Math.min(maxU, u));
  v = Math.max(-maxV, Math.min(maxV, v));

  // Rotate back to frame axes
  const clampedTx = u * cos - v * sin;
  const clampedTy = u * sin + v * cos;

  return {
    offsetX: clampedTx / frameW,
    offsetY: clampedTy / frameH,
    zoom: clampedZoom,
  };
}

/**
 * Enforces Fill-mode zero-gap constraints or Fit-mode reasonable bounds on an edit.
 */
export function normalizeMediaEdit(
  edit: StoryMediaEdit,
  mediaW: number,
  mediaH: number,
  frameW: number,
  frameH: number,
): StoryMediaEdit {
  if (edit.fitMode === 'fill') {
    const clamped = clampOffsetForFill(
      edit.offsetX,
      edit.offsetY,
      mediaW,
      mediaH,
      frameW,
      frameH,
      edit.zoom,
      edit.rotation90,
      edit.fineRotation,
    );
    return {
      ...edit,
      offsetX: clamped.offsetX,
      offsetY: clamped.offsetY,
      zoom: clamped.zoom,
    };
  }

  // Fit mode: allow gentle zoom out down to MIN_ZOOM and generous panning
  const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, edit.zoom));
  return {
    ...edit,
    zoom: clampedZoom,
    offsetX: Math.max(-0.8, Math.min(0.8, edit.offsetX)),
    offsetY: Math.max(-0.8, Math.min(0.8, edit.offsetY)),
  };
}

/**
 * Computes CSS style properties for displaying a media element inside a
 * frame box with exact visual parity to `renderEditedImageToCanvas`.
 */
export function getMediaLayerStyle(
  edit: StoryMediaEdit,
  mediaW: number,
  mediaH: number,
  frameW: number,
  frameH: number,
): React.CSSProperties {
  if (mediaW <= 0 || mediaH <= 0 || frameW <= 0 || frameH <= 0) {
    return {
      width: '100%',
      height: '100%',
      objectFit: edit.fitMode === 'fit' ? 'contain' : 'cover',
    };
  }

  const baseScale = computeBaseScale(
    mediaW,
    mediaH,
    frameW,
    frameH,
    edit.fitMode,
    edit.rotation90,
  );
  const drawW = mediaW * baseScale;
  const drawH = mediaH * baseScale;

  const totalRot = getTotalRotationDeg(edit);
  const scaleX = edit.zoom * (edit.flipX ? -1 : 1);
  const scaleY = edit.zoom * (edit.flipY ? -1 : 1);
  const tx = edit.offsetX * frameW;
  const ty = edit.offsetY * frameH;

  return {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: `${drawW}px`,
    height: `${drawH}px`,
    maxWidth: 'none',
    maxHeight: 'none',
    transformOrigin: 'center center',
    transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) rotate(${totalRot}deg) scale(${scaleX}, ${scaleY})`,
    willChange: 'transform',
    pointerEvents: 'none',
    userSelect: 'none',
  };
}

/**
 * Computes CSS clip-path inset for the active crop rectangle.
 */
export function getCropClipPath(crop: CropRect): string {
  const top = Math.max(0, Math.min(100, crop.y * 100));
  const left = Math.max(0, Math.min(100, crop.x * 100));
  const bottom = Math.max(0, Math.min(100, (1 - (crop.y + crop.height)) * 100));
  const right = Math.max(0, Math.min(100, (1 - (crop.x + crop.width)) * 100));
  return `inset(${top}% ${right}% ${bottom}% ${left}%)`;
}

/**
 * Renders an edited photo onto an HTMLCanvasElement at the given output size
 * (default 1080x1920 for Stories) so the exported JPEG matches the preview exactly.
 */
export function renderEditedImageToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  edit: StoryMediaEdit,
  outputWidth = 1080,
  outputHeight = 1920,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = outputWidth;
  canvas.height = outputHeight;

  const mediaW = img.naturalWidth || img.width;
  const mediaH = img.naturalHeight || img.height;
  if (mediaW <= 0 || mediaH <= 0) return;

  const safeEdit = normalizeMediaEdit(edit, mediaW, mediaH, outputWidth, outputHeight);

  // 1. Background layer (visible in Fit mode or outside a non-full crop)
  ctx.clearRect(0, 0, outputWidth, outputHeight);
  if (safeEdit.fitMode === 'fit' && safeEdit.fitBgType === 'blur') {
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, outputWidth, outputHeight);
    ctx.filter = 'blur(40px) brightness(0.65)';
    const coverScale = Math.max(outputWidth / mediaW, outputHeight / mediaH) * 1.15;
    const bgW = mediaW * coverScale;
    const bgH = mediaH * coverScale;
    ctx.drawImage(img, (outputWidth - bgW) / 2, (outputHeight - bgH) / 2, bgW, bgH);
    ctx.restore();
  } else {
    ctx.fillStyle = safeEdit.fitMode === 'fit' ? safeEdit.fitBgColor : '#000000';
    ctx.fillRect(0, 0, outputWidth, outputHeight);
  }

  // 2. Apply crop clipping region
  ctx.save();
  if (!isFullCrop(safeEdit.crop)) {
    const cx = safeEdit.crop.x * outputWidth;
    const cy = safeEdit.crop.y * outputHeight;
    const cw = safeEdit.crop.width * outputWidth;
    const ch = safeEdit.crop.height * outputHeight;
    ctx.beginPath();
    ctx.rect(cx, cy, cw, ch);
    ctx.clip();
  }

  // 3. Draw transformed foreground media matching getMediaLayerStyle exactly
  const baseScale = computeBaseScale(
    mediaW,
    mediaH,
    outputWidth,
    outputHeight,
    safeEdit.fitMode,
    safeEdit.rotation90,
  );
  const drawW = mediaW * baseScale;
  const drawH = mediaH * baseScale;
  const totalRotRad = (getTotalRotationDeg(safeEdit) * Math.PI) / 180;

  ctx.translate(
    outputWidth / 2 + safeEdit.offsetX * outputWidth,
    outputHeight / 2 + safeEdit.offsetY * outputHeight,
  );
  ctx.rotate(totalRotRad);
  ctx.scale(
    safeEdit.zoom * (safeEdit.flipX ? -1 : 1),
    safeEdit.zoom * (safeEdit.flipY ? -1 : 1),
  );
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

/**
 * Exports the edited photo from a source URL (dataUrl or objectURL) to a JPEG Blob.
 * When `extractCrop` is true (e.g. for feed Posts), returns just the cropped region
 * at its true aspect ratio so feed cards don't show letterboxing bars.
 */
export async function exportEditedPhotoBlob(
  imageSrc: string,
  edit: StoryMediaEdit,
  outputWidth = 1080,
  outputHeight = 1920,
  quality = 0.94,
  extractCrop = false,
): Promise<{ blob: Blob; dataUrl: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for export'));
    el.src = imageSrc;
  });

  const fullCanvas = document.createElement('canvas');
  renderEditedImageToCanvas(fullCanvas, img, edit, outputWidth, outputHeight);

  let targetCanvas: HTMLCanvasElement = fullCanvas;
  if (extractCrop && !isFullCrop(edit.crop)) {
    const sx = Math.max(0, Math.round(edit.crop.x * outputWidth));
    const sy = Math.max(0, Math.round(edit.crop.y * outputHeight));
    const sw = Math.max(2, Math.min(outputWidth - sx, Math.round(edit.crop.width * outputWidth)));
    const sh = Math.max(2, Math.min(outputHeight - sy, Math.round(edit.crop.height * outputHeight)));

    // Scale up cleanly so the shorter/longer edge stays sharp on feed cards (max 1440px)
    const maxEdge = Math.max(sw, sh);
    const scale = maxEdge < 1080 ? Math.min(1080 / sw, 1440 / maxEdge) : 1;
    const dw = Math.max(2, Math.round(sw * scale));
    const dh = Math.max(2, Math.round(sh * scale));

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = dw;
    cropCanvas.height = dh;
    const cctx = cropCanvas.getContext('2d');
    if (cctx) {
      cctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, dw, dh);
      targetCanvas = cropCanvas;
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    targetCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode edited image'))),
      'image/jpeg',
      quality,
    );
  });

  const dataUrl = targetCanvas.toDataURL('image/jpeg', quality);
  return { blob, dataUrl };
}
