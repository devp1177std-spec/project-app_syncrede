import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ReportsService } from './reports.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';

describe('ReportsService', () => {
  let service: ReportsService;

  const prismaMock: any = {
    post: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    story: { findUnique: jest.fn(), deleteMany: jest.fn() },
    user: { findUnique: jest.fn(), updateMany: jest.fn() },
    postComment: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    liveSession: { findUnique: jest.fn(), updateMany: jest.fn() },
    report: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  prismaMock.$transaction.mockImplementation((cb: any) => cb(prismaMock));

  const redisMock = {
    del: jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation((cb: any) => cb(prismaMock));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: PrismaService, useValue: { client: prismaMock } },
        { provide: REDIS_CLIENT, useValue: redisMock },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  it('creates a report for a valid target and rejects duplicate reports with 409', async () => {
    prismaMock.post.findFirst.mockResolvedValue({ id: 'post_1' });
    prismaMock.report.findUnique.mockResolvedValueOnce(null);
    prismaMock.report.create.mockResolvedValueOnce({
      id: 'rep_1',
      reporterId: 'user_1',
      targetType: 'POST',
      targetId: 'post_1',
      postId: 'post_1',
      reason: 'Spam',
      details: null,
      status: 'PENDING',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date('2026-12-15T10:00:00.000Z'),
      updatedAt: new Date('2026-12-15T10:00:00.000Z'),
    });

    const created = await service.createReport('user_1', {
      targetType: 'POST',
      targetId: 'post_1',
      reason: 'Spam',
    });
    expect(created.id).toBe('rep_1');
    expect(created.status).toBe('PENDING');

    prismaMock.report.findUnique.mockResolvedValueOnce({ id: 'rep_1' });
    await expect(
      service.createReport('user_1', {
        targetType: 'POST',
        targetId: 'post_1',
        reason: 'Spam',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when reporting a missing target', async () => {
    prismaMock.post.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.createReport('user_1', {
        targetType: 'POST',
        targetId: 'missing',
        reason: 'Spam',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('lists reports with status filter and cursor pagination', async () => {
    const r1 = {
      id: 'rep_1',
      reporterId: 'u1',
      targetType: 'POST',
      targetId: 'p1',
      postId: 'p1',
      reason: 'Spam',
      details: null,
      status: 'PENDING',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date('2026-12-15T11:00:00.000Z'),
      updatedAt: new Date('2026-12-15T11:00:00.000Z'),
    };
    const r2 = { ...r1, id: 'rep_2', createdAt: new Date('2026-12-15T10:00:00.000Z') };
    prismaMock.report.findMany.mockResolvedValueOnce([r1, r2]);

    const res = await service.listReports({ status: 'PENDING', limit: 1 });
    expect(res.hasMore).toBe(true);
    expect(res.items).toHaveLength(1);
    expect(res.nextCursor).toBeTruthy();
  });

  it('reviews a report with HIDE_CONTENT on a READY post, soft-deletes it, decrements postCount, and invalidates caches', async () => {
    prismaMock.report.findUnique.mockResolvedValueOnce({
      id: 'rep_1',
      targetType: 'POST',
      targetId: 'post_1',
      status: 'PENDING',
    });
    prismaMock.report.update.mockResolvedValueOnce({
      id: 'rep_1',
      reporterId: 'u1',
      targetType: 'POST',
      targetId: 'post_1',
      postId: 'post_1',
      reason: 'Abuse',
      details: null,
      status: 'ACTION_TAKEN',
      reviewedBy: 'admin_1',
      reviewedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.post.findUnique.mockResolvedValueOnce({
      id: 'post_1',
      authorId: 'author_1',
      deletedAt: null,
      processingStatus: 'READY',
    });
    prismaMock.post.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.user.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await service.reviewReport('rep_1', 'admin_1', {
      status: 'ACTION_TAKEN',
      action: 'HIDE_CONTENT',
    });

    expect(res.status).toBe('ACTION_TAKEN');
    expect(prismaMock.post.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'post_1', deletedAt: null } }),
    );
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'author_1', postCount: { gt: 0 } },
        data: { postCount: { decrement: 1 } },
      }),
    );
    expect(redisMock.del).toHaveBeenCalledWith('user:author_1:popular_posts');
    expect(redisMock.incr).toHaveBeenCalled();
  });
});
