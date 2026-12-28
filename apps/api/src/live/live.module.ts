import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { NOTIFICATIONS_QUEUE } from '../bullmq/bullmq.constants';
import { LiveController } from './live.controller';
import { LiveService } from './live.service';
import { LIVE_PROVIDER_TOKEN } from './providers/live-provider.interface';
import { MockLiveProvider } from './providers/mock-live.provider';
import { LiveKitProvider } from './providers/livekit.provider';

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
    LiveKitProvider,
    {
      provide: LIVE_PROVIDER_TOKEN,
      inject: [ConfigService, MockLiveProvider, LiveKitProvider],
      useFactory: (
        configService: ConfigService,
        mockProvider: MockLiveProvider,
        livekitProvider: LiveKitProvider,
      ) => {
        const mode = (configService.get<string>('LIVE_PROVIDER') || 'auto').trim();
        if (mode === 'mock') return mockProvider;
        if (mode === 'livekit') return livekitProvider;

        const hasLiveKit = Boolean(
          configService.get<string>('LIVEKIT_URL')?.trim() &&
            configService.get<string>('LIVEKIT_API_KEY')?.trim() &&
            configService.get<string>('LIVEKIT_API_SECRET')?.trim(),
        );
        return hasLiveKit ? livekitProvider : mockProvider;
      },
    },
  ],
  exports: [LiveService, LiveKitProvider],
})
export class LiveModule {}
