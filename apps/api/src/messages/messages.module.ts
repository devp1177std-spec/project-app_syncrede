import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { StorageModule } from '../storage/storage.module';
import { ChatPollService } from './chat-poll.service';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

@Module({
  imports: [PrismaModule, AuthModule, RealtimeModule, StorageModule],
  controllers: [MessagesController],
  providers: [MessagesService, ChatPollService],
  exports: [MessagesService, ChatPollService],
})
export class MessagesModule {}
