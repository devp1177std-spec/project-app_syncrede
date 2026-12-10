import type Redis from 'ioredis';
import {
  FeedPostDto,
  FeedTypeFilter,
  MediaProcessingStatus,
  PostCommentDto,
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
  const username = u.username || `user_${String(c.userId).slice(0, 6)}`;
  return {
    id: c.id,
    postId: c.postId,
    parentId: c.parentId ?? null,
    text: c.text,
    createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt,
    updatedAt: c.updatedAt instanceof Date ? c.updatedAt.toISOString() : c.updatedAt,
    author: {
      id: u.id || c.userId,
      username,
      displayName: u.displayUsername || u.name || username,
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
  const username = author.username || `user_${String(p.authorId).slice(0, 6)}`;

  return {
    id: p.id,
    authorId: p.authorId,
    author: {
      id: author.id || p.authorId,
      username,
      displayName: author.displayUsername || author.name || username,
      avatarUrl: author.image ?? null,
      isVerified: Boolean(author.isVerified),
      location: author.location ?? null,
      isFollowing: viewerState.isFollowing,
    },
    type: p.type as PostType,
    visibility: (p.visibility || 'PUBLIC') as PostVisibility,
    caption: p.caption ?? null,
    location: p.location ?? null,
    tags: Array.isArray(p.tags) ? p.tags : [],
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
