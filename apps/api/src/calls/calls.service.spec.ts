import { ConflictException, ForbiddenException } from '@nestjs/common';
import { CallsService } from './calls.service';

describe('CallsService', () => {
  const makeMocks = () => {
    const db = {
      directConversation: { findUnique: jest.fn() },
      block: { findFirst: jest.fn() },
      call: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      user: { findUnique: jest.fn() },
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
    } as any;
    const messagesService = {
      createCallActivityMessage: jest.fn().mockResolvedValue(null),
    } as any;
    const livekit = {
      providerName: 'livekit',
      createCallRoom: jest.fn().mockResolvedValue(undefined),
      createCallParticipantToken: jest.fn().mockResolvedValue({
        provider: 'livekit',
        livekitUrl: 'ws://localhost:7880',
        token: 'jwt-token',
      }),
      endRoom: jest.fn().mockResolvedValue(undefined),
    } as any;
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'CALL_RING_TIMEOUT_SEC') return 30;
        if (key === 'CALL_TOKEN_TTL_SEC') return 900;
        return undefined;
      }),
    } as any;

    const service = new CallsService(
      prisma,
      redis,
      realtime,
      messagesService,
      livekit,
      configService,
    );

    return { service, db, redis, realtime, messagesService, livekit };
  };

  const sampleCall = (overrides: Record<string, unknown> = {}) => ({
    id: 'call_1',
    conversationId: 'conv_1',
    callerId: 'user_a',
    recipientId: 'user_b',
    type: 'VOICE',
    status: 'INITIATING',
    roomName: 'call_room_1',
    provider: 'livekit',
    endReason: null,
    startedAt: new Date('2026-12-24T06:00:00Z'),
    answeredAt: null,
    endedAt: null,
    durationSec: null,
    createdAt: new Date('2026-12-24T06:00:00Z'),
    caller: { id: 'user_a', username: 'alice', name: 'Alice', image: null },
    recipient: { id: 'user_b', username: 'bob', name: 'Bob', image: null },
    ...overrides,
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('rejects call initiation if caller is not in the conversation', async () => {
    const { service, db } = makeMocks();
    db.directConversation.findUnique.mockResolvedValue({
      id: 'conv_1',
      pairKey: 'user_a::user_b',
      userAId: 'user_a',
      userBId: 'user_b',
    });

    await expect(service.initiateCall('user_c', 'conv_1', 'VOICE')).rejects.toThrow(
      ForbiddenException,
    );
    service.onModuleDestroy();
  });

  it('marks call as MISSED and returns offline=true when recipient is offline', async () => {
    const { service, db, realtime, messagesService } = makeMocks();
    db.directConversation.findUnique.mockResolvedValue({
      id: 'conv_1',
      pairKey: 'user_a::user_b',
      userAId: 'user_a',
      userBId: 'user_b',
    });
    db.block.findFirst.mockResolvedValue(null);
    db.call.findFirst.mockResolvedValue(null);
    realtime.isUserOnline.mockResolvedValue(false);
    db.call.create.mockResolvedValue(sampleCall({ status: 'MISSED', endReason: 'offline' }));

    const res = await service.initiateCall('user_a', 'conv_1', 'VIDEO');
    expect(res.offline).toBe(true);
    expect(res.call.status).toBe('MISSED');
    expect(messagesService.createCallActivityMessage).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
  });

  it('creates room, issues token, and emits call:incoming for an online recipient', async () => {
    const { service, db, realtime, livekit } = makeMocks();
    db.directConversation.findUnique.mockResolvedValue({
      id: 'conv_1',
      pairKey: 'user_a::user_b',
      userAId: 'user_a',
      userBId: 'user_b',
    });
    db.block.findFirst.mockResolvedValue(null);
    db.call.findFirst.mockResolvedValue(null);
    db.call.create.mockResolvedValue(sampleCall());
    db.user.findUnique.mockResolvedValue({ name: 'Alice', username: 'alice' });

    const res = await service.initiateCall('user_a', 'conv_1', 'VOICE');
    expect(livekit.createCallRoom).toHaveBeenCalledTimes(1);
    expect(livekit.createCallParticipantToken).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:user_b',
      'call:incoming',
      expect.objectContaining({ call: expect.objectContaining({ id: 'call_1' }) }),
    );
    expect(res.token).toBe('jwt-token');
    service.onModuleDestroy();
  });

  it('allows only recipient to accept a ringing call and handles conflicts', async () => {
    const { service, db } = makeMocks();
    db.call.findUnique.mockResolvedValue(sampleCall({ status: 'RINGING' }));

    await expect(service.acceptCall('call_1', 'user_a')).rejects.toThrow(ForbiddenException);

    db.call.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.acceptCall('call_1', 'user_b')).rejects.toThrow(ConflictException);
    service.onModuleDestroy();
  });

  it('ends an active call, computes duration, deletes room, and logs activity message', async () => {
    const { service, db, livekit, messagesService, realtime } = makeMocks();
    const answeredAt = new Date(Date.now() - 12_000);
    db.call.findUnique
      .mockResolvedValueOnce(sampleCall({ status: 'CONNECTED', answeredAt }))
      .mockResolvedValueOnce(
        sampleCall({ status: 'ENDED', answeredAt, endedAt: new Date(), durationSec: 12 }),
      );
    db.call.updateMany.mockResolvedValue({ count: 1 });

    const res = await service.endCall('call_1', 'user_a', 'ENDED');
    expect(livekit.endRoom).toHaveBeenCalledWith('call_room_1');
    expect(messagesService.createCallActivityMessage).toHaveBeenCalledTimes(1);
    expect(realtime.emitToRoom).toHaveBeenCalledWith(
      'user:user_b',
      'call:ended',
      expect.objectContaining({ callId: 'call_1', status: 'ENDED' }),
    );
    expect(res.status).toBe('ENDED');
    service.onModuleDestroy();
  });
});
