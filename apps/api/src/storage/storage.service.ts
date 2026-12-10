import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PresignedUrlResponse, UploadedMediaResponse } from '@social/types';
import * as fs from 'fs';
import * as path from 'path';
import { LocalStorageProvider } from './providers/local-storage.provider';

const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_STORY_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_STORY_VIDEO_BYTES = 50 * 1024 * 1024;
const ALLOWED_PROFILE_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_STORY_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_STORY_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

export const ALLOWED_STORY_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_STORY_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export function normalizeMimeType(mime?: string | null): string {
  if (!mime) return '';
  return mime.split(';')[0]?.trim().toLowerCase() || '';
}

export function detectImageMimeFromBuffer(
  buffer: Buffer,
  allowGif = false,
): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (allowGif) {
    const header6 = buffer.subarray(0, 6).toString('ascii');
    if (header6 === 'GIF87a' || header6 === 'GIF89a') {
      return 'image/gif';
    }
  }
  return null;
}

export function detectVideoMimeFromBuffer(
  buffer: Buffer,
): 'video/mp4' | 'video/webm' | null {
  if (buffer.length < 12) return null;
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'video/webm';
  }
  // ISO BMFF (MP4 / QuickTime MOV): 'ftyp' at bytes 4..7
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'video/mp4';
  }
  return null;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3Client: S3Client;
  private readonly bucketName: string;
  private readonly publicBaseUrl?: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly localProvider: LocalStorageProvider,
  ) {
    const r2AccountId = this.configService.get<string>('R2_ACCOUNT_ID');
    const endpoint =
      this.configService.get<string>('STORAGE_ENDPOINT') ||
      (r2AccountId ? 'https://' + r2AccountId + '.r2.cloudflarestorage.com' : undefined);

    const region = this.configService.get<string>('STORAGE_REGION', 'auto');
    const accessKeyId =
      this.configService.get<string>('STORAGE_ACCESS_KEY_ID') ||
      this.configService.get<string>('R2_ACCESS_KEY_ID') ||
      'minioadmin';
    const secretAccessKey =
      this.configService.get<string>('STORAGE_SECRET_ACCESS_KEY') ||
      this.configService.get<string>('R2_SECRET_ACCESS_KEY') ||
      'minioadminpassword';

    this.bucketName =
      this.configService.get<string>('STORAGE_BUCKET_NAME') ||
      this.configService.get<string>('R2_BUCKET_NAME') ||
      'social-media-assets';

    this.publicBaseUrl =
      this.configService.get<string>('STORAGE_PUBLIC_URL') ||
      this.configService.get<string>('R2_PUBLIC_URL');

    const forcePathStyle =
      this.configService.get<boolean>('STORAGE_FORCE_PATH_STYLE') ?? true;

    this.s3Client = new S3Client({
      region,
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      forcePathStyle,
    });
  }

  getBucketName(): string {
    return this.bucketName;
  }

  getClient(): S3Client {
    return this.s3Client;
  }

  getLocalStorageDir(): string {
    return this.localProvider.getBaseUploadDir();
  }

  generateFileKey(originalFilename: string, prefix = 'uploads'): string {
    return this.localProvider.generateFileKey(originalFilename, prefix);
  }

  async createPresignedUploadUrl(
    filename: string,
    contentType: string,
    expiresIn = 3600,
    prefix = 'uploads',
  ): Promise<PresignedUrlResponse> {
    const fileKey = this.generateFileKey(filename, prefix);

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
      ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn });

    const publicUrl = this.publicBaseUrl
      ? this.publicBaseUrl + '/' + fileKey
      : uploadUrl.split('?')[0];

    return {
      uploadUrl,
      fileKey,
      publicUrl,
      expiresIn,
    };
  }

  async createPresignedDownloadUrl(fileKey: string, expiresIn = 3600): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
    });

    return getSignedUrl(this.s3Client, command, { expiresIn });
  }

  async deleteObject(fileKey: string): Promise<void> {
    // Delete local copy first
    await this.localProvider.delete(fileKey);

    // Delete S3 copy if available
    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: fileKey,
      });
      await this.s3Client.send(command);
    } catch {
      // S3 deletion failure ignored for local storage
    }
  }

  async deleteFile(fileKey: string): Promise<boolean> {
    return this.localProvider.delete(fileKey);
  }

  async checkHealth(): Promise<boolean> {
    try {
      const command = new HeadBucketCommand({
        Bucket: this.bucketName,
      });
      await this.s3Client.send(command);
      return true;
    } catch {
      return false;
    }
  }

  saveToLocalDisk(fileKey: string, buffer: Buffer): { publicUrl: string; fileKey: string } {
    const dir = path.dirname(fileKey);
    const filename = path.basename(fileKey);
    this.localProvider.uploadBuffer(filename, buffer, 'application/octet-stream', dir);
    const publicUrl = this.localProvider.getPublicUrl(fileKey);
    return { publicUrl, fileKey };
  }

  async uploadBuffer(
    filename: string,
    buffer: Buffer,
    contentType: string,
    prefix = 'uploads',
  ): Promise<UploadedMediaResponse> {
    const result = await this.localProvider.uploadBuffer(filename, buffer, contentType, prefix);
    return {
      publicUrl: result.publicUrl,
      fileKey: result.fileKey,
      filePath: result.filePath,
      mimetype: result.mimetype,
      size: result.size,
    };
  }

  getLocalFilePath(fileKey: string): string | null {
    return this.localProvider.getFilePath(fileKey);
  }

  extractOwnedStorageKey(url: string, userId: string): string | null {
    if (!url || !userId) return null;
    const trimmed = url.trim();
    const apiBase = (this.configService.get<string>('API_URL') || 'http://localhost:4000').replace(/\/$/, '');
    const candidatePrefixes = [
      `${apiBase}/api/storage/files/`,
      '/api/storage/files/',
    ];
    if (this.publicBaseUrl) {
      candidatePrefixes.push(`${this.publicBaseUrl.replace(/\/$/, '')}/`);
    }

    let fileKey: string | null = null;
    for (const prefix of candidatePrefixes) {
      if (trimmed.startsWith(prefix)) {
        fileKey = decodeURIComponent(trimmed.slice(prefix.length).split('?')[0]);
        break;
      }
    }

    if (!fileKey) {
      try {
        const parsed = new URL(trimmed);
        const marker = '/api/storage/files/';
        if (parsed.pathname.startsWith(marker)) {
          const allowedHosts = new Set(['localhost', '127.0.0.1']);
          try {
            allowedHosts.add(new URL(apiBase).hostname);
          } catch {}
          if (allowedHosts.has(parsed.hostname)) {
            fileKey = decodeURIComponent(parsed.pathname.slice(marker.length));
          }
        }
      } catch {
        // Ignore invalid URL
      }
    }

    if (!fileKey) return null;
    const normalized = fileKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.includes('..')) return null;
    if (!normalized.startsWith(`users/${userId}/`)) {
      return null;
    }
    return normalized;
  }

  async verifyOwnedImageFile(
    url: string,
    userId: string,
  ): Promise<{ valid: boolean; fileKey: string | null; reason?: string }> {
    const fileKey = this.extractOwnedStorageKey(url, userId);
    if (!fileKey) {
      return {
        valid: false,
        fileKey: null,
        reason: 'Image URL must belong to a file you uploaded to our storage',
      };
    }

    const ext = path.extname(fileKey).toLowerCase();
    if (!ALLOWED_PROFILE_IMAGE_EXTS.has(ext)) {
      return {
        valid: false,
        fileKey,
        reason: 'Only JPEG, PNG, and WebP images are allowed',
      };
    }

    const localPath = this.getLocalFilePath(fileKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      if (stat.size <= 0 || stat.size > MAX_PROFILE_IMAGE_BYTES) {
        return {
          valid: false,
          fileKey,
          reason: 'Image size must be between 1 byte and 10 MB',
        };
      }
      const header = Buffer.alloc(12);
      const fd = fs.openSync(localPath, 'r');
      try {
        fs.readSync(fd, header, 0, 12, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (!detectImageMimeFromBuffer(header)) {
        return {
          valid: false,
          fileKey,
          reason: 'Uploaded file content is not a valid JPEG, PNG, or WebP image',
        };
      }
    }

    return { valid: true, fileKey };
  }

  async deleteOwnedFileByUrl(url: string, userId: string): Promise<boolean> {
    const fileKey = this.extractOwnedStorageKey(url, userId);
    if (!fileKey) return false;
    await this.deleteObject(fileKey);
    return true;
  }

  async verifyOwnedMediaFile(params: {
    mediaUrl?: string | null;
    mediaPath?: string | null;
    mediaType?: 'IMAGE' | 'VIDEO';
    mediaMimeType?: string | null;
    mediaSize?: number | null;
    userId: string;
  }): Promise<{ valid: boolean; fileKey: string | null; reason?: string }> {
    return this.verifyOwnedStoryMediaFile(params);
  }

  async verifyOwnedStoryMediaFile(params: {
    mediaUrl?: string | null;
    mediaPath?: string | null;
    mediaType?: 'IMAGE' | 'VIDEO';
    mediaMimeType?: string | null;
    mediaSize?: number | null;
    userId: string;
  }): Promise<{ valid: boolean; fileKey: string | null; reason?: string }> {
    const { mediaUrl, mediaPath, mediaType = 'IMAGE', mediaMimeType, mediaSize, userId } = params;

    let fileKey: string | null = null;
    if (mediaUrl) {
      fileKey = this.extractOwnedStorageKey(mediaUrl, userId);
      if (!fileKey) {
        return {
          valid: false,
          fileKey: null,
          reason: 'Story media URL must belong to a file uploaded by the authenticated user',
        };
      }
    }

    if (mediaPath) {
      const normalizedPath = mediaPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (normalizedPath.includes('..') || !normalizedPath.startsWith(`users/${userId}/`)) {
        return {
          valid: false,
          fileKey: null,
          reason: 'Story mediaPath must be scoped under the authenticated user ID',
        };
      }
      if (fileKey && fileKey !== normalizedPath) {
        return {
          valid: false,
          fileKey: null,
          reason: 'Story mediaUrl and mediaPath do not match',
        };
      }
      fileKey = fileKey || normalizedPath;
    }

    if (!fileKey) {
      return { valid: true, fileKey: null };
    }

    const normalizedMime = normalizeMimeType(mediaMimeType);
    const isVideo = mediaType === 'VIDEO';
    const maxBytes = isVideo ? MAX_STORY_VIDEO_BYTES : MAX_STORY_IMAGE_BYTES;

    if (typeof mediaSize === 'number' && (mediaSize <= 0 || mediaSize > maxBytes)) {
      return {
        valid: false,
        fileKey,
        reason: isVideo
          ? 'Story video size must be between 1 byte and 50 MB'
          : 'Story photo size must be between 1 byte and 10 MB',
      };
    }

    if (normalizedMime) {
      const allowedMimes = isVideo ? ALLOWED_STORY_VIDEO_MIMES : ALLOWED_STORY_IMAGE_MIMES;
      if (!allowedMimes.has(normalizedMime)) {
        return {
          valid: false,
          fileKey,
          reason: isVideo
            ? 'Story videos must be MP4, WebM, or QuickTime MOV'
            : 'Story photos must be JPEG, PNG, WebP, or GIF',
        };
      }
    }

    const ext = path.extname(fileKey).toLowerCase();
    const allowedExts = isVideo ? ALLOWED_STORY_VIDEO_EXTS : ALLOWED_STORY_IMAGE_EXTS;
    if (!allowedExts.has(ext)) {
      return {
        valid: false,
        fileKey,
        reason: isVideo
          ? 'Invalid story video file extension'
          : 'Invalid story photo file extension',
      };
    }

    const localPath = this.getLocalFilePath(fileKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      if (stat.size <= 0 || stat.size > maxBytes) {
        return {
          valid: false,
          fileKey,
          reason: isVideo
            ? 'Story video size must be 50 MB or smaller'
            : 'Story photo size must be 10 MB or smaller',
        };
      }

      const header = Buffer.alloc(12);
      const fd = fs.openSync(localPath, 'r');
      try {
        fs.readSync(fd, header, 0, 12, 0);
      } finally {
        fs.closeSync(fd);
      }

      const detected = isVideo
        ? detectVideoMimeFromBuffer(header)
        : detectImageMimeFromBuffer(header, true);
      if (!detected) {
        return {
          valid: false,
          fileKey,
          reason: isVideo
            ? 'Uploaded file content is not a valid MP4, WebM, or MOV video'
            : 'Uploaded file content is not a valid JPEG, PNG, WebP, or GIF image',
        };
      }
    }

    return { valid: true, fileKey };
  }
}
