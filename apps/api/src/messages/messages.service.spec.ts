import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { SocketEvents } from '@social/types';
import { MessagesService } from './messages.service';

describe('MessagesService – share content to chat', () => {
  let service: MessagesService;
  let db: any;
  let realtime: { emitToRoom: jest.Mock; emitGlobal: jest.Mock };
  let storageService: { verifyOwnedChatAttachment: jest.Mock };

  const makePost = (overrides: Record<string, any> = {}) => ({
    id: 'post_1',
    authorId: 'author_1',
    type: 'REEL',
    caption: 'Amazing reel',
    visibility: 'PUBLIC',
    deletedAt: null,
    processingStatus: 'READY',
    shareCount: 2,
    createdAt: new Date('2026-12-24T04:00:00.000Z'),
    author: {
      id: 'author_1',
      username: 'creator',
      name: 'Creator One',
      image: '/avatar.png',
      isVerified: true,
      isPrivate: false,
    },
    media: [
      {
        id: 'm1',
        url: '/video.mp4',
        thumbnailUrl: '/thumb.jpg',
        type: 'VIDEO',
      },
    ],
    _count: { media: 1 },
    ...overrides,
  });

  const makeConv = (id: string, userAId: string, userBId: string) => ({
    id,
    pairKey: [userAId, userBId].sort().join('::'),
    userAId,
    userBId,
    userA: { id: userAId, username: userAId, name: userAId, image: null },
    userB: { id: userBId, username: userBId, name: userBId, image: null },
  });

  beforeEach(() => {
    db = {
      post: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      block: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      follow: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      directConversation: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      directMessage: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      chatMessageAttachment: {
        create: jest.fn(),
        update: jest.fn(),
      },
      chatPoll: { create: jest.fn() },
      chatPollOption: { createMany: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(db)),
    };

    realtime = {
      emitToRoom: jest.fn(),
      emitGlobal: jest.fn(),
    };

    storageService = {
      verifyOwnedChatAttachment: jest.fn().mockResolvedValue({
        valid: true,
        storageKey: 'users/u_sender/chat/file.jpg',
      }),
    };

    service = new MessagesService(
      { client: db } as any,
      realtime as any,
      storageService as any,
    );
  });

  it('shares a post to multiple accepted conversations and increments shareCount per delivered recipient', async () => {
    const post = makePost();
    const conv1 = makeConv('c1', 'u_sender', 'u_peer1');
    const conv2 = makeConv('c2', 'u_sender', 'u_peer2');

    db.post.findUnique.mockResolvedValue(post);
    db.directConversation.findMany.mockResolvedValue([conv1, conv2]);
    let seq = 0;
    db.directMessage.create.mockImplementation(async ({ data }: any) => ({
      id: `msg_${++seq}`,
      ...data,
      createdAt: new Date('2026-12-24T04:10:00.000Z'),
    }));
    db.directMessage.findUnique.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      conversationId: where.id === 'msg_1' ? 'c1' : 'c2',
      senderId: 'u_sender',
      type: 'SHARED_POST',
      text: 'Check this out',
      sharedPostId: 'post_1',
      sharedPost: post,
      attachments: [],
      poll: null,
      location: null,
      createdAt: new Date('2026-12-24T04:10:00.000Z'),
    }));
    db.post.update.mockResolvedValue({
      id: 'post_1',
      authorId: 'author_1',
      shareCount: 4,
    });

    const result = await service.sharePostToConversations('u_sender', {
      postId: 'post_1',
      conversationIds: ['c1', 'c2', 'c1'], // duplicate ID should be deduplicated
      text: 'Check this out',
    });

    expect(result.sent).toHaveLength(2);
    expect(result.failed).toHaveLength(0);
    expect(result.shareCount).toBe(4);
    expect(db.post.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { shareCount: { increment: 2 } },
      }),
    );
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u_peer1',
      SocketEvents.NEW_MESSAGE,
      expect.objectContaining({ type: 'SHARED_POST', sharedPostId: 'post_1' }),
    );
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u_peer2',
      SocketEvents.NEW_MESSAGE,
      expect.objectContaining({ type: 'SHARED_POST', sharedPostId: 'post_1' }),
    );
    expect(realtime.emitGlobal).toHaveBeenCalledWith(
      SocketEvents.POST_ENGAGEMENT_UPDATED,
      expect.objectContaining({ postId: 'post_1', shareCount: 4 }),
    );
  });

  it('rejects non-member conversation and private-post non-follower recipient while succeeding for eligible recipient', async () => {
    const privatePost = makePost({
      visibility: 'FOLLOWERS',
      author: { ...makePost().author, isPrivate: true },
    });
    const convAllowed = makeConv('c_ok', 'u_sender', 'u_follower');
    const convDenied = makeConv('c_priv', 'u_sender', 'u_stranger');
    const convNotMember = makeConv('c_other', 'u_x', 'u_y');

    db.post.findUnique.mockResolvedValue(privatePost);
    db.directConversation.findMany.mockResolvedValue([convAllowed, convDenied, convNotMember]);
    db.follow.findUnique.mockImplementation(async ({ where }: any) => {
      const fid = where.followerId_followingId.followerId;
      return fid === 'u_sender' || fid === 'u_follower' ? { id: 'f1' } : null;
    });
    db.directMessage.create.mockResolvedValue({ id: 'msg_ok' });
    db.directMessage.findUnique.mockResolvedValue({
      id: 'msg_ok',
      conversationId: 'c_ok',
      senderId: 'u_sender',
      type: 'SHARED_POST',
      text: '',
      sharedPostId: 'post_1',
      sharedPost: privatePost,
      attachments: [],
      poll: null,
      location: null,
      createdAt: new Date('2026-12-24T04:10:00.000Z'),
    });
    db.post.update.mockResolvedValue({ id: 'post_1', authorId: 'author_1', shareCount: 3 });

    const result = await service.sharePostToConversations('u_sender', {
      postId: 'post_1',
      conversationIds: ['c_ok', 'c_priv', 'c_other'],
    });

    expect(result.sent).toHaveLength(1);
    expect(result.failed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ conversationId: 'c_priv', code: 'POST_PRIVATE' }),
        expect.objectContaining({ conversationId: 'c_other', code: 'FORBIDDEN' }),
      ]),
    );
    expect(db.post.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { shareCount: { increment: 1 } } }),
    );
  });

  it('throws when trying to share a deleted or processing post', async () => {
    db.post.findUnique.mockResolvedValue(makePost({ deletedAt: new Date() }));
    await expect(
      service.sharePostToConversations('u_sender', { postId: 'post_1', conversationIds: ['c1'] }),
    ).rejects.toThrow(NotFoundException);

    db.post.findUnique.mockResolvedValue(makePost({ processingStatus: 'PROCESSING' }));
    await expect(
      service.sharePostToConversations('u_sender', { postId: 'post_1', conversationIds: ['c1'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws when sender is blocked from viewing the post', async () => {
    db.post.findUnique.mockResolvedValue(makePost());
    db.block.findFirst.mockResolvedValue({ id: 'blk_1' });

    await expect(
      service.sharePostToConversations('u_sender', { postId: 'post_1', conversationIds: ['c1'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns Content unavailable preview in getMessages when post was later deleted or blocked', async () => {
    const conv = makeConv('c1', 'u_viewer', 'u_sender');
    db.directConversation.findFirst.mockResolvedValue(conv);
    db.directMessage.findMany.mockResolvedValue([
      {
        id: 'm_del',
        conversationId: 'c1',
        senderId: 'u_sender',
        type: 'SHARED_POST',
        text: 'look',
        sharedPostId: 'post_del',
        sharedPost: makePost({ id: 'post_del', deletedAt: new Date() }),
        attachments: [],
        poll: null,
        location: null,
        createdAt: new Date('2026-12-24T04:10:00.000Z'),
      },
      {
        id: 'm_blk',
        conversationId: 'c1',
        senderId: 'u_sender',
        type: 'SHARED_POST',
        text: '',
        sharedPostId: 'post_blk',
        sharedPost: makePost({ id: 'post_blk', authorId: 'author_blocked' }),
        attachments: [],
        poll: null,
        location: null,
        createdAt: new Date('2026-12-24T04:11:00.000Z'),
      },
    ]);
    db.block.findMany.mockResolvedValue([
      { blockerId: 'author_blocked', blockedId: 'u_viewer' },
    ]);

    const messages = await service.getMessages('c1', 'u_viewer');

    expect(messages[0].sharedPost).toEqual({
      id: 'post_del',
      available: false,
      unavailableReason: 'DELETED',
    });
    expect(messages[1].sharedPost).toEqual({
      id: 'post_blk',
      available: false,
      unavailableReason: 'BLOCKED',
    });
  });

  it('validates attachments once and reuses storageKey across recipients', async () => {
    const post = makePost();
    const conv1 = makeConv('c1', 'u_sender', 'u_peer1');
    const conv2 = makeConv('c2', 'u_sender', 'u_peer2');

    db.post.findUnique.mockResolvedValue(post);
    db.directConversation.findMany.mockResolvedValue([conv1, conv2]);
    let seq = 0;
    db.directMessage.create.mockImplementation(async () => ({ id: `msg_${++seq}` }));
    db.chatMessageAttachment.create.mockImplementation(async ({ data }: any) => ({
      id: `att_${data.directMessageId}`,
      ...data,
    }));
    db.directMessage.findUnique.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      conversationId: where.id === 'msg_1' ? 'c1' : 'c2',
      senderId: 'u_sender',
      type: 'SHARED_POST',
      text: '',
      sharedPostId: 'post_1',
      sharedPost: post,
      attachments: [],
      poll: null,
      location: null,
      createdAt: new Date('2026-12-24T04:10:00.000Z'),
    }));
    db.post.update.mockResolvedValue({ id: 'post_1', authorId: 'author_1', shareCount: 4 });

    await service.sharePostToConversations('u_sender', {
      postId: 'post_1',
      conversationIds: ['c1', 'c2'],
      attachments: [
        {
          storageKey: 'users/u_sender/chat/file.jpg',
          fileName: 'file.jpg',
          mimeType: 'image/jpeg',
          fileSize: 1024,
        },
      ],
    });

    expect(storageService.verifyOwnedChatAttachment).toHaveBeenCalledTimes(1);
    expect(storageService.verifyOwnedChatAttachment).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'IMAGE' }),
    );
    expect(db.chatMessageAttachment.create).toHaveBeenCalledTimes(2);
  });
});

describe('MessagesService – unread tracking & mark read', () => {
  let service: MessagesService;
  let db: any;
  let realtime: { emitToRoom: jest.Mock; emitGlobal: jest.Mock };

  const baseTime = new Date('2026-12-24T10:00:00.000Z');
  const laterTime = new Date('2026-12-24T10:05:00.000Z');

  beforeEach(() => {
    db = {
      directConversation: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      directMessage: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn(),
      },
      groupMember: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      $transaction: jest.fn(async (cb: any) => cb(db)),
    };
    realtime = { emitToRoom: jest.fn(), emitGlobal: jest.fn() };
    service = new MessagesService({ client: db } as any, realtime as any, {} as any);
  });

  it('computes unreadCount per user excluding sender own messages', async () => {
    const conv = {
      id: 'c1',
      pairKey: 'u_a::u_b',
      userAId: 'u_a',
      userBId: 'u_b',
      lastMessageText: 'Hello B',
      lastMessageAt: laterTime,
      lastMessageSenderId: 'u_a',
      userALastReadAt: baseTime,
      userALastReadMessageId: null,
      userBLastReadAt: baseTime,
      userBLastReadMessageId: null,
      createdAt: baseTime,
      userA: { id: 'u_a', username: 'alice', name: 'Alice', image: null },
      userB: { id: 'u_b', username: 'bob', name: 'Bob', image: null },
    };

    db.directConversation.findMany.mockResolvedValue([conv]);
    db.directMessage.count.mockImplementation(async ({ where }: any) =>
      where.senderId?.not === 'u_b' ? 1 : 0,
    );

    const bobList = await service.getConversations('u_b');
    expect(bobList[0].hasUnread).toBe(true);
    expect(bobList[0].unreadCount).toBe(1);
    expect(bobList[0].conversationType).toBe('DIRECT');

    const aliceList = await service.getConversations('u_a');
    expect(aliceList[0].hasUnread).toBe(false);
    expect(aliceList[0].unreadCount).toBe(0);
  });

  it('marks conversation read monotonically, keeps concurrent newer messages unread, and emits chat:read only to caller', async () => {
    const conv = {
      id: 'c1',
      pairKey: 'u_a::u_b',
      userAId: 'u_a',
      userBId: 'u_b',
      userALastReadAt: baseTime,
      userALastReadMessageId: null,
      userBLastReadAt: baseTime,
      userBLastReadMessageId: null,
      userA: { id: 'u_a', username: 'alice', name: 'Alice', image: null },
      userB: { id: 'u_b', username: 'bob', name: 'Bob', image: null },
    };

    db.directConversation.findFirst.mockResolvedValue(conv);
    db.directConversation.findUnique.mockResolvedValue(conv);
    db.directMessage.findFirst.mockResolvedValue({ id: 'msg_1', createdAt: laterTime });
    // Simulate a newer message arriving after msg_1
    db.directMessage.count.mockResolvedValue(1);

    const res = await service.markConversationRead('c1', 'u_b', { lastMessageId: 'msg_1' });

    expect(db.directConversation.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { userBLastReadAt: laterTime, userBLastReadMessageId: 'msg_1' },
    });
    expect(res.unreadCount).toBe(1);
    expect(res.hasUnread).toBe(true);
    expect(res.lastReadMessageId).toBe('msg_1');
    expect(realtime.emitToRoom).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u_b',
      SocketEvents.CHAT_READ,
      expect.objectContaining({ conversationId: 'c1', userId: 'u_b', unreadCount: 1 }),
    );
  });

  it('prevents non-participants from marking a conversation as read', async () => {
    db.directConversation.findFirst.mockResolvedValue({
      id: 'c1',
      pairKey: 'u_a::u_b',
      userAId: 'u_a',
      userBId: 'u_b',
      userA: { id: 'u_a', username: 'alice', name: 'Alice', image: null },
      userB: { id: 'u_b', username: 'bob', name: 'Bob', image: null },
    });

    await expect(service.markConversationRead('c1', 'u_intruder')).rejects.toThrow(
      ForbiddenException,
    );
    expect(db.directConversation.update).not.toHaveBeenCalled();
  });

  it('does not regress watermark when given an older timestamp', async () => {
    const conv = {
      id: 'c1',
      pairKey: 'u_a::u_b',
      userAId: 'u_a',
      userBId: 'u_b',
      userALastReadAt: baseTime,
      userALastReadMessageId: null,
      userBLastReadAt: laterTime,
      userBLastReadMessageId: 'msg_2',
      userA: { id: 'u_a', username: 'alice', name: 'Alice', image: null },
      userB: { id: 'u_b', username: 'bob', name: 'Bob', image: null },
    };

    db.directConversation.findFirst.mockResolvedValue(conv);
    db.directConversation.findUnique.mockResolvedValue(conv);
    db.directMessage.count.mockResolvedValue(0);

    await service.markConversationRead('c1', 'u_b', { upTo: baseTime.toISOString() });
    expect(db.directConversation.update).not.toHaveBeenCalled();
  });

  it('markAllRead updates both direct and group conversations for caller only and emits chat:read_all', async () => {
    const res = await service.markAllRead('u_b');

    expect(db.directConversation.updateMany).toHaveBeenCalledTimes(2);
    expect(db.groupMember.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'u_b' }),
        data: expect.objectContaining({ lastReadMessageId: null }),
      }),
    );
    expect(res.markedDirectCount).toBe(2);
    expect(res.markedGroupCount).toBe(2);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u_b',
      SocketEvents.CHAT_READ_ALL,
      expect.objectContaining({ userId: 'u_b', readAt: res.readAt }),
    );
  });
});
