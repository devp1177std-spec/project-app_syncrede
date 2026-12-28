import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type {
  LiveCommentDto,
  LiveSessionDto,
  LiveTokenResponseDto,
  StartLiveResponseDto,
} from '@social/types';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { LiveService } from './live.service';
import {
  CreateLiveCommentDto,
  EndLiveDto,
  GetLiveCommentsQueryDto,
  LiveCommentResponseSwaggerDto,
  LiveSessionResponseDto,
  LiveTokenResponseSwaggerDto,
  StartLiveDto,
  StartLiveResponseSwaggerDto,
} from './dto/live.dto';

@ApiTags('live')
@Controller('live')
export class LiveController {
  constructor(private readonly liveService: LiveService) {}

  @Get('active')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({ summary: 'List active LIVE sessions for the Live Now strip' })
  @ApiResponse({ status: 200, type: [LiveSessionResponseDto] })
  async getActiveLives(@CurrentUser() user?: any): Promise<LiveSessionDto[]> {
    return this.liveService.getActiveLives(user?.id);
  }

  @Post('start')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Start a new live streaming session' })
  @ApiResponse({ status: 201, type: StartLiveResponseSwaggerDto })
  async startLive(
    @CurrentUser() user: any,
    @Body() dto: StartLiveDto,
  ): Promise<StartLiveResponseDto> {
    return this.liveService.startLive(user.id, dto);
  }

  @Get(':id')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({ summary: 'Get a live session by ID' })
  @ApiParam({ name: 'id', description: 'Live session ID' })
  @ApiResponse({ status: 200, type: LiveSessionResponseDto })
  async getLiveById(
    @Param('id') liveId: string,
    @CurrentUser() user?: any,
  ): Promise<LiveSessionDto> {
    return this.liveService.getLiveById(liveId, user?.id);
  }

  @Post(':id/end')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'End an active live session (host or admin)' })
  @ApiParam({ name: 'id', description: 'Live session ID' })
  @ApiResponse({ status: 200, type: LiveSessionResponseDto })
  async endLive(
    @Param('id') liveId: string,
    @CurrentUser() user: any,
    @Body() dto?: EndLiveDto,
  ): Promise<LiveSessionDto> {
    return this.liveService.endLive(liveId, user.id, user.role, dto);
  }

  @Post(':id/token')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Issue a viewer media token for an active live session' })
  @ApiParam({ name: 'id', description: 'Live session ID' })
  @ApiResponse({ status: 200, type: LiveTokenResponseSwaggerDto })
  async issueViewerToken(
    @Param('id') liveId: string,
    @CurrentUser() user: any,
  ): Promise<LiveTokenResponseDto> {
    return this.liveService.issueViewerToken(liveId, user.id);
  }

  @Get(':id/comments')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({ summary: 'List recent live comments for a live session' })
  @ApiParam({ name: 'id', description: 'Live session ID' })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiResponse({ status: 200, type: [LiveCommentResponseSwaggerDto] })
  async getComments(
    @Param('id') liveId: string,
    @Query() query: GetLiveCommentsQueryDto,
    @CurrentUser() user?: any,
  ): Promise<LiveCommentDto[]> {
    return this.liveService.getComments(liveId, query.limit, user?.id);
  }

  @Post(':id/comments')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Post a live comment (rate-limited, broadcast via Socket.IO)' })
  @ApiParam({ name: 'id', description: 'Live session ID' })
  @ApiResponse({ status: 201, type: LiveCommentResponseSwaggerDto })
  async postComment(
    @Param('id') liveId: string,
    @CurrentUser() user: any,
    @Body() dto: CreateLiveCommentDto,
  ): Promise<LiveCommentDto> {
    return this.liveService.postCommentViaRest(liveId, user.id, dto.text);
  }
}
