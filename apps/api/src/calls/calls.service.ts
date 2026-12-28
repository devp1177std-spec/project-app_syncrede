import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import type {
  AcceptCallResponseDto,
  CallDto,
  CallStatus,
  CallTokenResponseDto,
  CallType,
  InitiateCallResponseDto,
} from '@social/types';
import { SocketEvents } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { MessagesService } from '../messages/messages.service';
import { LiveKitProvider } from '../live/providers/livekit.provider';
import { mapCallToDto } from '../messages/chat-attachment.util';

const CALL_INCLUDE = {
  caller: { select: { id: true, username: true, name: true, image: true } },
  recipient: { select: { id: true, username: true, name: true, image: true } },
};

const ACTIVE_STATUSES: CallStatus[] = ['INITIATING', 'RINGING', 'CONNECTING', 'CONNECTED'];
const RINGING_STATUSES: CallStatus[] = ['INITIATING', 'RINGING'];
const BUSY_LOCK_TTL_SEC = 120;

@Injectable()
export class CallsService implements OnModuleDestroy {
  private readonly logger = new Logger(CallsService.name);
  private readonly ringTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ringTimeoutSec: number;
  private readonly tokenTtlSec: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeGateway,
    private readonly messagesService: MessagesService,
    private readonly livekit: LiveKitProvider,
    private readonly configService: ConfigService,
  ) {
    this.ringTimeoutSec = this.configService.get<number>('CALL_RING_TIMEOUT_SEC') || 30;
    this.tokenTtlSec = this.configService.get<number>('CALL_TOKEN_TTL_SEC') || 900;
  }

  private get db(): any {
    return this.prisma.client;
  }

  onModuleDestroy(): void {
    for (const timer of this.ringTimers.values()) {
      clearTimeout(timer);
    }
    this.ringTimers.clear();
  }

  private busyKey(userId: string): string {
    return `call:active_user:${userId}`;
  }

  private async acquireBusyLock(userId: string, callId: string): Promise<boolean> {
    try {
      const client = this.redis.getClient();
      const res = await client.set(this.busyKey(userId), callId, 'EX', BUSY_LOCK_TTL_SEC, 'NX');
      return res === 'OK';
    } catch (err: any) {
      this.logger.warn(`Redis busy lock acquire skipped for ${userId}: ${err?.message}`);
      return true;
    }
  }

  private async refreshBusyLock(userId: string, callId: string): Promise<void> {
    try {
      const current = await this.redis.get(this.busyKey(userId));
      if (!current || current === callId) {
        await this.redis.set(this.busyKey(userId), callId, BUSY_LOCK_TTL_SEC);
      }
    } catch {
      // Best-effort
    }
  }

  private async releaseBusyLock(userId: string, callId?: string): Promise<void> {
    try {
      if (callId) {
        const current = await this.redis.get(this.busyKey(userId));
        if (current && current !== callId) {
          return;
        }
      }
      await this.redis.del(this.busyKey(userId));
    } catch {
      // Best-effort
    }
  }

  private clearRingTimer(callId: string): void {
    const timer = this.ringTimers.get(callId);
    if (timer) {
      clearTimeout(timer);
      this.ringTimers.delete(callId);
    }
  }

  private scheduleRingTimeout(callId: string): void {
    this.clearRingTimer(callId);
    const timer = setTimeout(() => {
      this.handleRingTimeout(callId).catch((err) => {
        this.logger.warn(`Ring timeout handler failed for ${callId}: ${err?.message}`);
      });
    }, this.ringTimeoutSec * 1000);
    timer.unref?.();
    this.ringTimers.set(callId, timer);
  }

  private async getUserDisplayName(userId: string): Promise<string> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { name: true, username: true },
    });
    return user?.name || user?.username || 'User';
  }

  private async assertConversationAndNotBlocked(conversationId: string, callerId: string) {
    const conv = await this.db.directConversation.findUnique({
      where: { id: conversationId },
      select: { id: true, pairKey: true, userAId: true, userBId: true },
    });
    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }
    if (conv.userAId !== callerId && conv.userBId !== callerId) {
      throw new ForbiddenException('You are not a participant in this conversation');
    }

    const recipientId = conv.userAId === callerId ? conv.userBId : conv.userAId;
    if (recipientId === callerId) {
      throw new BadRequestException('Cannot call yourself');
    }

    const block = await this.db.block.findFirst({
      where: {
        OR: [
          { blockerId: callerId, blockedId: recipientId },
          { blockerId: recipientId, blockedId: callerId },
        ],
      },
      select: { id: true },
    });
    if (block) {
      throw new ForbiddenException('Cannot call this user because one of you has blocked the other');
    }

    return { conversation: conv, recipientId };
  }

  private async findCallOrThrow(callId: string): Promise<any> {
    const call = await this.db.call.findUnique({
      where: { id: callId },
      include: CALL_INCLUDE,
    });
    if (!call) {
      throw new NotFoundException('Call not found');
    }
    return call;
  }

  private assertParticipant(call: any, userId: string): void {
    if (call.callerId !== userId && call.recipientId !== userId) {
      throw new ForbiddenException('You are not a participant in this call');
    }
  }

  private async logActivitySafe(call: any): Promise<void> {
    try {
      await this.messagesService.createCallActivityMessage(call);
    } catch (err: any) {
      this.logger.warn(`Failed to create call activity message for ${call.id}: ${err?.message}`);
    }
  }

  async initiateCall(
    callerId: string,
    conversationId: string,
    type: CallType,
  ): Promise<InitiateCallResponseDto> {
    const { conversation, recipientId } = await this.assertConversationAndNotBlocked(
      conversationId,
      callerId,
    );

    const callerActive = await this.db.call.findFirst({
      where: {
        OR: [{ callerId }, { recipientId: callerId }],
        status: { in: ACTIVE_STATUSES },
      },
      select: { id: true },
    });
    if (callerActive) {
      throw new ConflictException('You already have an active call');
    }

    const roomName = `call_${conversation.id.slice(-8)}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const recipientOnline = await this.realtime.isUserOnline(recipientId);
    if (!recipientOnline) {
      const now = new Date();
      const missedCall = await this.db.call.create({
        data: {
          conversationId: conversation.id,
          callerId,
          recipientId,
          type,
          status: 'MISSED',
          roomName,
          provider: this.livekit.providerName,
          endReason: 'offline',
          startedAt: now,
          endedAt: now,
        },
        include: CALL_INCLUDE,
      });
      await this.logActivitySafe(missedCall);
      return {
        call: mapCallToDto(missedCall)!,
        livekitUrl: null,
        token: null,
        provider: this.livekit.providerName,
        offline: true,
      };
    }

    const recipientActive = await this.db.call.findFirst({
      where: {
        OR: [{ callerId: recipientId }, { recipientId }],
        status: { in: ACTIVE_STATUSES },
      },
      select: { id: true },
    });

    if (recipientActive) {
      const now = new Date();
      const busyCall = await this.db.call.create({
        data: {
          conversationId: conversation.id,
          callerId,
          recipientId,
          type,
          status: 'BUSY',
          roomName,
          provider: this.livekit.providerName,
          endReason: 'busy',
          startedAt: now,
          endedAt: now,
        },
        include: CALL_INCLUDE,
      });
      await this.logActivitySafe(busyCall);
      return {
        call: mapCallToDto(busyCall)!,
        livekitUrl: null,
        token: null,
        provider: this.livekit.providerName,
        busy: true,
      };
    }

    const call = await this.db.call.create({
      data: {
        conversationId: conversation.id,
        callerId,
        recipientId,
        type,
        status: 'INITIATING',
        roomName,
        provider: this.livekit.providerName,
      },
      include: CALL_INCLUDE,
    });

    const callerLock = await this.acquireBusyLock(callerId, call.id);
    if (!callerLock) {
      await this.db.call.update({
        where: { id: call.id },
        data: { status: 'FAILED', endReason: 'caller_busy', endedAt: new Date() },
      });
      throw new ConflictException('You already have an active call');
    }

    const recipientLock = await this.acquireBusyLock(recipientId, call.id);
    if (!recipientLock) {
      await this.releaseBusyLock(callerId, call.id);
      const busyCall = await this.db.call.update({
        where: { id: call.id },
        data: { status: 'BUSY', endReason: 'busy', endedAt: new Date() },
        include: CALL_INCLUDE,
      });
      await this.logActivitySafe(busyCall);
      return {
        call: mapCallToDto(busyCall)!,
        livekitUrl: null,
        token: null,
        provider: this.livekit.providerName,
        busy: true,
      };
    }

    try {
      await this.livekit.createCallRoom(roomName);
      const callerDisplayName = await this.getUserDisplayName(callerId);
      const tokenRes = await this.livekit.createCallParticipantToken(
        roomName,
        callerId,
        callerDisplayName,
        this.tokenTtlSec,
      );

      const dto = mapCallToDto(call)!;
      this.logger.log(
        `Call initiated: id=${call.id} type=${type} caller=${callerId} recipient=${recipientId} room=${roomName}`,
      );
      this.realtime.emitToRoom(`user:${recipientId}`, SocketEvents.CALL_INCOMING, {
        call: dto,
        caller: dto.caller,
      });

      this.scheduleRingTimeout(call.id);

      return {
        call: dto,
        livekitUrl: tokenRes.livekitUrl,
        token: tokenRes.token,
        provider: tokenRes.provider,
      };
    } catch (err: any) {
      await this.releaseBusyLock(callerId, call.id);
      await this.releaseBusyLock(recipientId, call.id);
      this.clearRingTimer(call.id);
      await this.db.call.update({
        where: { id: call.id },
        data: {
          status: 'FAILED',
          endReason: 'provider_error',
          endedAt: new Date(),
        },
      });
      throw err;
    }
  }

  async getActiveCall(userId: string): Promise<CallDto | null> {
    const call = await this.db.call.findFirst({
      where: {
        OR: [{ callerId: userId }, { recipientId: userId }],
        status: { in: ACTIVE_STATUSES },
      },
      include: CALL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return mapCallToDto(call);
  }

  async getCallById(callId: string, userId: string): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    this.assertParticipant(call, userId);
    return mapCallToDto(call)!;
  }

  async getConversationCalls(
    conversationId: string,
    userId: string,
    limit = 30,
  ): Promise<CallDto[]> {
    const conv = await this.db.directConversation.findUnique({
      where: { id: conversationId },
      select: { id: true, userAId: true, userBId: true },
    });
    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }
    if (conv.userAId !== userId && conv.userBId !== userId) {
      throw new ForbiddenException('You are not a participant in this conversation');
    }

    const rows = await this.db.call.findMany({
      where: { conversationId },
      include: CALL_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });

    return rows.map((row: any) => mapCallToDto(row)!);
  }

  async markRinging(callId: string, userId: string): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    if (call.recipientId !== userId) {
      throw new ForbiddenException('Only the recipient can acknowledge ringing');
    }

    if (call.status === 'INITIATING') {
      await this.db.call.updateMany({
        where: { id: callId, status: 'INITIATING' },
        data: { status: 'RINGING' },
      });
      this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_RINGING, {
        callId,
        status: 'RINGING',
      });
    }

    const updated = await this.findCallOrThrow(callId);
    return mapCallToDto(updated)!;
  }

  async acceptCall(
    callId: string,
    userId: string,
    deviceId?: string,
  ): Promise<AcceptCallResponseDto> {
    const call = await this.findCallOrThrow(callId);
    if (call.recipientId !== userId) {
      throw new ForbiddenException('Only the recipient can accept this call');
    }

    const updateRes = await this.db.call.updateMany({
      where: {
        id: callId,
        status: { in: RINGING_STATUSES },
      },
      data: {
        status: 'CONNECTING',
      },
    });

    if (updateRes.count === 0) {
      throw new ConflictException('Call is no longer available to accept');
    }

    this.clearRingTimer(callId);
    await this.refreshBusyLock(call.callerId, callId);
    await this.refreshBusyLock(call.recipientId, callId);

    const displayName = await this.getUserDisplayName(userId);
    const tokenRes = await this.livekit.createCallParticipantToken(
      call.roomName,
      userId,
      displayName,
      this.tokenTtlSec,
    );

    const updated = await this.findCallOrThrow(callId);
    const dto = mapCallToDto(updated)!;

    this.logger.log(
      `Call accepted: id=${callId} user=${userId} device=${deviceId || 'default'} room=${call.roomName}`,
    );
    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_ACCEPTED, {
      callId,
      status: 'CONNECTING',
      acceptedByDeviceId: deviceId || null,
    });
    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_HANDLED, {
      callId,
      action: 'accepted',
      deviceId: deviceId || null,
    });

    return {
      call: dto,
      livekitUrl: tokenRes.livekitUrl,
      token: tokenRes.token,
      provider: tokenRes.provider,
    };
  }

  async declineCall(callId: string, userId: string): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    if (call.recipientId !== userId) {
      throw new ForbiddenException('Only the recipient can decline this call');
    }

    const now = new Date();
    const updateRes = await this.db.call.updateMany({
      where: {
        id: callId,
        status: { in: RINGING_STATUSES },
      },
      data: {
        status: 'DECLINED',
        endReason: 'callee_declined',
        endedAt: now,
      },
    });

    if (updateRes.count === 0) {
      throw new ConflictException('Call is no longer ringing');
    }

    this.logger.log(
      `Call declined: id=${callId} by=${userId} status=DECLINED reason=callee_declined room=${call.roomName}`,
    );
    this.clearRingTimer(callId);
    await this.releaseBusyLock(call.callerId, callId);
    await this.releaseBusyLock(call.recipientId, callId);
    await this.livekit.endRoom(call.roomName);

    const updated = await this.findCallOrThrow(callId);
    await this.logActivitySafe(updated);
    const dto = mapCallToDto(updated)!;

    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_DECLINED, {
      callId,
      status: 'DECLINED',
      endedAt: now.toISOString(),
    });
    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_HANDLED, {
      callId,
      action: 'declined',
    });

    return dto;
  }

  async cancelCall(callId: string, userId: string): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    if (call.callerId !== userId) {
      throw new ForbiddenException('Only the caller can cancel this call');
    }

    const now = new Date();
    const updateRes = await this.db.call.updateMany({
      where: {
        id: callId,
        status: { in: RINGING_STATUSES },
      },
      data: {
        status: 'CANCELLED',
        endReason: 'caller_cancelled',
        endedAt: now,
      },
    });

    if (updateRes.count === 0) {
      throw new ConflictException('Call can no longer be cancelled');
    }

    this.logger.log(
      `Call cancelled: id=${callId} by=${userId} status=CANCELLED reason=caller_cancelled room=${call.roomName}`,
    );
    this.clearRingTimer(callId);
    await this.releaseBusyLock(call.callerId, callId);
    await this.releaseBusyLock(call.recipientId, callId);
    await this.livekit.endRoom(call.roomName);

    const updated = await this.findCallOrThrow(callId);
    await this.logActivitySafe(updated);
    const dto = mapCallToDto(updated)!;

    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_CANCELLED, {
      callId,
      status: 'CANCELLED',
      endedAt: now.toISOString(),
    });
    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_HANDLED, {
      callId,
      action: 'cancelled',
    });

    return dto;
  }

  async markConnected(callId: string, userId: string): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    this.assertParticipant(call, userId);

    if (call.status === 'CONNECTING') {
      const now = new Date();
      const res = await this.db.call.updateMany({
        where: { id: callId, status: 'CONNECTING' },
        data: {
          status: 'CONNECTED',
          answeredAt: call.answeredAt || now,
        },
      });
      if (res.count > 0) {
        const payload = {
          callId,
          status: 'CONNECTED',
          answeredAt: (call.answeredAt || now).toISOString(),
        };
        this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_CONNECTED, payload);
        this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_CONNECTED, payload);
      }
    }

    await this.refreshBusyLock(call.callerId, callId);
    await this.refreshBusyLock(call.recipientId, callId);

    const updated = await this.findCallOrThrow(callId);
    return mapCallToDto(updated)!;
  }

  async endCall(
    callId: string,
    userId: string,
    status: 'ENDED' | 'FAILED' = 'ENDED',
    reason?: string,
  ): Promise<CallDto> {
    const call = await this.findCallOrThrow(callId);
    this.assertParticipant(call, userId);

    if (!ACTIVE_STATUSES.includes(call.status)) {
      return mapCallToDto(call)!;
    }

    const now = new Date();
    const isCaller = call.callerId === userId;
    const isRinging = RINGING_STATUSES.includes(call.status);
    const nextStatus: CallStatus =
      status === 'FAILED'
        ? 'FAILED'
        : isRinging
          ? isCaller
            ? 'CANCELLED'
            : 'DECLINED'
          : 'ENDED';

    const answeredAt = call.answeredAt ? new Date(call.answeredAt) : null;
    const durationSec =
      answeredAt && nextStatus === 'ENDED'
        ? Math.max(0, Math.round((now.getTime() - answeredAt.getTime()) / 1000))
        : null;

    const endReason =
      reason ||
      (nextStatus === 'FAILED'
        ? 'network_error'
        : isCaller
          ? 'caller_hangup'
          : 'callee_hangup');

    const updateRes = await this.db.call.updateMany({
      where: {
        id: callId,
        status: { in: ACTIVE_STATUSES },
      },
      data: {
        status: nextStatus,
        endReason,
        endedAt: now,
        durationSec,
      },
    });

    if (updateRes.count === 0) {
      const latest = await this.findCallOrThrow(callId);
      return mapCallToDto(latest)!;
    }

    this.logger.log(
      `Call terminated: id=${callId} by=${userId} status=${nextStatus} reason=${endReason} durationSec=${durationSec ?? 'null'} room=${call.roomName}`,
    );
    this.clearRingTimer(callId);
    await this.releaseBusyLock(call.callerId, callId);
    await this.releaseBusyLock(call.recipientId, callId);
    await this.livekit.endRoom(call.roomName);

    const updated = await this.findCallOrThrow(callId);
    await this.logActivitySafe(updated);
    const dto = mapCallToDto(updated)!;

    const payload = {
      callId,
      status: nextStatus,
      endedAt: now.toISOString(),
      durationSec,
      endReason,
    };

    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_ENDED, payload);
    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_ENDED, payload);
    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.CALL_HANDLED, {
      callId,
      action: 'ended',
    });

    return dto;
  }

  async issueReconnectToken(callId: string, userId: string): Promise<CallTokenResponseDto> {
    const call = await this.findCallOrThrow(callId);
    this.assertParticipant(call, userId);

    if (!['CONNECTING', 'CONNECTED'].includes(call.status)) {
      throw new ConflictException('Call is not active');
    }

    await this.refreshBusyLock(userId, callId);
    const displayName = await this.getUserDisplayName(userId);
    return this.livekit.createCallParticipantToken(
      call.roomName,
      userId,
      displayName,
      this.tokenTtlSec,
    );
  }

  async handleRingTimeout(callId: string): Promise<void> {
    this.clearRingTimer(callId);
    const call = await this.db.call.findUnique({
      where: { id: callId },
      include: CALL_INCLUDE,
    });
    if (!call || !RINGING_STATUSES.includes(call.status)) {
      return;
    }

    const now = new Date();
    const res = await this.db.call.updateMany({
      where: {
        id: callId,
        status: { in: RINGING_STATUSES },
      },
      data: {
        status: 'MISSED',
        endReason: 'timeout',
        endedAt: now,
      },
    });

    if (res.count === 0) return;

    await this.releaseBusyLock(call.callerId, callId);
    await this.releaseBusyLock(call.recipientId, callId);
    await this.livekit.endRoom(call.roomName);

    const updated = await this.findCallOrThrow(callId);
    await this.logActivitySafe(updated);

    const payload = {
      callId,
      status: 'MISSED',
      endedAt: now.toISOString(),
      reason: 'timeout',
    };

    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.CALL_MISSED, payload);
    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.CALL_MISSED, payload);
  }
}
