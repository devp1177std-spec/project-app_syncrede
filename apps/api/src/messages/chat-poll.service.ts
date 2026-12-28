import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChatPollDto, ChatPollUpdatedPayload, SocketEvents } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { mapChatPollToDto } from './chat-attachment.util';

@Injectable()
export class ChatPollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private get db(): any {
    return this.prisma.client;
  }

  private async resolvePollWithAccess(pollId: string, userId: string) {
    const poll = await this.db.chatPoll.findUnique({
      where: { id: pollId },
      include: {
        options: { orderBy: { order: 'asc' } },
        votes: true,
        directMessage: {
          include: {
            conversation: {
              select: { id: true, userAId: true, userBId: true, pairKey: true },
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

    if (!poll) {
      throw new NotFoundException('Poll not found');
    }

    let recipientUserIds: string[] = [];
    let conversationId = '';
    let groupId: string | null = null;

    if (poll.directMessage?.conversation) {
      const conv = poll.directMessage.conversation;
      if (conv.userAId !== userId && conv.userBId !== userId) {
        throw new ForbiddenException('You are not a participant in this conversation');
      }
      recipientUserIds = [conv.userAId, conv.userBId];
      conversationId = conv.id;
    } else if (poll.groupMessage?.conversation?.group) {
      const group = poll.groupMessage.conversation.group;
      const memberIds: string[] = group.members.map((m: { userId: string }) => m.userId);
      if (!memberIds.includes(userId)) {
        throw new ForbiddenException('Only group members can access this poll');
      }
      recipientUserIds = memberIds;
      conversationId = poll.groupMessage.conversation.id;
      groupId = group.id;
    } else {
      throw new NotFoundException('Poll conversation not found');
    }

    return { poll, recipientUserIds, conversationId, groupId };
  }

  async getPollById(pollId: string, viewerId: string): Promise<ChatPollDto> {
    const { poll } = await this.resolvePollWithAccess(pollId, viewerId);
    return mapChatPollToDto(poll, viewerId)!;
  }

  async votePoll(
    pollId: string,
    userId: string,
    rawOptionIds: string[],
  ): Promise<ChatPollDto> {
    const { poll, recipientUserIds, conversationId, groupId } =
      await this.resolvePollWithAccess(pollId, userId);

    if (poll.expiresAt && new Date(poll.expiresAt).getTime() < Date.now()) {
      throw new BadRequestException('This poll has expired');
    }

    const optionIds = Array.from(
      new Set((rawOptionIds || []).map((id) => id.trim()).filter(Boolean)),
    );

    if (!poll.allowMultiple && optionIds.length > 1) {
      throw new BadRequestException('This poll only allows selecting a single option');
    }

    const validOptionSet = new Set<string>(poll.options.map((o: { id: string }) => o.id));
    for (const optionId of optionIds) {
      if (!validOptionSet.has(optionId)) {
        throw new BadRequestException('One or more selected poll options are invalid');
      }
    }

    const existingUserVotes = (poll.votes || []).filter(
      (v: { userId: string }) => v.userId === userId,
    );

    if (existingUserVotes.length > 0 && !poll.allowVoteChange) {
      throw new BadRequestException('Votes cannot be changed on this poll');
    }

    const updatedPoll = await this.db.$transaction(async (tx: any) => {
      await tx.chatPollVote.deleteMany({
        where: { pollId, userId },
      });

      if (optionIds.length > 0) {
        await tx.chatPollVote.createMany({
          data: optionIds.map((optionId) => ({
            pollId,
            optionId,
            userId,
          })),
          skipDuplicates: true,
        });
      }

      const allVotes: Array<{ optionId: string; userId: string }> =
        await tx.chatPollVote.findMany({
          where: { pollId },
          select: { optionId: true, userId: true },
        });

      const countsByOption = new Map<string, number>();
      const uniqueVoters = new Set<string>();
      for (const v of allVotes) {
        countsByOption.set(v.optionId, (countsByOption.get(v.optionId) || 0) + 1);
        uniqueVoters.add(v.userId);
      }

      for (const opt of poll.options) {
        await tx.chatPollOption.update({
          where: { id: opt.id },
          data: { voteCount: countsByOption.get(opt.id) || 0 },
        });
      }

      await tx.chatPoll.update({
        where: { id: pollId },
        data: {
          totalVotes: allVotes.length,
          totalVoters: uniqueVoters.size,
        },
      });

      return tx.chatPoll.findUnique({
        where: { id: pollId },
        include: {
          options: { orderBy: { order: 'asc' } },
          votes: true,
        },
      });
    });

    const viewerDto = mapChatPollToDto(updatedPoll, userId)!;
    const { userVotedOptionIds: _omit, ...broadcastPoll } = viewerDto;
    const payload: ChatPollUpdatedPayload = {
      pollId,
      directMessageId: updatedPoll.directMessageId ?? null,
      groupMessageId: updatedPoll.groupMessageId ?? null,
      conversationId,
      groupId,
      poll: broadcastPoll,
    };

    for (const memberId of recipientUserIds) {
      this.realtime.emitToRoom(`user:${memberId}`, SocketEvents.CHAT_POLL_UPDATED, payload);
    }

    return viewerDto;
  }
}
