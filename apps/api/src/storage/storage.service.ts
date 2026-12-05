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
import * as path from 'path';
import { LocalStorageProvider } from './providers/local-storage.provider';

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
  ): Promise<PresignedUrlResponse> {
    const fileKey = this.generateFileKey(filename);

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
}
