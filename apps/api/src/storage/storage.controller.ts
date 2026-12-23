import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiQuery, ApiResponse as SwaggerResponse, ApiTags } from '@nestjs/swagger';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { ApiResponse, PresignedUrlResponse, StorageUploadPurpose, UploadedMediaResponse } from '@social/types';
import * as fs from 'fs';
import * as path from 'path';
import { CreatePresignedUrlDto } from './dto/create-presigned-url.dto';
import {
  StorageService,
  ALLOWED_STORY_IMAGE_MIMES,
  ALLOWED_STORY_VIDEO_MIMES,
  detectImageMimeFromBuffer,
  detectVideoMimeFromBuffer,
  normalizeMimeType,
} from './storage.service';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const PROFILE_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PROFILE_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_STORY_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_DIRECT_VIDEO_SIZE = 50 * 1024 * 1024;
const ALLOWED_PURPOSES = new Set<StorageUploadPurpose>(['avatar', 'cover', 'story', 'post', 'reel']);

function resolveUploadSubfolder(userId: string, mime: string, purpose?: string): string {
  const isVideo = ALLOWED_STORY_VIDEO_MIMES.has(mime);
  switch (purpose) {
    case 'avatar':
      return path.posix.join('users', userId, 'avatars');
    case 'cover':
      return path.posix.join('users', userId, 'covers');
    case 'post':
      return path.posix.join('users', userId, 'posts', isVideo ? 'videos' : 'images');
    case 'reel':
      return path.posix.join('users', userId, 'reels', 'videos');
    case 'story':
    default:
      return path.posix.join('users', userId, 'stories', isVideo ? 'videos' : 'images');
  }
}

@ApiTags('storage')
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presigned-url')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate a presigned upload URL' })
  @SwaggerResponse({
    status: 200,
    description: 'Returns presigned upload URL and file key metadata',
  })
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async generatePresignedUploadUrl(
    @CurrentUser() user: any,
    @Body() dto: CreatePresignedUrlDto,
  ): Promise<ApiResponse<PresignedUrlResponse>> {
    const normalizedMime = normalizeMimeType(dto.contentType);
    if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return {
        success: false,
        error: {
          code: 'UNSUPPORTED_MIME_TYPE',
          message: `Unsupported content type: ${dto.contentType}`,
        },
      };
    }

    if ((dto.purpose === 'avatar' || dto.purpose === 'cover') && !PROFILE_IMAGE_MIME_TYPES.has(normalizedMime)) {
      return {
        success: false,
        error: {
          code: 'UNSUPPORTED_MIME_TYPE',
          message: 'Profile images must be JPEG, PNG, or WebP.',
        },
      };
    }

    if (dto.purpose === 'reel' && !ALLOWED_STORY_VIDEO_MIMES.has(normalizedMime)) {
      return {
        success: false,
        error: {
          code: 'UNSUPPORTED_MIME_TYPE',
          message: 'Reel uploads must be MP4, WebM, or QuickTime MOV videos.',
        },
      };
    }

    const maxAllowed = normalizedMime.startsWith('image/')
      ? MAX_STORY_IMAGE_SIZE
      : this.storageService.getMaxVideoUploadBytes();
    if (dto.fileSize && dto.fileSize > maxAllowed) {
      return {
        success: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: `File exceeds maximum allowed size of ${Math.round(maxAllowed / (1024 * 1024))} MB`,
        },
      };
    }

    const prefix = resolveUploadSubfolder(user.id, normalizedMime, dto.purpose);
    const result = await this.storageService.createPresignedUploadUrl(
      dto.filename,
      normalizedMime,
      3600,
      prefix,
    );

    return {
      success: true,
      data: result,
      meta: {
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('upload')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Upload media directly to persistent local storage' })
  @ApiQuery({ name: 'purpose', required: false, enum: ['avatar', 'cover', 'story', 'post', 'reel'] })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async uploadDirect(
    @CurrentUser() user: any,
    @UploadedFile() file: any,
    @Query('purpose') purpose?: string,
  ): Promise<ApiResponse<UploadedMediaResponse>> {
    if (purpose && !ALLOWED_PURPOSES.has(purpose as StorageUploadPurpose)) {
      return {
        success: false,
        error: {
          code: 'INVALID_PURPOSE',
          message: 'Invalid upload purpose. Allowed: avatar, cover, story, post, reel.',
        },
      };
    }
    if (!file || !file.buffer) {
      return {
        success: false,
        error: {
          code: 'INVALID_FILE',
          message: 'No valid file provided in upload request',
        },
      };
    }

    const mime = normalizeMimeType(file.mimetype);
    const isProfilePurpose = purpose === 'avatar' || purpose === 'cover';

    if (isProfilePurpose) {
      if (!PROFILE_IMAGE_MIME_TYPES.has(mime)) {
        return {
          success: false,
          error: {
            code: 'UNSUPPORTED_MIME_TYPE',
            message: 'Profile images must be JPEG, PNG, or WebP.',
          },
        };
      }
      if (file.buffer.length === 0 || file.buffer.length > MAX_PROFILE_IMAGE_SIZE) {
        return {
          success: false,
          error: {
            code: 'FILE_TOO_LARGE',
            message: 'Profile images must be between 1 byte and 10 MB.',
          },
        };
      }
      if (!detectImageMimeFromBuffer(file.buffer)) {
        return {
          success: false,
          error: {
            code: 'INVALID_IMAGE_CONTENT',
            message: 'Uploaded file is not a valid JPEG, PNG, or WebP image.',
          },
        };
      }
    } else if (purpose === 'reel') {
      if (!ALLOWED_STORY_VIDEO_MIMES.has(mime)) {
        return {
          success: false,
          error: {
            code: 'UNSUPPORTED_MIME_TYPE',
            message: 'Reel uploads must be MP4, WebM, or QuickTime MOV videos.',
          },
        };
      }
      if (file.buffer.length === 0 || file.buffer.length > MAX_DIRECT_VIDEO_SIZE) {
        return {
          success: false,
          error: {
            code: 'FILE_TOO_LARGE',
            message: 'Direct reel videos must be 50 MB or smaller.',
          },
        };
      }
      if (!detectVideoMimeFromBuffer(file.buffer)) {
        return {
          success: false,
          error: {
            code: 'INVALID_VIDEO_CONTENT',
            message: 'Uploaded file content is not a valid MP4, WebM, or MOV video.',
          },
        };
      }
    } else {
      const isAllowedImage = ALLOWED_STORY_IMAGE_MIMES.has(mime);
      const isAllowedVideo = ALLOWED_STORY_VIDEO_MIMES.has(mime);
      const isAllowedAudio = mime === 'audio/mpeg' || mime === 'audio/mp3' || mime === 'audio/wav';

      if (!isAllowedImage && !isAllowedVideo && !isAllowedAudio) {
        return {
          success: false,
          error: {
            code: 'UNSUPPORTED_MIME_TYPE',
            message:
              'Unsupported file type. Upload a photo (JPEG, PNG, WebP, GIF) or video (MP4, WebM, MOV).',
          },
        };
      }

      if (isAllowedImage) {
        if (file.buffer.length === 0 || file.buffer.length > MAX_STORY_IMAGE_SIZE) {
          return {
            success: false,
            error: {
              code: 'FILE_TOO_LARGE',
              message: 'Photos must be 10 MB or smaller.',
            },
          };
        }
        if (!detectImageMimeFromBuffer(file.buffer, true)) {
          return {
            success: false,
            error: {
              code: 'INVALID_IMAGE_CONTENT',
              message: 'Uploaded file content is not a valid JPEG, PNG, WebP, or GIF image.',
            },
          };
        }
      }

      if (isAllowedVideo) {
        if (file.buffer.length === 0 || file.buffer.length > MAX_DIRECT_VIDEO_SIZE) {
          return {
            success: false,
            error: {
              code: 'FILE_TOO_LARGE',
              message: 'Direct videos must be 50 MB or smaller.',
            },
          };
        }
        if (!detectVideoMimeFromBuffer(file.buffer)) {
          return {
            success: false,
            error: {
              code: 'INVALID_VIDEO_CONTENT',
              message: 'Uploaded file content is not a valid MP4, WebM, or MOV video.',
            },
          };
        }
      }
    }

    const subfolder = resolveUploadSubfolder(user.id, mime, purpose);

    const result = await this.storageService.uploadBuffer(
      file.originalname || 'upload.jpg',
      file.buffer,
      mime,
      subfolder,
    );

    return {
      success: true,
      data: result,
      meta: {
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('files/*')
  @ApiOperation({ summary: 'Retrieve and stream uploaded media file with HTTP Range support' })
  async getFile(@Req() req: any, @Res() res: any) {
    const urlParts = req.url.split('/api/storage/files/');
    const fileKey = urlParts[1] ? decodeURIComponent(urlParts[1].split('?')[0]) : '';
    if (!fileKey) {
      return res.status(HttpStatus.NOT_FOUND).send('File not found');
    }

    const localPath = this.storageService.getLocalFilePath(fileKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      const fileSize = stat.size;
      const range = req.headers.range;

      const ext = path.extname(localPath).toLowerCase();
      const contentType = EXTENSION_MIME_MAP[ext] || 'application/octet-stream';

      // Support HTTP Range requests for video and audio streaming
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

        if (start >= fileSize || end >= fileSize) {
          res.setHeader('Content-Range', `bytes */${fileSize}`);
          return res.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE).send();
        }

        const chunksize = end - start + 1;
        const fileStream = fs.createReadStream(localPath, { start, end });
        const headers = {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
        };
        res.writeHead(HttpStatus.PARTIAL_CONTENT, headers);
        fileStream.pipe(res);
        return;
      }

      // Full file stream
      const headers = {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
      };
      res.writeHead(HttpStatus.OK, headers);
      fs.createReadStream(localPath).pipe(res);
      return;
    }

    // Fallback to S3 if not found locally
    try {
      const command = new GetObjectCommand({
        Bucket: this.storageService.getBucketName(),
        Key: fileKey,
      });
      const s3Response = await this.storageService.getClient().send(command);
      if (s3Response.ContentType) {
        res.setHeader('Content-Type', s3Response.ContentType);
      }
      return (s3Response.Body as any).pipe(res);
    } catch {
      return res.status(HttpStatus.NOT_FOUND).send('File not found');
    }
  }

  @Delete('files/*')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Delete uploaded media file from local storage' })
  async deleteFile(@CurrentUser() user: any, @Req() req: any, @Res() res: any) {
    const urlParts = req.url.split('/api/storage/files/');
    const fileKey = urlParts[1] ? decodeURIComponent(urlParts[1].split('?')[0]) : '';
    if (!fileKey) {
      return res.status(HttpStatus.BAD_REQUEST).json({ success: false, message: 'Missing fileKey' });
    }
    if (fileKey.startsWith('users/') && !fileKey.startsWith(`users/${user.id}/`)) {
      return res.status(HttpStatus.FORBIDDEN).json({ success: false, message: 'Forbidden' });
    }

    const deleted = await this.storageService.deleteFile(fileKey);
    return res.status(HttpStatus.OK).json({ success: deleted, fileKey });
  }
}
