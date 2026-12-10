import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FeedResponseDto } from '@social/types';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { FeedService } from './feed.service';
import { FeedQueryDto } from './dto/feed-query.dto';
import { FeedResponseSwaggerDto } from './dto/feed-response.dto';

@ApiTags('feed')
@Controller('feed')
export class FeedController {
  constructor(private readonly feedService: FeedService) {}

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
