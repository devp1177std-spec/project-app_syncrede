import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiResponse as SwaggerResponse, ApiTags } from '@nestjs/swagger';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { ApiResponse, PresignedUrlResponse, UploadedMediaResponse } from '@social/types';
import * as fs from 'fs';
import * as path from 'path';
import { CreatePresignedUrlDto } from './dto/create-presigned-url.dto';
import { StorageService } from './storage.service';
import { AuthGuard } from '../common/guards/auth.guard';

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

@ApiTags('storage')
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presigned-url')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate a presigned upload URL' })
  @SwaggerResponse({
    status: 200,
    description: 'Returns presigned upload URL and file key metadata',
  })
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async generatePresignedUploadUrl(
    @Body() dto: CreatePresignedUrlDto,
  ): Promise<ApiResponse<PresignedUrlResponse>> {
    const result = await this.storageService.createPresignedUploadUrl(
      dto.filename,
      dto.contentType,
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
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Upload media directly to persistent local storage' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async uploadDirect(
    @UploadedFile() file: any,
  ): Promise<ApiResponse<UploadedMediaResponse>> {
    if (!file || !file.buffer) {
      return {
        success: false,
        error: {
          code: 'INVALID_FILE',
          message: 'No valid file provided in upload request',
        },
      };
    }

    const mime = file.mimetype || 'application/octet-stream';
    if (!ALLOWED_MIME_TYPES.has(mime) && !mime.startsWith('image/') && !mime.startsWith('video/')) {
      return {
        success: false,
        error: {
          code: 'UNSUPPORTED_MIME_TYPE',
          message: `File format ${mime} is not supported. Please upload an image (JPG, PNG, WebP) or video (MP4, WebM).`,
        },
      };
    }

    const subfolder = mime.startsWith('video/') ? 'stories/videos' : 'stories/images';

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
  async deleteFile(@Req() req: any, @Res() res: any) {
    const urlParts = req.url.split('/api/storage/files/');
    const fileKey = urlParts[1] ? decodeURIComponent(urlParts[1].split('?')[0]) : '';
    if (!fileKey) {
      return res.status(HttpStatus.BAD_REQUEST).json({ success: false, message: 'Missing fileKey' });
    }

    const deleted = await this.storageService.deleteFile(fileKey);
    return res.status(HttpStatus.OK).json({ success: deleted, fileKey });
  }
}
