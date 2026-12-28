import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import type {
  CallParticipantStatus,
  CallType,
  GroupCallDto,
  GroupCallHistoryResponseDto,
  GroupCallParticipantDto,
  GroupCallTokenResponseDto,
  InitiateGroupCallResponseDto,
  InviteGroupCallMembersResponseDto,
  JoinGroupCallResponseDto,
} from '@social/types';
import { SocketEvents } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  RealtimeGateway,
  type GroupCallSocketHandler,
} from '../realtime/realtime.gateway';
import { GroupsService } from '../groups/groups.service';
import { LiveKitProvider } from '../live/providers/livekit.provider';

const USER_PREVIEW_SELECT = {
  id: true,
  username: true,
  name: true,
  image: true,
};

const GROUP_CALL_INCLUDE = {
  group: { select: { id: true, name: true, imageUrl: true } },
  initiator: { select: USER_PREVIEW_SELECT },
  participants: {
    include: { user: { select: USER_PREVIEW_SELECT } },
    orderBy: { invitedAt: 'asc' as const },
  },
};

const ACTIVE_CALL_STATUSES = ['RINGING', 'ACTIVE'];
const BUSY_LOCK_TTL_SEC = 120;
const ACTIVE_GROUP_TTL_SEC = 120;

function toUserPreview(u: any, fallbackId: string) {
  return {
    id: u?.id || fallbackId,
    username: u?.username || u?.id || fallbackId,
    displayName: u?.name || u?.displayName || u?.username || 'User',
    avatar: u?.image ?? u?.avatar ?? null,
  };
}

function mapParticipantToDto(p: any): GroupCallParticipantDto {
  return {
    id: p.id,
    callId: p.callId,
    userId: p.userId,
    status: p.status as CallParticipantStatus,
    invitedById: p.invitedById ?? null,
    isMuted: Boolean(p.isMuted),
    isCameraOn: Boolean(p.isCameraOn),
    invitedAt: new Date(p.invitedAt).toISOString(),
    respondedAt: p.respondedAt ? new Date(p.respondedAt).toISOString() : null,
    joinedAt: p.joinedAt ? new Date(p.joinedAt).toISOString() : null,
    leftAt: p.leftAt ? new Date(p.leftAt).toISOString() : null,
    user: toUserPreview(p.user, p.userId),
  };
}

export function mapGroupCallToDto(call: any): GroupCallDto | null {
  if (!call) return null;
  const participants = Array.isArray(call.participants)
    ? call.participants.map(mapParticipantToDto)
    : [];
  return {
    id: call.id,
    groupId: call.groupId,
    conversationId: call.conversationId,
    initiatorId: call.initiatorId,
    type: call.type,
    status: call.status,
    roomName: call.roomName,
    provider: call.provider || 'livekit',
    endReason: call.endReason ?? null,
    startedAt: new Date(call.startedAt).toISOString(),
    activatedAt: call.activatedAt ? new Date(call.activatedAt).toISOString() : null,
    endedAt: call.endedAt ? new Date(call.endedAt).toISOString() : null,
    durationSec: typeof call.durationSec === 'number' ? call.durationSec : null,
    createdAt: new Date(call.createdAt).toISOString(),
    group: {
      id: call.group?.id || call.groupId,
      name: call.group?.name || 'Group',
      imageUrl: call.group?.imageUrl ?? null,
    },
    initiator: toUserPreview(call.initiator, call.initiatorId),
    participants,
    activeParticipantCount: participants.filter((p) => p.status === 'JOINED').length,
  };
}

@Injectable()
export class GroupCallsService implements OnModuleInit, OnModuleDestroy, GroupCallSocketHandler {
  private readonly logger = new Logger(GroupCallsService.name);
  private readonly ringTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ringTimeoutSec: number;
  private readonly disconnectGraceSec: number;
  private readonly maxParticipants: number;
  private readonly tokenTtlSec: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeGateway,
    private readonly groupsService: GroupsService,
    private readonly livekit: LiveKitProvider,
    private readonly configService: ConfigService,
  ) {
    this.maxParticipants = Math.max(
      2,
      Number(this.configService.get('GROUP_CALL_MAX_PARTICIPANTS')) || 20,
    );
    this.ringTimeoutSec = Math.max(
      10,
      Number(this.configService.get('GROUP_CALL_RING_TIMEOUT_SEC')) || 45,
    );
    this.disconnectGraceSec = Math.max(
      5,
      Number(this.configService.get('GROUP_CALL_DISCONNECT_GRACE_SEC')) || 20,
    );
    this.tokenTtlSec = Number(this.configService.get('CALL_TOKEN_TTL_SEC')) || 900;
  }

  onModuleInit(): void {
    this.realtime.registerGroupCallHandler(this);
  }

  onModuleDestroy(): void {
    for (const timer of this.ringTimers.values()) clearTimeout(timer);
    for (const timer of this.disconnectTimers.values()) clearTimeout(timer);
    this.ringTimers.clear();
    this.disconnectTimers.clear();
  }

  private get db(): any {
    return this.prisma.client;
  }

  private busyKey(userId: string): string {
    return `call:active_user:${userId}`;
  }

  private groupActiveKey(groupId: string): string {
    return `group_call:active_group:${groupId}`;
  }

  private async acquireBusyLock(userId: string, callId: string): Promise<boolean> {
    try {
      const client = this.redis.getClient();
      const res = await client.set(this.busyKey(userId), callId, 'EX', BUSY_LOCK_TTL_SEC, 'NX');
      if (res === 'OK') return true;
      const current = await this.redis.get(this.busyKey(userId));
      return current === callId;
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
        if (current && current !== callId) return;
      }
      await this.redis.del(this.busyKey(userId));
    } catch {
      // Best-effort
    }
  }

  private async setGroupActiveCache(groupId: string, callId: string): Promise<void> {
    try {
      await this.redis.set(this.groupActiveKey(groupId), callId, ACTIVE_GROUP_TTL_SEC);
    } catch {
      // Best-effort
    }
  }

  private async clearGroupActiveCache(groupId: string): Promise<void> {
    try {
      await this.redis.del(this.groupActiveKey(groupId));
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
        this.logger.warn(`Group call ring timeout failed for ${callId}: ${err?.message}`);
      });
    }, this.ringTimeoutSec * 1000);
    timer.unref?.();
    this.ringTimers.set(callId, timer);
  }

  private disconnectTimerKey(callId: string, userId: string): string {
    return `${callId}:${userId}`;
  }

  private clearDisconnectTimer(callId: string, userId: string): void {
    const key = this.disconnectTimerKey(callId, userId);
    const timer = this.disconnectTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(key);
    }
  }

  private scheduleDisconnectGrace(callId: string, userId: string): void {
    const key = this.disconnectTimerKey(callId, userId);
    this.clearDisconnectTimer(callId, userId);
    const timer = setTimeout(() => {
      this.handleDisconnectTimeout(callId, userId).catch((err) => {
        this.logger.warn(
          `Group call disconnect timeout failed for ${callId}/${userId}: ${err?.message}`,
        );
      });
    }, this.disconnectGraceSec * 1000);
    timer.unref?.();
    this.disconnectTimers.set(key, timer);
  }

  private async getGroupMemberIds(groupId: string): Promise<string[]> {
    const rows = await this.db.groupMember.findMany({
      where: { groupId },
      select: { userId: true },
    });
    return rows.map((r: { userId: string }) => r.userId);
  }

  private async assertGroupMember(groupId: string, userId: string) {
    const group = await this.db.group.findUnique({
      where: { id: groupId },
      include: {
        conversation: true,
        members: { select: { userId: true, role: true } },
      },
    });
    if (!group) {
      throw new NotFoundException('Group not found');
    }
    const member = group.members.find((m: { userId: string }) => m.userId === userId);
    if (!member) {
      throw new ForbiddenException('You are not a member of this group');
    }
    if (!group.conversation) {
      throw new NotFoundException('Group conversation not found');
    }
    return { group, member };
  }

  private async findCallOrThrow(callId: string): Promise<any> {
    const call = await this.db.groupCall.findUnique({
      where: { id: callId },
      include: GROUP_CALL_INCLUDE,
    });
    if (!call) {
      throw new NotFoundException('Group call not found');
    }
    return call;
  }

  private async getUserProfileForToken(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: USER_PREVIEW_SELECT,
    });
    return {
      id: userId,
      displayName: user?.name || user?.username || 'User',
      username: user?.username || userId,
      avatar: user?.image || null,
    };
  }

  private async emitToGroupMembers(groupId: string, event: string, payload: unknown): Promise<void> {
    const memberIds = await this.getGroupMemberIds(groupId);
    for (const memberId of memberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, event, payload);
    }
  }

  private async logActivitySafe(call: any): Promise<void> {
    try {
      await this.groupsService.createGroupCallActivityMessage(call);
    } catch (err: any) {
      this.logger.warn(`Failed to create group call activity message for ${call.id}: ${err?.message}`);
    }
  }

  private async isUserBusyInAnotherCall(userId: string, excludeGroupCallId?: string): Promise<boolean> {
    const activeDirect = await this.db.call.findFirst({
      where: {
        OR: [{ callerId: userId }, { recipientId: userId }],
        status: { in: ['INITIATING', 'RINGING', 'CONNECTING', 'CONNECTED'] },
      },
      select: { id: true },
    });
    if (activeDirect) return true;

    const activeGroup = await this.db.groupCallParticipant.findFirst({
      where: {
        userId,
        status: { in: ['JOINED', 'DISCONNECTED'] },
        call: {
          status: { in: ACTIVE_CALL_STATUSES },
          ...(excludeGroupCallId ? { id: { not: excludeGroupCallId } } : {}),
        },
      },
      select: { id: true },
    });
    return Boolean(activeGroup);
  }

  async initiateGroupCall(
    initiatorId: string,
    groupId: string,
    type: CallType,
    inviteeIds: string[],
  ): Promise<InitiateGroupCallResponseDto> {
    const { group } = await this.assertGroupMember(groupId, initiatorId);

    const uniqueInvitees = Array.from(
      new Set((inviteeIds || []).map((id) => id.trim()).filter((id) => id && id !== initiatorId)),
    );
    if (uniqueInvitees.length === 0) {
      throw new BadRequestException('Select at least one group member to call');
    }

    const memberSet = new Set<string>(group.members.map((m: { userId: string }) => m.userId));
    const invalidIds = uniqueInvitees.filter((id) => !memberSet.has(id));
    if (invalidIds.length > 0) {
      throw new ForbiddenException('You can only invite current members of this group');
    }

    if (uniqueInvitees.length + 1 > this.maxParticipants) {
      throw new BadRequestException(
        `A group call supports up to ${this.maxParticipants} participants (including you)`,
      );
    }

    const callerBusy = await this.isUserBusyInAnotherCall(initiatorId);
    if (callerBusy) {
      throw new ConflictException('You already have an active call');
    }

    const existingActive = await this.db.groupCall.findFirst({
      where: {
        groupId,
        status: { in: ACTIVE_CALL_STATUSES },
      },
      select: { id: true },
    });
    if (existingActive) {
      throw new ConflictException('This group already has an active call. Join the ongoing call instead.');
    }

    const roomName = `gcall_${groupId.slice(-8)}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date();

    const onlineFlags = await Promise.all(
      uniqueInvitees.map(async (id) => ({
        id,
        online: await this.realtime.isUserOnline(id),
        busy: await this.isUserBusyInAnotherCall(id),
      })),
    );
    const eligibleToRing = onlineFlags.filter((f) => f.online && !f.busy).map((f) => f.id);
    const skippedInviteeIds = onlineFlags.filter((f) => !f.online || f.busy).map((f) => f.id);

    let created: any;
    try {
      created = await this.db.$transaction(async (tx: any) => {
        const call = await tx.groupCall.create({
          data: {
            groupId,
            conversationId: group.conversation.id,
            initiatorId,
            type,
            status: 'RINGING',
            roomName,
            provider: this.livekit.providerName,
            startedAt: now,
          },
        });

        await tx.groupCallParticipant.createMany({
          data: [
            {
              callId: call.id,
              userId: initiatorId,
              status: 'JOINED',
              invitedById: initiatorId,
              isCameraOn: type === 'VIDEO',
              isMuted: false,
              invitedAt: now,
              respondedAt: now,
              joinedAt: now,
            },
            ...uniqueInvitees.map((userId) => ({
              callId: call.id,
              userId,
              status: eligibleToRing.includes(userId) ? 'INVITED' : 'MISSED',
              invitedById: initiatorId,
              invitedAt: now,
              respondedAt: eligibleToRing.includes(userId) ? null : now,
            })),
          ],
        });

        return tx.groupCall.findUnique({
          where: { id: call.id },
          include: GROUP_CALL_INCLUDE,
        });
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException('This group already has an active call. Join the ongoing call instead.');
      }
      throw err;
    }

    const acquired = await this.acquireBusyLock(initiatorId, created.id);
    if (!acquired) {
      await this.db.groupCall.update({
        where: { id: created.id },
        data: { status: 'ENDED', endReason: 'caller_busy', endedAt: new Date() },
      });
      throw new ConflictException('You already have an active call');
    }

    await this.setGroupActiveCache(groupId, created.id);

    try {
      await this.livekit.createGroupCallRoom(roomName, this.maxParticipants);
      const userProfile = await this.getUserProfileForToken(initiatorId);
      const tokenRes = await this.livekit.createGroupCallParticipantToken(
        roomName,
        userProfile,
        this.tokenTtlSec,
      );

      const dto = mapGroupCallToDto(created)!;
      this.logger.log(
        `Group call initiated: id=${dto.id} group=${groupId} type=${type} initiator=${initiatorId} invited=${eligibleToRing.length} skipped=${skippedInviteeIds.length}`,
      );

      // Ring ONLY the selected online, non-busy invitees
      for (const inviteeId of eligibleToRing) {
        this.realtime.emitToRoom(`user:${inviteeId}`, SocketEvents.GROUP_CALL_INCOMING, {
          call: dto,
          group: dto.group,
          caller: dto.initiator,
          participantCount: dto.activeParticipantCount,
        });
      }

      // Notify group members so the active call banner updates
      await this.emitToGroupMembers(groupId, SocketEvents.GROUP_CALL_STARTED, {
        groupId,
        callId: dto.id,
        type: dto.type,
        status: dto.status,
        initiator: dto.initiator,
        activeParticipantCount: dto.activeParticipantCount,
        startedAt: dto.startedAt,
      });

      this.scheduleRingTimeout(dto.id);

      return {
        call: dto,
        livekitUrl: tokenRes.livekitUrl,
        token: tokenRes.token,
        provider: tokenRes.provider,
        skippedInviteeIds,
      };
    } catch (err) {
      await this.releaseBusyLock(initiatorId, created.id);
      await this.clearGroupActiveCache(groupId);
      this.clearRingTimer(created.id);
      await this.db.groupCall.update({
        where: { id: created.id },
        data: { status: 'ENDED', endReason: 'provider_error', endedAt: new Date() },
      });
      throw err;
    }
  }

  async getActiveCallForUser(userId: string): Promise<GroupCallDto | null> {
    const participation = await this.db.groupCallParticipant.findFirst({
      where: {
        userId,
        status: { in: ['INVITED', 'RINGING', 'JOINED', 'DISCONNECTED'] },
        call: { status: { in: ACTIVE_CALL_STATUSES } },
      },
      include: { call: { include: GROUP_CALL_INCLUDE } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!participation?.call) return null;
    if (await this.expireStaleRingingCall(participation.call)) {
      return null;
    }
    return mapGroupCallToDto(participation.call);
  }

  async getActiveCallForGroup(groupId: string, userId: string): Promise<GroupCallDto | null> {
    await this.assertGroupMember(groupId, userId);
    const call = await this.db.groupCall.findFirst({
      where: {
        groupId,
        status: { in: ACTIVE_CALL_STATUSES },
      },
      include: GROUP_CALL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    if (!call) return null;
    if (await this.expireStaleRingingCall(call)) {
      return null;
    }
    return mapGroupCallToDto(call);
  }

  private async expireStaleRingingCall(call: any): Promise<boolean> {
    if (call.status !== 'RINGING') return false;
    const ageMs = Date.now() - new Date(call.startedAt).getTime();
    if (ageMs <= this.ringTimeoutSec * 1000) return false;
    await this.handleRingTimeout(call.id);
    return true;
  }

  async getGroupCallHistory(
    groupId: string,
    userId: string,
    limit = 30,
    cursor?: string,
  ): Promise<GroupCallHistoryResponseDto> {
    await this.assertGroupMember(groupId, userId);
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await this.db.groupCall.findMany({
      where: { groupId },
      include: GROUP_CALL_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: safeLimit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > safeLimit;
    const page = hasMore ? rows.slice(0, safeLimit) : rows;
    return {
      items: page.map((r: any) => mapGroupCallToDto(r)!),
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
    };
  }

  async getCallById(callId: string, userId: string): Promise<GroupCallDto> {
    const call = await this.findCallOrThrow(callId);
    await this.assertGroupMember(call.groupId, userId);
    return mapGroupCallToDto(call)!;
  }

  async markRinging(callId: string, userId: string): Promise<GroupCallDto> {
    const call = await this.findCallOrThrow(callId);
    const participant = call.participants.find((p: any) => p.userId === userId);
    if (!participant) {
      throw new ForbiddenException('You are not invited to this call');
    }
    if (participant.status === 'INVITED') {
      await this.db.groupCallParticipant.updateMany({
        where: { callId, userId, status: 'INVITED' },
        data: { status: 'RINGING' },
      });
      const updated = await this.findCallOrThrow(callId);
      const dto = mapGroupCallToDto(updated)!;
      const updatedParticipant = dto.participants.find((p) => p.userId === userId);
      if (updatedParticipant) {
        await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, {
          callId,
          groupId: dto.groupId,
          participant: updatedParticipant,
          activeParticipantCount: dto.activeParticipantCount,
        });
      }
      return dto;
    }
    return mapGroupCallToDto(call)!;
  }

  async acceptCall(
    callId: string,
    userId: string,
    deviceId?: string,
  ): Promise<JoinGroupCallResponseDto> {
    const call = await this.findCallOrThrow(callId);
    await this.assertGroupMember(call.groupId, userId);

    const participant = call.participants.find((p: any) => p.userId === userId);
    if (!participant) {
      throw new ForbiddenException('You were not invited to this call');
    }
    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      throw new ConflictException('This call has already ended');
    }

    const res = await this.joinCallInternal(call, userId, deviceId);
    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.GROUP_CALL_HANDLED, {
      callId,
      action: 'accepted',
      deviceId: deviceId || null,
    });
    return res;
  }

  async joinCall(
    callId: string,
    userId: string,
    deviceId?: string,
  ): Promise<JoinGroupCallResponseDto> {
    const call = await this.findCallOrThrow(callId);
    await this.assertGroupMember(call.groupId, userId);
    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      throw new ConflictException('This call has already ended');
    }
    return this.joinCallInternal(call, userId, deviceId);
  }

  private async joinCallInternal(
    call: any,
    userId: string,
    _deviceId?: string,
  ): Promise<JoinGroupCallResponseDto> {
    const callId = call.id;
    const activeCount = call.participants.filter(
      (p: any) => (p.status === 'JOINED' || p.status === 'DISCONNECTED') && p.userId !== userId,
    ).length;
    if (activeCount >= this.maxParticipants) {
      throw new ConflictException(`This call has reached the maximum of ${this.maxParticipants} participants`);
    }

    const busyElsewhere = await this.isUserBusyInAnotherCall(userId, callId);
    if (busyElsewhere) {
      throw new ConflictException('You are already participating in another call');
    }

    this.clearDisconnectTimer(callId, userId);
    const now = new Date();

    await this.db.groupCallParticipant.upsert({
      where: { callId_userId: { callId, userId } },
      update: {
        status: 'JOINED',
        respondedAt: now,
        joinedAt: now,
        leftAt: null,
      },
      create: {
        callId,
        userId,
        status: 'JOINED',
        invitedById: call.initiatorId,
        isCameraOn: call.type === 'VIDEO',
        isMuted: false,
        invitedAt: now,
        respondedAt: now,
        joinedAt: now,
      },
    });

    if (call.status === 'RINGING' && userId !== call.initiatorId) {
      await this.db.groupCall.updateMany({
        where: { id: callId, status: 'RINGING' },
        data: { status: 'ACTIVE', activatedAt: now },
      });
      this.clearRingTimer(callId);
    }

    await this.acquireBusyLock(userId, callId);
    await this.refreshBusyLock(userId, callId);
    await this.setGroupActiveCache(call.groupId, callId);

    const userProfile = await this.getUserProfileForToken(userId);
    const tokenRes = await this.livekit.createGroupCallParticipantToken(
      call.roomName,
      userProfile,
      this.tokenTtlSec,
    );

    const updated = await this.findCallOrThrow(callId);
    const dto = mapGroupCallToDto(updated)!;
    const joinedParticipant = dto.participants.find((p) => p.userId === userId);

    if (joinedParticipant) {
      await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, {
        callId,
        groupId: dto.groupId,
        participant: joinedParticipant,
        activeParticipantCount: dto.activeParticipantCount,
      });
    }

    await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_UPDATED, {
      groupId: dto.groupId,
      callId,
      type: dto.type,
      status: dto.status,
      activeParticipantCount: dto.activeParticipantCount,
    });

    return {
      call: dto,
      livekitUrl: tokenRes.livekitUrl,
      token: tokenRes.token,
      provider: tokenRes.provider,
    };
  }

  async declineCall(callId: string, userId: string): Promise<GroupCallDto> {
    const call = await this.findCallOrThrow(callId);
    const participant = call.participants.find((p: any) => p.userId === userId);
    if (!participant) {
      throw new ForbiddenException('You are not invited to this call');
    }

    const now = new Date();
    const res = await this.db.groupCallParticipant.updateMany({
      where: { callId, userId, status: { in: ['INVITED', 'RINGING'] } },
      data: { status: 'DECLINED', respondedAt: now },
    });

    if (res.count === 0) {
      throw new ConflictException('Invitation is no longer active');
    }

    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.GROUP_CALL_HANDLED, {
      callId,
      action: 'declined',
    });

    const updated = await this.findCallOrThrow(callId);
    const dto = mapGroupCallToDto(updated)!;
    const updatedParticipant = dto.participants.find((p) => p.userId === userId);
    if (updatedParticipant) {
      await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, {
        callId,
        groupId: dto.groupId,
        participant: updatedParticipant,
        activeParticipantCount: dto.activeParticipantCount,
      });
    }

    // If still RINGING and no pending invitations remain, end call cleanly
    const stillPending = updated.participants.some(
      (p: any) => p.status === 'INVITED' || p.status === 'RINGING',
    );
    const otherJoined = updated.participants.filter(
      (p: any) => p.status === 'JOINED' && p.userId !== updated.initiatorId,
    );
    if (updated.status === 'RINGING' && !stillPending && otherJoined.length === 0) {
      return this.finalizeCallEnded(updated, 'all_declined', userId);
    }

    return dto;
  }

  async inviteMembers(
    callId: string,
    actorId: string,
    userIds: string[],
  ): Promise<InviteGroupCallMembersResponseDto> {
    const call = await this.findCallOrThrow(callId);
    const { group } = await this.assertGroupMember(call.groupId, actorId);
    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      throw new ConflictException('This call has already ended');
    }

    const actorPart = call.participants.find((p: any) => p.userId === actorId);
    if (!actorPart || actorPart.status !== 'JOINED') {
      throw new ForbiddenException('Only active participants can invite more members');
    }

    const memberSet = new Set<string>(group.members.map((m: { userId: string }) => m.userId));
    const uniqueTargets = Array.from(
      new Set((userIds || []).map((id) => id.trim()).filter((id) => id && id !== actorId)),
    );
    const invalidIds = uniqueTargets.filter((id) => !memberSet.has(id));
    if (invalidIds.length > 0) {
      throw new ForbiddenException('You can only invite current members of this group');
    }

    const alreadyJoined = new Set<string>(
      call.participants.filter((p: any) => p.status === 'JOINED').map((p: any) => p.userId),
    );
    const activeCount = alreadyJoined.size;
    if (activeCount >= this.maxParticipants) {
      throw new ConflictException(`Call already has the maximum of ${this.maxParticipants} participants`);
    }

    const invitedIds: string[] = [];
    const skippedIds: string[] = [];
    const now = new Date();

    for (const targetId of uniqueTargets) {
      if (alreadyJoined.has(targetId)) {
        skippedIds.push(targetId);
        continue;
      }
      const online = await this.realtime.isUserOnline(targetId);
      const busy = await this.isUserBusyInAnotherCall(targetId, callId);
      if (!online || busy) {
        skippedIds.push(targetId);
        continue;
      }
      await this.db.groupCallParticipant.upsert({
        where: { callId_userId: { callId, userId: targetId } },
        update: { status: 'INVITED', invitedById: actorId, invitedAt: now, respondedAt: null },
        create: {
          callId,
          userId: targetId,
          status: 'INVITED',
          invitedById: actorId,
          invitedAt: now,
        },
      });
      invitedIds.push(targetId);
    }

    const updated = await this.findCallOrThrow(callId);
    const dto = mapGroupCallToDto(updated)!;

    for (const targetId of invitedIds) {
      this.realtime.emitToRoom(`user:${targetId}`, SocketEvents.GROUP_CALL_INVITED, {
        call: dto,
        group: dto.group,
        caller: dto.initiator,
        participantCount: dto.activeParticipantCount,
      });
    }

    return { call: dto, invitedIds, skippedIds };
  }

  async leaveCall(callId: string, userId: string): Promise<GroupCallDto> {
    const call = await this.findCallOrThrow(callId);
    const participant = call.participants.find((p: any) => p.userId === userId);
    if (!participant) {
      throw new ForbiddenException('You are not a participant in this call');
    }

    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      return mapGroupCallToDto(call)!;
    }

    this.clearDisconnectTimer(callId, userId);
    const now = new Date();

    await this.db.groupCallParticipant.updateMany({
      where: { callId, userId, status: { in: ['JOINED', 'DISCONNECTED'] } },
      data: { status: 'LEFT', leftAt: now },
    });
    await this.releaseBusyLock(userId, callId);

    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.GROUP_CALL_HANDLED, {
      callId,
      action: 'left',
    });

    const updated = await this.findCallOrThrow(callId);
    const dto = mapGroupCallToDto(updated)!;
    const leftPart = dto.participants.find((p) => p.userId === userId);
    if (leftPart) {
      await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, {
        callId,
        groupId: dto.groupId,
        participant: leftPart,
        activeParticipantCount: dto.activeParticipantCount,
      });
    }

    const remainingActive = updated.participants.filter(
      (p: any) => p.status === 'JOINED' || p.status === 'DISCONNECTED',
    );
    if (remainingActive.length === 0) {
      const reason = updated.status === 'RINGING' ? 'caller_cancelled' : 'last_participant_left';
      return this.finalizeCallEnded(updated, reason, userId);
    }

    await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_UPDATED, {
      groupId: dto.groupId,
      callId,
      type: dto.type,
      status: dto.status,
      activeParticipantCount: dto.activeParticipantCount,
    });

    return dto;
  }

  async endCallForAll(callId: string, actorId: string, reason?: string): Promise<GroupCallDto> {
    const call = await this.findCallOrThrow(callId);
    const { group, member } = await this.assertGroupMember(call.groupId, actorId);

    const isAuthorized =
      call.initiatorId === actorId ||
      group.creatorId === actorId ||
      member.role === 'ADMIN';

    if (!isAuthorized) {
      throw new ForbiddenException('Only the call initiator or a group admin can end the call for everyone');
    }

    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      return mapGroupCallToDto(call)!;
    }

    return this.finalizeCallEnded(call, reason || 'ended_by_host', actorId);
  }

  private async finalizeCallEnded(
    call: any,
    endReason: string,
    endedByUserId?: string | null,
  ): Promise<GroupCallDto> {
    const callId = call.id;
    const now = new Date();
    const anchor = call.activatedAt ? new Date(call.activatedAt) : null;
    const durationSec = anchor
      ? Math.max(0, Math.round((now.getTime() - anchor.getTime()) / 1000))
      : null;

    const res = await this.db.groupCall.updateMany({
      where: { id: callId, status: { in: ACTIVE_CALL_STATUSES } },
      data: { status: 'ENDED', endReason, endedAt: now, durationSec },
    });

    if (res.count === 0) {
      const latest = await this.findCallOrThrow(callId);
      return mapGroupCallToDto(latest)!;
    }

    this.clearRingTimer(callId);
    for (const p of call.participants || []) {
      this.clearDisconnectTimer(callId, p.userId);
      await this.releaseBusyLock(p.userId, callId);
    }
    await this.clearGroupActiveCache(call.groupId);

    // Mark still-invited/ringing participants MISSED, and still-joined/disconnected LEFT
    await this.db.groupCallParticipant.updateMany({
      where: { callId, status: { in: ['INVITED', 'RINGING'] } },
      data: { status: 'MISSED', respondedAt: now },
    });
    await this.db.groupCallParticipant.updateMany({
      where: { callId, status: { in: ['JOINED', 'DISCONNECTED'] } },
      data: { status: 'LEFT', leftAt: now },
    });

    await this.livekit.endRoom(call.roomName);

    const updated = await this.findCallOrThrow(callId);
    await this.logActivitySafe(updated);
    const dto = mapGroupCallToDto(updated)!;

    await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_ENDED, {
      callId,
      groupId: dto.groupId,
      status: 'ENDED',
      endReason,
      endedAt: now.toISOString(),
      durationSec,
      endedByUserId: endedByUserId || null,
    });

    return dto;
  }

  async issueReconnectToken(callId: string, userId: string): Promise<GroupCallTokenResponseDto> {
    const call = await this.findCallOrThrow(callId);
    await this.assertGroupMember(call.groupId, userId);
    if (!ACTIVE_CALL_STATUSES.includes(call.status)) {
      throw new ConflictException('Call is not active');
    }
    await this.refreshBusyLock(userId, callId);
    const profile = await this.getUserProfileForToken(userId);
    return this.livekit.createGroupCallParticipantToken(call.roomName, profile, this.tokenTtlSec);
  }

  async updateMediaState(
    callId: string,
    userId: string,
    patch: { isMuted?: boolean; isCameraOn?: boolean },
  ): Promise<{ callId: string; userId: string; isMuted?: boolean; isCameraOn?: boolean } | null> {
    const call = await this.db.groupCall.findUnique({
      where: { id: callId },
      include: { participants: { where: { userId } } },
    });
    if (!call || !ACTIVE_CALL_STATUSES.includes(call.status)) return null;
    const part = call.participants?.[0];
    if (!part || part.status !== 'JOINED') return null;

    const data: Record<string, boolean> = {};
    if (typeof patch.isMuted === 'boolean') data.isMuted = patch.isMuted;
    if (typeof patch.isCameraOn === 'boolean') data.isCameraOn = patch.isCameraOn;

    if (Object.keys(data).length > 0) {
      await this.db.groupCallParticipant.update({
        where: { id: part.id },
        data,
      });
    }

    // Upgrade voice call to video when a participant turns camera on
    if (patch.isCameraOn === true && call.type === 'VOICE') {
      await this.db.groupCall.updateMany({
        where: { id: callId, type: 'VOICE' },
        data: { type: 'VIDEO' },
      });
      await this.emitToGroupMembers(call.groupId, SocketEvents.GROUP_CALL_TYPE_UPGRADED, {
        callId,
        groupId: call.groupId,
        type: 'VIDEO',
        upgradedByUserId: userId,
      });
    }

    return { callId, userId, ...data };
  }

  async handleRingTimeout(callId: string): Promise<void> {
    this.clearRingTimer(callId);
    const call = await this.db.groupCall.findUnique({
      where: { id: callId },
      include: GROUP_CALL_INCLUDE,
    });
    if (!call || call.status !== 'RINGING') return;

    const otherJoined = call.participants.filter(
      (p: any) => p.status === 'JOINED' && p.userId !== call.initiatorId,
    );
    if (otherJoined.length > 0) return;

    await this.finalizeCallEnded(call, 'timeout', null);
  }

  async handleDisconnectTimeout(callId: string, userId: string): Promise<void> {
    this.clearDisconnectTimer(callId, userId);
    const participant = await this.db.groupCallParticipant.findUnique({
      where: { callId_userId: { callId, userId } },
    });
    if (!participant || participant.status !== 'DISCONNECTED') return;
    await this.leaveCall(callId, userId);
  }

  // GroupCallSocketHandler implementation
  async canJoinCallRoom(callId: string, userId: string): Promise<boolean> {
    try {
      const call = await this.db.groupCall.findUnique({
        where: { id: callId },
        select: { groupId: true, status: true },
      });
      if (!call || !ACTIVE_CALL_STATUSES.includes(call.status)) return false;
      const member = await this.db.groupMember.findUnique({
        where: { groupId_userId: { groupId: call.groupId, userId } },
        select: { id: true },
      });
      return Boolean(member);
    } catch {
      return false;
    }
  }

  async handleMediaStateChange(
    callId: string,
    userId: string,
    patch: { isMuted?: boolean; isCameraOn?: boolean },
  ) {
    return this.updateMediaState(callId, userId, patch);
  }

  async handleSocketDisconnect(callId: string, userId: string): Promise<void> {
    const res = await this.db.groupCallParticipant.updateMany({
      where: { callId, userId, status: 'JOINED' },
      data: { status: 'DISCONNECTED' },
    });
    if (res.count === 0) return;

    const call = await this.db.groupCall.findUnique({
      where: { id: callId },
      include: GROUP_CALL_INCLUDE,
    });
    if (!call || !ACTIVE_CALL_STATUSES.includes(call.status)) return;

    const dto = mapGroupCallToDto(call)!;
    const part = dto.participants.find((p) => p.userId === userId);
    if (part) {
      await this.emitToGroupMembers(dto.groupId, SocketEvents.GROUP_CALL_PARTICIPANT_UPDATED, {
        callId,
        groupId: dto.groupId,
        participant: part,
        activeParticipantCount: dto.activeParticipantCount,
      });
    }
    this.scheduleDisconnectGrace(callId, userId);
  }

  async handleWebhookEvent(event: any): Promise<void> {
    const eventType = event?.event;
    const roomName = event?.room?.name;
    if (!eventType || !roomName) return;

    const call = await this.db.groupCall.findUnique({
      where: { roomName },
      include: GROUP_CALL_INCLUDE,
    });
    if (!call || !ACTIVE_CALL_STATUSES.includes(call.status)) return;

    if (eventType === 'room_finished') {
      await this.finalizeCallEnded(call, 'room_finished', null);
      return;
    }

    let userId: string | null = null;
    if (event?.participant?.metadata) {
      try {
        const parsed = JSON.parse(event.participant.metadata);
        if (typeof parsed?.userId === 'string') userId = parsed.userId;
      } catch {
        // ignore malformed metadata
      }
    }
    if (!userId) return;

    if (eventType === 'participant_left') {
      await this.handleSocketDisconnect(call.id, userId);
    } else if (eventType === 'participant_joined') {
      this.clearDisconnectTimer(call.id, userId);
      await this.db.groupCallParticipant.updateMany({
        where: { callId: call.id, userId, status: 'DISCONNECTED' },
        data: { status: 'JOINED' },
      });
    }
  }
}
