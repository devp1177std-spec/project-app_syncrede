import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { GroupMemberRole } from '@social/database';
import {
  ChatMessageType,
  GroupDto,
  GroupJoinRequestDto,
  GroupListResponseDto,
  GroupMemberDto,
  GroupMembershipStatus,
  GroupMessageDto,
  GroupReadSocketPayload,
  GroupUserPreviewDto,
  MarkConversationReadPayload,
  MarkConversationReadResponseDto,
  SendChatMessagePayload,
  SocketEvents,
} from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { StorageService } from '../storage/storage.service';
import {
  CHAT_MESSAGE_INCLUDE,
  buildChatPreviewText,
  buildSignedAttachmentUrl,
  mapChatAttachmentToDto,
  mapChatPollToDto,
  normalizeLocationInput,
  normalizePollInput,
  validateAndNormalizeChatAttachments,
} from '../messages/chat-attachment.util';
import {
  buildUnreadMessageWhere,
  isWatermarkAhead,
  parseClampedUpTo,
  type ReadWatermark,
} from '../messages/chat-unread.util';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { CreateGroupDto, UpdateGroupDto } from './dto/groups.dto';

const USER_PREVIEW_SELECT = {
  id: true,
  username: true,
  name: true,
  image: true,
};

function toUserPreview(
  u: {
    id: string;
    username: string | null;
    name: string;
    image: string | null;
  },
  isOnline?: boolean,
): GroupUserPreviewDto {
  return {
    id: u.id,
    username: u.username || u.id,
    displayName: u.name || u.username || 'User',
    avatar: u.image || null,
    ...(typeof isOnline === 'boolean' ? { isOnline } : {}),
  };
}

function formatMessageTime(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const formattedHours = hours % 12 || 12;
  const formattedMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${formattedHours}:${formattedMinutes} ${ampm}`;
}

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() @Inject(REDIS_CLIENT) private readonly redisClient?: Redis,
    @Optional() private readonly storageService?: StorageService,
  ) {}

  private get db(): any {
    return this.prisma.client;
  }

  private async resolvePresenceMap(userIds: string[]): Promise<Map<string, boolean>> {
    const map = new Map<string, boolean>();
    if (!this.redisClient || userIds.length === 0) return map;
    try {
      const keys = userIds.map((id) => `user:presence:${id}`);
      const values = await this.redisClient.mget(...keys);
      userIds.forEach((id, idx) => {
        map.set(id, Boolean(values[idx]));
      });
    } catch {
      // Safe fallback when Redis presence is momentarily unavailable
    }
    return map;
  }

  private toMemberDto(
    member: {
      id: string;
      groupId: string;
      userId: string;
      role: string;
      joinedAt: Date;
      user: { id: string; username: string | null; name: string; image: string | null };
    },
    presenceMap?: Map<string, boolean>,
  ): GroupMemberDto {
    const isOnline = presenceMap?.has(member.userId) ? presenceMap.get(member.userId) : undefined;
    return {
      id: member.id,
      groupId: member.groupId,
      userId: member.userId,
      role: member.role === GroupMemberRole.ADMIN ? 'ADMIN' : 'MEMBER',
      joinedAt: member.joinedAt.toISOString(),
      user: toUserPreview(member.user, isOnline),
    };
  }

  private toJoinRequestDto(request: {
    id: string;
    groupId: string;
    userId: string;
    status: string;
    reviewedBy?: string | null;
    reviewedAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
    user?: { id: string; username: string | null; name: string; image: string | null };
  }): GroupJoinRequestDto {
    return {
      id: request.id,
      groupId: request.groupId,
      userId: request.userId,
      status: request.status as GroupJoinRequestDto['status'],
      reviewedBy: request.reviewedBy ?? null,
      reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
      createdAt: request.createdAt.toISOString(),
      updatedAt: request.updatedAt.toISOString(),
      ...(request.user ? { user: toUserPreview(request.user) } : {}),
    };
  }

  private toGroupDto(
    group: {
      id: string;
      name: string;
      description: string | null;
      imageUrl: string | null;
      isPrivate: boolean;
      creatorId: string;
      memberCount: number;
      createdAt: Date;
      updatedAt: Date;
      conversation?: {
        id: string;
        lastMessageText: string | null;
        lastMessageAt: Date | null;
        lastMessageSenderId: string | null;
      } | null;
      members?: Array<{
        id: string;
        groupId: string;
        userId: string;
        role: string;
        joinedAt: Date;
        user: { id: string; username: string | null; name: string; image: string | null };
      }>;
    },
    isMember: boolean,
    includeMembers = false,
    presenceMap?: Map<string, boolean>,
    unread: { unreadCount: number; lastReadAt: Date | null; lastReadMessageId: string | null } = {
      unreadCount: 0,
      lastReadAt: null,
      lastReadMessageId: null,
    },
    membershipStatus?: GroupMembershipStatus,
  ): GroupDto {
    const resolvedStatus: GroupMembershipStatus =
      membershipStatus ?? (isMember ? 'JOINED' : 'NOT_JOINED');

    const dto: GroupDto = {
      id: group.id,
      name: group.name,
      description: group.description,
      imageUrl: group.imageUrl,
      isPrivate: Boolean(group.isPrivate),
      creatorId: group.creatorId,
      memberCount: group.memberCount,
      isMember,
      membershipStatus: resolvedStatus,
      conversationId: group.conversation?.id ?? null,
      conversationType: 'GROUP',
      lastMessage: group.conversation?.lastMessageText ?? null,
      lastMessageAt: group.conversation?.lastMessageAt
        ? group.conversation.lastMessageAt.toISOString()
        : null,
      lastMessageSenderId: group.conversation?.lastMessageSenderId ?? null,
      hasUnread: isMember ? unread.unreadCount > 0 : false,
      unreadCount: isMember ? unread.unreadCount : 0,
      lastReadAt: isMember && unread.lastReadAt ? unread.lastReadAt.toISOString() : null,
      lastReadMessageId: isMember ? unread.lastReadMessageId ?? null : null,
      createdAt: group.createdAt.toISOString(),
      updatedAt: group.updatedAt.toISOString(),
    };

    if (includeMembers && Array.isArray(group.members)) {
      dto.members = group.members.map((m) => this.toMemberDto(m, presenceMap));
    }

    return dto;
  }

  private async getGroupWithMembersOrThrow(groupId: string) {
    const group = await this.db.group.findUnique({
      where: { id: groupId },
      include: {
        conversation: true,
        members: {
          include: { user: { select: USER_PREVIEW_SELECT } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
    if (!group) {
      throw new NotFoundException('Group not found');
    }
    return group;
  }

  private ensureAdmin(group: any, actorId: string) {
    const member = group.members?.find((m: { userId: string; role: string }) => m.userId === actorId);
    if (!member) {
      throw new ForbiddenException('Only group members can perform this action');
    }
    if (member.role !== GroupMemberRole.ADMIN && group.creatorId !== actorId) {
      throw new ForbiddenException('Only group admins can perform this action');
    }
    return member;
  }

  async createGroup(creatorId: string, input: CreateGroupDto): Promise<GroupDto> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new BadRequestException('Group name is required');
    }

    const trimmedDesc = input.description?.trim() || null;
    const trimmedImage = input.imageUrl?.trim() || null;

    const requestedIds = Array.from(
      new Set((input.memberIds || []).map((id) => id.trim()).filter((id) => id && id !== creatorId)),
    );

    if (requestedIds.length > 0) {
      const existingUsers = await this.db.user.findMany({
        where: { id: { in: requestedIds } },
        select: { id: true },
      });
      const existingSet = new Set(existingUsers.map((u: { id: string }) => u.id));
      const missingIds = requestedIds.filter((id) => !existingSet.has(id));
      if (missingIds.length > 0) {
        throw new BadRequestException(`Some selected users do not exist: ${missingIds.join(', ')}`);
      }
    }

    const allMemberIds = [creatorId, ...requestedIds];

    const created = await this.db.$transaction(async (tx: any) => {
      const group = await tx.group.create({
        data: {
          name: trimmedName,
          description: trimmedDesc,
          imageUrl: trimmedImage,
          isPrivate: Boolean(input.isPrivate),
          creatorId,
          memberCount: allMemberIds.length,
        },
      });

      const now = new Date();
      await tx.groupMember.createMany({
        data: allMemberIds.map((userId) => ({
          groupId: group.id,
          userId,
          role: userId === creatorId ? GroupMemberRole.ADMIN : GroupMemberRole.MEMBER,
          lastReadAt: now,
        })),
      });

      const conversation = await tx.groupConversation.create({
        data: {
          groupId: group.id,
        },
      });

      const members = await tx.groupMember.findMany({
        where: { groupId: group.id },
        include: { user: { select: USER_PREVIEW_SELECT } },
        orderBy: { joinedAt: 'asc' },
      });

      return { ...group, conversation, members };
    });

    const presenceMap = await this.resolvePresenceMap(allMemberIds);
    const dto = this.toGroupDto(created, true, true, presenceMap);

    for (const memberId of allMemberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_CREATED, dto);
    }

    return dto;
  }

  async listGroups(
    viewerId: string,
    params: { q?: string; joinedOnly?: boolean; limit?: number; cursor?: string } = {},
  ): Promise<GroupListResponseDto> {
    const trimmedQuery = params.q?.trim();
    const limit = Math.min(Math.max(Number(params.limit) || 50, 1), 100);
    const cursor = params.cursor?.trim() || undefined;

    const where: any = {};
    if (trimmedQuery) {
      where.OR = [
        { name: { contains: trimmedQuery, mode: 'insensitive' } },
        { description: { contains: trimmedQuery, mode: 'insensitive' } },
      ];
    }
    if (params.joinedOnly) {
      where.members = { some: { userId: viewerId } };
    }

    const [groups, total] = await Promise.all([
      this.db.group.findMany({
        where,
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          conversation: true,
          members: {
            where: { userId: viewerId },
            select: { id: true, userId: true, joinedAt: true, lastReadAt: true, lastReadMessageId: true },
          },
          joinRequests: {
            where: { userId: viewerId, status: 'PENDING' },
            select: { id: true, status: true },
          },
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      }),
      typeof this.db.group.count === 'function'
        ? this.db.group.count({ where })
        : Promise.resolve(-1),
    ]);

    const hasMore = groups.length > limit;
    const pageRows = hasMore ? groups.slice(0, limit) : groups;

    const items: GroupDto[] = await Promise.all(
      pageRows.map(async (g: any) => {
        const membership = Array.isArray(g.members) && g.members.length > 0 ? g.members[0] : null;
        const hasPendingRequest =
          !membership && Array.isArray(g.joinRequests) && g.joinRequests.length > 0;
        const membershipStatus: GroupMembershipStatus = membership
          ? 'JOINED'
          : hasPendingRequest
            ? 'REQUEST_PENDING'
            : 'NOT_JOINED';

        if (!membership || !g.conversation?.id) {
          return this.toGroupDto(g, Boolean(membership), false, undefined, undefined, membershipStatus);
        }
        const watermark: ReadWatermark = {
          at: membership.lastReadAt
            ? new Date(membership.lastReadAt)
            : membership.joinedAt
              ? new Date(membership.joinedAt)
              : null,
          messageId: membership.lastReadMessageId ?? null,
        };
        const unreadCount = await this.db.groupMessage.count({
          where: buildUnreadMessageWhere(g.conversation.id, viewerId, watermark),
        });
        return this.toGroupDto(
          g,
          true,
          false,
          undefined,
          {
            unreadCount,
            lastReadAt: watermark.at,
            lastReadMessageId: watermark.messageId,
          },
          'JOINED',
        );
      }),
    );

    if (params.joinedOnly && !cursor) {
      items.sort((a, b) => {
        const aTime = new Date(a.lastMessageAt || a.updatedAt || a.createdAt).getTime();
        const bTime = new Date(b.lastMessageAt || b.updatedAt || b.createdAt).getTime();
        return bTime - aTime;
      });
    }

    const nextCursor = hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null;
    const resolvedTotal = total >= 0 ? total : items.length;

    return { items, total: resolvedTotal, nextCursor, hasMore };
  }

  async getGroupById(groupId: string, viewerId: string): Promise<GroupDto> {
    const group = await this.getGroupWithMembersOrThrow(groupId);
    const membership = group.members.find((m: { userId: string }) => m.userId === viewerId);

    // Non-members only receive basic preview metadata (no full member list)
    if (!membership) {
      let membershipStatus: GroupMembershipStatus = 'NOT_JOINED';
      if (this.db.groupJoinRequest?.findUnique) {
        const req = await this.db.groupJoinRequest.findUnique({
          where: { groupId_userId: { groupId, userId: viewerId } },
          select: { status: true },
        });
        if (req?.status === 'PENDING') {
          membershipStatus = 'REQUEST_PENDING';
        }
      }
      return this.toGroupDto(group, false, false, undefined, undefined, membershipStatus);
    }

    const watermark: ReadWatermark = {
      at: membership.lastReadAt
        ? new Date(membership.lastReadAt)
        : membership.joinedAt
          ? new Date(membership.joinedAt)
          : null,
      messageId: membership.lastReadMessageId ?? null,
    };
    const unreadCount = group.conversation?.id
      ? await this.db.groupMessage.count({
          where: buildUnreadMessageWhere(group.conversation.id, viewerId, watermark),
        })
      : 0;

    const presenceMap = await this.resolvePresenceMap(
      group.members.map((m: { userId: string }) => m.userId),
    );
    return this.toGroupDto(group, true, true, presenceMap, {
      unreadCount,
      lastReadAt: watermark.at,
      lastReadMessageId: watermark.messageId,
    });
  }

  async updateGroup(groupId: string, actorId: string, input: UpdateGroupDto): Promise<GroupDto> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    const data: Record<string, any> = {};
    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (!trimmed) throw new BadRequestException('Group name cannot be empty');
      data.name = trimmed;
    }
    if (input.description !== undefined) {
      data.description = input.description?.trim() || null;
    }
    if (input.imageUrl !== undefined) {
      data.imageUrl = input.imageUrl?.trim() || null;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No fields provided to update');
    }

    const updated = await this.db.group.update({
      where: { id: groupId },
      data,
      include: {
        conversation: true,
        members: {
          include: { user: { select: USER_PREVIEW_SELECT } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });

    const memberIds = updated.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(memberIds);
    const dto = this.toGroupDto(updated, true, true, presenceMap);

    for (const memberId of memberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_UPDATED, dto);
    }

    return dto;
  }

  async addMembers(groupId: string, actorId: string, memberIds: string[]): Promise<GroupDto> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    const existingMemberIds = new Set<string>(
      existing.members.map((m: { userId: string }) => m.userId),
    );
    const candidateIds = Array.from(
      new Set((memberIds || []).map((id) => id.trim()).filter((id) => id && !existingMemberIds.has(id))),
    );

    if (candidateIds.length === 0) {
      const presenceMap = await this.resolvePresenceMap(Array.from(existingMemberIds));
      return this.toGroupDto(existing, true, true, presenceMap);
    }

    const foundUsers = await this.db.user.findMany({
      where: { id: { in: candidateIds } },
      select: { id: true },
    });
    const foundSet = new Set(foundUsers.map((u: { id: string }) => u.id));
    const missingIds = candidateIds.filter((id) => !foundSet.has(id));
    if (missingIds.length > 0) {
      throw new BadRequestException(`Some selected users do not exist: ${missingIds.join(', ')}`);
    }

    const updated = await this.db.$transaction(async (tx: any) => {
      const now = new Date();
      await tx.groupMember.createMany({
        data: candidateIds.map((userId) => ({
          groupId,
          userId,
          role: GroupMemberRole.MEMBER,
          lastReadAt: now,
        })),
        skipDuplicates: true,
      });

      const memberCount = await tx.groupMember.count({ where: { groupId } });
      return tx.group.update({
        where: { id: groupId },
        data: { memberCount },
        include: {
          conversation: true,
          members: {
            include: { user: { select: USER_PREVIEW_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      });
    });

    const allMemberIds = updated.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(allMemberIds);
    const dto = this.toGroupDto(updated, true, true, presenceMap);

    for (const addedId of candidateIds) {
      this.realtime.emitToRoom(`user:${addedId}`, SocketEvents.GROUP_CREATED, dto);
    }
    for (const memberId of allMemberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_UPDATED, dto);
    }

    return dto;
  }

  async removeMember(groupId: string, actorId: string, targetUserId: string): Promise<GroupDto> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    if (targetUserId === existing.creatorId) {
      throw new ForbiddenException('The group creator cannot be removed');
    }

    const targetMember = existing.members.find(
      (m: { userId: string }) => m.userId === targetUserId,
    );
    if (!targetMember) {
      throw new NotFoundException('User is not a member of this group');
    }

    const updated = await this.db.$transaction(async (tx: any) => {
      await tx.groupMember.delete({ where: { id: targetMember.id } });
      const memberCount = await tx.groupMember.count({ where: { groupId } });
      return tx.group.update({
        where: { id: groupId },
        data: { memberCount },
        include: {
          conversation: true,
          members: {
            include: { user: { select: USER_PREVIEW_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      });
    });

    const remainingIds = updated.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(remainingIds);
    const dto = this.toGroupDto(updated, true, true, presenceMap);

    const payload = {
      groupId,
      userId: targetUserId,
      memberCount: dto.memberCount,
      removedBy: actorId,
    };

    const notifyIds = Array.from(new Set([targetUserId, ...remainingIds]));
    for (const id of notifyIds) {
      this.realtime.emitToRoom(`user:${id}`, SocketEvents.GROUP_MEMBER_REMOVED, payload);
    }

    return dto;
  }

  async updateMemberRole(
    groupId: string,
    actorId: string,
    targetUserId: string,
    role: 'ADMIN' | 'MEMBER',
  ): Promise<GroupDto> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    if (targetUserId === existing.creatorId && role !== 'ADMIN') {
      throw new ForbiddenException('The group creator cannot be demoted');
    }

    const targetMember = existing.members.find(
      (m: { userId: string }) => m.userId === targetUserId,
    );
    if (!targetMember) {
      throw new NotFoundException('User is not a member of this group');
    }

    const nextRole = role === 'ADMIN' ? GroupMemberRole.ADMIN : GroupMemberRole.MEMBER;
    await this.db.groupMember.update({
      where: { id: targetMember.id },
      data: { role: nextRole },
    });

    const updated = await this.getGroupWithMembersOrThrow(groupId);
    const memberIds = updated.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(memberIds);
    const dto = this.toGroupDto(updated, true, true, presenceMap);

    const payload = {
      groupId,
      userId: targetUserId,
      role,
    };

    for (const memberId of memberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_MEMBER_ROLE_UPDATED, payload);
    }

    return dto;
  }

  async deleteGroup(groupId: string, actorId: string): Promise<{ deleted: boolean; groupId: string }> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    if (existing.creatorId !== actorId) {
      throw new ForbiddenException('Only the group creator can delete this group');
    }

    const memberIds = existing.members.map((m: { userId: string }) => m.userId);
    await this.db.group.delete({ where: { id: groupId } });

    const payload = { groupId, deletedBy: actorId };
    for (const memberId of memberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_DELETED, payload);
    }

    return { deleted: true, groupId };
  }

  async joinGroup(groupId: string, userId: string): Promise<GroupDto> {
    const existingGroup = await this.db.group.findUnique({
      where: { id: groupId },
      include: { conversation: true },
    });
    if (!existingGroup) {
      throw new NotFoundException('Group not found');
    }

    if (existingGroup.isPrivate) {
      const existingMember = await this.db.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (!existingMember) {
        throw new ForbiddenException(
          'This group is private. Please submit a join request instead.',
        );
      }
      const fullGroup = await this.getGroupWithMembersOrThrow(groupId);
      const memberIds = fullGroup.members.map((m: { userId: string }) => m.userId);
      const presenceMap = await this.resolvePresenceMap(memberIds);
      return this.toGroupDto(fullGroup, true, true, presenceMap, undefined, 'JOINED');
    }

    const result = await this.db.$transaction(async (tx: any) => {
      const existingMember = await tx.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });

      if (!existingMember) {
        await tx.groupMember.create({
          data: {
            groupId,
            userId,
            role: GroupMemberRole.MEMBER,
            lastReadAt: new Date(),
          },
        });
      }

      const memberCount = await tx.groupMember.count({ where: { groupId } });
      const updatedGroup = await tx.group.update({
        where: { id: groupId },
        data: { memberCount },
        include: {
          conversation: true,
          members: {
            include: { user: { select: USER_PREVIEW_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      });

      return { updatedGroup, newlyJoined: !existingMember };
    });

    const memberIds = result.updatedGroup.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(memberIds);
    const dto = this.toGroupDto(result.updatedGroup, true, true, presenceMap, undefined, 'JOINED');

    if (result.newlyJoined) {
      const payload = {
        groupId: dto.id,
        userId,
        memberCount: dto.memberCount,
        group: dto,
      };
      for (const m of result.updatedGroup.members) {
        this.realtime.emitToRoom(`user:${m.userId}`, SocketEvents.GROUP_MEMBER_JOINED, payload);
      }
    }

    return dto;
  }

  async requestJoinGroup(groupId: string, userId: string): Promise<GroupJoinRequestDto> {
    const group = await this.db.group.findUnique({
      where: { id: groupId },
      include: {
        members: { select: { userId: true, role: true } },
      },
    });
    if (!group) {
      throw new NotFoundException('Group not found');
    }

    const isAlreadyMember = group.members.some((m: { userId: string }) => m.userId === userId);
    if (isAlreadyMember) {
      throw new ConflictException('You are already a member of this group');
    }

    if (!group.isPrivate) {
      throw new BadRequestException('This group is public and can be joined directly');
    }

    const existing = await this.db.groupJoinRequest.findUnique({
      where: { groupId_userId: { groupId, userId } },
      include: { user: { select: USER_PREVIEW_SELECT } },
    });

    if (existing?.status === 'PENDING') {
      throw new ConflictException('You already have a pending join request for this group');
    }

    const saved = existing
      ? await this.db.groupJoinRequest.update({
          where: { id: existing.id },
          data: { status: 'PENDING', reviewedBy: null, reviewedAt: null },
          include: { user: { select: USER_PREVIEW_SELECT } },
        })
      : await this.db.groupJoinRequest.create({
          data: { groupId, userId, status: 'PENDING' },
          include: { user: { select: USER_PREVIEW_SELECT } },
        });

    const dto = this.toJoinRequestDto(saved);
    const adminIds = Array.from(
      new Set<string>([
        group.creatorId,
        ...group.members
          .filter((m: { role: string }) => m.role === GroupMemberRole.ADMIN)
          .map((m: { userId: string }) => m.userId),
      ]),
    );
    for (const adminId of adminIds) {
      this.realtime.emitToRoom(`user:${adminId}`, SocketEvents.GROUP_JOIN_REQUEST_CREATED, dto);
    }

    return dto;
  }

  async cancelJoinRequest(
    groupId: string,
    userId: string,
  ): Promise<{ cancelled: boolean; groupId: string }> {
    const existing = await this.db.groupJoinRequest.findUnique({
      where: { groupId_userId: { groupId, userId } },
    });
    if (!existing || existing.status !== 'PENDING') {
      throw new NotFoundException('Pending join request not found');
    }
    await this.db.groupJoinRequest.delete({ where: { id: existing.id } });
    return { cancelled: true, groupId };
  }

  async listJoinRequests(groupId: string, actorId: string): Promise<GroupJoinRequestDto[]> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    const rows = await this.db.groupJoinRequest.findMany({
      where: { groupId, status: 'PENDING' },
      include: { user: { select: USER_PREVIEW_SELECT } },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row: any) => this.toJoinRequestDto(row));
  }

  async approveJoinRequest(
    groupId: string,
    requestId: string,
    actorId: string,
  ): Promise<{ request: GroupJoinRequestDto; group: GroupDto }> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    const result = await this.db.$transaction(async (tx: any) => {
      const request = await tx.groupJoinRequest.findUnique({
        where: { id: requestId },
        include: { user: { select: USER_PREVIEW_SELECT } },
      });
      if (!request || request.groupId !== groupId) {
        throw new NotFoundException('Join request not found');
      }
      if (request.status !== 'PENDING') {
        throw new BadRequestException('This join request has already been resolved');
      }

      const updatedRequest = await tx.groupJoinRequest.update({
        where: { id: requestId },
        data: {
          status: 'APPROVED',
          reviewedBy: actorId,
          reviewedAt: new Date(),
        },
        include: { user: { select: USER_PREVIEW_SELECT } },
      });

      const existingMember = await tx.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId: request.userId } },
      });
      if (!existingMember) {
        await tx.groupMember.create({
          data: {
            groupId,
            userId: request.userId,
            role: GroupMemberRole.MEMBER,
            lastReadAt: new Date(),
          },
        });
      }

      const memberCount = await tx.groupMember.count({ where: { groupId } });
      const updatedGroup = await tx.group.update({
        where: { id: groupId },
        data: { memberCount },
        include: {
          conversation: true,
          members: {
            include: { user: { select: USER_PREVIEW_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      });

      return { updatedRequest, updatedGroup, newlyJoined: !existingMember };
    });

    const memberIds = result.updatedGroup.members.map((m: { userId: string }) => m.userId);
    const presenceMap = await this.resolvePresenceMap(memberIds);
    const groupDto = this.toGroupDto(result.updatedGroup, true, true, presenceMap, undefined, 'JOINED');
    const requestDto = this.toJoinRequestDto(result.updatedRequest);

    this.realtime.emitToRoom(
      `user:${requestDto.userId}`,
      SocketEvents.GROUP_JOIN_REQUEST_RESOLVED,
      { request: requestDto, group: groupDto },
    );
    if (result.newlyJoined) {
      this.realtime.emitToRoom(
        `user:${requestDto.userId}`,
        SocketEvents.GROUP_CREATED,
        groupDto,
      );
      const joinPayload = {
        groupId: groupDto.id,
        userId: requestDto.userId,
        memberCount: groupDto.memberCount,
        group: groupDto,
      };
      for (const m of result.updatedGroup.members) {
        this.realtime.emitToRoom(`user:${m.userId}`, SocketEvents.GROUP_MEMBER_JOINED, joinPayload);
      }
    }

    return { request: requestDto, group: groupDto };
  }

  async rejectJoinRequest(
    groupId: string,
    requestId: string,
    actorId: string,
  ): Promise<{ request: GroupJoinRequestDto }> {
    const existing = await this.getGroupWithMembersOrThrow(groupId);
    this.ensureAdmin(existing, actorId);

    const request = await this.db.groupJoinRequest.findUnique({
      where: { id: requestId },
      include: { user: { select: USER_PREVIEW_SELECT } },
    });
    if (!request || request.groupId !== groupId) {
      throw new NotFoundException('Join request not found');
    }
    if (request.status !== 'PENDING') {
      throw new BadRequestException('This join request has already been resolved');
    }

    const updated = await this.db.groupJoinRequest.update({
      where: { id: requestId },
      data: {
        status: 'REJECTED',
        reviewedBy: actorId,
        reviewedAt: new Date(),
      },
      include: { user: { select: USER_PREVIEW_SELECT } },
    });

    const requestDto = this.toJoinRequestDto(updated);
    this.realtime.emitToRoom(
      `user:${requestDto.userId}`,
      SocketEvents.GROUP_JOIN_REQUEST_RESOLVED,
      { request: requestDto },
    );

    return { request: requestDto };
  }

  async leaveGroup(groupId: string, userId: string): Promise<GroupDto> {
    const existingGroup = await this.db.group.findUnique({
      where: { id: groupId },
      include: { conversation: true },
    });
    if (!existingGroup) {
      throw new NotFoundException('Group not found');
    }

    const result = await this.db.$transaction(async (tx: any) => {
      const existingMember = await tx.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });

      if (existingMember) {
        await tx.groupMember.delete({
          where: { id: existingMember.id },
        });
      }

      const memberCount = await tx.groupMember.count({ where: { groupId } });
      const updatedGroup = await tx.group.update({
        where: { id: groupId },
        data: { memberCount },
        include: {
          conversation: true,
          members: {
            include: { user: { select: USER_PREVIEW_SELECT } },
            orderBy: { joinedAt: 'asc' },
          },
        },
      });

      return { updatedGroup, left: Boolean(existingMember) };
    });

    const dto = this.toGroupDto(result.updatedGroup, false, false);

    if (result.left) {
      const payload = {
        groupId: dto.id,
        userId,
        memberCount: dto.memberCount,
      };
      const notifyIds = Array.from(
        new Set([userId, ...result.updatedGroup.members.map((m: { userId: string }) => m.userId)]),
      );
      for (const id of notifyIds) {
        this.realtime.emitToRoom(`user:${id}`, SocketEvents.GROUP_MEMBER_LEFT, payload);
      }
    }

    return dto;
  }

  private async ensureGroupMembership(groupId: string, userId: string) {
    const group = await this.db.group.findUnique({
      where: { id: groupId },
      include: {
        conversation: true,
        members: { select: { userId: true } },
      },
    });

    if (!group) {
      throw new NotFoundException('Group not found');
    }

    const isMember = group.members.some((m: { userId: string }) => m.userId === userId);
    if (!isMember) {
      throw new ForbiddenException('Only group members can access this group conversation');
    }

    let conversation = group.conversation;
    if (!conversation) {
      conversation = await this.db.groupConversation.upsert({
        where: { groupId: group.id },
        create: { groupId: group.id },
        update: {},
      });
    }

    return { group, conversation, memberIds: group.members.map((m: { userId: string }) => m.userId) };
  }

  async getMessages(groupId: string, viewerId: string): Promise<GroupMessageDto[]> {
    const { conversation } = await this.ensureGroupMembership(groupId, viewerId);

    const rows = await this.db.groupMessage.findMany({
      where: { conversationId: conversation.id },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        ...CHAT_MESSAGE_INCLUDE,
        groupCall: {
          include: {
            group: { select: { id: true, name: true, imageUrl: true } },
            initiator: { select: USER_PREVIEW_SELECT },
            participants: {
              include: { user: { select: USER_PREVIEW_SELECT } },
              orderBy: { invitedAt: 'asc' },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row: any) => ({
      id: row.id,
      groupId,
      conversationId: row.conversationId,
      senderId: row.senderId,
      sender: toUserPreview(row.sender),
      type: (row.type || 'TEXT') as ChatMessageType,
      text: row.text || '',
      attachments: Array.isArray(row.attachments)
        ? row.attachments.map(mapChatAttachmentToDto)
        : [],
      poll: mapChatPollToDto(row.poll, viewerId),
      location: row.location || null,
      groupCallId: row.groupCallId || null,
      groupCall: row.groupCall ? this.mapGroupCallSummary(row.groupCall) : null,
      time: formatMessageTime(row.createdAt),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private mapGroupCallSummary(gc: any) {
    const participants = Array.isArray(gc.participants)
      ? gc.participants.map((p: any) => ({
          id: p.id,
          callId: p.callId,
          userId: p.userId,
          status: p.status,
          invitedById: p.invitedById ?? null,
          isMuted: Boolean(p.isMuted),
          isCameraOn: Boolean(p.isCameraOn),
          invitedAt: new Date(p.invitedAt).toISOString(),
          respondedAt: p.respondedAt ? new Date(p.respondedAt).toISOString() : null,
          joinedAt: p.joinedAt ? new Date(p.joinedAt).toISOString() : null,
          leftAt: p.leftAt ? new Date(p.leftAt).toISOString() : null,
          user: {
            id: p.user?.id || p.userId,
            username: p.user?.username || p.userId,
            displayName: p.user?.name || p.user?.username || 'User',
            avatar: p.user?.image || null,
          },
        }))
      : [];
    return {
      id: gc.id,
      groupId: gc.groupId,
      conversationId: gc.conversationId,
      initiatorId: gc.initiatorId,
      type: gc.type,
      status: gc.status,
      roomName: gc.roomName,
      provider: gc.provider || 'livekit',
      endReason: gc.endReason ?? null,
      startedAt: new Date(gc.startedAt).toISOString(),
      activatedAt: gc.activatedAt ? new Date(gc.activatedAt).toISOString() : null,
      endedAt: gc.endedAt ? new Date(gc.endedAt).toISOString() : null,
      durationSec: typeof gc.durationSec === 'number' ? gc.durationSec : null,
      createdAt: new Date(gc.createdAt).toISOString(),
      group: {
        id: gc.group?.id || gc.groupId,
        name: gc.group?.name || 'Group',
        imageUrl: gc.group?.imageUrl ?? null,
      },
      initiator: {
        id: gc.initiator?.id || gc.initiatorId,
        username: gc.initiator?.username || gc.initiatorId,
        displayName: gc.initiator?.name || gc.initiator?.username || 'User',
        avatar: gc.initiator?.image || null,
      },
      participants,
      activeParticipantCount: participants.filter((p: any) => p.status === 'JOINED').length,
    };
  }

  async createGroupCallActivityMessage(call: any): Promise<GroupMessageDto | null> {
    if (!call?.id || !call?.groupId || !call?.conversationId) return null;

    const existing = await this.db.groupMessage.findFirst({
      where: { groupCallId: call.id },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        ...CHAT_MESSAGE_INCLUDE,
        groupCall: {
          include: {
            group: { select: { id: true, name: true, imageUrl: true } },
            initiator: { select: USER_PREVIEW_SELECT },
            participants: {
              include: { user: { select: USER_PREVIEW_SELECT } },
              orderBy: { invitedAt: 'asc' },
            },
          },
        },
      },
    });
    if (existing) {
      return {
        id: existing.id,
        groupId: call.groupId,
        conversationId: existing.conversationId,
        senderId: existing.senderId,
        sender: toUserPreview(existing.sender),
        type: 'CALL',
        text: existing.text || '',
        attachments: [],
        poll: null,
        location: null,
        groupCallId: existing.groupCallId || null,
        groupCall: existing.groupCall ? this.mapGroupCallSummary(existing.groupCall) : null,
        time: formatMessageTime(existing.createdAt),
        createdAt: existing.createdAt.toISOString(),
      };
    }

    const label = call.type === 'VIDEO' ? 'Group video call' : 'Group voice call';
    const previewText =
      call.endReason === 'timeout' || call.endReason === 'all_declined'
        ? `Missed ${label.toLowerCase()}`
        : label;
    const now = new Date();

    const created = await this.db.$transaction(async (tx: any) => {
      const msg = await tx.groupMessage.create({
        data: {
          conversationId: call.conversationId,
          senderId: call.initiatorId,
          type: 'CALL',
          text: previewText,
          groupCallId: call.id,
        },
      });
      await tx.groupConversation.update({
        where: { id: call.conversationId },
        data: {
          lastMessageText: previewText,
          lastMessageAt: now,
          lastMessageSenderId: call.initiatorId,
        },
      });
      await tx.group.update({
        where: { id: call.groupId },
        data: { updatedAt: now },
      });
      return tx.groupMessage.findUnique({
        where: { id: msg.id },
        include: {
          sender: { select: USER_PREVIEW_SELECT },
          ...CHAT_MESSAGE_INCLUDE,
          groupCall: {
            include: {
              group: { select: { id: true, name: true, imageUrl: true } },
              initiator: { select: USER_PREVIEW_SELECT },
              participants: {
                include: { user: { select: USER_PREVIEW_SELECT } },
                orderBy: { invitedAt: 'asc' },
              },
            },
          },
        },
      });
    });

    const dto: GroupMessageDto = {
      id: created.id,
      groupId: call.groupId,
      conversationId: created.conversationId,
      senderId: created.senderId,
      sender: toUserPreview(created.sender),
      type: 'CALL',
      text: created.text || '',
      attachments: [],
      poll: null,
      location: null,
      groupCallId: created.groupCallId || null,
      groupCall: created.groupCall ? this.mapGroupCallSummary(created.groupCall) : null,
      time: formatMessageTime(created.createdAt),
      createdAt: created.createdAt.toISOString(),
    };

    const members = await this.db.groupMember.findMany({
      where: { groupId: call.groupId },
      select: { userId: true },
    });
    for (const m of members) {
      this.realtime.emitToRoom(`user:${m.userId}`, SocketEvents.GROUP_NEW_MESSAGE, dto);
    }

    return dto;
  }

  async sendMessage(
    groupId: string,
    senderId: string,
    input: string | SendChatMessagePayload,
  ): Promise<GroupMessageDto> {
    const payload: SendChatMessagePayload =
      typeof input === 'string' ? { type: 'TEXT', text: input } : input;
    const type: ChatMessageType = payload.type || 'TEXT';
    const trimmedText = (payload.text || '').trim();

    if (type === 'TEXT' && !trimmedText) {
      throw new BadRequestException('Message text cannot be empty');
    }

    const validatedAttachments =
      type === 'TEXT' || type === 'POLL' || type === 'LOCATION'
        ? []
        : await validateAndNormalizeChatAttachments({
            storageService: this.storageService!,
            userId: senderId,
            type,
            attachments: payload.attachments,
          });

    if (['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE'].includes(type) && validatedAttachments.length === 0) {
      throw new BadRequestException(`${type} messages require at least one attachment`);
    }

    const normalizedPoll = type === 'POLL' ? normalizePollInput(payload.poll) : null;
    const normalizedLocation =
      type === 'LOCATION' ? normalizeLocationInput(payload.location) : null;

    const { conversation, memberIds } = await this.ensureGroupMembership(groupId, senderId);
    const now = new Date();
    const previewText = buildChatPreviewText({
      type,
      text: trimmedText,
      attachments: validatedAttachments,
      poll: payload.poll,
      location: normalizedLocation,
    });

    const created = await this.db.$transaction(async (tx: any) => {
      const msg = await tx.groupMessage.create({
        data: {
          conversationId: conversation.id,
          senderId,
          type,
          text: trimmedText,
          ...(normalizedLocation ? { location: normalizedLocation } : {}),
        },
      });

      if (validatedAttachments.length > 0) {
        for (let i = 0; i < validatedAttachments.length; i++) {
          const att = validatedAttachments[i];
          const createdAtt = await tx.chatMessageAttachment.create({
            data: {
              groupMessageId: msg.id,
              storageKey: att.storageKey,
              url: `/api/messages/attachments/pending/file`,
              thumbnailKey: att.thumbnailKey || null,
              thumbnailUrl: att.thumbnailKey ? `/api/storage/files/${att.thumbnailKey}` : null,
              fileName: att.fileName,
              mimeType: att.mimeType,
              fileSize: att.fileSize,
              durationMs: att.durationMs ?? null,
              width: att.width ?? null,
              height: att.height ?? null,
              waveform: att.waveform ?? undefined,
              uploadStatus: 'READY',
              order: att.order ?? i,
            },
          });
          await tx.chatMessageAttachment.update({
            where: { id: createdAtt.id },
            data: { url: buildSignedAttachmentUrl(createdAtt.id, false) },
          });
        }
      }

      if (normalizedPoll) {
        const poll = await tx.chatPoll.create({
          data: {
            groupMessageId: msg.id,
            question: normalizedPoll.question,
            allowMultiple: normalizedPoll.allowMultiple,
            showResults: normalizedPoll.showResults,
            allowVoteChange: normalizedPoll.allowVoteChange,
            expiresAt: normalizedPoll.expiresAt,
          },
        });
        await tx.chatPollOption.createMany({
          data: normalizedPoll.options.map((text, order) => ({
            pollId: poll.id,
            text,
            order,
          })),
        });
      }

      await tx.groupConversation.update({
        where: { id: conversation.id },
        data: {
          lastMessageText: previewText,
          lastMessageAt: now,
          lastMessageSenderId: senderId,
        },
      });

      await tx.group.update({
        where: { id: groupId },
        data: { updatedAt: now },
      });

      return tx.groupMessage.findUnique({
        where: { id: msg.id },
        include: {
          sender: { select: USER_PREVIEW_SELECT },
          ...CHAT_MESSAGE_INCLUDE,
        },
      });
    });

    const dto: GroupMessageDto = {
      id: created.id,
      groupId,
      conversationId: created.conversationId,
      senderId: created.senderId,
      sender: toUserPreview(created.sender),
      type: (created.type || 'TEXT') as ChatMessageType,
      text: created.text || '',
      attachments: Array.isArray(created.attachments)
        ? created.attachments.map(mapChatAttachmentToDto)
        : [],
      poll: mapChatPollToDto(created.poll, senderId),
      location: created.location || null,
      time: formatMessageTime(created.createdAt),
      createdAt: created.createdAt.toISOString(),
    };

    for (const memberId of memberIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.GROUP_NEW_MESSAGE, dto);
    }

    return dto;
  }

  async markGroupRead(
    groupId: string,
    userId: string,
    input: MarkConversationReadPayload = {},
  ): Promise<MarkConversationReadResponseDto> {
    const { conversation } = await this.ensureGroupMembership(groupId, userId);
    const serverNow = new Date();

    let targetAt: Date = serverNow;
    let targetMessageId: string | null = null;

    if (input?.lastMessageId?.trim()) {
      const targetMsg = await this.db.groupMessage.findFirst({
        where: {
          id: input.lastMessageId.trim(),
          conversationId: conversation.id,
        },
        select: { id: true, createdAt: true },
      });
      if (targetMsg) {
        targetAt = targetMsg.createdAt;
        targetMessageId = targetMsg.id;
      } else {
        const clamped = parseClampedUpTo(input?.upTo, serverNow);
        if (clamped) targetAt = clamped;
      }
    } else {
      const clamped = parseClampedUpTo(input?.upTo, serverNow);
      if (clamped) targetAt = clamped;
    }

    const result = await this.db.$transaction(async (tx: any) => {
      const member = await tx.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
        select: { id: true, joinedAt: true, lastReadAt: true, lastReadMessageId: true },
      });
      if (!member) {
        throw new ForbiddenException('Only group members can update read status');
      }

      const existingWatermark: ReadWatermark = {
        at: member.lastReadAt
          ? new Date(member.lastReadAt)
          : member.joinedAt
            ? new Date(member.joinedAt)
            : null,
        messageId: member.lastReadMessageId ?? null,
      };

      let finalWatermark: ReadWatermark = existingWatermark;
      if (isWatermarkAhead(existingWatermark, { at: targetAt, messageId: targetMessageId })) {
        await tx.groupMember.update({
          where: { id: member.id },
          data: {
            lastReadAt: targetAt,
            lastReadMessageId: targetMessageId,
          },
        });
        finalWatermark = { at: targetAt, messageId: targetMessageId };
      }

      const unreadCount = await tx.groupMessage.count({
        where: buildUnreadMessageWhere(conversation.id, userId, finalWatermark),
      });

      return { finalWatermark, unreadCount };
    });

    const response: MarkConversationReadResponseDto = {
      conversationId: conversation.id,
      groupId,
      type: 'GROUP',
      lastReadAt: (result.finalWatermark.at || serverNow).toISOString(),
      lastReadMessageId: result.finalWatermark.messageId,
      unreadCount: result.unreadCount,
      hasUnread: result.unreadCount > 0,
    };

    const socketPayload: GroupReadSocketPayload = {
      groupId,
      conversationId: conversation.id,
      userId,
      lastReadAt: response.lastReadAt,
      lastReadMessageId: response.lastReadMessageId,
      unreadCount: response.unreadCount,
      hasUnread: response.hasUnread,
    };
    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.GROUP_READ, socketPayload);

    return response;
  }
}
