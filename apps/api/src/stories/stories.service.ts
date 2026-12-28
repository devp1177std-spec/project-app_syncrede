import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Inject,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { STORIES_QUEUE_TOKEN, STORY_JOBS } from '../bullmq/bullmq.constants';
import { CreateStoryDto, UpdateStoryDto } from './dto/create-story.dto';
import {
  StoryDto,
  StoryMediaType,
  StoryPollDto,
  UserStoryGroupDto,
  StoryViewUserDto,
} from '@social/types';

const STORY_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

@Injectable()
export class StoriesService implements OnModuleInit {
  private readonly logger = new Logger(StoriesService.name);
  public readonly prisma: PrismaClient;

  constructor(
    prismaService: PrismaService,
    private readonly storageService: StorageService,
    @Optional() @Inject(STORIES_QUEUE_TOKEN) private readonly storiesQueue?: Queue,
  ) {
    this.prisma = prismaService.client;
  }

  async onModuleInit(): Promise<void> {
    if (!this.storiesQueue) {
      return;
    }

    try {
      await this.storiesQueue.add(
        STORY_JOBS.CLEANUP_EXPIRED,
        {},
        {
          jobId: 'story-cleanup-expired-repeatable',
          repeat: { every: STORY_CLEANUP_INTERVAL_MS },
          removeOnComplete: true,
          removeOnFail: 50,
        },
      );
      this.logger.log('Scheduled repeatable story:cleanup_expired job (every 15 minutes)');
    } catch (err: any) {
      this.logger.warn(`Failed to schedule story:cleanup_expired job: ${err?.message}`);
    }
  }

  private mapStoryToDto(s: any, currentUserId?: string): StoryDto {
    const hasViewed = currentUserId ? s.views && s.views.length > 0 : false;

    let pollDto: StoryPollDto | null = null;
    if (s.poll) {
      const totalVotes = s.poll.votesACount + s.poll.votesBCount;
      const userVote =
        s.poll.votes && s.poll.votes[0] ? (s.poll.votes[0].option as 'A' | 'B') : null;
      pollDto = {
        id: s.poll.id,
        storyId: s.id,
        question: s.poll.question,
        optionA: s.poll.optionA,
        optionB: s.poll.optionB,
        votesACount: s.poll.votesACount,
        votesBCount: s.poll.votesBCount,
        totalVotes,
        userVotedOption: userVote,
      };
    }

    return {
      id: s.id,
      userId: s.userId,
      mediaUrl: s.mediaUrl,
      mediaPath: s.mediaPath,
      mediaSize: s.mediaSize,
      mediaMimeType: s.mediaMimeType,
      mediaType: s.mediaType as StoryMediaType,
      duration: s.duration,
      caption: s.caption,
      location: s.location,
      linkText: s.linkText,
      linkUrl: s.linkUrl,
      textOverlays: s.textOverlays as any,
      stickers: s.stickers as any,
      audio: s.audio as any,
      background: s.background as any,
      poll: pollDto,
      viewCount: s._count?.views || 0,
      hasViewed: Boolean(hasViewed),
      expiresAt: s.expiresAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
    };
  }

  /**
   * Retrieves active stories feed for the current user (followed creators + own stories),
   * or public active stories if unauthenticated.
   */
  async getStoriesFeed(currentUserId?: string): Promise<UserStoryGroupDto[]> {
    const now = new Date();

    let targetUserIds: string[] | undefined = undefined;

    if (currentUserId) {
      // Fetch followed creators and blocked users in parallel
      const [follows, blocks] = await Promise.all([
        this.prisma.follow.findMany({
          where: { followerId: currentUserId },
          select: { followingId: true },
        }),
        this.prisma.block.findMany({
          where: {
            OR: [{ blockerId: currentUserId }, { blockedId: currentUserId }],
          },
          select: { blockerId: true, blockedId: true },
        }),
      ]);

      const blockedIds = new Set(
        blocks.map((b) => (b.blockerId === currentUserId ? b.blockedId : b.blockerId)),
      );

      // Target users: followed creators + self (excluding blocked users)
      targetUserIds = [
        currentUserId,
        ...follows.map((f) => f.followingId).filter((id) => !blockedIds.has(id)),
      ];
    }

    const storyInclude = {
      user: {
        select: {
          id: true,
          username: true,
          displayUsername: true,
          name: true,
          image: true,
          isVerified: true,
        },
      },
      views: {
        where: { viewerId: currentUserId || '' },
        select: { id: true },
      },
      poll: {
        include: {
          votes: currentUserId ? { where: { userId: currentUserId } } : false,
        },
      },
      _count: {
        select: { views: true },
      },
    };

    // Query active stories (expiresAt > now)
    const stories = await this.prisma.story.findMany({
      where: {
        expiresAt: { gt: now },
        ...(targetUserIds && targetUserIds.length > 0
          ? { userId: { in: targetUserIds } }
          : { user: { isPrivate: false } }),
      },
      include: storyInclude,
      orderBy: { createdAt: 'asc' },
    });

    // If followed accounts have no active stories and user is logged in,
    // fetch unexpired public stories for discovery
    let activeStories = stories;
    if (activeStories.length === 0 && currentUserId) {
      activeStories = await this.prisma.story.findMany({
        where: {
          expiresAt: { gt: now },
          user: { isPrivate: false },
        },
        include: storyInclude,
        orderBy: { createdAt: 'asc' },
      });
    }

    // Group stories by creator
    const groupsMap = new Map<string, UserStoryGroupDto>();

    for (const s of activeStories) {
      const u = s.user;
      const username = u.username || u.id;
      const hasViewed = currentUserId ? s.views && s.views.length > 0 : false;
      const storyDto = this.mapStoryToDto(s, currentUserId);
      const thumbnailImage = s.mediaUrl || u.image || '/images/avatars/avatar-olivia.jpg';

      if (!groupsMap.has(u.id)) {
        groupsMap.set(u.id, {
          id: `story-group-${u.id}`,
          userId: u.id,
          username,
          displayName: u.displayUsername || u.name || u.username || 'User',
          avatarUrl: u.image || '/images/avatars/avatar-olivia.jpg',
          isVerified: u.isVerified,
          image: thumbnailImage,
          hasUnseen: !hasViewed,
          stories: [storyDto],
        });
      } else {
        const group = groupsMap.get(u.id)!;
        group.stories.push(storyDto);
        if (!hasViewed) {
          group.hasUnseen = true;
          if (s.mediaUrl) {
            group.image = s.mediaUrl;
          }
        }
      }
    }

    const groups = Array.from(groupsMap.values());

    // Sort: user's own stories first, then unseen stories, then seen stories
    groups.sort((a, b) => {
      if (currentUserId) {
        if (a.userId === currentUserId) return -1;
        if (b.userId === currentUserId) return 1;
      }
      if (a.hasUnseen && !b.hasUnseen) return -1;
      if (!a.hasUnseen && b.hasUnseen) return 1;
      return 0;
    });

    return groups;
  }

  /**
   * Retrieves all unexpired stories for a specific username.
   */
  async getUserStories(
    username: string,
    currentUserId?: string,
  ): Promise<UserStoryGroupDto> {
    const cleanUsername = username.toLowerCase().trim();
    const user = await this.prisma.user.findFirst({
      where: {
        username: { equals: cleanUsername, mode: 'insensitive' },
      },
      select: {
        id: true,
        username: true,
        displayUsername: true,
        name: true,
        image: true,
        isVerified: true,
        isPrivate: true,
      },
    });

    if (!user) {
      throw new NotFoundException(`User @${username} not found`);
    }

    // Check privacy if viewer is not the story owner
    if (user.isPrivate && user.id !== currentUserId) {
      let isFollowing = false;
      if (currentUserId) {
        const follow = await this.prisma.follow.findUnique({
          where: {
            followerId_followingId: {
              followerId: currentUserId,
              followingId: user.id,
            },
          },
        });
        isFollowing = Boolean(follow);
      }
      if (!isFollowing) {
        throw new ForbiddenException('This account is private');
      }
    }

    const now = new Date();
    const stories = await this.prisma.story.findMany({
      where: {
        userId: user.id,
        expiresAt: { gt: now },
      },
      include: {
        views: {
          where: { viewerId: currentUserId || '' },
          select: { id: true },
        },
        poll: {
          include: {
            votes: currentUserId ? { where: { userId: currentUserId } } : false,
          },
        },
        _count: {
          select: { views: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const mappedStories: StoryDto[] = stories.map((s) => this.mapStoryToDto(s, currentUserId));
    const hasUnseen = mappedStories.some((s) => !s.hasViewed);

    return {
      id: `story-group-${user.id}`,
      userId: user.id,
      username: user.username || user.id,
      displayName: user.displayUsername || user.name || user.username || 'User',
      avatarUrl: user.image || '/images/avatars/avatar-olivia.jpg',
      isVerified: user.isVerified,
      image: mappedStories[0]?.mediaUrl || user.image || '/images/avatars/avatar-olivia.jpg',
      hasUnseen,
      stories: mappedStories,
    };
  }

  /**
   * Creates a new story for the authenticated user with a 24-hour expiration window.
   */
  async createStory(userId: string, dto: CreateStoryDto): Promise<StoryDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    let verifiedMediaPath = dto.mediaPath || null;
    if (dto.mediaUrl || dto.mediaPath) {
      const check = await this.storageService.verifyOwnedStoryMediaFile({
        mediaUrl: dto.mediaUrl,
        mediaPath: dto.mediaPath,
        mediaType: dto.mediaType || 'IMAGE',
        mediaMimeType: dto.mediaMimeType,
        mediaSize: dto.mediaSize,
        userId,
      });
      if (!check.valid) {
        throw new BadRequestException(check.reason || 'Invalid story media upload');
      }
      verifiedMediaPath = check.fileKey || verifiedMediaPath;
    }

    // Stories expire 24 hours from creation
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const story = await this.prisma.story.create({
      data: {
        userId,
        mediaUrl: dto.mediaUrl || null,
        mediaPath: verifiedMediaPath,
        mediaSize: dto.mediaSize || null,
        mediaMimeType: dto.mediaMimeType || null,
        mediaType: dto.mediaType || 'IMAGE',
        duration: dto.duration || 5000,
        caption: dto.caption || null,
        location: dto.location || null,
        linkText: dto.linkText || null,
        linkUrl: dto.linkUrl || null,
        textOverlays: (dto.textOverlays as any) || null,
        stickers: (dto.stickers as any) || null,
        audio: (dto.audio as any) || null,
        background: (dto.background as any) || null,
        expiresAt,
        ...(dto.poll
          ? {
              poll: {
                create: {
                  question: dto.poll.question,
                  optionA: dto.poll.optionA,
                  optionB: dto.poll.optionB,
                },
              },
            }
          : {}),
      },
      include: {
        poll: true,
        _count: {
          select: { views: true },
        },
      },
    });

    this.logger.log(`Created story ${story.id} for user ${userId}, expires ${expiresAt.toISOString()}`);

    // Queue non-destructive FFmpeg export when a video story has edits or background music
    if (
      this.storiesQueue &&
      story.mediaType === 'VIDEO' &&
      story.mediaPath &&
      (dto.mediaEdit || dto.audio?.audioUrl)
    ) {
      try {
        await this.storiesQueue.add(
          STORY_JOBS.EXPORT_VIDEO,
          {
            storyId: story.id,
            userId,
            fileKey: story.mediaPath,
            mediaEdit: dto.mediaEdit ?? null,
            audio: dto.audio ?? null,
          },
          {
            jobId: `story-export-video-${story.id}`,
            attempts: 2,
            backoff: { type: 'exponential', delay: 3000 },
            removeOnComplete: true,
            removeOnFail: 50,
          },
        );
        this.logger.log(`Queued story:export_video job for story ${story.id}`);
      } catch (err: any) {
        this.logger.warn(`Failed to enqueue story:export_video for ${story.id}: ${err?.message}`);
      }
    }

    return this.mapStoryToDto(story, userId);
  }

  /**
   * Records a vote on a story's poll.
   */
  async votePoll(
    storyId: string,
    userId: string,
    option: 'A' | 'B',
  ): Promise<StoryPollDto> {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      include: { poll: true },
    });

    if (!story || story.expiresAt <= new Date()) {
      throw new NotFoundException('Story not found or expired');
    }

    if (!story.poll) {
      throw new NotFoundException('Story does not have an active poll');
    }

    const pollId = story.poll.id;

    const existingVote = await this.prisma.storyPollVote.findUnique({
      where: {
        pollId_userId: { pollId, userId },
      },
    });

    if (existingVote) {
      if (existingVote.option === option) {
        const totalVotes = story.poll.votesACount + story.poll.votesBCount;
        return {
          id: story.poll.id,
          storyId,
          question: story.poll.question,
          optionA: story.poll.optionA,
          optionB: story.poll.optionB,
          votesACount: story.poll.votesACount,
          votesBCount: story.poll.votesBCount,
          totalVotes,
          userVotedOption: option,
        };
      }

      // Switched vote
      const [updatedPoll] = await this.prisma.$transaction([
        this.prisma.storyPoll.update({
          where: { id: pollId },
          data: {
            votesACount: option === 'A' ? { increment: 1 } : { decrement: 1 },
            votesBCount: option === 'B' ? { increment: 1 } : { decrement: 1 },
          },
        }),
        this.prisma.storyPollVote.update({
          where: { pollId_userId: { pollId, userId } },
          data: { option },
        }),
      ]);

      const totalVotes = updatedPoll.votesACount + updatedPoll.votesBCount;
      return {
        id: updatedPoll.id,
        storyId,
        question: updatedPoll.question,
        optionA: updatedPoll.optionA,
        optionB: updatedPoll.optionB,
        votesACount: updatedPoll.votesACount,
        votesBCount: updatedPoll.votesBCount,
        totalVotes,
        userVotedOption: option,
      };
    }

    // First-time vote
    const [updatedPoll] = await this.prisma.$transaction([
      this.prisma.storyPoll.update({
        where: { id: pollId },
        data: {
          votesACount: option === 'A' ? { increment: 1 } : undefined,
          votesBCount: option === 'B' ? { increment: 1 } : undefined,
        },
      }),
      this.prisma.storyPollVote.create({
        data: {
          pollId,
          userId,
          option,
        },
      }),
    ]);

    const totalVotes = updatedPoll.votesACount + updatedPoll.votesBCount;
    return {
      id: updatedPoll.id,
      storyId,
      question: updatedPoll.question,
      optionA: updatedPoll.optionA,
      optionB: updatedPoll.optionB,
      votesACount: updatedPoll.votesACount,
      votesBCount: updatedPoll.votesBCount,
      totalVotes,
      userVotedOption: option,
    };
  }

  /**
   * Records a view for a story by the authenticated viewer.
   */
  async recordStoryView(
    storyId: string,
    viewerId: string,
  ): Promise<{ viewed: boolean; storyId: string; viewedAt: string }> {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, userId: true, expiresAt: true },
    });

    if (!story || story.expiresAt <= new Date()) {
      throw new NotFoundException('Story not found or expired');
    }

    const view = await this.prisma.storyView.upsert({
      where: {
        storyId_viewerId: { storyId, viewerId },
      },
      create: {
        storyId,
        viewerId,
      },
      update: {},
    });

    return {
      viewed: true,
      storyId,
      viewedAt: view.createdAt.toISOString(),
    };
  }

  /**
   * Modifies an existing story (creator only).
   */
  async updateStory(
    storyId: string,
    userId: string,
    dto: UpdateStoryDto,
  ): Promise<StoryDto> {
    const existing = await this.prisma.story.findUnique({
      where: { id: storyId },
      include: {
        poll: true,
        _count: { select: { views: true } },
      },
    });

    if (!existing || existing.expiresAt <= new Date()) {
      throw new NotFoundException('Story not found or expired');
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('You can only modify your own stories');
    }

    let nextMediaPath = dto.mediaPath !== undefined ? dto.mediaPath : existing.mediaPath;
    if (dto.mediaUrl || dto.mediaPath) {
      const check = await this.storageService.verifyOwnedStoryMediaFile({
        mediaUrl: dto.mediaUrl !== undefined ? dto.mediaUrl : existing.mediaUrl,
        mediaPath: dto.mediaPath !== undefined ? dto.mediaPath : existing.mediaPath,
        mediaType: dto.mediaType || (existing.mediaType as 'IMAGE' | 'VIDEO'),
        mediaMimeType:
          dto.mediaMimeType !== undefined ? dto.mediaMimeType : existing.mediaMimeType,
        mediaSize: dto.mediaSize !== undefined ? dto.mediaSize : existing.mediaSize,
        userId,
      });
      if (!check.valid) {
        throw new BadRequestException(check.reason || 'Invalid story media upload');
      }
      nextMediaPath = check.fileKey || nextMediaPath;
    }

    const updated = await this.prisma.story.update({
      where: { id: storyId },
      data: {
        ...(dto.mediaUrl !== undefined && { mediaUrl: dto.mediaUrl }),
        ...(dto.mediaPath !== undefined && { mediaPath: nextMediaPath }),
        ...(dto.mediaSize !== undefined && { mediaSize: dto.mediaSize }),
        ...(dto.mediaMimeType !== undefined && { mediaMimeType: dto.mediaMimeType }),
        ...(dto.mediaType !== undefined && { mediaType: dto.mediaType }),
        ...(dto.duration !== undefined && { duration: dto.duration }),
        ...(dto.caption !== undefined && { caption: dto.caption }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.linkText !== undefined && { linkText: dto.linkText }),
        ...(dto.linkUrl !== undefined && { linkUrl: dto.linkUrl }),
        ...(dto.textOverlays !== undefined && { textOverlays: dto.textOverlays as any }),
        ...(dto.stickers !== undefined && { stickers: dto.stickers as any }),
        ...(dto.audio !== undefined && { audio: dto.audio as any }),
        ...(dto.background !== undefined && { background: dto.background as any }),
      },
      include: {
        poll: true,
        _count: { select: { views: true } },
      },
    });

    if (
      existing.mediaPath &&
      nextMediaPath !== existing.mediaPath &&
      (dto.mediaUrl !== undefined || dto.mediaPath !== undefined)
    ) {
      await this.storageService.deleteFile(existing.mediaPath).catch(() => {});
    }

    return this.mapStoryToDto(updated, userId);
  }

  /**
   * Deletes a story and its associated physical file on local disk (creator only).
   */
  async deleteStory(
    storyId: string,
    userId: string,
    userRole = 'user',
  ): Promise<{ success: boolean; deletedStoryId: string }> {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, userId: true, mediaPath: true },
    });

    if (!story) {
      throw new NotFoundException('Story not found');
    }

    if (story.userId !== userId && userRole !== 'admin') {
      throw new ForbiddenException('You can only delete your own stories');
    }

    if (story.mediaPath) {
      try {
        await this.storageService.deleteFile(story.mediaPath);
      } catch (err: any) {
        this.logger.warn(`Failed to delete local story file ${story.mediaPath}: ${err.message}`);
      }
    }

    await this.prisma.story.delete({
      where: { id: storyId },
    });

    this.logger.log(`Deleted story ${storyId} by user ${userId}`);

    return {
      success: true,
      deletedStoryId: storyId,
    };
  }

  /**
   * Lists viewers of a specific story (only creator can view).
   */
  async getStoryViews(
    storyId: string,
    userId: string,
  ): Promise<StoryViewUserDto[]> {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, userId: true },
    });

    if (!story) {
      throw new NotFoundException('Story not found');
    }

    if (story.userId !== userId) {
      throw new ForbiddenException('Only the story creator can view view receipts');
    }

    const views = await this.prisma.storyView.findMany({
      where: { storyId },
      include: {
        viewer: {
          select: {
            id: true,
            username: true,
            displayUsername: true,
            name: true,
            image: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return views.map((v) => ({
      id: v.viewer.id,
      username: v.viewer.username || v.viewer.id,
      displayName: v.viewer.displayUsername || v.viewer.name || v.viewer.username || 'User',
      avatarUrl: v.viewer.image,
      viewedAt: v.createdAt.toISOString(),
    }));
  }
}
