import type Redis from 'ioredis';
import {
  FeedPostDto,
  FeedTypeFilter,
  LiveStatus,
  MediaProcessingStatus,
  PostCommentDto,
  PostLiveSessionDto,
  PostPollDto,
  PostType,
  PostVisibility,
} from '@social/types';

export const PUBLIC_FEED_VERSION_KEY = 'feed:public:version';

export function buildPublicFeedCacheKey(
  type: FeedTypeFilter,
  limit: number,
  version = '0',
): string {
  return `feed:public:v${version}:for-you:${type}:${limit}`;
}

export async function invalidatePublicFeedCache(redis?: Redis | null): Promise<void> {
  if (!redis || typeof (redis as any).incr !== 'function') return;
  try {
    await (redis as any).incr(PUBLIC_FEED_VERSION_KEY);
  } catch {
    // Non-fatal cache invalidation error
  }
}

export function mapLiveSessionToDto(liveSession: any): PostLiveSessionDto | null {
  if (!liveSession) return null;
  return {
    id: liveSession.id,
    hostId: liveSession.hostId,
    title: liveSession.title ?? null,
    status: liveSession.status as LiveStatus,
    roomName: liveSession.roomName,
    provider: liveSession.provider,
    thumbnailUrl: liveSession.thumbnailUrl ?? null,
    playbackUrl: liveSession.playbackUrl ?? null,
    recordingUrl: liveSession.recordingUrl ?? null,
    viewerCount: liveSession.viewerCount ?? 0,
    peakViewerCount: liveSession.peakViewerCount ?? 0,
    startedAt:
      liveSession.startedAt instanceof Date
        ? liveSession.startedAt.toISOString()
        : liveSession.startedAt,
    endedAt: liveSession.endedAt
      ? liveSession.endedAt instanceof Date
        ? liveSession.endedAt.toISOString()
        : liveSession.endedAt
      : null,
  };
}

export function mapPollToDto(
  poll: any,
  userVotedOptionId?: string | null,
): PostPollDto | null {
  if (!poll) return null;
  const isExpired = Boolean(poll.expiresAt && new Date(poll.expiresAt) <= new Date());
  const voteFromInclude =
    Array.isArray(poll.votes) && poll.votes[0] ? poll.votes[0].optionId : null;

  return {
    id: poll.id,
    postId: poll.postId,
    question: poll.question,
    expiresAt: poll.expiresAt ? new Date(poll.expiresAt).toISOString() : null,
    isClosed: Boolean(poll.isClosed || isExpired),
    totalVotes: poll.totalVotes ?? 0,
    options: (poll.options || []).map((opt: any) => ({
      id: opt.id,
      text: opt.text,
      order: opt.order,
      voteCount: opt.voteCount ?? 0,
    })),
    userVotedOptionId:
      userVotedOptionId !== undefined ? userVotedOptionId : voteFromInclude,
  };
}

export function mapCommentToDto(c: any): PostCommentDto {
  const u = c.user || {};
  const id = u.id || c.userId;
  const username = u.username || id;
  return {
    id: c.id,
    postId: c.postId,
    parentId: c.parentId ?? null,
    text: c.text,
    createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
    updatedAt: c.updatedAt instanceof Date ? c.updatedAt.toISOString() : c.updatedAt,
    author: {
      id,
      username,
      displayName: u.displayUsername || u.name || u.username || 'User',
      avatarUrl: u.image ?? null,
      isVerified: Boolean(u.isVerified),
    },
    replyCount: c._count?.replies,
  };
}

export function mapPostToDto(
  p: any,
  viewerState: { isFollowing: boolean; likedByMe: boolean; savedByMe: boolean },
): FeedPostDto {
  const author = p.author || {};
  const authorId = author.id || p.authorId;
  const username = author.username || authorId;

  return {
    id: p.id,
    authorId: p.authorId,
    author: {
      id: authorId,
      username,
      displayName: author.displayUsername || author.name || author.username || 'User',
      avatarUrl: author.image ?? null,
      isVerified: Boolean(author.isVerified),
      location: author.location ?? null,
      isFollowing: viewerState.isFollowing,
      isPrivate: Boolean(author.isPrivate),
      followerCount: typeof author.followerCount === 'number' ? author.followerCount : 0,
    },
    type: p.type as PostType,
    visibility: (p.visibility || 'PUBLIC') as PostVisibility,
    caption: p.caption ?? null,
    location: p.location ?? null,
    tags: Array.isArray(p.tags) ? p.tags : [],
    ...(Array.isArray(p.postTopics)
      ? {
          topics: p.postTopics
            .map((pt: any) => pt?.topic)
            .filter(Boolean)
            .map((t: any) => ({
              id: t.id,
              slug: t.slug,
              name: t.name,
              isSystem: Boolean(t.isSystem),
              sortOrder: t.sortOrder ?? 0,
            })),
        }
      : {}),
    ...(Array.isArray(p.postHashtags)
      ? {
          hashtags: p.postHashtags
            .map((ph: any) => ph?.hashtag?.tag)
            .filter((tag: unknown): tag is string => typeof tag === 'string' && tag.length > 0),
        }
      : {}),
    media: (p.media || []).map((m: any) => ({
      id: m.id,
      url: m.url,
      path: m.path ?? null,
      thumbnailUrl: m.thumbnailUrl ?? null,
      thumbnailPath: m.thumbnailPath ?? null,
      type: m.type,
      mimeType: m.mimeType ?? null,
      size: m.size ?? null,
      width: m.width ?? null,
      height: m.height ?? null,
      durationMs: m.durationMs ?? null,
      processingStatus: (m.processingStatus || 'READY') as MediaProcessingStatus,
      order: m.order ?? 0,
    })),
    textOverlays: (p.textOverlays as any) ?? null,
    audio: (p.audio as any) ?? null,
    background: (p.background as any) ?? null,
    durationMs: p.durationMs ?? null,
    processingStatus: (p.processingStatus || 'READY') as MediaProcessingStatus,
    processingError: p.processingError ?? null,
    poll: mapPollToDto(p.poll),
    liveSession: mapLiveSessionToDto(p.liveSession),
    likeCount: p.likeCount ?? 0,
    commentCount: p.commentCount ?? 0,
    shareCount: p.shareCount ?? 0,
    viewCount: p.viewCount ?? 0,
    likedByMe: viewerState.likedByMe,
    savedByMe: viewerState.savedByMe,
    commentsPreview: Array.isArray(p.comments)
      ? p.comments.map((c: any) => mapCommentToDto(c))
      : undefined,
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
    updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
  };
}
