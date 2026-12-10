import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { NOTIFICATIONS_QUEUE } from '../bullmq/bullmq.constants';
import { LiveController } from './live.controller';
import { LiveService } from './live.service';
import { LIVE_PROVIDER_TOKEN } from './providers/live-provider.interface';
import { MockLiveProvider } from './providers/mock-live.provider';

@Module({
  imports: [
    AuthModule,
    RedisModule,
    RealtimeModule,
    BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }),
  ],
  controllers: [LiveController],
  providers: [
    LiveService,
    MockLiveProvider,
    {
      provide: LIVE_PROVIDER_TOKEN,
      useExisting: MockLiveProvider,
    },
  ],
  exports: [LiveService],
})
export class LiveModule {}
