import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SocketEvents } from '@social/types';
import { ChatPollService } from './chat-poll.service';

describe('ChatPollService', () => {
  const buildService = (pollFixture: any) => {
    let votes: Array<{ pollId: string; optionId: string; userId: string }> = [
      ...(pollFixture.votes || []),
    ];
    const options = pollFixture.options.map((o: any) => ({ ...o }));
    let totalVotes = pollFixture.totalVotes || votes.length;
    let totalVoters =
      pollFixture.totalVoters || new Set(votes.map((v) => v.userId)).size;

    const tx = {
      chatPollVote: {
        deleteMany: jest.fn(async ({ where }: any) => {
          votes = votes.filter(
            (v) => !(v.pollId === where.pollId && v.userId === where.userId),
          );
        }),
        createMany: jest.fn(async ({ data }: any) => {
          votes.push(...data);
        }),
        findMany: jest.fn(async () => votes),
      },
      chatPollOption: {
        update: jest.fn(async ({ where, data }: any) => {
          const target = options.find((o: any) => o.id === where.id);
          if (target) target.voteCount = data.voteCount;
        }),
      },
      chatPoll: {
        update: jest.fn(async ({ data }: any) => {
          totalVotes = data.totalVotes;
          totalVoters = data.totalVoters;
        }),
        findUnique: jest.fn(async () => ({
          ...pollFixture,
          options,
          votes,
          totalVotes,
          totalVoters,
        })),
      },
    };

    const prisma: any = {
      client: {
        chatPoll: {
          findUnique: jest.fn(async () => ({
            ...pollFixture,
            options,
            votes,
            totalVotes,
            totalVoters,
          })),
        },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      },
    };

    const realtime: any = {
      emitToRoom: jest.fn(),
    };

    return { service: new ChatPollService(prisma, realtime), realtime };
  };

  it('casts a single-choice vote and broadcasts CHAT_POLL_UPDATED', async () => {
    const { service, realtime } = buildService({
      id: 'poll_1',
      directMessageId: 'dm_1',
      groupMessageId: null,
      question: 'Lunch?',
      allowMultiple: false,
      showResults: true,
      allowVoteChange: true,
      expiresAt: null,
      options: [
        { id: 'opt_a', text: 'Pizza', order: 0, voteCount: 0 },
        { id: 'opt_b', text: 'Sushi', order: 1, voteCount: 0 },
      ],
      votes: [],
      directMessage: {
        conversation: { id: 'conv_1', userAId: 'u1', userBId: 'u2', pairKey: 'u1::u2' },
      },
    });

    const result = await service.votePoll('poll_1', 'u1', ['opt_a']);
    expect(result.totalVotes).toBe(1);
    expect(result.totalVoters).toBe(1);
    expect(result.userVotedOptionIds).toEqual(['opt_a']);
    expect(result.options[0].percentage).toBe(100);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u1',
      SocketEvents.CHAT_POLL_UPDATED,
      expect.objectContaining({ pollId: 'poll_1', conversationId: 'conv_1' }),
    );
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.CHAT_POLL_UPDATED,
      expect.objectContaining({ pollId: 'poll_1', conversationId: 'conv_1' }),
    );
  });

  it('rejects multiple selections on a single-choice poll', async () => {
    const { service } = buildService({
      id: 'poll_2',
      directMessageId: 'dm_1',
      question: 'Pick one',
      allowMultiple: false,
      showResults: true,
      allowVoteChange: true,
      expiresAt: null,
      options: [
        { id: 'opt_a', text: 'A', order: 0, voteCount: 0 },
        { id: 'opt_b', text: 'B', order: 1, voteCount: 0 },
      ],
      votes: [],
      directMessage: {
        conversation: { id: 'conv_1', userAId: 'u1', userBId: 'u2' },
      },
    });

    await expect(service.votePoll('poll_2', 'u1', ['opt_a', 'opt_b'])).rejects.toThrow(
      BadRequestException,
    );
  });

  it('supports multiple-choice voting and calculates voter percentages', async () => {
    const { service } = buildService({
      id: 'poll_3',
      groupMessageId: 'gm_1',
      question: 'Best days?',
      allowMultiple: true,
      showResults: true,
      allowVoteChange: true,
      expiresAt: null,
      options: [
        { id: 'opt_a', text: 'Mon', order: 0, voteCount: 0 },
        { id: 'opt_b', text: 'Tue', order: 1, voteCount: 0 },
        { id: 'opt_c', text: 'Wed', order: 2, voteCount: 0 },
      ],
      votes: [],
      groupMessage: {
        conversation: {
          id: 'gconv_1',
          group: {
            id: 'group_1',
            members: [{ userId: 'u1' }, { userId: 'u2' }],
          },
        },
      },
    });

    const result = await service.votePoll('poll_3', 'u1', ['opt_a', 'opt_c']);
    expect(result.totalVotes).toBe(2);
    expect(result.totalVoters).toBe(1);
    expect(result.userVotedOptionIds).toEqual(['opt_a', 'opt_c']);
    expect(result.options[0].percentage).toBe(100);
    expect(result.options[1].percentage).toBe(0);
    expect(result.options[2].percentage).toBe(100);
  });

  it('rejects changing vote when allowVoteChange is false', async () => {
    const { service } = buildService({
      id: 'poll_4',
      directMessageId: 'dm_1',
      question: 'Final vote?',
      allowMultiple: false,
      showResults: true,
      allowVoteChange: false,
      expiresAt: null,
      options: [
        { id: 'opt_a', text: 'Yes', order: 0, voteCount: 1 },
        { id: 'opt_b', text: 'No', order: 1, voteCount: 0 },
      ],
      votes: [{ pollId: 'poll_4', optionId: 'opt_a', userId: 'u1' }],
      directMessage: {
        conversation: { id: 'conv_1', userAId: 'u1', userBId: 'u2' },
      },
    });

    await expect(service.votePoll('poll_4', 'u1', ['opt_b'])).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects unauthorized non-participants', async () => {
    const { service } = buildService({
      id: 'poll_5',
      directMessageId: 'dm_1',
      question: 'Private?',
      allowMultiple: false,
      showResults: true,
      allowVoteChange: true,
      expiresAt: null,
      options: [
        { id: 'opt_a', text: 'Yes', order: 0, voteCount: 0 },
        { id: 'opt_b', text: 'No', order: 1, voteCount: 0 },
      ],
      votes: [],
      directMessage: {
        conversation: { id: 'conv_1', userAId: 'u1', userBId: 'u2' },
      },
    });

    await expect(service.votePoll('poll_5', 'stranger', ['opt_a'])).rejects.toThrow(
      ForbiddenException,
    );
  });
});
