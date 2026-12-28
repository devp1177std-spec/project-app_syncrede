import type {
  FeedPostDto,
  MediaProcessingStatus,
  PostCommentDto,
  PostLiveSessionDto,
  PostMediaDto,
  PostPollDto,
  PostType,
  StoryAudioDto,
  StoryBackgroundDto,
  StoryTextOverlayDto,
} from '@social/types';

export interface CommentItem {
  id: string;
  user: string;
  text: string;
  timeAgo: string;
  authorId?: string;
  avatarUrl?: string | null;
}

export interface PostAuthor {
  id?: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isVerified: boolean;
  location: string;
  isFollowing: boolean;
  isPrivate?: boolean;
  followerCount?: number;
}

export interface Post {
  id: string;
  type?: PostType;
  author: PostAuthor;
  mediaUrl: string;
  mediaAlt: string;
  mediaWidth?: number;
  mediaHeight?: number;
  media?: PostMediaDto[];
  caption: string;
  tags?: string[];
  poll?: PostPollDto | null;
  liveSession?: PostLiveSessionDto | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
  textOverlays?: StoryTextOverlayDto[] | null;
  durationMs?: number | null;
  processingStatus?: MediaProcessingStatus;
  processingError?: string | null;
  isOwner?: boolean;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
  timeAgo: string;
  likedByPreviewUser?: string;
  comments: CommentItem[];
}

export function formatLiveEndedTimestamp(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateStr = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `Ended at ${timeStr} · ${dateStr}`;
}

export function formatRelativeTime(isoDate: string): string {
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'Just now';

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function mapCommentDtoToItem(c: PostCommentDto): CommentItem {
  return {
    id: c.id,
    user: c.author.username,
    text: c.text,
    timeAgo: formatRelativeTime(c.createdAt),
    authorId: c.author.id,
    avatarUrl: c.author.avatarUrl ?? null,
  };
}

export function mapFeedPostToUiPost(dto: FeedPostDto, currentUserId?: string): Post {
  const primaryMedia = dto.media?.[0];
  return {
    id: dto.id,
    type: dto.type,
    author: {
      id: dto.author.id,
      username: dto.author.username,
      displayName: dto.author.displayName,
      avatarUrl: dto.author.avatarUrl || '',
      isVerified: dto.author.isVerified,
      location: dto.location || dto.author.location || '',
      isFollowing: dto.author.isFollowing,
      isPrivate: Boolean(dto.author.isPrivate),
      followerCount: typeof dto.author.followerCount === 'number' ? dto.author.followerCount : undefined,
    },
    mediaUrl: primaryMedia?.url ?? '',
    mediaAlt: dto.caption?.trim() || `${dto.author.username}'s post`,
    mediaWidth: primaryMedia?.width ?? undefined,
    mediaHeight: primaryMedia?.height ?? undefined,
    media: dto.media ?? [],
    caption: dto.caption ?? '',
    tags: dto.tags ?? [],
    poll: dto.poll ?? null,
    liveSession: dto.liveSession ?? null,
    audio: dto.audio ?? null,
    background: dto.background ?? null,
    textOverlays: dto.textOverlays ?? null,
    durationMs: dto.durationMs ?? null,
    processingStatus: dto.processingStatus,
    processingError: dto.processingError ?? null,
    isOwner: Boolean(currentUserId && currentUserId === dto.authorId),
    likeCount: dto.likeCount ?? 0,
    commentCount: dto.commentCount ?? 0,
    likedByMe: Boolean(dto.likedByMe),
    savedByMe: Boolean(dto.savedByMe),
    timeAgo: formatRelativeTime(dto.createdAt),
    likedByPreviewUser: dto.likedByPreviewUser ?? undefined,
    comments: (dto.commentsPreview ?? []).map(mapCommentDtoToItem),
  };
}
