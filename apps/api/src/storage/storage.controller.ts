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
  ALLOWED_CHAT_AUDIO_MIMES,
  ALLOWED_CHAT_DOCUMENT_MIMES,
  ALLOWED_CHAT_DOCUMENT_EXTS,
  ALLOWED_CHAT_AUDIO_EXTS,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_AUDIO_BYTES,
  MAX_CHAT_DOCUMENT_BYTES,
  MAX_CHAT_VIDEO_BYTES,
  detectImageMimeFromBuffer,
  detectVideoMimeFromBuffer,
  detectAudioMimeFromBuffer,
  detectDocumentMimeFromBuffer,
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
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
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
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
};

const PROFILE_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PROFILE_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_STORY_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_DIRECT_VIDEO_SIZE = 50 * 1024 * 1024;
const ALLOWED_PURPOSES = new Set<StorageUploadPurpose>(['avatar', 'cover', 'story', 'post', 'reel', 'chat']);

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
    case 'chat': {
      if (ALLOWED_STORY_IMAGE_MIMES.has(mime)) return path.posix.join('users', userId, 'chat', 'images');
      if (ALLOWED_STORY_VIDEO_MIMES.has(mime)) return path.posix.join('users', userId, 'chat', 'videos');
      if (ALLOWED_CHAT_AUDIO_MIMES.has(mime)) return path.posix.join('users', userId, 'chat', 'audio');
      return path.posix.join('users', userId, 'chat', 'documents');
    }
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
  @ApiQuery({ name: 'purpose', required: false, enum: ['avatar', 'cover', 'story', 'post', 'reel', 'chat'] })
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
          message: 'Invalid upload purpose. Allowed: avatar, cover, story, post, reel, chat.',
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

    let mime = normalizeMimeType(file.mimetype);
    const isProfilePurpose = purpose === 'avatar' || purpose === 'cover';

    // Busboy/multer falls back to text/plain when multipart Content-Type has unquoted
    // codec parameters with commas (e.g. video/mp4;codecs=avc1,mp4a.40.2), and some
    // MediaRecorder implementations emit video/x-matroska for WebM/EBML streams.
    if (
      !mime ||
      mime === 'text/plain' ||
      mime === 'application/octet-stream' ||
      mime === 'video/x-matroska'
    ) {
      const detectedVideo = detectVideoMimeFromBuffer(file.buffer);
      const detectedImage =
        !detectedVideo && mime !== 'video/x-matroska'
          ? detectImageMimeFromBuffer(file.buffer, !isProfilePurpose)
          : null;
      if (detectedVideo) {
        mime = detectedVideo;
      } else if (detectedImage) {
        mime = detectedImage;
      }
    }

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
    } else if (purpose === 'chat') {
      const ext = path.extname(file.originalname || '').toLowerCase();
      // Preserve audio/webm when MediaRecorder emits video/webm or audio/webm for voice notes
      if (mime === 'video/webm' && (ext === '.webm' || ext === '.weba') && (file.originalname || '').toLowerCase().includes('voice')) {
        mime = 'audio/webm';
      }
      if (!mime || mime === 'application/octet-stream') {
        mime = EXTENSION_MIME_MAP[ext] || mime;
      }

      const isImage = ALLOWED_STORY_IMAGE_MIMES.has(mime);
      const isVideo = ALLOWED_STORY_VIDEO_MIMES.has(mime);
      const isAudio = ALLOWED_CHAT_AUDIO_MIMES.has(mime);
      const isDoc = ALLOWED_CHAT_DOCUMENT_MIMES.has(mime);

      if (!isImage && !isVideo && !isAudio && !isDoc) {
        return {
          success: false,
          error: {
            code: 'UNSUPPORTED_MIME_TYPE',
            message: 'Unsupported chat file type. Allowed: images, videos, audio, PDF, and Office/text documents.',
          },
        };
      }

      if (isImage) {
        if (file.buffer.length === 0 || file.buffer.length > MAX_CHAT_IMAGE_BYTES) {
          return {
            success: false,
            error: { code: 'FILE_TOO_LARGE', message: 'Chat images must be 10 MB or smaller.' },
          };
        }
        if (!detectImageMimeFromBuffer(file.buffer, true)) {
          return {
            success: false,
            error: { code: 'INVALID_IMAGE_CONTENT', message: 'Uploaded file is not a valid image.' },
          };
        }
      } else if (isVideo) {
        if (file.buffer.length === 0 || file.buffer.length > MAX_CHAT_VIDEO_BYTES) {
          return {
            success: false,
            error: { code: 'FILE_TOO_LARGE', message: 'Chat videos must be 50 MB or smaller.' },
          };
        }
        if (!detectVideoMimeFromBuffer(file.buffer)) {
          return {
            success: false,
            error: { code: 'INVALID_VIDEO_CONTENT', message: 'Uploaded file is not a valid video.' },
          };
        }
      } else if (isAudio) {
        if (!ALLOWED_CHAT_AUDIO_EXTS.has(ext) && ext !== '') {
          return {
            success: false,
            error: { code: 'UNSUPPORTED_MIME_TYPE', message: 'Unsupported audio file extension.' },
          };
        }
        if (file.buffer.length === 0 || file.buffer.length > MAX_CHAT_AUDIO_BYTES) {
          return {
            success: false,
            error: { code: 'FILE_TOO_LARGE', message: 'Audio files must be 25 MB or smaller.' },
          };
        }
        if (!detectAudioMimeFromBuffer(file.buffer) && mime !== 'audio/aac' && mime !== 'audio/x-m4a' && mime !== 'audio/m4a') {
          return {
            success: false,
            error: { code: 'INVALID_AUDIO_CONTENT', message: 'Uploaded file content is not a valid audio stream.' },
          };
        }
      } else if (isDoc) {
        if (!ALLOWED_CHAT_DOCUMENT_EXTS.has(ext)) {
          return {
            success: false,
            error: { code: 'UNSUPPORTED_MIME_TYPE', message: 'Unsupported document file extension.' },
          };
        }
        if (file.buffer.length === 0 || file.buffer.length > MAX_CHAT_DOCUMENT_BYTES) {
          return {
            success: false,
            error: { code: 'FILE_TOO_LARGE', message: 'Documents must be 25 MB or smaller.' },
          };
        }
        if (!detectDocumentMimeFromBuffer(file.buffer, mime, ext)) {
          return {
            success: false,
            error: { code: 'INVALID_DOCUMENT_CONTENT', message: 'Uploaded file content does not match its document format.' },
          };
        }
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

    // Chat attachments are private and must only be accessed through the authorized
    // GET /api/messages/attachments/:id/file endpoint.
    const normalizedCheck = fileKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (/^users\/[^/]+\/chat\//i.test(normalizedCheck) || normalizedCheck.includes('/chat/')) {
      return res.status(HttpStatus.FORBIDDEN).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Private chat attachments require authorized access via the chat attachments endpoint.',
        },
      });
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
