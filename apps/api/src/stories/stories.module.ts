import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { StoriesController } from './stories.controller';
import { StoriesService } from './stories.service';
import { AuthModule } from '../auth/auth.module';
import { STORIES_QUEUE } from '../bullmq/bullmq.constants';

@Module({
  imports: [
    AuthModule,
    BullModule.registerQueue({
      name: STORIES_QUEUE,
    }),
  ],
  controllers: [StoriesController],
  providers: [StoriesService],
  exports: [StoriesService],
})
export class StoriesModule {}
