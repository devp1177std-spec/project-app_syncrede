import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { GroupCallsService } from './group-calls.service';

describe('GroupCallsService', () => {
  const makeMocks = () => {
    const db = {
      group: { findUnique: jest.fn(), update: jest.fn() },
      groupMember: { findMany: jest.fn(), findUnique: jest.fn() },
      groupCall: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      groupCallParticipant: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        createMany: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      call: { findFirst: jest.fn() },
      user: { findUnique: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(db)),
    };
    const prisma = { client: db } as any;
    const redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
      getClient: jest.fn().mockReturnValue({
        set: jest.fn().mockResolvedValue('OK'),
      }),
    } as any;
    const realtime = {
      isUserOnline: jest.fn().mockResolvedValue(true),
      emitToRoom: jest.fn(),
      registerGroupCallHandler: jest.fn(),
    } as any;
    const groupsService = {
      createGroupCallActivityMessage: jest.fn().mockResolvedValue(null),
    } as any;
    const livekit = {
      providerName: 'livekit',
      createGroupCallRoom: jest.fn().mockResolvedValue(undefined),
      createGroupCallParticipantToken: jest.fn().mockResolvedValue({
        provider: 'livekit',
        livekitUrl: 'ws://localhost:7880',
        token: 'group-jwt-token',
      }),
      endRoom: jest.fn().mockResolvedValue(undefined),
    } as any;
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'GROUP_CALL_MAX_PARTICIPANTS') return 20;
        if (key === 'GROUP_CALL_RING_TIMEOUT_SEC') return 45;
        if (key === 'GROUP_CALL_DISCONNECT_GRACE_SEC') return 20;
        if (key === 'CALL_TOKEN_TTL_SEC') return 900;
        return undefined;
      }),
    } as any;

    const service = new GroupCallsService(
      prisma,
      redis,
      realtime,
      groupsService,
      livekit,
      configService,
    );

    return { service, db, redis, realtime, groupsService, livekit };
  };

  const sampleGroup = (members: Array<{ userId: string; role: string }>) => ({
    id: 'grp_1',
    name: 'Weekend Crew',
    imageUrl: null,
    creatorId: 'user_a',
    conversation: { id: 'gconv_1' },
    members,
  });

  const sampleGroupCall = (overrides: Record<string, unknown> = {}) => ({
    id: 'gcall_1',
    groupId: 'grp_1',
    conversationId: 'gconv_1',
    initiatorId: 'user_a',
    type: 'VOICE',
    status: 'RINGING',
    roomName: 'gcall_room_1',
    provider: 'livekit',
    endReason: null,
    startedAt: new Date('2026-12-24T09:00:00Z'),
    activatedAt: null,
    endedAt: null,
    durationSec: null,
    createdAt: new Date('2026-12-24T09:00:00Z'),
    group: { id: 'grp_1', name: 'Weekend Crew', imageUrl: null },
    initiator: { id: 'user_a', username: 'alice', name: 'Alice', image: null },
    participants: [
      {
        id: 'p_a',
        callId: 'gcall_1',
        userId: 'user_a',
        status: 'JOINED',
        invitedById: 'user_a',
        isMuted: false,
        isCameraOn: false,
        invitedAt: new Date('2026-12-24T09:00:00Z'),
        respondedAt: new Date('2026-12-24T09:00:00Z'),
        joinedAt: new Date('2026-12-24T09:00:00Z'),
        leftAt: null,
        user: { id: 'user_a', username: 'alice', name: 'Alice', image: null },
      },
      {
        id: 'p_b',
        callId: 'gcall_1',
        userId: 'user_b',
        status: 'INVITED',
        invitedById: 'user_a',
        isMuted: false,
        isCameraOn: false,
        invitedAt: new Date('2026-12-24T09:00:00Z'),
        respondedAt: null,
        joinedAt: null,
        leftAt: null,
        user: { id: 'user_b', username: 'bob', name: 'Bob', image: null },
      },
    ],
    ...overrides,
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('rejects initiation when inviteeIds is empty', async () => {
    const { service, db } = makeMocks();
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
      ]),
    );

    await expect(service.initiateGroupCall('user_a', 'grp_1', 'VOICE', [])).rejects.toThrow(
      BadRequestException,
    );
    service.onModuleDestroy();
  });

  it('rejects initiation if an invitee is not a group member', async () => {
    const { service, db } = makeMocks();
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
      ]),
    );

    await expect(
      service.initiateGroupCall('user_a', 'grp_1', 'VIDEO', ['user_b', 'outsider']),
    ).rejects.toThrow(ForbiddenException);
    service.onModuleDestroy();
  });

  it('rejects initiation when the group already has an active call', async () => {
    const { service, db } = makeMocks();
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
      ]),
    );
    db.call.findFirst.mockResolvedValue(null);
    db.groupCallParticipant.findFirst.mockResolvedValue(null);
    db.groupCall.findFirst.mockResolvedValue({ id: 'existing_call' });

    await expect(service.initiateGroupCall('user_a', 'grp_1', 'VOICE', ['user_b'])).rejects.toThrow(
      ConflictException,
    );
    service.onModuleDestroy();
  });

  it('rings ONLY selected eligible invitees when starting a group call', async () => {
    const { service, db, realtime, livekit } = makeMocks();
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
        { userId: 'user_c', role: 'MEMBER' },
      ]),
    );
    db.groupMember.findMany.mockResolvedValue([
      { userId: 'user_a' },
      { userId: 'user_b' },
      { userId: 'user_c' },
    ]);
    db.call.findFirst.mockResolvedValue(null);
    db.groupCallParticipant.findFirst.mockResolvedValue(null);
    db.groupCall.findFirst.mockResolvedValue(null);
    db.groupCall.create.mockResolvedValue(sampleGroupCall());
    db.groupCall.findUnique.mockResolvedValue(sampleGroupCall());
    db.user.findUnique.mockResolvedValue({ id: 'user_a', username: 'alice', name: 'Alice', image: null });

    const res = await service.initiateGroupCall('user_a', 'grp_1', 'VOICE', ['user_b']);
    expect(res.token).toBe('group-jwt-token');
    expect(livekit.createGroupCallRoom).toHaveBeenCalledTimes(1);

    const incomingEmits = realtime.emitToRoom.mock.calls.filter(
      (c: any[]) => c[1] === 'group_call:incoming',
    );
    expect(incomingEmits).toHaveLength(1);
    expect(incomingEmits[0][0]).toBe('user:user_b');
    service.onModuleDestroy();
  });

  it('prevents a non-admin non-initiator member from ending the call for everyone', async () => {
    const { service, db } = makeMocks();
    db.groupCall.findUnique.mockResolvedValue(sampleGroupCall({ status: 'ACTIVE' }));
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
      ]),
    );

    await expect(service.endCallForAll('gcall_1', 'user_b')).rejects.toThrow(ForbiddenException);
    service.onModuleDestroy();
  });

  it('allows initiator to end the call for everyone and logs activity message', async () => {
    const { service, db, groupsService, livekit, realtime } = makeMocks();
    db.groupCall.findUnique.mockResolvedValue(
      sampleGroupCall({ status: 'ACTIVE', activatedAt: new Date(Date.now() - 15_000) }),
    );
    db.group.findUnique.mockResolvedValue(
      sampleGroup([
        { userId: 'user_a', role: 'ADMIN' },
        { userId: 'user_b', role: 'MEMBER' },
      ]),
    );
    db.groupMember.findMany.mockResolvedValue([{ userId: 'user_a' }, { userId: 'user_b' }]);
    db.groupCall.updateMany.mockResolvedValue({ count: 1 });
    db.groupCallParticipant.updateMany.mockResolvedValue({ count: 1 });

    const res = await service.endCallForAll('gcall_1', 'user_a');
    expect(res.id).toBe('gcall_1');
    expect(livekit.endRoom).toHaveBeenCalledWith('gcall_room_1');
    expect(groupsService.createGroupCallActivityMessage).toHaveBeenCalledTimes(1);
    const endedEmits = realtime.emitToRoom.mock.calls.filter(
      (c: any[]) => c[1] === 'group_call:ended',
    );
    expect(endedEmits.length).toBeGreaterThanOrEqual(2);
    service.onModuleDestroy();
  });
});
