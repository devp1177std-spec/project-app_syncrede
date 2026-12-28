import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  StorageService,
  detectImageMimeFromBuffer,
  detectVideoMimeFromBuffer,
} from './storage.service';
import { StorageController } from './storage.controller';
import { StorageModule } from './storage.module';
import { LocalStorageProvider } from './providers/local-storage.provider';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import { AuthGuard } from '../common/guards/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { resolveLocalStorageDir } from '@social/database';

describe('StorageService', () => {
  let service: StorageService;
  let localProvider: LocalStorageProvider;
  let controller: StorageController;

  const mockConfigService = {
    get: jest.fn((key: string, fallback?: any) => {
      const config: Record<string, any> = {
        STORAGE_ENDPOINT: 'http://localhost:9000',
        STORAGE_REGION: 'us-east-1',
        STORAGE_ACCESS_KEY_ID: 'minioadmin',
        STORAGE_SECRET_ACCESS_KEY: 'minioadminpassword',
        STORAGE_BUCKET_NAME: 'social-media-assets',
        STORAGE_PUBLIC_URL: 'http://localhost:9000/social-media-assets',
        STORAGE_FORCE_PATH_STYLE: true,
        API_URL: 'http://localhost:4000',
        MAX_VIDEO_UPLOAD_MB: 120,
      };
      return config[key] ?? fallback;
    }),
  };

  beforeEach(() => {
    localProvider = new LocalStorageProvider(mockConfigService as any as ConfigService);
    service = new StorageService(mockConfigService as any as ConfigService, localProvider);
    controller = new StorageController(service);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should expose the configured bucket name', () => {
    expect(service.getBucketName()).toBe('social-media-assets');
  });

  it('should return an S3Client instance', () => {
    expect(service.getClient()).toBeInstanceOf(S3Client);
  });

  it('should generate a unique file key with prefix and sanitised name', () => {
    const key = service.generateFileKey('My Photo.jpg', 'avatars');
    expect(key).toMatch(/^avatars\/\d+-[a-f0-9]+-My_Photo\.jpg$/);
  });

  it('requires AuthGuard on storage upload and presigned URL endpoints', () => {
    const uploadGuards = Reflect.getMetadata('__guards__', StorageController.prototype.uploadDirect);
    const presignGuards = Reflect.getMetadata(
      '__guards__',
      StorageController.prototype.generatePresignedUploadUrl,
    );
    expect(uploadGuards).toContain(AuthGuard);
    expect(presignGuards).toContain(AuthGuard);
  });

  it('stores uploaded story photos and videos under the authenticated user ID', async () => {
    const jpegHeader = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24)]);
    const res = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'photo.jpg', mimetype: 'image/jpeg', buffer: jpegHeader },
      'story',
    );
    expect(res.success).toBe(true);
    expect(res.data?.fileKey).toMatch(/^users\/user_abc\/stories\/images\//);
    if (res.data?.fileKey) {
      await service.deleteFile(res.data.fileKey);
    }
  });

  it('rejects unsupported file types and spoofed file content on upload', async () => {
    const svgRes = await controller.uploadDirect(
      { id: 'user_abc' },
      {
        originalname: 'xss.svg',
        mimetype: 'image/svg+xml',
        buffer: Buffer.from('<svg></svg>'),
      },
    );
    expect(svgRes.success).toBe(false);
    expect(svgRes.error?.code).toBe('UNSUPPORTED_MIME_TYPE');

    const spoofedJpg = await controller.uploadDirect(
      { id: 'user_abc' },
      {
        originalname: 'fake.jpg',
        mimetype: 'image/jpeg',
        buffer: Buffer.from('not a real jpeg file'),
      },
    );
    expect(spoofedJpg.success).toBe(false);
    expect(spoofedJpg.error?.code).toBe('INVALID_IMAGE_CONTENT');
  });

  it('detects valid JPEG/PNG/WebP/GIF images and MP4/WebM videos from magic bytes', () => {
    expect(detectImageMimeFromBuffer(Buffer.from('GIF89a000000', 'ascii'), true)).toBe('image/gif');
    expect(detectVideoMimeFromBuffer(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]))).toBe('video/mp4');
    expect(detectVideoMimeFromBuffer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]))).toBe('video/webm');
  });

  it('verifies media ownership, existence, magic bytes, and S3 HeadObject/GetObject fallback', async () => {
    const crossUser = await service.verifyOwnedMediaFile({
      mediaUrl: 'http://localhost:4000/api/storage/files/users/other_user/stories/images/a.jpg',
      mediaType: 'IMAGE',
      userId: 'user_abc',
    });
    expect(crossUser.valid).toBe(false);

    const tooLargePhoto = await service.verifyOwnedMediaFile({
      mediaUrl: 'http://localhost:4000/api/storage/files/users/user_abc/stories/images/a.jpg',
      mediaType: 'IMAGE',
      mediaSize: 15 * 1024 * 1024,
      userId: 'user_abc',
    });
    expect(tooLargePhoto.valid).toBe(false);

    // Valid local video file passes existence + magic-byte checks
    const mp4Header = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
    ]);
    const uploaded = await service.uploadBuffer(
      'clip.mp4',
      mp4Header,
      'video/mp4',
      'users/user_abc/reels/videos',
    );
    try {
      const validVideo = await service.verifyOwnedStoryMediaFile({
        mediaUrl: uploaded.publicUrl,
        mediaPath: uploaded.fileKey,
        mediaType: 'VIDEO',
        mediaMimeType: 'video/mp4',
        mediaSize: uploaded.size,
        userId: 'user_abc',
      });
      expect(validVideo.valid).toBe(true);

      // Type mismatch: declaring IMAGE on a real MP4 file fails
      const mismatch = await service.verifyOwnedMediaFile({
        mediaUrl: uploaded.publicUrl,
        mediaPath: uploaded.fileKey,
        mediaType: 'IMAGE',
        userId: 'user_abc',
      });
      expect(mismatch.valid).toBe(false);
    } finally {
      await service.deleteFile(uploaded.fileKey);
    }

    // Missing file on local disk & failing S3 HeadObject is rejected
    const sendSpy = jest.spyOn(service.getClient() as any, 'send');
    sendSpy.mockRejectedValueOnce(new Error('NoSuchKey'));
    const missing = await service.verifyOwnedMediaFile({
      mediaUrl: 'http://localhost:4000/api/storage/files/users/user_abc/posts/images/missing.jpg',
      mediaType: 'IMAGE',
      userId: 'user_abc',
    });
    expect(missing.valid).toBe(false);

    // Mocked S3 object passes HeadObject + ranged GetObject magic-byte check
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    sendSpy
      .mockResolvedValueOnce({ ContentLength: 2048, ContentType: 'image/png' })
      .mockResolvedValueOnce({ Body: pngHeader });
    const s3Valid = await service.verifyOwnedMediaFile({
      mediaUrl: 'http://localhost:9000/social-media-assets/users/user_abc/posts/images/s3.png',
      mediaType: 'IMAGE',
      mediaMimeType: 'image/png',
      userId: 'user_abc',
    });
    expect(s3Valid.valid).toBe(true);
    sendSpy.mockRestore();
  });

  it('supports purpose=post and purpose=reel on uploadDirect and presigned-url', async () => {
    const mp4Header = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
    ]);
    const reelUpload = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'reel.mp4', mimetype: 'video/mp4', buffer: mp4Header },
      'reel',
    );
    expect(reelUpload.success).toBe(true);
    expect(reelUpload.data?.fileKey).toMatch(/^users\/user_abc\/reels\/videos\//);
    if (reelUpload.data?.fileKey) {
      await service.deleteFile(reelUpload.data.fileKey);
    }

    const jpegHeader = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
    const reelImageRejected = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'photo.jpg', mimetype: 'image/jpeg', buffer: jpegHeader },
      'reel',
    );
    expect(reelImageRejected.success).toBe(false);
    expect(reelImageRejected.error?.code).toBe('UNSUPPORTED_MIME_TYPE');

    const postPresign = await controller.generatePresignedUploadUrl(
      { id: 'user_abc' },
      {
        filename: 'big.mp4',
        contentType: 'video/mp4',
        fileSize: 100 * 1024 * 1024,
        purpose: 'post',
      },
    );
    expect(postPresign.success).toBe(true);
    expect(postPresign.data?.fileKey).toMatch(/^users\/user_abc\/posts\/videos\//);

    const overMaxPresign = await controller.generatePresignedUploadUrl(
      { id: 'user_abc' },
      {
        filename: 'huge.mp4',
        contentType: 'video/mp4',
        fileSize: 130 * 1024 * 1024,
        purpose: 'reel',
      },
    );
    expect(overMaxPresign.success).toBe(false);
    expect(overMaxPresign.error?.code).toBe('FILE_TOO_LARGE');
  });

  it('resolves LOCAL_STORAGE_DIR identically regardless of process.cwd()', () => {
    const monorepoRoot = path.resolve(__dirname, '../../../..');
    const fromRoot = resolveLocalStorageDir(undefined, monorepoRoot);
    const fromApi = resolveLocalStorageDir(undefined, path.join(monorepoRoot, 'apps', 'api'));
    const fromWorker = resolveLocalStorageDir(undefined, path.join(monorepoRoot, 'apps', 'worker'));
    expect(fromApi).toBe(fromRoot);
    expect(fromWorker).toBe(fromRoot);
  });

  it('compiles StorageModule with AuthGuard dependencies resolved via AuthModule', async () => {
    @Global()
    @Module({
      providers: [
        { provide: ConfigService, useValue: mockConfigService },
        { provide: PrismaService, useValue: {} },
      ],
      exports: [ConfigService, PrismaService],
    })
    class MockGlobalModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [MockGlobalModule, StorageModule],
    }).compile();

    expect(moduleRef.get(StorageController)).toBeInstanceOf(StorageController);
    expect(moduleRef.get(AuthGuard)).toBeInstanceOf(AuthGuard);
    await moduleRef.close();
  });

  it('accepts recorded story videos when busboy falls back to text/plain or video/x-matroska, while rejecting invalid text/plain', async () => {
    const mp4Header = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webmHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

    const mp4Fallback = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'story.mp4', mimetype: 'text/plain', buffer: mp4Header },
      'story',
    );
    expect(mp4Fallback.success).toBe(true);
    expect(mp4Fallback.data?.mimetype).toBe('video/mp4');
    if (mp4Fallback.data?.fileKey) {
      await service.deleteFile(mp4Fallback.data.fileKey);
    }

    const matroskaFallback = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'story.webm', mimetype: 'video/x-matroska', buffer: webmHeader },
      'story',
    );
    expect(matroskaFallback.success).toBe(true);
    expect(matroskaFallback.data?.mimetype).toBe('video/webm');
    if (matroskaFallback.data?.fileKey) {
      await service.deleteFile(matroskaFallback.data.fileKey);
    }

    const actualText = await controller.uploadDirect(
      { id: 'user_abc' },
      { originalname: 'notes.txt', mimetype: 'text/plain', buffer: Buffer.from('just plain text') },
      'story',
    );
    expect(actualText.success).toBe(false);
    expect(actualText.error?.code).toBe('UNSUPPORTED_MIME_TYPE');
  });
});
