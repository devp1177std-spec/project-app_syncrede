import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import * as fs from 'fs';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthService } from '../auth/auth.service';
import { StorageService } from '../storage/storage.service';
import { ChatPollService } from './chat-poll.service';
import {
  sanitizeDownloadFilename,
  verifyAttachmentSignature,
} from './chat-attachment.util';
import {
  CreateMessageRequestDto,
  MarkConversationReadDto,
  SendDirectMessageDto,
  ShareContentToChatDto,
  VoteChatPollDto,
} from './dto/messages.dto';
import { MessagesService } from './messages.service';

@ApiTags('messages')
@Controller('messages')
export class MessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly chatPollService: ChatPollService,
    private readonly storageService: StorageService,
    private readonly authService: AuthService,
  ) {}

  @Post('requests')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Send a message request to another user' })
  async sendRequest(@CurrentUser() user: any, @Body() body: CreateMessageRequestDto) {
    return this.messagesService.sendRequest(user.id, body.recipientId);
  }

  @Get('requests/pending')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List pending incoming message requests for the current user' })
  async getPendingRequests(@CurrentUser() user: any) {
    return this.messagesService.getPendingRequests(user.id);
  }

  @Get('requests/status/:targetUserId')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get message request / chat status between current user and target user' })
  async getStatusWithUser(
    @CurrentUser() user: any,
    @Param('targetUserId') targetUserId: string,
  ) {
    return this.messagesService.getStatusWithUser(user.id, targetUserId);
  }

  @Post('requests/:id/accept')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a pending message request and initialize the conversation' })
  async acceptRequest(@CurrentUser() user: any, @Param('id') id: string) {
    return this.messagesService.acceptRequest(id, user.id);
  }

  @Post('requests/:id/reject')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a pending message request' })
  async rejectRequest(@CurrentUser() user: any, @Param('id') id: string) {
    return this.messagesService.rejectRequest(id, user.id);
  }

  @Get('conversations')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List accepted direct conversations for the current user' })
  async getConversations(@CurrentUser() user: any) {
    return this.messagesService.getConversations(user.id);
  }

  @Get('conversations/:id/messages')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List messages in a direct conversation' })
  async getMessages(@CurrentUser() user: any, @Param('id') id: string) {
    return this.messagesService.getMessages(id, user.id);
  }

  @Post('share')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Share a post or reel to one or more existing accepted direct conversations' })
  async sharePost(@CurrentUser() user: any, @Body() body: ShareContentToChatDto) {
    return this.messagesService.sharePostToConversations(user.id, body);
  }

  @Post('conversations/:id/messages')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Send a text, media, document, audio, voice, or poll message in a direct conversation' })
  async sendMessage(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: SendDirectMessageDto,
  ) {
    return this.messagesService.sendMessage(id, user.id, body);
  }

  @Post('conversations/:id/read')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a direct conversation as read for the current user' })
  async markConversationRead(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body?: MarkConversationReadDto,
  ) {
    return this.messagesService.markConversationRead(id, user.id, body);
  }

  @Post('read-all')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark all direct and group conversations as read for the current user' })
  async markAllRead(@CurrentUser() user: any) {
    return this.messagesService.markAllRead(user.id);
  }

  @Get('polls/:pollId')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get a chat poll with live counts and percentages' })
  async getPoll(@CurrentUser() user: any, @Param('pollId') pollId: string) {
    return this.chatPollService.getPollById(pollId, user.id);
  }

  @Post('polls/:pollId/vote')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cast, update, or remove vote(s) in a chat poll' })
  async votePoll(
    @CurrentUser() user: any,
    @Param('pollId') pollId: string,
    @Body() body: VoteChatPollDto,
  ) {
    return this.chatPollService.votePoll(pollId, user.id, body.optionIds);
  }

  @Get('attachments/:id/file')
  @ApiOperation({ summary: 'Stream or download a protected chat attachment (signed URL or Bearer auth)' })
  async getAttachmentFile(
    @Param('id') id: string,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
    @Query('download') download: string | undefined,
    @Req() req: any,
    @Res() res: any,
  ) {
    const hasValidSignature = verifyAttachmentSignature(id, exp, sig);
    let viewerId: string | null = null;

    if (!hasValidSignature) {
      const authHeader = req.headers?.authorization;
      if (typeof authHeader !== 'string' || !authHeader.trim()) {
        throw new UnauthorizedException('Authentication or valid signed URL required');
      }
      const verified = await this.authService.verifyBearerToken(authHeader);
      if (!verified?.user?.id) {
        throw new UnauthorizedException('Invalid authentication token');
      }
      viewerId = verified.user.id;
    }

    const attachment = await this.messagesService.getAttachmentForAccess(id, viewerId);
    if (!attachment) {
      throw new NotFoundException('Attachment not found');
    }

    if (viewerId && !attachment.authorized) {
      throw new ForbiddenException('You are not authorized to access this attachment');
    }

    const safeFileName = sanitizeDownloadFilename(attachment.fileName);
    const isDownload = download === '1' || download === 'true';
    const contentType = attachment.mimeType || 'application/octet-stream';

    const localPath = this.storageService.getLocalFilePath(attachment.storageKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      const fileSize = stat.size;
      const range = req.headers.range;

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      if (isDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      }

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

        if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
          res.setHeader('Content-Range', `bytes */${fileSize}`);
          return res.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE).send();
        }

        const chunksize = end - start + 1;
        res.writeHead(HttpStatus.PARTIAL_CONTENT, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType,
        });
        fs.createReadStream(localPath, { start, end }).pipe(res);
        return;
      }

      res.writeHead(HttpStatus.OK, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(localPath).pipe(res);
      return;
    }

    // Fallback to S3/MinIO
    try {
      const command = new GetObjectCommand({
        Bucket: this.storageService.getBucketName(),
        Key: attachment.storageKey,
      });
      const s3Response = await this.storageService.getClient().send(command);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Type', s3Response.ContentType || contentType);
      if (isDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      }
      return (s3Response.Body as any).pipe(res);
    } catch {
      return res.status(HttpStatus.NOT_FOUND).send('File not found');
    }
  }
}
