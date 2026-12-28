import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { adminExhaustionAlertsQuerySchema } from '@social/validation';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AdminAnalyticsService } from './admin-analytics.service';

@ApiTags('admin-analytics')
@Controller('admin/analytics')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
@ApiBearerAuth()
export class AdminAnalyticsController {
  constructor(private readonly analyticsService: AdminAnalyticsService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Recommendation analytics overview KPIs' })
  async getOverview(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getOverview(from, to);
  }

  @Get('feed-comparison')
  @ApiOperation({ summary: 'Compare For You vs Following feed engagement' })
  async getFeedComparison(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getFeedComparison(from, to);
  }

  @Get('content')
  @ApiOperation({ summary: 'Top topics, posts, creators, and untagged posts' })
  async getContentStats(
    @Query('page') pageRaw?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const page = pageRaw ? Number(pageRaw) : 1;
    const limit = limitRaw ? Number(limitRaw) : 12;
    return this.analyticsService.getContentStats(
      Number.isFinite(page) ? page : 1,
      Number.isFinite(limit) ? limit : 12,
    );
  }

  @Patch('posts/:id/topics')
  @ApiOperation({ summary: 'Edit topics assigned to a post (admin)' })
  async updatePostTopics(
    @CurrentUser() admin: any,
    @Param('id') postId: string,
    @Body() body: { topicIds?: string[] },
  ) {
    const topicIds = Array.isArray(body?.topicIds) ? body.topicIds : [];
    return this.analyticsService.updatePostTopics(admin.id, postId, topicIds);
  }

  @Get('funnel')
  @ApiOperation({ summary: 'Recommendation pipeline process funnel' })
  async getFunnel(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getFunnel(from, to);
  }

  @Get('user-explorer/:identifier')
  @ApiOperation({
    summary: 'Inspect one user events, interests, and score breakdowns (audited, no emails/PII)',
  })
  async exploreUser(
    @CurrentUser() admin: any,
    @Param('identifier') identifier: string,
  ) {
    return this.analyticsService.exploreUser(admin.id, identifier);
  }

  @Get('live-summary')
  @ApiOperation({ summary: 'Real-time recommendation activity summary (active users, watching, today KPIs)' })
  async getLiveSummary() {
    return this.analyticsService.getLiveSummary();
  }

  @Get('exhaustion-alerts')
  @ApiOperation({
    summary:
      'Filtered, paginated content exhaustion alerts with summary stats, user actions, and continuation outcomes',
  })
  async getExhaustionAlerts(@Query() query: Record<string, string | undefined>) {
    const parsed = adminExhaustionAlertsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'query'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.analyticsService.getExhaustionAlertsFiltered(parsed.data);
  }

  @Get('coverage')
  @ApiOperation({ summary: 'Per-topic content availability and 3-level exhaustion report' })
  async getCoverage(
    @CurrentUser() admin: any,
    @Query('identifier') identifier?: string,
    @Query('surface') surface?: 'HOME' | 'REELS',
  ) {
    return this.analyticsService.getCoverage(admin.id, identifier, surface === 'HOME' ? 'HOME' : 'REELS');
  }

  @Get('users/:identifier/inspection')
  @ApiOperation({ summary: 'Inspect individual user recommendations, 4-stage funnel, and profile (audited, no PII)' })
  async inspectUser(
    @CurrentUser() admin: any,
    @Param('identifier') identifier: string,
    @Query('surface') surface?: 'HOME' | 'REELS',
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 40;
    return this.analyticsService.inspectUser(admin.id, identifier, surface, Number.isFinite(limit) ? limit : 40);
  }

  @Get('users/:identifier/timeline')
  @ApiOperation({ summary: 'Chronological user behavior timeline with watch durations & topics (audited, no PII)' })
  async getUserTimeline(
    @CurrentUser() admin: any,
    @Param('identifier') identifier: string,
    @Query('surface') surface?: 'HOME' | 'REELS',
    @Query('type') type?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 60;
    return this.analyticsService.getUserTimeline(
      admin.id,
      identifier,
      surface,
      type,
      Number.isFinite(limit) ? limit : 60,
    );
  }

  @Get('config')
  @ApiOperation({ summary: 'Get independent recommendation weights config (home or reels) and change history' })
  async getConfig(@Query('configId') configId?: 'home' | 'reels' | 'default') {
    return this.analyticsService.getConfigWithHistory(configId || 'home');
  }

  @Post('config/preview')
  @ApiOperation({ summary: 'Dry-run preview of proposed ranking weights before saving' })
  async previewConfig(
    @Body() body: { config?: unknown; identifier?: string },
  ) {
    return this.analyticsService.previewConfig(body);
  }

  @Get('behaviour')
  @ApiOperation({ summary: 'Live event stream, events by type, and optional user timeline' })
  async getBehaviour(
    @CurrentUser() admin: any,
    @Query('identifier') identifier?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 50;
    return this.analyticsService.getBehaviour(admin.id, identifier, Number.isFinite(limit) ? limit : 50);
  }

  @Get('interests/:identifier')
  @ApiOperation({ summary: 'User topic scores, daily snapshot history, and driving events' })
  async getUserInterestsHistory(
    @CurrentUser() admin: any,
    @Param('identifier') identifier: string,
  ) {
    return this.analyticsService.getUserInterestsHistory(admin.id, identifier);
  }

  @Get('traces')
  @ApiOperation({ summary: 'List recent FeedTrace records' })
  async listTraces(
    @Query('identifier') identifier?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 25;
    return this.analyticsService.listTraces(identifier, Number.isFinite(limit) ? limit : 25);
  }

  @Get('traces/:traceId')
  @ApiOperation({ summary: 'Get full FeedTrace detail for pipeline visualization (audited)' })
  async getTraceById(
    @CurrentUser() admin: any,
    @Param('traceId') traceId: string,
  ) {
    return this.analyticsService.getTraceById(admin.id, traceId);
  }

  @Get('compare-users')
  @ApiOperation({ summary: 'Side-by-side comparison of two users interests and rankings (audited)' })
  async compareUsers(
    @CurrentUser() admin: any,
    @Query('a') a = 'sports_tester',
    @Query('b') b = 'food_tester',
  ) {
    return this.analyticsService.compareUsers(admin.id, a, b);
  }

  @Put('config')
  @ApiOperation({ summary: 'Update recommendation weights config (home or reels) and record change history' })
  async updateConfig(
    @CurrentUser() admin: any,
    @Query('configId') queryConfigId: 'home' | 'reels' | 'default' | undefined,
    @Body() body: { configId?: 'home' | 'reels' | 'default'; config?: unknown; reason?: string },
  ) {
    const configId = queryConfigId || body?.configId || 'home';
    const payload = body && typeof body === 'object' && 'config' in body ? body.config : body;
    const reason =
      body && typeof body === 'object' && 'reason' in body && typeof (body as any).reason === 'string'
        ? (body as any).reason
        : undefined;
    return this.analyticsService.updateConfig(admin.id, payload, reason, configId);
  }
}
