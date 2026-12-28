import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { MessagesModule } from '../messages/messages.module';
import { GroupsModule } from '../groups/groups.module';
import { LiveModule } from '../live/live.module';
import { CallsController } from './calls.controller';
import { CallsService } from './calls.service';
import { GroupCallsController } from '../group-calls/group-calls.controller';
import { GroupCallsService } from '../group-calls/group-calls.service';
import { LiveKitWebhookController } from '../group-calls/livekit-webhook.controller';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    RedisModule,
    RealtimeModule,
    MessagesModule,
    GroupsModule,
    LiveModule,
  ],
  controllers: [CallsController, GroupCallsController, LiveKitWebhookController],
  providers: [CallsService, GroupCallsService],
  exports: [CallsService, GroupCallsService],
})
export class CallsModule {}
