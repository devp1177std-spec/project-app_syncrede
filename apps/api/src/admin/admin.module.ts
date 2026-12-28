import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { PostsModule } from '../posts/posts.module';
import { FeedModule } from '../feed/feed.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminAnalyticsStreamService } from './admin-analytics-stream.service';

@Module({
  imports: [AuthModule, PrismaModule, RedisModule, PostsModule, FeedModule, RealtimeModule],
  controllers: [AdminController, AdminAnalyticsController],
  providers: [AdminService, AdminAnalyticsService, AdminAnalyticsStreamService],
  exports: [AdminService, AdminAnalyticsService],
})
export class AdminModule {}
