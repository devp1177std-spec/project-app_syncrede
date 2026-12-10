import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface VideoProbeResult {
  durationSec: number;
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
  codecName?: string;
}

function canExecuteBinary(binPath: string): boolean {
  try {
    execFileSync(binPath, ['-version'], { timeout: 5000, stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export function resolveFfmpegBinary(): string | null {
  const fromEnv = process.env.FFMPEG_PATH?.trim();
  if (fromEnv) {
    return fs.existsSync(fromEnv) && canExecuteBinary(fromEnv) ? fromEnv : null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const staticPath = require('ffmpeg-static') as string | null;
    if (staticPath && fs.existsSync(staticPath) && canExecuteBinary(staticPath)) {
      return staticPath;
    }
  } catch {
    // ignore optional dev dependency resolution failure
  }

  if (canExecuteBinary('ffmpeg')) {
    return 'ffmpeg';
  }
  return null;
}

export function resolveFfprobeBinary(): string | null {
  const fromEnv = process.env.FFPROBE_PATH?.trim();
  if (fromEnv) {
    return fs.existsSync(fromEnv) && canExecuteBinary(fromEnv) ? fromEnv : null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const staticPkg = require('ffprobe-static') as { path?: string } | null;
    if (staticPkg?.path && fs.existsSync(staticPkg.path) && canExecuteBinary(staticPkg.path)) {
      return staticPkg.path;
    }
  } catch {
    // ignore optional dev dependency resolution failure
  }

  if (canExecuteBinary('ffprobe')) {
    return 'ffprobe';
  }
  return null;
}

export function assertMediaBinariesAvailable(): { ffmpeg: string; ffprobe: string } {
  const ffmpeg = resolveFfmpegBinary();
  const ffprobe = resolveFfprobeBinary();

  if (!ffmpeg || !ffprobe) {
    const missing = [!ffmpeg ? 'ffmpeg (FFMPEG_PATH)' : null, !ffprobe ? 'ffprobe (FFPROBE_PATH)' : null]
      .filter(Boolean)
      .join(', ');
    throw new Error(
      `Missing required media binaries: ${missing}. Set FFMPEG_PATH/FFPROBE_PATH or install ffmpeg-static/ffprobe-static.`,
    );
  }

  return { ffmpeg, ffprobe };
}

export async function probeVideoFile(
  ffprobeBin: string,
  inputPath: string,
  timeoutMs = 30000,
): Promise<VideoProbeResult> {
  const { stdout } = await execFileAsync(
    ffprobeBin,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', inputPath],
    {
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    },
  );

  const parsed = JSON.parse(stdout) as {
    streams?: Array<Record<string, any>>;
    format?: Record<string, any>;
  };

  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream) {
    throw new Error('NO_VIDEO_STREAM');
  }

  const width = Number(videoStream.width);
  const height = Number(videoStream.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('INVALID_DIMENSIONS');
  }

  if (width > 4096 || height > 4096) {
    throw new Error('RESOLUTION_TOO_HIGH');
  }

  const rawDuration = Number(videoStream.duration ?? parsed.format?.duration);
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
    throw new Error('INVALID_DURATION');
  }

  const hasAudio = streams.some((s) => s.codec_type === 'audio');

  return {
    durationSec: rawDuration,
    durationMs: Math.round(rawDuration * 1000),
    width,
    height,
    hasAudio,
    codecName: typeof videoStream.codec_name === 'string' ? videoStream.codec_name : undefined,
  };
}

export async function transcodeVideoToMp4(
  ffmpegBin: string,
  inputPath: string,
  outputPath: string,
  hasAudio: boolean,
  timeoutMs = 300000,
): Promise<void> {
  const args = [
    '-y',
    '-i',
    inputPath,
    '-map',
    '0:v:0',
    ...(hasAudio ? ['-map', '0:a:0'] : []),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    "scale='trunc(min(1080,iw)/2)*2':-2",
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-movflags',
    '+faststart',
    outputPath,
  ];

  await execFileAsync(ffmpegBin, args, {
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
}

export async function extractPosterThumbnail(
  ffmpegBin: string,
  inputPath: string,
  outputPath: string,
  durationSec: number,
  timeoutMs = 60000,
): Promise<void> {
  const seekPos = durationSec >= 1 ? '00:00:01' : '00:00:00';
  const args = [
    '-y',
    '-ss',
    seekPos,
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-q:v',
    '2',
    outputPath,
  ];

  await execFileAsync(ffmpegBin, args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
}
