import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { resolveFfmpegBinary, resolveFfprobeBinary } from '../media/ffmpeg';
import { processVideoJob } from './video-processor';

const execFileAsync = promisify(execFile);

describe('Video Processing Pipeline Integration (Real FFmpeg)', () => {
  it('transcodes a 2s lavfi testsrc video to faststart H.264/AAC MP4 + poster JPEG', async () => {
    const ffmpegBin = resolveFfmpegBinary();
    const ffprobeBin = resolveFfprobeBinary();

    if (!ffmpegBin || !ffprobeBin) {
      console.warn(
        '[Integration Test Skipped] ffmpeg/ffprobe unavailable. Set FFMPEG_PATH/FFPROBE_PATH or install ffmpeg-static/ffprobe-static.',
      );
      return;
    }

    const tmpUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'social-ffmpeg-int-'));
    const prevStorageDir = process.env.LOCAL_STORAGE_DIR;
    process.env.LOCAL_STORAGE_DIR = tmpUploadRoot;

    try {
      const rawKey = 'users/u_int/reels/videos/sample.mp4';
      const rawFullPath = path.join(tmpUploadRoot, 'users', 'u_int', 'reels', 'videos', 'sample.mp4');
      fs.mkdirSync(path.dirname(rawFullPath), { recursive: true });

      // Generate a 2-second test video with video + audio stream
      execFileSync(
        ffmpegBin,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=2:size=320x240:rate=30',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=1000:duration=2',
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-shortest',
          rawFullPath,
        ],
        { timeout: 30000, stdio: 'ignore', windowsHide: true },
      );

      const mockPrisma: any = {
        post: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'post_int_1',
            authorId: 'u_int',
            deletedAt: null,
            processingStatus: 'PROCESSING',
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        postMedia: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        user: { update: jest.fn().mockResolvedValue({ id: 'u_int' }) },
        $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
      };

      const res = await processVideoJob(
        {
          id: 'int_job_1',
          attemptsMade: 0,
          opts: { attempts: 3 },
          data: {
            postId: 'post_int_1',
            mediaId: 'media_int_1',
            userId: 'u_int',
            fileKey: rawKey,
            type: 'REEL',
            requestedLimitSec: 15,
          },
        },
        {
          prisma: mockPrisma,
          ffmpegBin,
          ffprobeBin,
          s3: { client: {} as any, bucketName: 'unused', s3Configured: false },
        },
      );

      expect(res.status).toBe('completed');

      const processedMp4 = path.join(
        tmpUploadRoot,
        'users',
        'u_int',
        'processed',
        'post_int_1-media_int_1.mp4',
      );
      const posterJpg = path.join(
        tmpUploadRoot,
        'users',
        'u_int',
        'processed',
        'post_int_1-media_int_1-poster.jpg',
      );

      expect(fs.existsSync(processedMp4)).toBe(true);
      expect(fs.existsSync(posterJpg)).toBe(true);
      expect(fs.existsSync(rawFullPath)).toBe(false); // raw file deleted after READY

      // Verify JPEG magic bytes on poster
      const posterHeader = fs.readFileSync(posterJpg).subarray(0, 3);
      expect(posterHeader[0]).toBe(0xff);
      expect(posterHeader[1]).toBe(0xd8);
      expect(posterHeader[2]).toBe(0xff);

      // Verify faststart: 'moov' atom appears before 'mdat'
      const mp4Bytes = fs.readFileSync(processedMp4);
      const moovIdx = mp4Bytes.indexOf(Buffer.from('moov', 'ascii'));
      const mdatIdx = mp4Bytes.indexOf(Buffer.from('mdat', 'ascii'));
      expect(moovIdx).toBeGreaterThan(-1);
      expect(mdatIdx).toBeGreaterThan(-1);
      expect(moovIdx).toBeLessThan(mdatIdx);

      // Verify output streams via real ffprobe
      const { stdout } = await execFileAsync(
        ffprobeBin,
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', processedMp4],
        { windowsHide: true },
      );
      const probed = JSON.parse(stdout);
      const vStream = probed.streams.find((s: any) => s.codec_type === 'video');
      const aStream = probed.streams.find((s: any) => s.codec_type === 'audio');
      expect(vStream?.codec_name).toBe('h264');
      expect(aStream?.codec_name).toBe('aac');
      expect(Number(probed.format.duration)).toBeGreaterThan(1.5);
    } finally {
      if (prevStorageDir === undefined) delete process.env.LOCAL_STORAGE_DIR;
      else process.env.LOCAL_STORAGE_DIR = prevStorageDir;
      fs.rmSync(tmpUploadRoot, { recursive: true, force: true });
    }
  }, 60000);
});
