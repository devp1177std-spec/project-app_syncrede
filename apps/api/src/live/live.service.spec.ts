import {
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { SocketEvents } from '@social/types';
import { LiveService } from './live.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { LIVE_PROVIDER_TOKEN } from './providers/live-provider.interface';
import { MockLiveProvider } from './providers/mock-live.provider';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { NOTIFICATION_JOBS, NOTIFICATIONS_QUEUE_TOKEN } from '../bullmq/bullmq.constants';

describe('LiveService', () => {
  let service: LiveService;

  const prismaMock = {
    user: { findUnique: jest.fn() },
    liveSession: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    liveComment: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
    follow: { findMany: jest.fn(), findUnique: jest.fn() },
    block: { findFirst: jest.fn(), findMany: jest.fn() },
    mute: { findMany: jest.fn() },
  };

  const redisMock = {
    zadd: jest.fn().mockResolvedValue(1),
    zrem: jest.fn().mockResolvedValue(1),
    zremrangebyscore: jest.fn().mockResolvedValue(0),
    zcard: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    del: jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
    smembers: jest.fn().mockResolvedValue([]),
  };

  const gatewayMock = {
    registerLiveHandler: jest.fn(),
    emitToRoom: jest.fn(),
    emitGlobal: jest.fn(),
  };

  const notificationsQueueMock = {
    add: jest.fn().mockResolvedValue({ id: 'job-1' }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.follow.findMany.mockResolvedValue([]);
    prismaMock.block.findMany.mockResolvedValue([]);
    prismaMock.mute.findMany.mockResolvedValue([]);
    prismaMock.block.findFirst.mockResolvedValue(null);
    redisMock.smembers.mockResolvedValue([]);
    redisMock.zcard.mockResolvedValue(0);
    redisMock.incr.mockResolvedValue(1);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LiveService,
        MockLiveProvider,
        { provide: LIVE_PROVIDER_TOKEN, useExisting: MockLiveProvider },
        { provide: PrismaService, useValue: { client: prismaMock } },
        { provide: REDIS_CLIENT, useValue: redisMock },
        { provide: RealtimeGateway, useValue: gatewayMock },
        { provide: NOTIFICATIONS_QUEUE_TOKEN, useValue: notificationsQueueMock },
      ],
    }).compile();

    service = module.get<LiveService>(LiveService);
    service.onModuleInit();
  });

  it('starts a live session with MockLiveProvider, broadcasts live:started, and enqueues notification', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'host-1',
      username: 'alice',
      displayUsername: 'Alice',
      name: 'Alice',
      image: null,
      isVerified: true,
    });
    prismaMock.liveSession.findFirst.mockResolvedValueOnce(null);
    prismaMock.liveSession.create.mockResolvedValueOnce({
      id: 'live-1',
      hostId: 'host-1',
      title: 'Live Q&A',
      status: 'LIVE',
      roomName: 'live_host-1_123',
      provider: 'mock',
      thumbnailUrl: null,
      viewerCount: 0,
      peakViewerCount: 0,
      startedAt: new Date('2026-12-10T12:00:00.000Z'),
      endedAt: null,
      host: {
        id: 'host-1',
        username: 'alice',
        displayUsername: 'Alice',
        name: 'Alice',
        image: null,
        isVerified: true,
      },
      post: {
        id: 'post-live-1',
      },
    });

    const res = await service.startLive('host-1', { title: 'Live Q&A' });
    expect(res.session.id).toBe('live-1');
    expect(res.session.postId).toBe('post-live-1');
    expect(res.session.provider).toBe('mock');
    expect(res.token).toContain('mock-pub:');
    expect(prismaMock.liveSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          post: {
            create: expect.objectContaining({
              authorId: 'host-1',
              type: 'LIVE',
              visibility: 'PUBLIC',
              caption: 'Live Q&A',
              processingStatus: 'READY',
            }),
          },
        }),
      }),
    );
    expect(redisMock.incr).toHaveBeenCalledWith('feed:public:version');
    expect(gatewayMock.emitGlobal).toHaveBeenCalledWith(
      SocketEvents.LIVE_STARTED,
      expect.objectContaining({ id: 'live-1', postId: 'post-live-1' }),
    );
    expect(notificationsQueueMock.add).toHaveBeenCalledWith(
      NOTIFICATION_JOBS.LIVE_STARTED,
      expect.objectContaining({ liveId: 'live-1', hostId: 'host-1' }),
    );
  });

  it('rejects starting a second active live session for the same host', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({ id: 'host-1', username: 'alice' });
    prismaMock.liveSession.findFirst.mockResolvedValueOnce({ id: 'live-existing' });

    await expect(service.startLive('host-1', {})).rejects.toThrow(ConflictException);
  });

  it('enforces host ownership on endLive and clears viewer Redis set', async () => {
    prismaMock.liveSession.findUnique.mockResolvedValue({
      id: 'live-1',
      hostId: 'host-1',
      status: 'LIVE',
      roomName: 'live_host-1_123',
      peakViewerCount: 3,
      host: { id: 'host-1', username: 'alice' },
    });

    await expect(service.endLive('live-1', 'other-user')).rejects.toThrow(ForbiddenException);

    redisMock.zcard.mockResolvedValueOnce(4);
    const endedAt = new Date('2026-12-17T12:30:00.000Z');
    const recordingUrl = 'http://localhost:4000/api/storage/files/users/host-1/posts/videos/replay.webm';
    prismaMock.liveSession.update.mockResolvedValueOnce({
      id: 'live-1',
      hostId: 'host-1',
      status: 'ENDED',
      roomName: 'live_host-1_123',
      provider: 'mock',
      playbackUrl: null,
      recordingUrl,
      viewerCount: 0,
      peakViewerCount: 4,
      startedAt: new Date('2026-12-17T12:00:00.000Z'),
      endedAt,
      host: { id: 'host-1', username: 'alice' },
      post: { id: 'post-live-1' },
    });

    const ended = await service.endLive('live-1', 'host-1', 'user', { recordingUrl });
    expect(ended.status).toBe('ENDED');
    expect(ended.endedAt).toBe(endedAt.toISOString());
    expect(ended.recordingUrl).toBe(recordingUrl);
    expect(ended.peakViewerCount).toBe(4);
    expect(redisMock.del).toHaveBeenCalledWith('live:live-1:viewers');
    expect(redisMock.incr).toHaveBeenCalledWith('feed:public:version');
    expect(gatewayMock.emitToRoom).toHaveBeenCalledWith(
      'live:live-1',
      SocketEvents.LIVE_ENDED,
      expect.objectContaining({ id: 'live-1', recordingUrl }),
    );
    expect(gatewayMock.emitGlobal).toHaveBeenCalledWith(
      SocketEvents.LIVE_ENDED,
      expect.objectContaining({ id: 'live-1', endedAt: endedAt.toISOString(), recordingUrl }),
    );
  });

  it('filters active lives by blocks, mutes, and private accounts and enriches Redis viewer counts', async () => {
    prismaMock.follow.findMany.mockResolvedValueOnce([{ followingId: 'private-followed' }]);
    prismaMock.mute.findMany.mockResolvedValueOnce([{ mutedId: 'muted-host' }]);
    prismaMock.liveSession.findMany.mockResolvedValueOnce([
      {
        id: 'live-pub',
        hostId: 'pub-host',
        status: 'LIVE',
        roomName: 'r1',
        provider: 'mock',
        viewerCount: 0,
        peakViewerCount: 0,
        startedAt: new Date(),
        host: { id: 'pub-host', username: 'pub', isPrivate: false },
      },
      {
        id: 'live-priv-hidden',
        hostId: 'private-unfollowed',
        status: 'LIVE',
        roomName: 'r2',
        provider: 'mock',
        viewerCount: 0,
        peakViewerCount: 0,
        startedAt: new Date(),
        host: { id: 'private-unfollowed', username: 'priv', isPrivate: true },
      },
      {
        id: 'live-priv-ok',
        hostId: 'private-followed',
        status: 'LIVE',
        roomName: 'r3',
        provider: 'mock',
        viewerCount: 0,
        peakViewerCount: 0,
        startedAt: new Date(),
        host: { id: 'private-followed', username: 'friend', isPrivate: true },
      },
    ]);
    redisMock.zcard.mockResolvedValueOnce(12).mockResolvedValueOnce(5);

    const active = await service.getActiveLives('viewer-1');
    expect(active.map((l) => l.id)).toEqual(['live-pub', 'live-priv-ok']);
    expect(active[0].viewerCount).toBe(12);
    expect(active[1].viewerCount).toBe(5);
  });

  it('tracks viewer heartbeats and enforces live comment rate limits', async () => {
    prismaMock.liveSession.findUnique.mockResolvedValue({
      id: 'live-1',
      hostId: 'host-1',
      status: 'LIVE',
      peakViewerCount: 1,
    });
    redisMock.zcard.mockResolvedValueOnce(3);

    const hb = await service.handleViewerHeartbeat('live-1', 'viewer-1');
    expect(hb.viewerCount).toBe(3);
    expect(prismaMock.liveSession.updateMany).toHaveBeenCalled();

    redisMock.incr.mockResolvedValueOnce(6);
    await expect(
      service.handleLiveComment('live-1', 'viewer-1', 'Spam!'),
    ).rejects.toThrow(HttpException);
  });

  it('uses the full host ID instead of a fabricated user_<6chars> handle when host username is null', async () => {
    const fullHostId = 'HostLzjeoz987654321';
    prismaMock.liveSession.findMany.mockResolvedValueOnce([
      {
        id: 'live-no-handle',
        hostId: fullHostId,
        status: 'LIVE',
        roomName: 'r-no-handle',
        provider: 'mock',
        viewerCount: 0,
        peakViewerCount: 0,
        startedAt: new Date(),
        host: { id: fullHostId, username: null, name: 'No Handle Host', isPrivate: false },
      },
    ]);
    redisMock.zcard.mockResolvedValueOnce(2);

    const active = await service.getActiveLives('viewer-1');
    expect(active[0].host.username).toBe(fullHostId);
    expect(active[0].host.username).not.toMatch(/^user_[A-Za-z0-9]{6}$/);
    expect(active[0].host.displayName).toBe('No Handle Host');
  });
});
