import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import {
  VIDEO_PROCESSING_QUEUE,
  NOTIFICATIONS_QUEUE,
  STORIES_QUEUE,
  MAINTENANCE_QUEUE,
  REC_EVENTS_QUEUE,
  REC_ANALYTICS_QUEUE,
  REC_MAINTENANCE_QUEUE,
} from './bullmq.constants';

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const redisUrl = configService.get<string>('REDIS_URL', 'redis://localhost:6379');
        const url = new URL(redisUrl);
        return {
          connection: {
            host: url.hostname || 'localhost',
            port: Number(url.port) || 6379,
            password: url.password || undefined,
            username: url.username || undefined,
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: VIDEO_PROCESSING_QUEUE },
      { name: NOTIFICATIONS_QUEUE },
      { name: STORIES_QUEUE },
      { name: MAINTENANCE_QUEUE },
      { name: REC_EVENTS_QUEUE },
      { name: REC_ANALYTICS_QUEUE },
      { name: REC_MAINTENANCE_QUEUE },
    ),
  ],
  exports: [BullModule],
})
export class BullMqModule {}
