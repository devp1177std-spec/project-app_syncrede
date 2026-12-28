import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { FeedController } from './feed.controller';
import { FeedService } from './feed.service';
import { RecommendationService } from './recommendation.service';
import { CoverageService } from './coverage.service';

@Module({
  imports: [AuthModule, RedisModule],
  controllers: [FeedController],
  providers: [FeedService, RecommendationService, CoverageService],
  exports: [FeedService, RecommendationService, CoverageService],
})
export class FeedModule {}
