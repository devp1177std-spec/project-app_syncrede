import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { RealtimeModule } from '../realtime/realtime.module';
import {
  MAINTENANCE_QUEUE,
  NOTIFICATIONS_QUEUE,
  VIDEO_PROCESSING_QUEUE,
} from '../bullmq/bullmq.constants';
import { PostsController } from './posts.controller';
import { TopicsController } from './topics.controller';
import { PostsService } from './posts.service';

@Module({
  imports: [
    AuthModule,
    RedisModule,
    RealtimeModule,
    BullModule.registerQueue(
      { name: VIDEO_PROCESSING_QUEUE },
      { name: MAINTENANCE_QUEUE },
      { name: NOTIFICATIONS_QUEUE },
    ),
  ],
  controllers: [PostsController, TopicsController],
  providers: [PostsService],
  exports: [PostsService],
})
export class PostsModule {}

