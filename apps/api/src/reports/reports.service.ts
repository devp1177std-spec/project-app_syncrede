import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type {
  ReportDto,
  ReportModerationAction,
  ReportsListResponseDto,
  ReportStatus,
  ReportTargetType,
} from '@social/types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { invalidatePublicFeedCache } from '../posts/post.mapper';
import {
  CreateReportBodyDto,
  ListReportsQueryDto,
  ReviewReportBodyDto,
} from './dto/report.dto';

function isP2002(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002',
  );
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prismaService: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private mapReportToDto(r: any): ReportDto {
    return {
      id: r.id,
      reporterId: r.reporterId,
      targetType: r.targetType as ReportTargetType,
      targetId: r.targetId,
      postId: r.postId ?? null,
      reason: r.reason,
      details: r.details ?? null,
      status: r.status as ReportStatus,
      reviewedBy: r.reviewedBy ?? null,
      reviewedAt: r.reviewedAt
        ? r.reviewedAt instanceof Date
          ? r.reviewedAt.toISOString()
          : r.reviewedAt
        : null,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
    };
  }

  private async assertTargetExists(targetType: ReportTargetType, targetId: string): Promise<void> {
    let found: { id: string } | null = null;
    switch (targetType) {
      case 'POST':
        found = await this.prisma.post.findFirst({
          where: { id: targetId, deletedAt: null },
          select: { id: true },
        });
        break;
      case 'STORY':
        found = await this.prisma.story.findUnique({
          where: { id: targetId },
          select: { id: true },
        });
        break;
      case 'USER':
        found = await this.prisma.user.findUnique({
          where: { id: targetId },
          select: { id: true },
        });
        break;
      case 'COMMENT':
        found = await this.prisma.postComment.findFirst({
          where: { id: targetId, deletedAt: null },
          select: { id: true },
        });
        break;
      case 'LIVE':
        found = await this.prisma.liveSession.findUnique({
          where: { id: targetId },
          select: { id: true },
        });
        break;
    }

    if (!found) {
      throw new NotFoundException(`Target ${targetType} not found`);
    }
  }

  async createReport(reporterId: string, dto: CreateReportBodyDto): Promise<ReportDto> {
    await this.assertTargetExists(dto.targetType, dto.targetId);

    const existing = await this.prisma.report.findUnique({
      where: {
        reporterId_targetType_targetId: {
          reporterId,
          targetType: dto.targetType,
          targetId: dto.targetId,
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('You have already reported this content');
    }

    try {
      const created = await this.prisma.report.create({
        data: {
          reporterId,
          targetType: dto.targetType,
          targetId: dto.targetId,
          postId: dto.targetType === 'POST' ? dto.targetId : null,
          reason: dto.reason.trim(),
          details: dto.details?.trim() || null,
          status: 'PENDING',
        },
      });
      return this.mapReportToDto(created);
    } catch (err) {
      if (isP2002(err)) {
        throw new ConflictException('You have already reported this content');
      }
      throw err;
    }
  }

  async listReports(query: ListReportsQueryDto): Promise<ReportsListResponseDto> {
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);

    let cursorObj: { id: string; createdAt: Date } | null = null;
    if (query.cursor) {
      try {
        const parsed = JSON.parse(Buffer.from(query.cursor, 'base64').toString('utf-8'));
        if (parsed?.id && parsed?.createdAt) {
          const dt = new Date(parsed.createdAt);
          if (!Number.isNaN(dt.getTime())) {
            cursorObj = { id: parsed.id, createdAt: dt };
          }
        }
      } catch {
        cursorObj = null;
      }
    }

    const whereClause: any = {
      ...(query.status ? { status: query.status } : {}),
    };

    if (cursorObj) {
      whereClause.OR = [
        { createdAt: { lt: cursorObj.createdAt } },
        { createdAt: cursorObj.createdAt, id: { lt: cursorObj.id } },
      ];
    }

    const rows = await this.prisma.report.findMany({
      where: whereClause,
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    let nextCursor: string | undefined;
    if (hasMore && slice.length > 0) {
      const last = slice[slice.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({ id: last.id, createdAt: last.createdAt.toISOString() }),
      ).toString('base64');
    }

    return {
      items: slice.map((r) => this.mapReportToDto(r)),
      nextCursor,
      hasMore,
    };
  }

  async reviewReport(
    reportId: string,
    adminId: string,
    dto: ReviewReportBodyDto,
  ): Promise<ReportDto> {
    const existing = await this.prisma.report.findUnique({
      where: { id: reportId },
    });

    if (!existing) {
      throw new NotFoundException('Report not found');
    }

    const action: ReportModerationAction = dto.action ?? 'NONE';
    let postAuthorToInvalidate: string | null = null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextReport = await tx.report.update({
        where: { id: reportId },
        data: {
          status: dto.status,
          reviewedBy: adminId,
          reviewedAt: new Date(),
        },
      });

      if (action === 'HIDE_CONTENT') {
        if (existing.targetType === 'POST') {
          const targetPost = await tx.post.findUnique({
            where: { id: existing.targetId },
            select: { id: true, authorId: true, deletedAt: true, processingStatus: true },
          });
          if (targetPost && targetPost.deletedAt === null) {
            const res = await tx.post.updateMany({
              where: { id: targetPost.id, deletedAt: null },
              data: { deletedAt: new Date() },
            });
            if (res.count > 0 && targetPost.processingStatus === 'READY') {
              await tx.user.updateMany({
                where: { id: targetPost.authorId, postCount: { gt: 0 } },
                data: { postCount: { decrement: 1 } },
              });
            }
            postAuthorToInvalidate = targetPost.authorId;
          }
        } else if (existing.targetType === 'COMMENT') {
          const targetComment = await tx.postComment.findUnique({
            where: { id: existing.targetId },
            select: { id: true, postId: true, deletedAt: true },
          });
          if (targetComment && targetComment.deletedAt === null) {
            const res = await tx.postComment.updateMany({
              where: { id: targetComment.id, deletedAt: null },
              data: { deletedAt: new Date() },
            });
            if (res.count > 0) {
              await tx.post.updateMany({
                where: { id: targetComment.postId, commentCount: { gt: 0 } },
                data: { commentCount: { decrement: 1 } },
              });
            }
          }
        } else if (existing.targetType === 'STORY') {
          await tx.story.deleteMany({
            where: { id: existing.targetId },
          });
        } else if (existing.targetType === 'LIVE') {
          await tx.liveSession.updateMany({
            where: { id: existing.targetId, status: 'LIVE' },
            data: { status: 'ENDED', endedAt: new Date(), viewerCount: 0 },
          });
        }
      }

      return nextReport;
    });

    if (postAuthorToInvalidate) {
      await this.redisClient.del(`user:${postAuthorToInvalidate}:popular_posts`).catch(() => {});
      await invalidatePublicFeedCache(this.redisClient);
    }

    return this.mapReportToDto(updated);
  }
}
