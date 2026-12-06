import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { IStorageProvider, UploadedFileResult } from '../storage-provider.interface';

@Injectable()
export class LocalStorageProvider implements IStorageProvider {
  private readonly logger = new Logger(LocalStorageProvider.name);
  private readonly baseUploadDir: string;
  private readonly apiBaseUrl: string;

  constructor(private readonly configService: ConfigService) {
    const configuredDir = this.configService.get<string>('LOCAL_STORAGE_DIR');
    if (configuredDir) {
      this.baseUploadDir = path.resolve(configuredDir);
    } else {
      // Find workspace root uploads folder or fallback to apps/api/uploads
      const rootUploads = path.resolve(process.cwd(), 'uploads');
      const apiUploads = path.resolve(process.cwd(), 'apps', 'api', 'uploads');
      
      if (fs.existsSync(rootUploads)) {
        this.baseUploadDir = rootUploads;
      } else if (fs.existsSync(path.resolve(process.cwd(), '..', '..', 'uploads'))) {
        this.baseUploadDir = path.resolve(process.cwd(), '..', '..', 'uploads');
      } else {
        this.baseUploadDir = rootUploads;
      }
    }

    if (!fs.existsSync(this.baseUploadDir)) {
      fs.mkdirSync(this.baseUploadDir, { recursive: true });
    }

    const apiUrl = this.configService.get<string>('API_URL') || 'http://localhost:4000';
    this.apiBaseUrl = apiUrl.replace(/\/$/, '');
    this.logger.log(`LocalStorageProvider initialized. Storing files at: ${this.baseUploadDir}`);
  }

  getBaseUploadDir(): string {
    return this.baseUploadDir;
  }

  generateFileKey(originalFilename: string, subfolder = 'uploads'): string {
    const timestamp = Date.now();
    const randomHex = crypto.randomBytes(6).toString('hex');
    const sanitizedName = originalFilename.replace(/[^a-zA-Z0-9.-]/g, '_');
    return `${subfolder}/${timestamp}-${randomHex}-${sanitizedName}`;
  }

  getPublicUrl(fileKey: string): string {
    return `${this.apiBaseUrl}/api/storage/files/${fileKey}`;
  }

  async upload(
    file: { originalname: string; buffer: Buffer; mimetype: string; size: number },
    subfolder = 'uploads',
  ): Promise<UploadedFileResult> {
    return this.uploadBuffer(file.originalname, file.buffer, file.mimetype, subfolder);
  }

  async uploadBuffer(
    filename: string,
    buffer: Buffer,
    mimetype: string,
    subfolder = 'uploads',
  ): Promise<UploadedFileResult> {
    const fileKey = this.generateFileKey(filename, subfolder);
    const fullPath = path.join(this.baseUploadDir, fileKey);
    const dir = path.dirname(fullPath);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(fullPath, buffer);

    const publicUrl = this.getPublicUrl(fileKey);
    return {
      fileKey,
      filePath: fileKey,
      publicUrl,
      mimetype,
      size: buffer.length,
    };
  }

  getFilePath(fileKey: string): string | null {
    // Sanitize path against traversal attacks
    const sanitizedKey = path.normalize(fileKey).replace(/^(\.\.[\/\\])+/, '');
    const fullPath = path.join(this.baseUploadDir, sanitizedKey);

    // Verify target path remains within baseUploadDir
    const relative = path.relative(this.baseUploadDir, fullPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      this.logger.warn(`Potential path traversal attempt detected for fileKey: ${fileKey}`);
      return null;
    }

    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return fullPath;
    }

    return null;
  }

  async delete(fileKey: string): Promise<boolean> {
    const filePath = this.getFilePath(fileKey);
    if (!filePath) {
      return false;
    }

    try {
      fs.unlinkSync(filePath);
      this.logger.log(`Deleted local file: ${filePath}`);
      return true;
    } catch (err: any) {
      this.logger.error(`Failed to delete local file ${filePath}: ${err.message}`);
      return false;
    }
  }
}

