import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Optional, Post, Query, UseGuards } from '@nestjs/common';
import { dynamicFeedRequestSchema } from '@social/validation';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FeedResponseDto, SuggestedAccountDto } from '@social/types';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { FeedService } from './feed.service';
import { RecommendationService } from './recommendation.service';
import { FeedQueryDto } from './dto/feed-query.dto';
import { FeedResponseSwaggerDto } from './dto/feed-response.dto';

@ApiTags('feed')
@Controller('feed')
export class FeedController {
  constructor(
    private readonly feedService: FeedService,
    @Optional() private readonly recommendationService?: RecommendationService,
  ) {}

  @Post('interests')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Save initial onboarding topic preferences for personalized For You feed',
  })
  async saveOnboardingInterests(
    @CurrentUser() user: any,
    @Body() body: { topicIds?: string[] },
  ): Promise<{ saved: number }> {
    const topicIds = Array.isArray(body?.topicIds) ? body.topicIds : [];
    if (!this.recommendationService) return { saved: 0 };
    return this.recommendationService.saveOnboardingInterests(user.id, topicIds);
  }

  @Get('suggestions')
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get suggested accounts based on friends of friends and shared interests',
  })
  @ApiQuery({ name: 'limit', required: false, example: 8 })
  async getSuggestions(
    @Query('limit') limitRaw?: string,
    @CurrentUser() user?: any,
  ): Promise<SuggestedAccountDto[]> {
    const parsedLimit = limitRaw ? Number(limitRaw) : 8;
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(Math.floor(parsedLimit), 1), 20) : 8;
    return this.feedService.getSuggestions(user?.id, limit);
  }

  @Post('next')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Fetch the next dynamically adapted recommendation batch while scrolling',
  })
  async getNextBatch(
    @Body() body: unknown,
    @CurrentUser() user: any,
  ) {
    const parsed = dynamicFeedRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'feed'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.feedService.getNextFeedBatch(parsed.data, user.id);
  }

  @Get()
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get mixed home feed (for-you or following), cursor paginated',
  })
  @ApiQuery({ name: 'tab', required: false, enum: ['for-you', 'following'] })
  @ApiQuery({
    name: 'type',
    required: false,
    enum: ['ALL', 'MEDIA', 'REEL', 'TEXT', 'POLL'],
  })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, example: 15 })
  @ApiResponse({ status: 200, type: FeedResponseSwaggerDto })
  @ApiResponse({ status: 401, description: 'tab=following requires authentication' })
  async getFeed(
    @Query() query: FeedQueryDto,
    @CurrentUser() user?: any,
  ): Promise<FeedResponseDto> {
    return this.feedService.getFeed(query, user?.id);
  }
}
