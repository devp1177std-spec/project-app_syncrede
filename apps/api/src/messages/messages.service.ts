import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MessageRequestStatus } from '@social/database';
import type {
  CallDto,
  ChatAttachmentDto,
  ChatAttachmentInputDto,
  ChatLocationDto,
  ChatMessageType,
  ChatPollDto,
  ChatReadAllSocketPayload,
  ChatReadSocketPayload,
  MarkAllReadResponseDto,
  MarkConversationReadPayload,
  MarkConversationReadResponseDto,
  SendChatMessagePayload,
  ShareContentToChatPayload,
  ShareContentToChatResultDto,
  SharedPostPreviewDto,
} from '@social/types';
import { SocketEvents } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { StorageService } from '../storage/storage.service';
import {
  DIRECT_MESSAGE_INCLUDE,
  SHARED_POST_INCLUDE,
  buildChatPreviewText,
  buildSignedAttachmentUrl,
  mapCallToDto,
  mapChatAttachmentToDto,
  mapChatPollToDto,
  normalizeLocationInput,
  normalizePollInput,
  resolveSharedPostPreview,
  validateAndNormalizeChatAttachments,
} from './chat-attachment.util';
import {
  buildUnreadMessageWhere,
  isWatermarkAhead,
  parseClampedUpTo,
  type ReadWatermark,
} from './chat-unread.util';

export interface MessageUserPreview {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  isOnline: boolean;
}

export interface MessageRequestDto {
  id: string;
  pairKey: string;
  senderId: string;
  recipientId: string;
  sender: MessageUserPreview;
  recipient: MessageUserPreview;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface DirectConversationDto {
  id: string;
  pairKey: string;
  conversationType: 'DIRECT';
  participants: [MessageUserPreview, MessageUserPreview];
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  lastMessageSenderId?: string | null;
  hasUnread: boolean;
  unreadCount: number;
  lastReadAt: string | null;
  lastReadMessageId: string | null;
  createdAt: string;
}

export interface DirectMessageItemDto {
  id: string;
  conversationId: string;
  pairKey: string;
  senderId: string;
  type: ChatMessageType;
  text: string;
  attachments: ChatAttachmentDto[];
  poll?: ChatPollDto | null;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
  sharedPost?: SharedPostPreviewDto | null;
  callId?: string | null;
  call?: CallDto | null;
  time: string;
  createdAt: string;
}

const USER_PREVIEW_SELECT = {
  id: true,
  username: true,
  name: true,
  image: true,
};

function toUserPreview(u: {
  id: string;
  username: string | null;
  name: string;
  image: string | null;
}): MessageUserPreview {
  return {
    id: u.id,
    username: u.username || u.id,
    displayName: u.name || u.username || 'User',
    avatar: u.image || null,
    isOnline: true,
  };
}

function buildPairKey(idA: string, idB: string): string {
  const [first, second] = [idA, idB].sort();
  return `${first}::${second}`;
}

function formatMessageTime(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const formattedHours = hours % 12 || 12;
  const formattedMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${formattedHours}:${formattedMinutes} ${ampm}`;
}

function mapStatus(status: MessageRequestStatus): 'pending' | 'accepted' | 'rejected' {
  if (status === MessageRequestStatus.ACCEPTED) return 'accepted';
  if (status === MessageRequestStatus.REJECTED) return 'rejected';
  return 'pending';
}

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly storageService: StorageService,
  ) {}

  private get db(): any {
    return this.prisma.client;
  }

  private async resolveUserByIdOrUsername(identifier: string) {
    const clean = identifier.trim();
    const user = await this.db.user.findFirst({
      where: {
        OR: [{ id: clean }, { username: { equals: clean, mode: 'insensitive' } }],
      },
      select: USER_PREVIEW_SELECT,
    });
    if (!user) {
      throw new NotFoundException(`User "${identifier}" not found`);
    }
    return user;
  }

  private toRequestDto(req: {
    id: string;
    senderId: string;
    recipientId: string;
    status: MessageRequestStatus;
    createdAt: Date;
    updatedAt: Date;
    sender: { id: string; username: string | null; name: string; image: string | null };
    recipient: { id: string; username: string | null; name: string; image: string | null };
  }): MessageRequestDto {
    return {
      id: req.id,
      pairKey: buildPairKey(req.senderId, req.recipientId),
      senderId: req.senderId,
      recipientId: req.recipientId,
      sender: toUserPreview(req.sender),
      recipient: toUserPreview(req.recipient),
      status: mapStatus(req.status),
      createdAt: req.createdAt.toISOString(),
      updatedAt: req.updatedAt.toISOString(),
    };
  }

  private toConversationDto(
    conv: {
      id: string;
      pairKey: string;
      lastMessageText: string | null;
      lastMessageAt: Date | null;
      lastMessageSenderId?: string | null;
      createdAt: Date;
      userA: { id: string; username: string | null; name: string; image: string | null };
      userB: { id: string; username: string | null; name: string; image: string | null };
    },
    unread: { unreadCount: number; lastReadAt: Date | null; lastReadMessageId: string | null } = {
      unreadCount: 0,
      lastReadAt: null,
      lastReadMessageId: null,
    },
  ): DirectConversationDto {
    return {
      id: conv.id,
      pairKey: conv.pairKey,
      conversationType: 'DIRECT',
      participants: [toUserPreview(conv.userA), toUserPreview(conv.userB)],
      lastMessage: conv.lastMessageText,
      lastMessageAt: conv.lastMessageAt ? conv.lastMessageAt.toISOString() : null,
      lastMessageSenderId: conv.lastMessageSenderId ?? null,
      hasUnread: unread.unreadCount > 0,
      unreadCount: unread.unreadCount,
      lastReadAt: unread.lastReadAt ? unread.lastReadAt.toISOString() : null,
      lastReadMessageId: unread.lastReadMessageId ?? null,
      createdAt: conv.createdAt.toISOString(),
    };
  }

  private getDirectWatermarkForUser(conv: any, userId: string): ReadWatermark {
    if (conv.userAId === userId) {
      return {
        at: conv.userALastReadAt ? new Date(conv.userALastReadAt) : null,
        messageId: conv.userALastReadMessageId ?? null,
      };
    }
    return {
      at: conv.userBLastReadAt ? new Date(conv.userBLastReadAt) : null,
      messageId: conv.userBLastReadMessageId ?? null,
    };
  }

  async sendRequest(senderId: string, recipientIdentifier: string): Promise<MessageRequestDto> {
    const recipient = await this.resolveUserByIdOrUsername(recipientIdentifier);
    if (recipient.id === senderId) {
      throw new BadRequestException('Cannot send a message request to yourself');
    }

    const pairKey = buildPairKey(senderId, recipient.id);

    // Check if an accepted conversation already exists
    const existingConv = await this.db.directConversation.findUnique({
      where: { pairKey },
    });
    if (existingConv) {
      const existingReq = await this.db.messageRequest.findFirst({
        where: {
          OR: [
            { senderId, recipientId: recipient.id },
            { senderId: recipient.id, recipientId: senderId },
          ],
        },
        include: {
          sender: { select: USER_PREVIEW_SELECT },
          recipient: { select: USER_PREVIEW_SELECT },
        },
        orderBy: { updatedAt: 'desc' },
      });
      if (existingReq) {
        return this.toRequestDto(existingReq);
      }
    }

    // Create or re-open a rejected request
    const saved = await this.db.messageRequest.upsert({
      where: {
        senderId_recipientId: {
          senderId,
          recipientId: recipient.id,
        },
      },
      create: {
        senderId,
        recipientId: recipient.id,
        status: MessageRequestStatus.PENDING,
      },
      update: {
        status: MessageRequestStatus.PENDING,
      },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        recipient: { select: USER_PREVIEW_SELECT },
      },
    });

    const dto = this.toRequestDto(saved);
    const recipientRoom = `user:${recipient.id}`;

    console.log(
      `[MessagesService] Emitting ${SocketEvents.MESSAGE_REQUEST_NEW} to room="${recipientRoom}"`,
      { requestId: dto.id, senderId: dto.senderId, recipientId: dto.recipientId },
    );

    this.realtime.emitToRoom(recipientRoom, SocketEvents.MESSAGE_REQUEST_NEW, dto);

    return dto;
  }

  async getPendingRequests(userId: string): Promise<MessageRequestDto[]> {
    const rows = await this.db.messageRequest.findMany({
      where: {
        recipientId: userId,
        status: MessageRequestStatus.PENDING,
      },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        recipient: { select: USER_PREVIEW_SELECT },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return rows.map((row) => this.toRequestDto(row));
  }

  async getStatusWithUser(
    currentUserId: string,
    targetIdentifier: string,
  ): Promise<{
    status: 'none' | 'requested' | 'accepted' | 'incoming_pending';
    requestId?: string;
    conversationId?: string;
    pairKey?: string;
  }> {
    let targetUser: { id: string; username: string | null; name: string; image: string | null };
    try {
      targetUser = await this.resolveUserByIdOrUsername(targetIdentifier);
    } catch {
      return { status: 'none' };
    }

    if (targetUser.id === currentUserId) {
      return { status: 'none' };
    }

    const pairKey = buildPairKey(currentUserId, targetUser.id);
    const existingConv = await this.db.directConversation.findUnique({
      where: { pairKey },
      select: { id: true, pairKey: true },
    });

    if (existingConv) {
      return {
        status: 'accepted',
        conversationId: existingConv.id,
        pairKey: existingConv.pairKey,
      };
    }

    const latestRequest = await this.db.messageRequest.findFirst({
      where: {
        OR: [
          { senderId: currentUserId, recipientId: targetUser.id },
          { senderId: targetUser.id, recipientId: currentUserId },
        ],
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (!latestRequest) {
      return { status: 'none' };
    }

    if (latestRequest.status === MessageRequestStatus.ACCEPTED) {
      return { status: 'accepted', requestId: latestRequest.id, pairKey };
    }

    if (latestRequest.status === MessageRequestStatus.PENDING) {
      return {
        status: latestRequest.senderId === currentUserId ? 'requested' : 'incoming_pending',
        requestId: latestRequest.id,
        pairKey,
      };
    }

    return { status: 'none' };
  }

  async acceptRequest(
    requestId: string,
    currentUserId: string,
  ): Promise<{ request: MessageRequestDto; conversation: DirectConversationDto }> {
    const existing = await this.db.messageRequest.findUnique({
      where: { id: requestId },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        recipient: { select: USER_PREVIEW_SELECT },
      },
    });

    if (!existing) {
      throw new NotFoundException('Message request not found');
    }

    if (existing.recipientId !== currentUserId) {
      throw new ForbiddenException('Only the recipient can accept this message request');
    }

    const pairKey = buildPairKey(existing.senderId, existing.recipientId);
    const [userAId, userBId] = [existing.senderId, existing.recipientId].sort();

    const [updatedReq, conversation] = await this.db.$transaction([
      this.db.messageRequest.update({
        where: { id: requestId },
        data: { status: MessageRequestStatus.ACCEPTED },
        include: {
          sender: { select: USER_PREVIEW_SELECT },
          recipient: { select: USER_PREVIEW_SELECT },
        },
      }),
      this.db.directConversation.upsert({
        where: { pairKey },
        create: {
          pairKey,
          userAId,
          userBId,
          userALastReadAt: new Date(),
          userBLastReadAt: new Date(),
        },
        update: {},
        include: {
          userA: { select: USER_PREVIEW_SELECT },
          userB: { select: USER_PREVIEW_SELECT },
        },
      }),
    ]);

    const requestDto = this.toRequestDto(updatedReq);
    const conversationDto = this.toConversationDto(conversation);
    const payload = { request: requestDto, conversation: conversationDto };

    console.log(
      `[MessagesService] Emitting ${SocketEvents.MESSAGE_REQUEST_ACCEPTED} to rooms user:${existing.senderId} & user:${existing.recipientId}`,
      { requestId, conversationId: conversationDto.id },
    );

    this.realtime.emitToRoom(
      `user:${existing.senderId}`,
      SocketEvents.MESSAGE_REQUEST_ACCEPTED,
      payload,
    );
    this.realtime.emitToRoom(
      `user:${existing.recipientId}`,
      SocketEvents.MESSAGE_REQUEST_ACCEPTED,
      payload,
    );

    return payload;
  }

  async rejectRequest(requestId: string, currentUserId: string): Promise<MessageRequestDto> {
    const existing = await this.db.messageRequest.findUnique({
      where: { id: requestId },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        recipient: { select: USER_PREVIEW_SELECT },
      },
    });

    if (!existing) {
      throw new NotFoundException('Message request not found');
    }

    if (existing.recipientId !== currentUserId) {
      throw new ForbiddenException('Only the recipient can reject this message request');
    }

    const updated = await this.db.messageRequest.update({
      where: { id: requestId },
      data: { status: MessageRequestStatus.REJECTED },
      include: {
        sender: { select: USER_PREVIEW_SELECT },
        recipient: { select: USER_PREVIEW_SELECT },
      },
    });

    const dto = this.toRequestDto(updated);

    console.log(
      `[MessagesService] Emitting ${SocketEvents.MESSAGE_REQUEST_REJECTED} to rooms user:${existing.senderId} & user:${existing.recipientId}`,
      { requestId },
    );

    this.realtime.emitToRoom(
      `user:${existing.senderId}`,
      SocketEvents.MESSAGE_REQUEST_REJECTED,
      dto,
    );
    this.realtime.emitToRoom(
      `user:${existing.recipientId}`,
      SocketEvents.MESSAGE_REQUEST_REJECTED,
      dto,
    );

    return dto;
  }

  async getConversations(userId: string): Promise<DirectConversationDto[]> {
    const rows = await this.db.directConversation.findMany({
      where: {
        OR: [{ userAId: userId }, { userBId: userId }],
      },
      include: {
        userA: { select: USER_PREVIEW_SELECT },
        userB: { select: USER_PREVIEW_SELECT },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    });

    return Promise.all(
      rows.map(async (row: any) => {
        const watermark = this.getDirectWatermarkForUser(row, userId);
        const unreadCount = await this.db.directMessage.count({
          where: buildUnreadMessageWhere(row.id, userId, watermark),
        });
        return this.toConversationDto(row, {
          unreadCount,
          lastReadAt: watermark.at,
          lastReadMessageId: watermark.messageId,
        });
      }),
    );
  }

  async markConversationRead(
    conversationIdentifier: string,
    userId: string,
    input: MarkConversationReadPayload = {},
  ): Promise<MarkConversationReadResponseDto> {
    const conv = await this.resolveConversationForUser(conversationIdentifier, userId);
    const serverNow = new Date();

    let targetAt: Date = serverNow;
    let targetMessageId: string | null = null;

    if (input?.lastMessageId?.trim()) {
      const targetMsg = await this.db.directMessage.findFirst({
        where: {
          id: input.lastMessageId.trim(),
          conversationId: conv.id,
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
      const fresh = await tx.directConversation.findUnique({
        where: { id: conv.id },
        select: {
          id: true,
          pairKey: true,
          userAId: true,
          userBId: true,
          userALastReadAt: true,
          userALastReadMessageId: true,
          userBLastReadAt: true,
          userBLastReadMessageId: true,
        },
      });

      const isUserA = fresh.userAId === userId;
      const existingWatermark: ReadWatermark = isUserA
        ? {
            at: fresh.userALastReadAt ? new Date(fresh.userALastReadAt) : null,
            messageId: fresh.userALastReadMessageId ?? null,
          }
        : {
            at: fresh.userBLastReadAt ? new Date(fresh.userBLastReadAt) : null,
            messageId: fresh.userBLastReadMessageId ?? null,
          };

      let finalWatermark: ReadWatermark = existingWatermark;
      if (isWatermarkAhead(existingWatermark, { at: targetAt, messageId: targetMessageId })) {
        await tx.directConversation.update({
          where: { id: conv.id },
          data: isUserA
            ? { userALastReadAt: targetAt, userALastReadMessageId: targetMessageId }
            : { userBLastReadAt: targetAt, userBLastReadMessageId: targetMessageId },
        });
        finalWatermark = { at: targetAt, messageId: targetMessageId };
      }

      const unreadCount = await tx.directMessage.count({
        where: buildUnreadMessageWhere(conv.id, userId, finalWatermark),
      });

      return { finalWatermark, unreadCount };
    });

    const response: MarkConversationReadResponseDto = {
      conversationId: conv.id,
      pairKey: conv.pairKey,
      type: 'DIRECT',
      lastReadAt: (result.finalWatermark.at || serverNow).toISOString(),
      lastReadMessageId: result.finalWatermark.messageId,
      unreadCount: result.unreadCount,
      hasUnread: result.unreadCount > 0,
    };

    const socketPayload: ChatReadSocketPayload = {
      conversationId: response.conversationId,
      pairKey: conv.pairKey,
      userId,
      lastReadAt: response.lastReadAt,
      lastReadMessageId: response.lastReadMessageId,
      unreadCount: response.unreadCount,
      hasUnread: response.hasUnread,
    };
    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.CHAT_READ, socketPayload);

    return response;
  }

  async markAllRead(userId: string): Promise<MarkAllReadResponseDto> {
    const readAt = new Date();

    const { markedDirectCount, markedGroupCount } = await this.db.$transaction(async (tx: any) => {
      const [updatedA, updatedB, updatedGroups] = await Promise.all([
        tx.directConversation.updateMany({
          where: {
            userAId: userId,
            OR: [{ userALastReadAt: null }, { userALastReadAt: { lt: readAt } }],
          },
          data: {
            userALastReadAt: readAt,
            userALastReadMessageId: null,
          },
        }),
        tx.directConversation.updateMany({
          where: {
            userBId: userId,
            OR: [{ userBLastReadAt: null }, { userBLastReadAt: { lt: readAt } }],
          },
          data: {
            userBLastReadAt: readAt,
            userBLastReadMessageId: null,
          },
        }),
        tx.groupMember.updateMany({
          where: {
            userId,
            OR: [{ lastReadAt: null }, { lastReadAt: { lt: readAt } }],
          },
          data: {
            lastReadAt: readAt,
            lastReadMessageId: null,
          },
        }),
      ]);

      return {
        markedDirectCount: (updatedA?.count ?? 0) + (updatedB?.count ?? 0),
        markedGroupCount: updatedGroups?.count ?? 0,
      };
    });

    const readAtIso = readAt.toISOString();
    const socketPayload: ChatReadAllSocketPayload = {
      userId,
      readAt: readAtIso,
    };
    this.realtime.emitToRoom(`user:${userId}`, SocketEvents.CHAT_READ_ALL, socketPayload);

    return {
      markedDirectCount,
      markedGroupCount,
      readAt: readAtIso,
    };
  }

  private async resolveConversationForUser(identifier: string, currentUserId: string) {
    const clean = identifier.trim();

    // 1. Direct lookup by conversation id or pairKey
    let conv = await this.db.directConversation.findFirst({
      where: {
        OR: [{ id: clean }, { pairKey: clean }],
      },
      include: {
        userA: { select: USER_PREVIEW_SELECT },
        userB: { select: USER_PREVIEW_SELECT },
      },
    });

    // 2. Fallback: lookup by peer userId or username
    if (!conv) {
      const peer = await this.resolveUserByIdOrUsername(clean);
      const pairKey = buildPairKey(currentUserId, peer.id);
      conv = await this.db.directConversation.findUnique({
        where: { pairKey },
        include: {
          userA: { select: USER_PREVIEW_SELECT },
          userB: { select: USER_PREVIEW_SELECT },
        },
      });
    }

    if (!conv) {
      throw new NotFoundException('Conversation not found');
    }

    if (conv.userAId !== currentUserId && conv.userBId !== currentUserId) {
      throw new ForbiddenException('You are not a participant in this conversation');
    }

    return conv;
  }

  private async loadSharedPostAccessSets(
    viewerId: string,
    authorIds: string[],
  ): Promise<{ blockedAuthorIds: Set<string>; followedAuthorIds: Set<string> }> {
    const uniqueAuthorIds = Array.from(new Set(authorIds.filter((id) => id && id !== viewerId)));
    const blockedAuthorIds = new Set<string>();
    const followedAuthorIds = new Set<string>();
    if (uniqueAuthorIds.length === 0) {
      return { blockedAuthorIds, followedAuthorIds };
    }

    const [blocks, follows] = await Promise.all([
      this.db.block.findMany({
        where: {
          OR: [
            { blockerId: viewerId, blockedId: { in: uniqueAuthorIds } },
            { blockerId: { in: uniqueAuthorIds }, blockedId: viewerId },
          ],
        },
        select: { blockerId: true, blockedId: true },
      }),
      this.db.follow.findMany({
        where: {
          followerId: viewerId,
          followingId: { in: uniqueAuthorIds },
        },
        select: { followingId: true },
      }),
    ]);

    for (const b of blocks) {
      const other = b.blockerId === viewerId ? b.blockedId : b.blockerId;
      blockedAuthorIds.add(other);
    }
    for (const f of follows) {
      followedAuthorIds.add(f.followingId);
    }

    return { blockedAuthorIds, followedAuthorIds };
  }

  private async isBlockedBetween(userAId: string, userBId: string): Promise<boolean> {
    if (!userAId || !userBId || userAId === userBId) return false;
    const block = await this.db.block.findFirst({
      where: {
        OR: [
          { blockerId: userAId, blockedId: userBId },
          { blockerId: userBId, blockedId: userAId },
        ],
      },
      select: { id: true },
    });
    return Boolean(block);
  }

  private async validateSharedPostOrThrow(postId: string, senderId: string) {
    const post = await this.db.post.findUnique({
      where: { id: postId },
      include: SHARED_POST_INCLUDE,
    });

    if (!post || post.deletedAt !== null) {
      throw new NotFoundException('The content you are trying to share is no longer available');
    }
    if (post.processingStatus !== 'READY') {
      throw new BadRequestException('This content is still processing and cannot be shared yet');
    }

    const isOwner = post.authorId === senderId;
    if (!isOwner) {
      const blocked = await this.isBlockedBetween(senderId, post.authorId);
      if (blocked) {
        throw new ForbiddenException('You cannot share this content');
      }
      const isRestricted = Boolean(post.author?.isPrivate) || post.visibility === 'FOLLOWERS';
      if (isRestricted) {
        const follow = await this.db.follow.findUnique({
          where: {
            followerId_followingId: {
              followerId: senderId,
              followingId: post.authorId,
            },
          },
          select: { id: true },
        });
        if (!follow) {
          throw new ForbiddenException('You do not have permission to share this private content');
        }
      }
    }

    return post;
  }

  private async checkRecipientCanViewPost(
    post: any,
    recipientId: string,
  ): Promise<{ allowed: boolean; code?: string; message?: string }> {
    if (post.authorId === recipientId) return { allowed: true };

    const blockedWithAuthor = await this.isBlockedBetween(recipientId, post.authorId);
    if (blockedWithAuthor) {
      return {
        allowed: false,
        code: 'POST_BLOCKED',
        message: 'Recipient cannot view content from this creator',
      };
    }

    const isRestricted = Boolean(post.author?.isPrivate) || post.visibility === 'FOLLOWERS';
    if (isRestricted) {
      const follow = await this.db.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: recipientId,
            followingId: post.authorId,
          },
        },
        select: { id: true },
      });
      if (!follow) {
        return {
          allowed: false,
          code: 'POST_PRIVATE',
          message: 'Recipient does not have access to this private content',
        };
      }
    }

    return { allowed: true };
  }

  private async persistDirectMessage(params: {
    conversation: { id: string; pairKey: string; userAId: string; userBId: string };
    senderId: string;
    type: ChatMessageType;
    text: string;
    validatedAttachments: ChatAttachmentInputDto[];
    normalizedPoll: ReturnType<typeof normalizePollInput> | null;
    normalizedLocation: ChatLocationDto | null;
    sharedPost?: any | null;
    previewText: string;
  }): Promise<DirectMessageItemDto> {
    const {
      conversation,
      senderId,
      type,
      text,
      validatedAttachments,
      normalizedPoll,
      normalizedLocation,
      sharedPost,
      previewText,
    } = params;
    const peerId = conversation.userAId === senderId ? conversation.userBId : conversation.userAId;

    const created = await this.db.$transaction(async (tx: any) => {
      const msg = await tx.directMessage.create({
        data: {
          conversationId: conversation.id,
          senderId,
          type,
          text,
          ...(normalizedLocation ? { location: normalizedLocation } : {}),
          ...(sharedPost ? { sharedPostId: sharedPost.id } : {}),
        },
      });

      if (validatedAttachments.length > 0) {
        for (let i = 0; i < validatedAttachments.length; i++) {
          const att = validatedAttachments[i];
          const createdAtt = await tx.chatMessageAttachment.create({
            data: {
              directMessageId: msg.id,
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
            directMessageId: msg.id,
            question: normalizedPoll.question,
            allowMultiple: normalizedPoll.allowMultiple,
            showResults: normalizedPoll.showResults,
            allowVoteChange: normalizedPoll.allowVoteChange,
            expiresAt: normalizedPoll.expiresAt,
          },
        });
        await tx.chatPollOption.createMany({
          data: normalizedPoll.options.map((optionText, order) => ({
            pollId: poll.id,
            text: optionText,
            order,
          })),
        });
      }

      await tx.directConversation.update({
        where: { id: conversation.id },
        data: {
          lastMessageText: previewText,
          lastMessageAt: msg.createdAt,
          lastMessageSenderId: senderId,
        },
      });

      return tx.directMessage.findUnique({
        where: { id: msg.id },
        include: DIRECT_MESSAGE_INCLUDE,
      });
    });

    const resolvedSharedPost =
      created.sharedPostId || created.sharedPost
        ? resolveSharedPostPreview({
            sharedPostId: created.sharedPostId,
            post: created.sharedPost,
            viewerId: senderId,
          })
        : null;

    const dto: DirectMessageItemDto = {
      id: created.id,
      conversationId: created.conversationId,
      pairKey: conversation.pairKey,
      senderId: created.senderId,
      type: (created.type || 'TEXT') as ChatMessageType,
      text: created.text || '',
      attachments: Array.isArray(created.attachments)
        ? created.attachments.map(mapChatAttachmentToDto)
        : [],
      poll: mapChatPollToDto(created.poll, senderId),
      location: created.location || null,
      sharedPostId: created.sharedPostId || null,
      sharedPost: resolvedSharedPost,
      callId: created.callId || null,
      call: mapCallToDto(created.call),
      time: formatMessageTime(created.createdAt),
      createdAt: created.createdAt.toISOString(),
    };

    this.realtime.emitToRoom(`user:${senderId}`, SocketEvents.NEW_MESSAGE, dto);
    this.realtime.emitToRoom(`user:${peerId}`, SocketEvents.NEW_MESSAGE, dto);

    return dto;
  }

  async getMessages(
    conversationIdentifier: string,
    currentUserId: string,
  ): Promise<DirectMessageItemDto[]> {
    const conv = await this.resolveConversationForUser(conversationIdentifier, currentUserId);
    const rows = await this.db.directMessage.findMany({
      where: { conversationId: conv.id },
      include: DIRECT_MESSAGE_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });

    const sharedAuthorIds = rows
      .map((r: any) => r.sharedPost?.authorId)
      .filter((id: unknown): id is string => typeof id === 'string' && Boolean(id));
    const { blockedAuthorIds, followedAuthorIds } = await this.loadSharedPostAccessSets(
      currentUserId,
      sharedAuthorIds,
    );

    return rows.map((row: any) => ({
      id: row.id,
      conversationId: row.conversationId,
      pairKey: conv.pairKey,
      senderId: row.senderId,
      type: (row.type || 'TEXT') as ChatMessageType,
      text: row.text || '',
      attachments: Array.isArray(row.attachments)
        ? row.attachments.map(mapChatAttachmentToDto)
        : [],
      poll: mapChatPollToDto(row.poll, currentUserId),
      location: row.location || null,
      sharedPostId: row.sharedPostId || null,
      sharedPost:
        row.sharedPostId || row.sharedPost
          ? resolveSharedPostPreview({
              sharedPostId: row.sharedPostId,
              post: row.sharedPost,
              viewerId: currentUserId,
              blockedAuthorIds,
              followedAuthorIds,
            })
          : null,
      callId: row.callId || null,
      call: mapCallToDto(row.call),
      time: formatMessageTime(row.createdAt),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async sendMessage(
    conversationIdentifier: string,
    senderId: string,
    input: string | SendChatMessagePayload,
  ): Promise<DirectMessageItemDto> {
    const payload: SendChatMessagePayload =
      typeof input === 'string' ? { type: 'TEXT', text: input } : input;
    const type: ChatMessageType = payload.type || 'TEXT';
    const trimmedText = (payload.text || '').trim();

    if (type === 'TEXT' && !trimmedText) {
      throw new BadRequestException('Message text cannot be empty');
    }

    const shouldValidateAttachments =
      type === 'SHARED_POST'
        ? Array.isArray(payload.attachments) && payload.attachments.length > 0
        : type !== 'TEXT' && type !== 'POLL' && type !== 'LOCATION';

    const validatedAttachments = shouldValidateAttachments
      ? await validateAndNormalizeChatAttachments({
          storageService: this.storageService,
          userId: senderId,
          type,
          attachments: payload.attachments,
        })
      : [];

    if (
      ['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE'].includes(type) &&
      validatedAttachments.length === 0
    ) {
      throw new BadRequestException(`${type} messages require at least one attachment`);
    }

    const normalizedPoll =
      type === 'POLL' || (type === 'SHARED_POST' && payload.poll)
        ? normalizePollInput(payload.poll)
        : null;
    const normalizedLocation =
      type === 'LOCATION' || (type === 'SHARED_POST' && payload.location)
        ? normalizeLocationInput(payload.location)
        : null;

    const conv = await this.resolveConversationForUser(conversationIdentifier, senderId);
    const peerId = conv.userAId === senderId ? conv.userBId : conv.userAId;

    let sharedPost: any = null;
    if (type === 'SHARED_POST') {
      const sharedPostId = (payload.sharedPostId || '').trim();
      if (!sharedPostId) {
        throw new BadRequestException('sharedPostId is required for SHARED_POST messages');
      }
      const blockedPeer = await this.isBlockedBetween(senderId, peerId);
      if (blockedPeer) {
        throw new ForbiddenException('You cannot send messages to this user');
      }
      sharedPost = await this.validateSharedPostOrThrow(sharedPostId, senderId);
      const accessCheck = await this.checkRecipientCanViewPost(sharedPost, peerId);
      if (!accessCheck.allowed) {
        throw new ForbiddenException(accessCheck.message);
      }
    }

    const previewText = buildChatPreviewText({
      type,
      text: trimmedText,
      attachments: validatedAttachments,
      poll: payload.poll,
      location: normalizedLocation,
      sharedPost,
    });

    const dto = await this.persistDirectMessage({
      conversation: conv,
      senderId,
      type,
      text: trimmedText,
      validatedAttachments,
      normalizedPoll,
      normalizedLocation,
      sharedPost,
      previewText,
    });

    if (type === 'SHARED_POST' && sharedPost) {
      const updatedPost = await this.db.post.update({
        where: { id: sharedPost.id },
        data: { shareCount: { increment: 1 } },
        select: { id: true, authorId: true, shareCount: true },
      });
      this.realtime.emitGlobal(SocketEvents.POST_ENGAGEMENT_UPDATED, {
        postId: updatedPost.id,
        authorId: updatedPost.authorId,
        shareCount: updatedPost.shareCount,
        updatedAt: new Date().toISOString(),
      });
    }

    return dto;
  }

  async sharePostToConversations(
    senderId: string,
    payload: ShareContentToChatPayload,
  ): Promise<ShareContentToChatResultDto> {
    const postId = (payload.postId || '').trim();
    if (!postId) {
      throw new BadRequestException('postId is required');
    }

    const uniqueConversationIds = Array.from(
      new Set((payload.conversationIds || []).map((id) => id.trim()).filter(Boolean)),
    );
    if (uniqueConversationIds.length === 0) {
      throw new BadRequestException('Select at least one conversation');
    }

    // Validate shared post existence & sender access first
    const sharedPost = await this.validateSharedPostOrThrow(postId, senderId);

    // Validate optional message extras once and reuse across all delivered recipients
    const trimmedText = (payload.text || '').trim();
    const validatedAttachments =
      Array.isArray(payload.attachments) && payload.attachments.length > 0
        ? await validateAndNormalizeChatAttachments({
            storageService: this.storageService,
            userId: senderId,
            type: 'SHARED_POST',
            attachments: payload.attachments,
          })
        : [];
    const normalizedPoll = payload.poll ? normalizePollInput(payload.poll) : null;
    const normalizedLocation = payload.location ? normalizeLocationInput(payload.location) : null;

    const previewText = buildChatPreviewText({
      type: 'SHARED_POST',
      text: trimmedText,
      attachments: validatedAttachments,
      poll: payload.poll,
      location: normalizedLocation,
      sharedPost,
    });

    const conversations = await this.db.directConversation.findMany({
      where: {
        id: { in: uniqueConversationIds },
      },
      include: {
        userA: { select: USER_PREVIEW_SELECT },
        userB: { select: USER_PREVIEW_SELECT },
      },
    });
    const convById = new Map<string, any>(conversations.map((c: any) => [c.id, c]));

    const sent: DirectMessageItemDto[] = [];
    const failed: ShareContentToChatResultDto['failed'] = [];

    for (const conversationId of uniqueConversationIds) {
      const conv = convById.get(conversationId);
      if (!conv) {
        failed.push({
          conversationId,
          code: 'CONVERSATION_NOT_FOUND',
          message: 'Conversation not found',
        });
        continue;
      }

      if (conv.userAId !== senderId && conv.userBId !== senderId) {
        failed.push({
          conversationId,
          code: 'FORBIDDEN',
          message: 'You are not a participant in this conversation',
        });
        continue;
      }

      const peerId = conv.userAId === senderId ? conv.userBId : conv.userAId;
      const blockedPeer = await this.isBlockedBetween(senderId, peerId);
      if (blockedPeer) {
        failed.push({
          conversationId,
          code: 'BLOCKED',
          message: 'You cannot send messages to this user',
        });
        continue;
      }

      const accessCheck = await this.checkRecipientCanViewPost(sharedPost, peerId);
      if (!accessCheck.allowed) {
        failed.push({
          conversationId,
          code: accessCheck.code || 'POST_FORBIDDEN',
          message: accessCheck.message || 'Recipient cannot view this content',
        });
        continue;
      }

      try {
        const msgDto = await this.persistDirectMessage({
          conversation: conv,
          senderId,
          type: 'SHARED_POST',
          text: trimmedText,
          validatedAttachments,
          normalizedPoll,
          normalizedLocation,
          sharedPost,
          previewText,
        });
        sent.push(msgDto);
      } catch (err: any) {
        failed.push({
          conversationId,
          code: 'SEND_FAILED',
          message: err?.message || 'Failed to deliver shared content',
        });
      }
    }

    let shareCount = Number(sharedPost.shareCount ?? 0);
    if (sent.length > 0) {
      const updatedPost = await this.db.post.update({
        where: { id: sharedPost.id },
        data: { shareCount: { increment: sent.length } },
        select: { id: true, authorId: true, shareCount: true },
      });
      shareCount = updatedPost.shareCount;
      this.realtime.emitGlobal(SocketEvents.POST_ENGAGEMENT_UPDATED, {
        postId: updatedPost.id,
        authorId: updatedPost.authorId,
        shareCount: updatedPost.shareCount,
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      postId: sharedPost.id,
      shareCount,
      sent,
      failed,
    };
  }

  async createCallActivityMessage(call: {
    id: string;
    conversationId: string;
    callerId: string;
    recipientId: string;
    type: string;
    status: string;
    durationSec?: number | null;
  }): Promise<DirectMessageItemDto | null> {
    const conversation = await this.db.directConversation.findUnique({
      where: { id: call.conversationId },
      select: { id: true, pairKey: true, userAId: true, userBId: true },
    });
    if (!conversation) return null;

    // Avoid duplicate activity messages for the same call
    const existing = await this.db.directMessage.findFirst({
      where: { callId: call.id },
      include: DIRECT_MESSAGE_INCLUDE,
    });
    if (existing) {
      return {
        id: existing.id,
        conversationId: existing.conversationId,
        pairKey: conversation.pairKey,
        senderId: existing.senderId,
        type: 'CALL',
        text: existing.text || '',
        attachments: [],
        poll: null,
        location: null,
        sharedPostId: null,
        sharedPost: null,
        callId: existing.callId || null,
        call: mapCallToDto(existing.call),
        time: formatMessageTime(existing.createdAt),
        createdAt: existing.createdAt.toISOString(),
      };
    }

    const preview = buildChatPreviewText({
      type: 'CALL',
      call: { type: call.type, status: call.status },
    });

    const created = await this.db.$transaction(async (tx: any) => {
      const msg = await tx.directMessage.create({
        data: {
          conversationId: conversation.id,
          senderId: call.callerId,
          type: 'CALL',
          text: preview,
          callId: call.id,
        },
        include: DIRECT_MESSAGE_INCLUDE,
      });

      await tx.directConversation.update({
        where: { id: conversation.id },
        data: {
          lastMessageText: preview,
          lastMessageAt: msg.createdAt,
          lastMessageSenderId: call.callerId,
        },
      });

      return msg;
    });

    const dto: DirectMessageItemDto = {
      id: created.id,
      conversationId: created.conversationId,
      pairKey: conversation.pairKey,
      senderId: created.senderId,
      type: 'CALL',
      text: created.text || preview,
      attachments: [],
      poll: null,
      location: null,
      sharedPostId: null,
      sharedPost: null,
      callId: created.callId || call.id,
      call: mapCallToDto(created.call),
      time: formatMessageTime(created.createdAt),
      createdAt: created.createdAt.toISOString(),
    };

    this.realtime.emitToRoom(`user:${call.callerId}`, SocketEvents.NEW_MESSAGE, dto);
    this.realtime.emitToRoom(`user:${call.recipientId}`, SocketEvents.NEW_MESSAGE, dto);

    return dto;
  }

  async getAttachmentForAccess(
    attachmentId: string,
    viewerId: string | null,
  ): Promise<{
    id: string;
    storageKey: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    authorized: boolean;
  } | null> {
    const att = await this.db.chatMessageAttachment.findUnique({
      where: { id: attachmentId },
      include: {
        directMessage: {
          include: {
            conversation: {
              select: { userAId: true, userBId: true },
            },
          },
        },
        groupMessage: {
          include: {
            conversation: {
              include: {
                group: {
                  include: {
                    members: { select: { userId: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!att) return null;

    let authorized = true;
    if (viewerId) {
      authorized = false;
      if (att.directMessage?.conversation) {
        const c = att.directMessage.conversation;
        authorized = c.userAId === viewerId || c.userBId === viewerId;
      } else if (att.groupMessage?.conversation?.group?.members) {
        authorized = att.groupMessage.conversation.group.members.some(
          (m: { userId: string }) => m.userId === viewerId,
        );
      }
    }

    return {
      id: att.id,
      storageKey: att.storageKey,
      fileName: att.fileName,
      mimeType: att.mimeType,
      fileSize: att.fileSize,
      authorized,
    };
  }
}
