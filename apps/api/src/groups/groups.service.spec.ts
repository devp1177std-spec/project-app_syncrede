import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { SocketEvents } from '@social/types';
import { GroupsService } from './groups.service';

describe('GroupsService', () => {
  const now = new Date('2026-12-23T12:00:00.000Z');
  const alice = { id: 'u1', username: 'alice', name: 'Alice', image: '/a.jpg' };
  const bob = { id: 'u2', username: 'bob', name: 'Bob', image: '/b.jpg' };
  const charlie = { id: 'u3', username: 'charlie', name: 'Charlie', image: null };

  let db: any;
  let realtime: { emitToRoom: jest.Mock };
  let redis: { mget: jest.Mock };
  let service: GroupsService;

  beforeEach(() => {
    db = {
      user: { findMany: jest.fn() },
      group: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
      groupMember: {
        createMany: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
      groupJoinRequest: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      groupConversation: {
        create: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
      },
      groupMessage: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
      },
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') return arg(db);
        return Promise.all(arg);
      }),
    };

    realtime = { emitToRoom: jest.fn() };
    redis = { mget: jest.fn().mockResolvedValue(['1', null]) };
    service = new GroupsService({ client: db } as any, realtime as any, redis as any);
  });

  const makeGroupWithMembers = (members: any[]) => ({
    id: 'g1',
    name: 'Design Team',
    description: 'Weekly reviews',
    imageUrl: '/g.jpg',
    isPrivate: false,
    creatorId: 'u1',
    memberCount: members.length,
    createdAt: now,
    updatedAt: now,
    conversation: { id: 'gc1', lastMessageText: 'Old msg', lastMessageAt: now, lastMessageSenderId: 'u1' },
    members,
  });

  it('creates a group with creator as ADMIN and emits group:created to all members', async () => {
    db.user.findMany.mockResolvedValue([{ id: 'u2' }, { id: 'u3' }]);
    db.group.create.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      description: 'Weekly reviews',
      imageUrl: '/g.jpg',
      isPrivate: false,
      creatorId: 'u1',
      memberCount: 3,
      createdAt: now,
      updatedAt: now,
    });
    db.groupConversation.create.mockResolvedValue({
      id: 'gc1',
      groupId: 'g1',
      lastMessageText: null,
      lastMessageAt: null,
      lastMessageSenderId: null,
    });
    db.groupMember.findMany.mockResolvedValue([
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
      { id: 'm3', groupId: 'g1', userId: 'u3', role: 'MEMBER', joinedAt: now, user: charlie },
    ]);

    const result = await service.createGroup('u1', {
      name: 'Design Team',
      description: 'Weekly reviews',
      imageUrl: '/g.jpg',
      memberIds: ['u2', 'u3', 'u2', 'u1'],
    });

    expect(db.groupMember.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ groupId: 'g1', userId: 'u1', role: 'ADMIN', lastReadAt: expect.any(Date) }),
        expect.objectContaining({ groupId: 'g1', userId: 'u2', role: 'MEMBER', lastReadAt: expect.any(Date) }),
        expect.objectContaining({ groupId: 'g1', userId: 'u3', role: 'MEMBER', lastReadAt: expect.any(Date) }),
      ],
    });
    expect(result.memberCount).toBe(3);
    expect(result.isMember).toBe(true);
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u1', SocketEvents.GROUP_CREATED, expect.any(Object));
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u2', SocketEvents.GROUP_CREATED, expect.any(Object));
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u3', SocketEvents.GROUP_CREATED, expect.any(Object));
  });

  it('rejects creating a group with non-existent user IDs', async () => {
    db.user.findMany.mockResolvedValue([{ id: 'u2' }]);
    await expect(
      service.createGroup('u1', { name: 'Bad Group', memberIds: ['u2', 'ghost'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hides members list from non-members in getGroupById', async () => {
    db.group.findUnique.mockResolvedValue(
      makeGroupWithMembers([
        { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      ]),
    );

    const res = await service.getGroupById('g1', 'u3');
    expect(res.isMember).toBe(false);
    expect(res.members).toBeUndefined();
  });

  it('returns members with Redis presence flags and falls back safely if Redis fails', async () => {
    db.group.findUnique.mockResolvedValue(
      makeGroupWithMembers([
        { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
        { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
      ]),
    );

    const onlineRes = await service.getGroupById('g1', 'u1');
    expect(onlineRes.members?.[0].user.isOnline).toBe(true);
    expect(onlineRes.members?.[1].user.isOnline).toBe(false);

    redis.mget.mockRejectedValueOnce(new Error('Redis down'));
    const fallbackRes = await service.getGroupById('g1', 'u1');
    expect(fallbackRes.members).toHaveLength(2);
  });

  it('allows admin to update group info and emits group:updated', async () => {
    const members = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(members));
    db.group.update.mockResolvedValue({ ...makeGroupWithMembers(members), name: 'Arch Studio' });

    const res = await service.updateGroup('g1', 'u1', { name: 'Arch Studio' });
    expect(res.name).toBe('Arch Studio');
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u1', SocketEvents.GROUP_UPDATED, expect.objectContaining({ name: 'Arch Studio' }));
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u2', SocketEvents.GROUP_UPDATED, expect.objectContaining({ name: 'Arch Studio' }));
  });

  it('forbids regular member from updating group info', async () => {
    const members = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(members));

    await expect(service.updateGroup('g1', 'u2', { name: 'Hacked' })).rejects.toThrow(ForbiddenException);
  });

  it('allows admin to add members, removes duplicates, and notifies all', async () => {
    const before = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
    ];
    const after = [
      ...before,
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(before));
    db.user.findMany.mockResolvedValue([{ id: 'u2' }]);
    db.groupMember.createMany.mockResolvedValue({ count: 1 });
    db.groupMember.count.mockResolvedValue(2);
    db.group.update.mockResolvedValue(makeGroupWithMembers(after));

    const res = await service.addMembers('g1', 'u1', ['u1', 'u2', 'u2']);
    expect(res.memberCount).toBe(2);
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u2', SocketEvents.GROUP_CREATED, expect.any(Object));
    expect(realtime.emitToRoom).toHaveBeenCalledWith('user:u1', SocketEvents.GROUP_UPDATED, expect.any(Object));
  });

  it('allows admin to remove a non-creator member and protects the creator', async () => {
    const members = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'ADMIN', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(members));

    await expect(service.removeMember('g1', 'u2', 'u1')).rejects.toThrow(ForbiddenException);

    db.groupMember.delete.mockResolvedValue({});
    db.groupMember.count.mockResolvedValue(1);
    db.group.update.mockResolvedValue(makeGroupWithMembers([members[0]]));

    const res = await service.removeMember('g1', 'u1', 'u2');
    expect(res.memberCount).toBe(1);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.GROUP_MEMBER_REMOVED,
      expect.objectContaining({ groupId: 'g1', userId: 'u2' }),
    );
  });

  it('allows admin to promote/demote roles and forbids demoting creator', async () => {
    const members = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(members));

    await expect(service.updateMemberRole('g1', 'u1', 'u1', 'MEMBER')).rejects.toThrow(ForbiddenException);

    db.groupMember.update.mockResolvedValue({});
    const res = await service.updateMemberRole('g1', 'u1', 'u2', 'ADMIN');
    expect(res).toBeDefined();
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.GROUP_MEMBER_ROLE_UPDATED,
      { groupId: 'g1', userId: 'u2', role: 'ADMIN' },
    );
  });

  it('only allows creator to delete group and emits group:deleted', async () => {
    const members = [
      { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      { id: 'm2', groupId: 'g1', userId: 'u2', role: 'ADMIN', joinedAt: now, user: bob },
    ];
    db.group.findUnique.mockResolvedValue(makeGroupWithMembers(members));

    await expect(service.deleteGroup('g1', 'u2')).rejects.toThrow(ForbiddenException);

    db.group.delete.mockResolvedValue({});
    const res = await service.deleteGroup('g1', 'u1');
    expect(res).toEqual({ deleted: true, groupId: 'g1' });
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u1',
      SocketEvents.GROUP_DELETED,
      { groupId: 'g1', deletedBy: 'u1' },
    );
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.GROUP_DELETED,
      { groupId: 'g1', deletedBy: 'u1' },
    );
  });

  it('throws ForbiddenException when non-member tries to read or send group messages', async () => {
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Private Team',
      conversation: { id: 'gc1' },
      members: [{ userId: 'u1' }],
    });

    await expect(service.getMessages('g1', 'u3')).rejects.toThrow(ForbiddenException);
    await expect(service.sendMessage('g1', 'u3', 'Hello')).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException when group does not exist', async () => {
    db.group.findUnique.mockResolvedValue(null);
    await expect(service.getGroupById('missing', 'u1')).rejects.toThrow(NotFoundException);
  });

  it('persists group message, updates conversation metadata, and emits to all members', async () => {
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      conversation: { id: 'gc1' },
      members: [{ userId: 'u1' }, { userId: 'u2' }],
    });
    db.groupMessage.create.mockResolvedValue({
      id: 'gm1',
      conversationId: 'gc1',
      senderId: 'u1',
      sender: alice,
      text: 'Welcome everyone!',
      createdAt: now,
    });
    db.groupMessage.findUnique.mockResolvedValue({
      id: 'gm1',
      conversationId: 'gc1',
      senderId: 'u1',
      sender: alice,
      type: 'TEXT',
      text: 'Welcome everyone!',
      attachments: [],
      poll: null,
      location: null,
      createdAt: now,
    });
    db.groupConversation.update.mockResolvedValue({});
    db.group.update.mockResolvedValue({});

    const msg = await service.sendMessage('g1', 'u1', '  Welcome everyone!  ');

    expect(msg.text).toBe('Welcome everyone!');
    expect(db.groupConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'gc1' },
        data: expect.objectContaining({
          lastMessageText: 'Welcome everyone!',
          lastMessageSenderId: 'u1',
        }),
      }),
    );
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.GROUP_NEW_MESSAGE,
      expect.objectContaining({ id: 'gm1', groupId: 'g1' }),
    );
  });

  it('updates memberCount when a user leaves and preserves conversation messages', async () => {
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      conversation: { id: 'gc1' },
    });
    db.groupMember.findUnique.mockResolvedValue({ id: 'm2', groupId: 'g1', userId: 'u2' });
    db.groupMember.delete.mockResolvedValue({});
    db.groupMember.count.mockResolvedValue(1);
    db.group.update.mockResolvedValue(
      makeGroupWithMembers([
        { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
      ]),
    );

    const res = await service.leaveGroup('g1', 'u2');
    expect(res.isMember).toBe(false);
    expect(res.membershipStatus).toBe('NOT_JOINED');
    expect(res.memberCount).toBe(1);
    expect(res.lastMessage).toBe('Old msg');
  });

  describe('Search/Discover listing & membership statuses', () => {
    it('returns real groups with JOINED, REQUEST_PENDING, NOT_JOINED statuses and cursor pagination', async () => {
      db.group.findMany.mockResolvedValue([
        {
          id: 'g1',
          name: 'Joined Public',
          description: 'Already in',
          imageUrl: null,
          isPrivate: false,
          creatorId: 'u1',
          memberCount: 5,
          createdAt: now,
          updatedAt: now,
          conversation: { id: 'gc1', lastMessageText: null, lastMessageAt: null, lastMessageSenderId: null },
          members: [{ id: 'm1', userId: 'u2', joinedAt: now, lastReadAt: now, lastReadMessageId: null }],
          joinRequests: [],
        },
        {
          id: 'g2',
          name: 'Pending Private',
          description: 'Waiting approval',
          imageUrl: '/p.png',
          isPrivate: true,
          creatorId: 'u1',
          memberCount: 3,
          createdAt: now,
          updatedAt: now,
          conversation: { id: 'gc2', lastMessageText: null, lastMessageAt: null, lastMessageSenderId: null },
          members: [],
          joinRequests: [{ id: 'r1', status: 'PENDING' }],
        },
        {
          id: 'g3',
          name: 'Open Public',
          description: 'Extra item triggers hasMore',
          imageUrl: null,
          isPrivate: false,
          creatorId: 'u1',
          memberCount: 2,
          createdAt: now,
          updatedAt: now,
          conversation: null,
          members: [],
          joinRequests: [],
        },
      ]);
      db.group.count.mockResolvedValue(3);

      const res = await service.listGroups('u2', { q: 'p', limit: 2 });

      expect(db.group.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 3,
          where: {
            OR: [
              { name: { contains: 'p', mode: 'insensitive' } },
              { description: { contains: 'p', mode: 'insensitive' } },
            ],
          },
        }),
      );
      expect(res.total).toBe(3);
      expect(res.hasMore).toBe(true);
      expect(res.nextCursor).toBe('g2');
      expect(res.items).toHaveLength(2);
      expect(res.items[0].membershipStatus).toBe('JOINED');
      expect(res.items[1].membershipStatus).toBe('REQUEST_PENDING');
      expect(res.items[1].isPrivate).toBe(true);
    });
  });

  describe('Public joining & private group join requests', () => {
    it('joins a public group, prevents duplicates, and updates memberCount accurately', async () => {
      db.group.findUnique.mockResolvedValue({
        id: 'g1',
        name: 'Public Group',
        isPrivate: false,
        conversation: { id: 'gc1' },
      });
      db.groupMember.findUnique.mockResolvedValueOnce(null);
      db.groupMember.create.mockResolvedValue({});
      db.groupMember.count.mockResolvedValue(2);
      db.group.update.mockResolvedValue(
        makeGroupWithMembers([
          { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
          { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
        ]),
      );

      const res = await service.joinGroup('g1', 'u2');
      expect(db.groupMember.create).toHaveBeenCalledTimes(1);
      expect(res.isMember).toBe(true);
      expect(res.membershipStatus).toBe('JOINED');
      expect(res.memberCount).toBe(2);
    });

    it('rejects direct join on a private group for non-members', async () => {
      db.group.findUnique.mockResolvedValue({
        id: 'g_priv',
        name: 'Secret Group',
        isPrivate: true,
        conversation: { id: 'gc_priv' },
      });
      db.groupMember.findUnique.mockResolvedValue(null);

      await expect(service.joinGroup('g_priv', 'u2')).rejects.toThrow(ForbiddenException);
    });

    it('creates a pending join request for a private group and prevents duplicate pending requests', async () => {
      db.group.findUnique.mockResolvedValue({
        id: 'g_priv',
        name: 'Secret Group',
        isPrivate: true,
        creatorId: 'u1',
        members: [{ userId: 'u1', role: 'ADMIN' }],
      });
      db.groupJoinRequest.findUnique.mockResolvedValueOnce(null);
      db.groupJoinRequest.create.mockResolvedValue({
        id: 'req1',
        groupId: 'g_priv',
        userId: 'u2',
        status: 'PENDING',
        reviewedBy: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
        user: bob,
      });

      const created = await service.requestJoinGroup('g_priv', 'u2');
      expect(created.status).toBe('PENDING');
      expect(realtime.emitToRoom).toHaveBeenCalledWith(
        'user:u1',
        SocketEvents.GROUP_JOIN_REQUEST_CREATED,
        expect.objectContaining({ id: 'req1' }),
      );

      db.groupJoinRequest.findUnique.mockResolvedValueOnce({
        id: 'req1',
        groupId: 'g_priv',
        userId: 'u2',
        status: 'PENDING',
      });
      await expect(service.requestJoinGroup('g_priv', 'u2')).rejects.toThrow(ConflictException);
    });

    it('forbids non-admins from listing or approving join requests', async () => {
      db.group.findUnique.mockResolvedValue(
        makeGroupWithMembers([
          { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
          { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
        ]),
      );

      await expect(service.listJoinRequests('g1', 'u2')).rejects.toThrow(ForbiddenException);
      await expect(service.approveJoinRequest('g1', 'req1', 'u2')).rejects.toThrow(ForbiddenException);
      await expect(service.rejectJoinRequest('g1', 'req1', 'u2')).rejects.toThrow(ForbiddenException);
    });

    it('approves a pending join request, adds member, and updates memberCount', async () => {
      db.group.findUnique.mockResolvedValue({
        ...makeGroupWithMembers([
          { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
        ]),
        isPrivate: true,
      });
      db.groupJoinRequest.findUnique.mockResolvedValue({
        id: 'req1',
        groupId: 'g1',
        userId: 'u2',
        status: 'PENDING',
        user: bob,
      });
      db.groupJoinRequest.update.mockResolvedValue({
        id: 'req1',
        groupId: 'g1',
        userId: 'u2',
        status: 'APPROVED',
        reviewedBy: 'u1',
        reviewedAt: now,
        createdAt: now,
        updatedAt: now,
        user: bob,
      });
      db.groupMember.findUnique.mockResolvedValue(null);
      db.groupMember.create.mockResolvedValue({});
      db.groupMember.count.mockResolvedValue(2);
      db.group.update.mockResolvedValue(
        makeGroupWithMembers([
          { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
          { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
        ]),
      );

      const res = await service.approveJoinRequest('g1', 'req1', 'u1');
      expect(res.request.status).toBe('APPROVED');
      expect(res.group.memberCount).toBe(2);
      expect(res.group.membershipStatus).toBe('JOINED');
      expect(realtime.emitToRoom).toHaveBeenCalledWith(
        'user:u2',
        SocketEvents.GROUP_JOIN_REQUEST_RESOLVED,
        expect.any(Object),
      );
    });

    it('rejects a pending join request and notifies requester', async () => {
      db.group.findUnique.mockResolvedValue({
        ...makeGroupWithMembers([
          { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
        ]),
        isPrivate: true,
      });
      db.groupJoinRequest.findUnique.mockResolvedValue({
        id: 'req1',
        groupId: 'g1',
        userId: 'u2',
        status: 'PENDING',
        user: bob,
      });
      db.groupJoinRequest.update.mockResolvedValue({
        id: 'req1',
        groupId: 'g1',
        userId: 'u2',
        status: 'REJECTED',
        reviewedBy: 'u1',
        reviewedAt: now,
        createdAt: now,
        updatedAt: now,
        user: bob,
      });

      const res = await service.rejectJoinRequest('g1', 'req1', 'u1');
      expect(res.request.status).toBe('REJECTED');
      expect(realtime.emitToRoom).toHaveBeenCalledWith(
        'user:u2',
        SocketEvents.GROUP_JOIN_REQUEST_RESOLVED,
        expect.objectContaining({ request: expect.objectContaining({ status: 'REJECTED' }) }),
      );
    });
  });

  it('marks group read independently for calling member and emits group:read strictly to caller', async () => {
    const later = new Date('2026-12-23T12:10:00.000Z');
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      conversation: { id: 'gc1' },
      members: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }],
    });
    db.groupMessage.findFirst = jest.fn().mockResolvedValue({ id: 'gm_5', createdAt: later });
    db.groupMessage.count = jest.fn().mockResolvedValue(0);
    db.groupMember.findUnique.mockResolvedValue({
      id: 'm2',
      groupId: 'g1',
      userId: 'u2',
      joinedAt: now,
      lastReadAt: now,
      lastReadMessageId: null,
    });
    db.groupMember.update.mockResolvedValue({});

    const res = await service.markGroupRead('g1', 'u2', { lastMessageId: 'gm_5' });

    expect(db.groupMember.update).toHaveBeenCalledWith({
      where: { id: 'm2' },
      data: { lastReadAt: later, lastReadMessageId: 'gm_5' },
    });
    expect(res.hasUnread).toBe(false);
    expect(res.unreadCount).toBe(0);
    expect(realtime.emitToRoom).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:u2',
      SocketEvents.GROUP_READ,
      expect.objectContaining({ groupId: 'g1', userId: 'u2', hasUnread: false }),
    );
  });

  it('rejects markGroupRead from non-members or removed members', async () => {
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      conversation: { id: 'gc1' },
      members: [{ userId: 'u1' }],
    });

    await expect(service.markGroupRead('g1', 'u2')).rejects.toThrow(ForbiddenException);
    expect(db.groupMember.update).not.toHaveBeenCalled();
  });

  it('initializes lastReadAt when a new member joins a group', async () => {
    db.group.findUnique.mockResolvedValue({
      id: 'g1',
      name: 'Design Team',
      conversation: { id: 'gc1' },
    });
    db.groupMember.findUnique.mockResolvedValue(null);
    db.groupMember.create.mockResolvedValue({});
    db.groupMember.count.mockResolvedValue(2);
    db.group.update.mockResolvedValue(
      makeGroupWithMembers([
        { id: 'm1', groupId: 'g1', userId: 'u1', role: 'ADMIN', joinedAt: now, user: alice },
        { id: 'm2', groupId: 'g1', userId: 'u2', role: 'MEMBER', joinedAt: now, user: bob },
      ]),
    );

    await service.joinGroup('g1', 'u2');

    expect(db.groupMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: 'g1',
          userId: 'u2',
          lastReadAt: expect.any(Date),
        }),
      }),
    );
  });
});
