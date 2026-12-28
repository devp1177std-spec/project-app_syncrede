import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { deleteStoredMediaObject, normalizeStorageKey } from '@social/database';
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

export const ALLOWED_CHAT_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
]);

export const ALLOWED_CHAT_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
]);

export const ALLOWED_CHAT_DOCUMENT_EXTS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
]);

export const ALLOWED_CHAT_AUDIO_EXTS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.webm',
  '.m4a',
  '.mp4',
  '.aac',
]);

export const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_CHAT_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_CHAT_VOICE_BYTES = 10 * 1024 * 1024;
export const MAX_CHAT_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_CHAT_VIDEO_BYTES = 50 * 1024 * 1024;

export function detectDocumentMimeFromBuffer(
  buffer: Buffer,
  declaredMime: string,
  ext: string,
): boolean {
  if (buffer.length < 4) {
    return declaredMime === 'text/plain' && ext === '.txt';
  }
  if (declaredMime === 'application/pdf' || ext === '.pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  // OOXML (.docx, .xlsx, .pptx) are ZIP archives starting with PK\x03\x04
  if (ext === '.docx' || ext === '.xlsx' || ext === '.pptx') {
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
    );
  }
  // Legacy Office (.doc, .xls, .ppt) are OLE2 CFBF starting with D0 CF 11 E0
  if (ext === '.doc' || ext === '.xls' || ext === '.ppt') {
    return (
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0
    );
  }
  // Plain text: disallow obvious binary NUL bytes in prefix
  if (ext === '.txt' || declaredMime === 'text/plain') {
    const sample = buffer.subarray(0, Math.min(buffer.length, 512));
    return !sample.includes(0x00);
  }
  return false;
}

export function detectAudioMimeFromBuffer(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;
  // MP3 with ID3 tag or frame sync
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  // WAV: RIFF....WAVE
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  // OGG: OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  // WebM / EBML
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'audio/webm';
  }
  // MP4 / M4A: ftyp at bytes 4..7
  if (buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'audio/mp4';
  }
  return null;
}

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

  getMaxVideoUploadBytes(): number {
    const mb = Number(this.configService.get<number>('MAX_VIDEO_UPLOAD_MB') ?? 50);
    const safeMb = Number.isFinite(mb) && mb > 0 ? mb : 50;
    return safeMb * 1024 * 1024;
  }

  isS3Configured(): boolean {
    return Boolean(
      this.configService.get<string>('STORAGE_ENDPOINT') ||
        this.configService.get<string>('R2_ACCOUNT_ID'),
    );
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
    await this.deleteFile(fileKey);
  }

  async deleteFile(fileKey: string): Promise<boolean> {
    const res = await deleteStoredMediaObject({
      fileKey,
      baseUploadDir: this.getLocalStorageDir(),
      sendS3Delete: async (normalizedKey) => {
        const command = new DeleteObjectCommand({
          Bucket: this.bucketName,
          Key: normalizedKey,
        });
        await this.s3Client.send(command);
      },
      logger: this.logger,
    });
    return res.deleted;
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

  private async readBodyPrefixBytes(body: unknown, maxBytes = 16): Promise<Buffer> {
    if (!body) return Buffer.alloc(0);
    if (Buffer.isBuffer(body)) return body.subarray(0, maxBytes);
    if (body instanceof Uint8Array) return Buffer.from(body).subarray(0, maxBytes);
    if (typeof (body as any).transformToByteArray === 'function') {
      const bytes = await (body as any).transformToByteArray();
      return Buffer.from(bytes).subarray(0, maxBytes);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
      chunks.push(buf);
      total += buf.length;
      if (total >= maxBytes) break;
    }
    return Buffer.concat(chunks).subarray(0, maxBytes);
  }

  private validateMagicBytesMatchesDeclared(params: {
    header: Buffer;
    isVideo: boolean;
    normalizedMime: string;
    fileKey: string;
  }): { valid: boolean; reason?: string } {
    const { header, isVideo, normalizedMime } = params;
    const detected = isVideo
      ? detectVideoMimeFromBuffer(header)
      : detectImageMimeFromBuffer(header, true);

    if (!detected) {
      return {
        valid: false,
        reason: isVideo
          ? 'Uploaded file content is not a valid MP4, WebM, or MOV video'
          : 'Uploaded file content is not a valid JPEG, PNG, WebP, or GIF image',
      };
    }

    if (normalizedMime) {
      if (isVideo) {
        if (normalizedMime === 'video/webm' && detected !== 'video/webm') {
          return { valid: false, reason: 'Declared video MIME type does not match file content' };
        }
        if (
          (normalizedMime === 'video/mp4' || normalizedMime === 'video/quicktime') &&
          detected !== 'video/mp4'
        ) {
          return { valid: false, reason: 'Declared video MIME type does not match file content' };
        }
      } else if (detected !== normalizedMime) {
        return { valid: false, reason: 'Declared image MIME type does not match file content' };
      }
    }

    return { valid: true };
  }

  async verifyOwnedMediaFile(params: {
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
          reason: 'Media URL must belong to a file uploaded by the authenticated user',
        };
      }
    }

    if (mediaPath) {
      const normalizedPath = normalizeStorageKey(mediaPath);
      if (!normalizedPath || !normalizedPath.startsWith(`users/${userId}/`)) {
        return {
          valid: false,
          fileKey: null,
          reason: 'Media path must be scoped under the authenticated user ID',
        };
      }
      if (fileKey && fileKey !== normalizedPath) {
        return {
          valid: false,
          fileKey: null,
          reason: 'Media URL and path do not match',
        };
      }
      fileKey = fileKey || normalizedPath;
    }

    if (!fileKey) {
      return { valid: true, fileKey: null };
    }

    const normalizedMime = normalizeMimeType(mediaMimeType);
    const isVideo = mediaType === 'VIDEO';
    const maxBytes = isVideo ? this.getMaxVideoUploadBytes() : MAX_STORY_IMAGE_BYTES;

    if (typeof mediaSize === 'number' && (mediaSize <= 0 || mediaSize > maxBytes)) {
      return {
        valid: false,
        fileKey,
        reason: isVideo
          ? `Video size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB`
          : 'Photo size must be between 1 byte and 10 MB',
      };
    }

    if (normalizedMime) {
      const allowedMimes = isVideo ? ALLOWED_STORY_VIDEO_MIMES : ALLOWED_STORY_IMAGE_MIMES;
      if (!allowedMimes.has(normalizedMime)) {
        return {
          valid: false,
          fileKey,
          reason: isVideo
            ? 'Videos must be MP4, WebM, or QuickTime MOV'
            : 'Photos must be JPEG, PNG, WebP, or GIF',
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
          ? 'Invalid video file extension'
          : 'Invalid photo file extension',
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
            ? `Video size must be ${Math.round(maxBytes / (1024 * 1024))} MB or smaller`
            : 'Photo size must be 10 MB or smaller',
        };
      }

      const header = Buffer.alloc(16);
      const fd = fs.openSync(localPath, 'r');
      try {
        fs.readSync(fd, header, 0, 16, 0);
      } finally {
        fs.closeSync(fd);
      }

      const magicCheck = this.validateMagicBytesMatchesDeclared({
        header,
        isVideo,
        normalizedMime,
        fileKey,
      });
      if (!magicCheck.valid) {
        return { valid: false, fileKey, reason: magicCheck.reason };
      }

      return { valid: true, fileKey };
    }

    // Not on local disk: verify existence, size, and magic bytes in S3/MinIO
    try {
      const head = await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: fileKey,
        }),
      );

      const contentLength = Number(head.ContentLength ?? 0);
      if (contentLength <= 0 || contentLength > maxBytes) {
        return {
          valid: false,
          fileKey,
          reason: isVideo
            ? `Video size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB`
            : 'Photo size must be between 1 byte and 10 MB',
        };
      }

      const s3Object = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: fileKey,
          Range: 'bytes=0-15',
        }),
      );
      const header = await this.readBodyPrefixBytes(s3Object.Body, 16);
      const effectiveMime =
        normalizedMime ||
        (head.ContentType && head.ContentType !== 'application/octet-stream'
          ? normalizeMimeType(head.ContentType)
          : '');
      const magicCheck = this.validateMagicBytesMatchesDeclared({
        header,
        isVideo,
        normalizedMime: effectiveMime,
        fileKey,
      });
      if (!magicCheck.valid) {
        return { valid: false, fileKey, reason: magicCheck.reason };
      }

      return { valid: true, fileKey };
    } catch {
      return {
        valid: false,
        fileKey,
        reason: 'Uploaded media file does not exist in storage',
      };
    }
  }

  async verifyOwnedStoryMediaFile(params: {
    mediaUrl?: string | null;
    mediaPath?: string | null;
    mediaType?: 'IMAGE' | 'VIDEO';
    mediaMimeType?: string | null;
    mediaSize?: number | null;
    userId: string;
  }): Promise<{ valid: boolean; fileKey: string | null; reason?: string }> {
    return this.verifyOwnedMediaFile(params);
  }

  async verifyOwnedChatAttachment(params: {
    storageKey: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    userId: string;
    category?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'DOCUMENT';
  }): Promise<{ valid: boolean; storageKey: string | null; reason?: string }> {
    const normalizedKey = normalizeStorageKey(params.storageKey);
    if (!normalizedKey || !normalizedKey.startsWith(`users/${params.userId}/chat/`)) {
      return {
        valid: false,
        storageKey: null,
        reason: 'Attachment must belong to a chat file uploaded by the authenticated user',
      };
    }

    const mime = normalizeMimeType(params.mimeType);
    const ext = path.extname(normalizedKey).toLowerCase();

    const isImage = ALLOWED_STORY_IMAGE_MIMES.has(mime) && ALLOWED_STORY_IMAGE_EXTS.has(ext);
    const isVideo = ALLOWED_STORY_VIDEO_MIMES.has(mime) && ALLOWED_STORY_VIDEO_EXTS.has(ext);
    const isAudio = ALLOWED_CHAT_AUDIO_MIMES.has(mime) && ALLOWED_CHAT_AUDIO_EXTS.has(ext);
    const isDoc = ALLOWED_CHAT_DOCUMENT_MIMES.has(mime) && ALLOWED_CHAT_DOCUMENT_EXTS.has(ext);

    if (!isImage && !isVideo && !isAudio && !isDoc) {
      return {
        valid: false,
        storageKey: normalizedKey,
        reason: `Unsupported chat attachment type (${mime || ext})`,
      };
    }

    const maxBytes = isVideo
      ? MAX_CHAT_VIDEO_BYTES
      : isDoc
        ? MAX_CHAT_DOCUMENT_BYTES
        : isAudio
          ? params.category === 'VOICE'
            ? MAX_CHAT_VOICE_BYTES
            : MAX_CHAT_AUDIO_BYTES
          : MAX_CHAT_IMAGE_BYTES;

    if (params.fileSize <= 0 || params.fileSize > maxBytes) {
      return {
        valid: false,
        storageKey: normalizedKey,
        reason: `Attachment exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
      };
    }

    const localPath = this.getLocalFilePath(normalizedKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      if (stat.size <= 0 || stat.size > maxBytes) {
        return {
          valid: false,
          storageKey: normalizedKey,
          reason: `Stored attachment size exceeds ${Math.round(maxBytes / (1024 * 1024))} MB`,
        };
      }
      return { valid: true, storageKey: normalizedKey };
    }

    // Fallback check in S3/MinIO
    try {
      await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: normalizedKey,
        }),
      );
      return { valid: true, storageKey: normalizedKey };
    } catch {
      return {
        valid: false,
        storageKey: normalizedKey,
        reason: 'Uploaded chat attachment does not exist in storage',
      };
    }
  }
}
