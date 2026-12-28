import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import type {
  AdminLiveListResponseDto,
  AdminLiveSessionDto,
  AdminPostDto,
  AdminPostsListResponseDto,
  AdminStatsDto,
  AdminStoriesListResponseDto,
  AdminStoryDto,
  AdminUserDto,
  AdminUsersListResponseDto,
  AdminVerificationItemDto,
  AdminVerificationsListResponseDto,
  LiveStatus,
  MediaProcessingStatus,
  PostType,
  PostVisibility,
  StoryMediaType,
  UserRole,
  VerificationStatusType,
} from '@social/types';
import type {
  AdminCreateUserInput,
  AdminListLiveQueryInput,
  AdminListPostsQueryInput,
  AdminListStoriesQueryInput,
  AdminListUsersQueryInput,
  AdminListVerificationsQueryInput,
  AdminUpdatePostInput,
  AdminUpdateUserInput,
} from '@social/validation';
import { PrismaService } from '../prisma/prisma.service';
import { PostsService } from '../posts/posts.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { invalidatePublicFeedCache } from '../posts/post.mapper';

function isP2002(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002',
  );
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly postsService: PostsService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {}

  private get prisma(): PrismaClient {
    return this.prismaService.client;
  }

  private mapUserToDto(u: any): AdminUserDto {
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      emailVerified: Boolean(u.emailVerified),
      username: u.username ?? null,
      image: u.image ?? null,
      bio: u.bio ?? null,
      isVerified: Boolean(u.isVerified),
      isPrivate: Boolean(u.isPrivate),
      role: (u.role === 'admin' ? 'admin' : 'user') as UserRole,
      followerCount: u.followerCount ?? 0,
      followingCount: u.followingCount ?? 0,
      postCount: u.postCount ?? 0,
      createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
      updatedAt: u.updatedAt instanceof Date ? u.updatedAt.toISOString() : String(u.updatedAt),
    };
  }

  private mapPostToDto(p: any): AdminPostDto {
    const firstMedia = Array.isArray(p.media) && p.media.length > 0 ? p.media[0] : null;
    return {
      id: p.id,
      authorId: p.authorId,
      author: {
        id: p.author?.id ?? p.authorId,
        name: p.author?.name ?? 'Unknown',
        username: p.author?.username ?? null,
        image: p.author?.image ?? null,
        isVerified: Boolean(p.author?.isVerified),
      },
      type: p.type as PostType,
      visibility: p.visibility as PostVisibility,
      caption: p.caption ?? null,
      thumbnailUrl: firstMedia?.thumbnailUrl ?? firstMedia?.url ?? null,
      mediaCount: p._count?.media ?? (Array.isArray(p.media) ? p.media.length : 0),
      likeCount: p.likeCount ?? 0,
      commentCount: p.commentCount ?? 0,
      viewCount: p.viewCount ?? 0,
      processingStatus: p.processingStatus as MediaProcessingStatus,
      deletedAt: p.deletedAt
        ? p.deletedAt instanceof Date
          ? p.deletedAt.toISOString()
          : String(p.deletedAt)
        : null,
      createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
      updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt),
    };
  }

  private mapStoryToDto(s: any): AdminStoryDto {
    return {
      id: s.id,
      userId: s.userId,
      author: {
        id: s.user?.id ?? s.userId,
        name: s.user?.name ?? 'Unknown',
        username: s.user?.username ?? null,
        image: s.user?.image ?? null,
        isVerified: Boolean(s.user?.isVerified),
      },
      mediaUrl: s.mediaUrl ?? null,
      mediaType: s.mediaType as StoryMediaType,
      caption: s.caption ?? null,
      viewCount: s._count?.views ?? 0,
      expiresAt: s.expiresAt instanceof Date ? s.expiresAt.toISOString() : String(s.expiresAt),
      createdAt: s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt),
    };
  }

  private mapVerificationToDto(v: any): AdminVerificationItemDto {
    return {
      id: v.id,
      userId: v.userId,
      user: {
        id: v.user?.id ?? v.userId,
        name: v.user?.name ?? 'Unknown',
        email: v.user?.email ?? '',
        username: v.user?.username ?? null,
        image: v.user?.image ?? null,
        isVerified: Boolean(v.user?.isVerified),
      },
      category: v.category,
      legalName: v.legalName,
      documentType: v.documentType,
      documentUrl: v.documentUrl,
      additionalInfo: v.additionalInfo ?? null,
      status: v.status as VerificationStatusType,
      rejectionReason: v.rejectionReason ?? null,
      reviewedBy: v.reviewedBy ?? null,
      reviewedAt: v.reviewedAt
        ? v.reviewedAt instanceof Date
          ? v.reviewedAt.toISOString()
          : String(v.reviewedAt)
        : null,
      createdAt: v.createdAt instanceof Date ? v.createdAt.toISOString() : String(v.createdAt),
    };
  }

  private mapLiveToDto(l: any): AdminLiveSessionDto {
    return {
      id: l.id,
      hostId: l.hostId,
      host: {
        id: l.host?.id ?? l.hostId,
        name: l.host?.name ?? 'Unknown',
        username: l.host?.username ?? null,
        image: l.host?.image ?? null,
        isVerified: Boolean(l.host?.isVerified),
      },
      title: l.title ?? null,
      status: l.status as LiveStatus,
      roomName: l.roomName,
      provider: l.provider,
      thumbnailUrl: l.thumbnailUrl ?? null,
      viewerCount: l.viewerCount ?? 0,
      peakViewerCount: l.peakViewerCount ?? 0,
      startedAt: l.startedAt instanceof Date ? l.startedAt.toISOString() : String(l.startedAt),
      endedAt: l.endedAt
        ? l.endedAt instanceof Date
          ? l.endedAt.toISOString()
          : String(l.endedAt)
        : null,
    };
  }

  // ==========================================
  // DASHBOARD STATS
  // ==========================================

  async getStats(): Promise<AdminStatsDto> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      newUsersLast7Days,
      totalPosts,
      activeStories,
      activeLiveStreams,
      pendingReports,
      pendingVerifications,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
      this.prisma.post.count({ where: { deletedAt: null } }),
      this.prisma.story.count({ where: { expiresAt: { gt: now } } }),
      this.prisma.liveSession.count({ where: { status: 'LIVE' } }),
      this.prisma.report.count({ where: { status: 'PENDING' } }),
      this.prisma.verificationRequest.count({ where: { status: 'PENDING' } }),
    ]);

    return {
      totalUsers,
      newUsersLast7Days,
      totalPosts,
      activeStories,
      activeLiveStreams,
      pendingReports,
      pendingVerifications,
    };
  }

  // ==========================================
  // USERS CRUD
  // ==========================================

  async listUsers(query: AdminListUsersQueryInput): Promise<AdminUsersListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.role) {
      where.role = query.role;
    }
    if (typeof query.isVerified === 'boolean') {
      where.isVerified = query.isVerified;
    }
    if (query.q && query.q.trim().length > 0) {
      const q = query.q.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { username: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: rows.map((u) => this.mapUserToDto(u)),
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }

  async getUserById(userId: string): Promise<AdminUserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.mapUserToDto(user);
  }

  async createUser(input: AdminCreateUserInput): Promise<AdminUserDto> {
    try {
      const created = await this.prisma.user.create({
        data: {
          name: input.name,
          email: input.email.toLowerCase(),
          username: input.username ?? null,
          displayUsername: input.username ?? null,
          bio: input.bio ?? null,
          role: input.role ?? 'user',
          isVerified: input.isVerified ?? false,
          isPrivate: input.isPrivate ?? false,
        },
      });
      return this.mapUserToDto(created);
    } catch (err) {
      if (isP2002(err)) {
        throw new ConflictException('A user with that email or username already exists');
      }
      throw err;
    }
  }

  async updateUser(
    adminId: string,
    userId: string,
    input: AdminUpdateUserInput,
  ): Promise<AdminUserDto> {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (adminId === userId && input.role && input.role !== 'admin') {
      throw new BadRequestException('You cannot demote yourself from admin');
    }

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.username !== undefined && {
            username: input.username,
            displayUsername: input.username,
          }),
          ...(input.bio !== undefined && { bio: input.bio }),
          ...(input.role !== undefined && { role: input.role }),
          ...(input.isVerified !== undefined && { isVerified: input.isVerified }),
          ...(input.isPrivate !== undefined && { isPrivate: input.isPrivate }),
        },
      });
      return this.mapUserToDto(updated);
    } catch (err) {
      if (isP2002(err)) {
        throw new ConflictException('That username is already taken');
      }
      throw err;
    }
  }

  async deleteUser(adminId: string, userId: string): Promise<{ success: boolean; deletedUserId: string }> {
    if (adminId === userId) {
      throw new BadRequestException('You cannot delete your own admin account');
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.user.delete({ where: { id: userId } });
    await invalidatePublicFeedCache(this.redisClient);

    return { success: true, deletedUserId: userId };
  }

  // ==========================================
  // POSTS CRUD
  // ==========================================

  async listPosts(query: AdminListPostsQueryInput): Promise<AdminPostsListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: null,
    };
    if (query.type) {
      where.type = query.type;
    }
    if (query.authorId) {
      where.authorId = query.authorId;
    }
    if (query.q && query.q.trim().length > 0) {
      where.caption = { contains: query.q.trim(), mode: 'insensitive' };
    }

    const [rows, total] = await Promise.all([
      this.prisma.post.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          author: {
            select: {
              id: true,
              name: true,
              username: true,
              image: true,
              isVerified: true,
            },
          },
          media: {
            orderBy: { order: 'asc' },
            take: 1,
            select: {
              url: true,
              thumbnailUrl: true,
            },
          },
          _count: {
            select: { media: true },
          },
        },
      }),
      this.prisma.post.count({ where }),
    ]);

    return {
      items: rows.map((p) => this.mapPostToDto(p)),
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }

  async updatePost(postId: string, input: AdminUpdatePostInput): Promise<AdminPostDto> {
    const existing = await this.prisma.post.findFirst({
      where: { id: postId, deletedAt: null },
      select: { id: true, authorId: true },
    });
    if (!existing) {
      throw new NotFoundException('Post not found');
    }

    const updated = await this.prisma.post.update({
      where: { id: postId },
      data: {
        ...(input.caption !== undefined && { caption: input.caption }),
        ...(input.visibility !== undefined && { visibility: input.visibility }),
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            image: true,
            isVerified: true,
          },
        },
        media: {
          orderBy: { order: 'asc' },
          take: 1,
          select: {
            url: true,
            thumbnailUrl: true,
          },
        },
        _count: {
          select: { media: true },
        },
      },
    });

    await invalidatePublicFeedCache(this.redisClient);
    return this.mapPostToDto(updated);
  }

  async deletePost(adminId: string, postId: string): Promise<{ success: boolean; deletedPostId: string }> {
    return this.postsService.deletePost(postId, adminId, 'admin');
  }

  // ==========================================
  // STORIES MANAGEMENT
  // ==========================================

  async listStories(query: AdminListStoriesQueryInput): Promise<AdminStoriesListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const now = new Date();

    const where: any = {
      expiresAt: { gt: now },
    };
    if (query.q && query.q.trim().length > 0) {
      const q = query.q.trim();
      where.OR = [
        { caption: { contains: q, mode: 'insensitive' } },
        { user: { username: { contains: q, mode: 'insensitive' } } },
        { user: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.story.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              username: true,
              image: true,
              isVerified: true,
            },
          },
          _count: {
            select: { views: true },
          },
        },
      }),
      this.prisma.story.count({ where }),
    ]);

    return {
      items: rows.map((s) => this.mapStoryToDto(s)),
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }

  // ==========================================
  // IDENTITY VERIFICATIONS
  // ==========================================

  async listVerifications(
    query: AdminListVerificationsQueryInput,
  ): Promise<AdminVerificationsListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status) {
      where.status = query.status;
    }

    const [rows, total] = await Promise.all([
      this.prisma.verificationRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              username: true,
              image: true,
              isVerified: true,
            },
          },
        },
      }),
      this.prisma.verificationRequest.count({ where }),
    ]);

    return {
      items: rows.map((v) => this.mapVerificationToDto(v)),
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }

  // ==========================================
  // LIVE STREAMS MONITORING
  // ==========================================

  async listLiveSessions(query: AdminListLiveQueryInput): Promise<AdminLiveListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status) {
      where.status = query.status;
    }

    const [rows, total] = await Promise.all([
      this.prisma.liveSession.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ status: 'asc' }, { startedAt: 'desc' }],
        include: {
          host: {
            select: {
              id: true,
              name: true,
              username: true,
              image: true,
              isVerified: true,
            },
          },
        },
      }),
      this.prisma.liveSession.count({ where }),
    ]);

    return {
      items: rows.map((l) => this.mapLiveToDto(l)),
      total,
      page,
      limit,
      hasMore: skip + rows.length < total,
    };
  }
}
