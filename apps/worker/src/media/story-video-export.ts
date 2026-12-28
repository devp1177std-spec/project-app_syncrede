import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { StoryAudioDto, StoryMediaEditDto } from '@social/types';
import { probeVideoFile, resolveFfmpegBinary, resolveFfprobeBinary } from './ffmpeg';
import {
  createWorkerStorageClient,
  downloadMediaToTemp,
  storeProcessedArtifact,
  WorkerS3Config,
} from './storage-client';

const execFileAsync = promisify(execFile);

const STORY_WIDTH = 1080;
const STORY_HEIGHT = 1920;

export interface StoryVideoExportJobData {
  storyId: string;
  userId: string;
  fileKey: string;
  mediaEdit?: StoryMediaEditDto | null;
  audio?: StoryAudioDto | null;
}

function sanitizeHexColor(hex?: string): string {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    return `0x${hex.slice(1)}`;
  }
  return '0x000000';
}

function even(n: number): number {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? Math.max(2, rounded) : Math.max(2, rounded - 1);
}

/**
 * Downloads an optional background audio track into a temporary file.
 * Returns null if unavailable or invalid so video export still succeeds.
 */
async function downloadBackgroundAudio(
  audioUrl: string,
  destPath: string,
): Promise<string | null> {
  try {
    if (!/^https?:\/\//i.test(audioUrl)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(audioUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) return null;
    fs.writeFileSync(destPath, buf);
    return destPath;
  } catch {
    return null;
  }
}

/**
 * Builds the FFmpeg filter_complex string to reproduce the Story preview exactly:
 * - Fill vs Fit (with blurred or solid background)
 * - Flips (horizontal / vertical)
 * - Rotation (90° steps + fine -45..+45°)
 * - Zoom & pan offsets
 * - Crop box mask inside the 1080x1920 frame
 * - Original video audio + optional background music mix
 */
export function buildStoryVideoFilterArgs(params: {
  mediaW: number;
  mediaH: number;
  hasVideoAudio: boolean;
  hasBgAudio: boolean;
  bgAudioVolume: number;
  edit?: StoryMediaEditDto | null;
}): { filterComplex: string; videoMap: string; audioMap: string | null } {
  const { mediaW, mediaH, hasVideoAudio, hasBgAudio, bgAudioVolume, edit } = params;
  const e: StoryMediaEditDto = edit ?? {
    offsetX: 0,
    offsetY: 0,
    zoom: 1,
    rotation90: 0,
    fineRotation: 0,
    flipX: false,
    flipY: false,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    cropPreset: '9:16',
    fitMode: 'fill',
    fitBgType: 'blur',
    fitBgColor: '#000000',
  };

  const parts: string[] = [];
  const swapped = Math.abs(e.rotation90) % 180 === 90;
  const effW = swapped ? mediaH : mediaW;
  const effH = swapped ? mediaW : mediaH;

  const baseScale =
    e.fitMode === 'fill'
      ? Math.max(STORY_WIDTH / effW, STORY_HEIGHT / effH)
      : Math.min(STORY_WIDTH / effW, STORY_HEIGHT / effH);

  const zoom = Math.max(0.5, Math.min(4, e.zoom || 1));
  const scaledW = even(mediaW * baseScale * zoom);
  const scaledH = even(mediaH * baseScale * zoom);

  // 1. Background layer
  const isBlurBg = e.fitMode === 'fit' && e.fitBgType === 'blur';
  if (isBlurBg) {
    parts.push(
      `[0:v]split=2[bgsrc][fgsrc]`,
      `[bgsrc]scale=${STORY_WIDTH}:${STORY_HEIGHT}:force_original_aspect_ratio=increase,crop=${STORY_WIDTH}:${STORY_HEIGHT},boxblur=25:2,eq=brightness=-0.12[bg]`,
    );
  } else {
    parts.push(
      `[0:v]copy[fgsrc]`,
      `color=c=${sanitizeHexColor(e.fitBgColor)}:s=${STORY_WIDTH}x${STORY_HEIGHT}[bg]`,
    );
  }

  // 2. Foreground transforms: flip -> rotate -> scale
  const fgFilters: string[] = [];
  if (e.flipX) fgFilters.push('hflip');
  if (e.flipY) fgFilters.push('vflip');

  const totalRotDeg = (e.rotation90 || 0) + (e.fineRotation || 0);
  const rotNorm = ((totalRotDeg % 360) + 360) % 360;
  if (Math.abs(rotNorm) > 0.05 && Math.abs(rotNorm - 360) > 0.05) {
    const rad = (totalRotDeg * Math.PI) / 180;
    fgFilters.push(
      `rotate=${rad.toFixed(6)}:ow='rotw(${rad.toFixed(6)})':oh='roth(${rad.toFixed(6)})':c=none`,
    );
  }

  fgFilters.push(`scale=${scaledW}:${scaledH}:force_original_aspect_ratio=increase`);
  parts.push(`[fgsrc]${fgFilters.join(',')}[fg]`);

  // 3. Position foreground over background using normalized pan offsets
  const tx = Math.round((e.offsetX || 0) * STORY_WIDTH);
  const ty = Math.round((e.offsetY || 0) * STORY_HEIGHT);
  parts.push(
    `[bg][fg]overlay=x=(W-w)/2+${tx}:y=(H-h)/2+${ty}:shortest=1[composed]`,
  );

  // 4. Optional crop box masked over the frame background (keeps sticker coordinates intact)
  const crop = e.crop;
  const isFullCrop =
    !crop ||
    (Math.abs(crop.x) < 0.002 &&
      Math.abs(crop.y) < 0.002 &&
      Math.abs(crop.width - 1) < 0.002 &&
      Math.abs(crop.height - 1) < 0.002);

  if (isFullCrop) {
    parts.push(`[composed]format=yuv420p[vout]`);
  } else {
    const cx = Math.max(0, Math.min(STORY_WIDTH - 2, Math.round(crop.x * STORY_WIDTH)));
    const cy = Math.max(0, Math.min(STORY_HEIGHT - 2, Math.round(crop.y * STORY_HEIGHT)));
    const cw = even(Math.max(16, Math.min(STORY_WIDTH - cx, crop.width * STORY_WIDTH)));
    const ch = even(Math.max(16, Math.min(STORY_HEIGHT - cy, crop.height * STORY_HEIGHT)));

    if (isBlurBg) {
      parts.push(
        `[composed]split=2[cmain][cmask]`,
        `[cmain]boxblur=25:2,eq=brightness=-0.12[cbg]`,
        `[cmask]crop=${cw}:${ch}:${cx}:${cy}[ccrop]`,
        `[cbg][ccrop]overlay=x=${cx}:y=${cy},format=yuv420p[vout]`,
      );
    } else {
      const solidHex = sanitizeHexColor(e.fitMode === 'fit' ? e.fitBgColor : '#000000');
      parts.push(
        `[composed]crop=${cw}:${ch}:${cx}:${cy},pad=${STORY_WIDTH}:${STORY_HEIGHT}:${cx}:${cy}:color=${solidHex},format=yuv420p[vout]`,
      );
    }
  }

  // 5. Audio mixing: original video audio + optional background music
  const vol = Math.max(0, Math.min(1, (bgAudioVolume ?? 80) / 100));
  let audioMap: string | null = null;
  if (hasVideoAudio && hasBgAudio) {
    parts.push(
      `[0:a]aresample=44100[va]`,
      `[1:a]aresample=44100,volume=${vol.toFixed(2)}[ba]`,
      `[va][ba]amix=inputs=2:duration=first:dropout_transition=0[aout]`,
    );
    audioMap = '[aout]';
  } else if (hasVideoAudio) {
    audioMap = '0:a:0';
  } else if (hasBgAudio) {
    parts.push(`[1:a]aresample=44100,volume=${vol.toFixed(2)}[aout]`);
    audioMap = '[aout]';
  }

  return {
    filterComplex: parts.join(';'),
    videoMap: '[vout]',
    audioMap,
  };
}

export async function processStoryVideoExportJob(
  data: StoryVideoExportJobData,
  s3?: WorkerS3Config,
): Promise<{ status: string; storyId: string; mediaUrl?: string }> {
  const { storyId, userId, fileKey, mediaEdit, audio } = data;
  const { prisma } = await import('@social/database');

  const existingStory = await prisma.story.findUnique({
    where: { id: storyId },
    select: { id: true, expiresAt: true },
  });

  if (!existingStory || existingStory.expiresAt <= new Date()) {
    return { status: 'skipped', storyId };
  }

  const ffmpegBin = resolveFfmpegBinary() ?? 'ffmpeg';
  const ffprobeBin = resolveFfprobeBinary() ?? 'ffprobe';
  const storageCfg = s3 ?? createWorkerStorageClient();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-story-export-'));
  const ext = path.posix.extname(fileKey || '') || '.mp4';
  const inputPath = path.join(tmpDir, `input${ext}`);
  const bgAudioPath = path.join(tmpDir, 'bg-audio.mp3');
  const outputPath = path.join(tmpDir, 'exported.mp4');

  try {
    const sourceLocation = await downloadMediaToTemp(fileKey, inputPath, storageCfg);
    const probe = await probeVideoFile(ffprobeBin, inputPath, 30000);

    const downloadedBgAudio = audio?.audioUrl
      ? await downloadBackgroundAudio(audio.audioUrl, bgAudioPath)
      : null;

    const trimStart = Math.max(
      0,
      Math.min(probe.durationSec - 0.1, mediaEdit?.trimStart ?? 0),
    );
    const rawTrimEnd =
      typeof mediaEdit?.trimEnd === 'number' && mediaEdit.trimEnd > trimStart
        ? mediaEdit.trimEnd
        : probe.durationSec;
    const trimDuration = Math.max(0.5, Math.min(probe.durationSec - trimStart, rawTrimEnd - trimStart));

    const { filterComplex, videoMap, audioMap } = buildStoryVideoFilterArgs({
      mediaW: probe.width,
      mediaH: probe.height,
      hasVideoAudio: probe.hasAudio,
      hasBgAudio: Boolean(downloadedBgAudio),
      bgAudioVolume: audio?.volume ?? 80,
      edit: mediaEdit,
    });

    const args: string[] = [
      '-y',
      '-ss',
      trimStart.toFixed(3),
      '-t',
      trimDuration.toFixed(3),
      '-i',
      inputPath,
    ];

    if (downloadedBgAudio) {
      args.push('-stream_loop', '-1', '-i', downloadedBgAudio);
    }

    args.push(
      '-filter_complex',
      filterComplex,
      '-map',
      videoMap,
    );

    if (audioMap) {
      args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '128k', '-shortest');
    } else {
      args.push('-an');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-movflags',
      '+faststart',
      '-t',
      trimDuration.toFixed(3),
      outputPath,
    );

    await execFileAsync(ffmpegBin, args, {
      timeout: 300000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });

    const exportKey = path.posix.join('users', userId, 'processed', `story-${storyId}.mp4`);
    const stored = await storeProcessedArtifact({
      fileKey: exportKey,
      srcPath: outputPath,
      contentType: 'video/mp4',
      sourceLocation,
      s3: storageCfg,
    });

    await prisma.story.update({
      where: { id: storyId },
      data: {
        mediaUrl: stored.publicUrl,
        mediaPath: stored.path,
        mediaSize: stored.size,
        mediaMimeType: 'video/mp4',
        duration: Math.round(trimDuration * 1000),
      },
    });

    return { status: 'exported', storyId, mediaUrl: stored.publicUrl };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
