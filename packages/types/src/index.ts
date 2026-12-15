// Standard API Response Structure
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    timestamp: string;
    cursor?: string;
    hasMore?: boolean;
    total?: number;
  };
}

// Onboarding & Profile Completion Status
export type OnboardingStatus = 'COMPLETED' | 'SKIPPED' | 'NOT_COMPLETED';

export type AccountType = 'PERSONAL' | 'CREATOR' | 'BUSINESS';

export interface AvatarCrop {
  zoom: number;
  x: number;
  y: number;
}

export interface CoverFocal {
  x: number;
  y: number;
}

export type DayOfWeek = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface BusinessDayHours {
  open: string;
  close: string;
  closed?: boolean;
}

export type BusinessHoursMap = Partial<Record<DayOfWeek, BusinessDayHours>>;

export interface BusinessDetailsDto {
  category?: string | null;
  address?: string | null;
  hours?: BusinessHoursMap | null;
  phone?: string | null;
  contactEmail?: string | null;
  timezone?: string | null;
}

export interface ProfileLinkDto {
  id?: string;
  url: string;
  title?: string | null;
  position: number;
}

export interface ProfileCompletenessBreakdown {
  avatar: boolean;
  cover: boolean;
  bio: boolean;
  links: boolean;
  location: boolean;
  businessDetails: boolean;
}

export interface ProfileCompletenessDto {
  percentage: number;
  missing: string[];
  breakdown: ProfileCompletenessBreakdown;
}

export interface OnboardingValuesDto {
  name: string;
  username: string | null;
  avatarUrl: string | null;
  coverImage: string | null;
  avatarCrop: AvatarCrop | null;
  coverFocal: CoverFocal | null;
  bio: string | null;
  accountType: AccountType;
  location: string | null;
  lat: number | null;
  lng: number | null;
  links: ProfileLinkDto[];
  businessDetails: BusinessDetailsDto | null;
}

export interface OnboardingStateResponse {
  step: number;
  status: OnboardingStatus;
  values: OnboardingValuesDto;
  completeness: ProfileCompletenessDto;
}

// User Entity
export interface UserProfile {
  id: string;
  name: string;
  email: string;
  username: string | null;
  avatarUrl?: string | null;
  coverImage?: string | null;
  avatarCrop?: AvatarCrop | null;
  coverFocal?: CoverFocal | null;
  bio?: string | null;
  location?: string | null;
  website?: string | null;
  accountType?: AccountType;
  onboardingStep?: number;
  links?: ProfileLinkDto[];
  businessDetails?: BusinessDetailsDto | null;
  completeness?: ProfileCompletenessDto;
  isVerified: boolean;
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
  onboardingStatus?: OnboardingStatus;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export type UsernameCheckReason = 'AVAILABLE' | 'TAKEN' | 'RESERVED' | 'INVALID';

export interface UsernameCheckResponse {
  available: boolean;
  reason?: UsernameCheckReason;
  suggestions?: string[];
}

// Post Entity (Baseline)
export interface PostEntity {
  id: string;
  authorId: string;
  content: string;
  mediaUrls: string[];
  likeCount: number;
  commentCount: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

// Cursor Pagination Query
export interface CursorPaginationDto {
  cursor?: string;
  limit?: number;
}

// Presigned URL Response
export interface PresignedUrlResponse {
  uploadUrl: string;
  fileKey: string;
  publicUrl: string;
  expiresIn: number;
}

// Health Check Response
export interface HealthStatusResponse {
  status: 'ok' | 'error';
  info?: Record<string, unknown>;
  error?: Record<string, unknown>;
  details?: Record<string, unknown>;
}

// Socket Events Definition
export const SocketEvents = {
  // Connection / Presence
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
  USER_ONLINE: 'user:online',
  USER_OFFLINE: 'user:offline',

  // Chat
  JOIN_CONVERSATION: 'chat:join',
  LEAVE_CONVERSATION: 'chat:leave',
  SEND_MESSAGE: 'chat:send_message',
  NEW_MESSAGE: 'chat:new_message',
  TYPING_START: 'chat:typing_start',
  TYPING_STOP: 'chat:typing_stop',

  // Notifications
  NEW_NOTIFICATION: 'notification:new',

  // Live Streaming
  LIVE_JOIN: 'live:join',
  LIVE_LEAVE: 'live:leave',
  LIVE_HEARTBEAT: 'live:heartbeat',
  LIVE_VIEWER_COUNT: 'live:viewer_count',
  LIVE_COMMENT: 'live:comment',
  LIVE_NEW_COMMENT: 'live:new_comment',
  LIVE_STARTED: 'live:started',
  LIVE_ENDED: 'live:ended',

  // Async Media Processing
  POST_READY: 'post:ready',
  POST_FAILED: 'post:failed',
} as const;

export type SocketEvents = (typeof SocketEvents)[keyof typeof SocketEvents];

// User Relationship (Viewer -> Target)
export interface UserRelationship {
  isFollowing: boolean;
  isFollowedBy: boolean;
  isBlocked: boolean;
  isBlocking?: boolean;
  isMuted?: boolean;
  requested: boolean;
}

// Complete User Profile (Single-Call Mobile Response)
export interface UserProfileResponse {
  id: string;
  displayName: string | null;
  username: string;
  bio: string | null;
  avatar: string | null;
  cover: string | null;
  location?: string | null;
  website?: string | null;
  verified: boolean;
  isOnline: boolean;
  isPrivate: boolean;
  followerCount: number;
  followingCount: number;
  postCount: number;
  relationship: UserRelationship;
  email?: string;
  accountType?: AccountType;
  onboardingStep?: number;
  avatarCrop?: AvatarCrop | null;
  coverFocal?: CoverFocal | null;
  links?: ProfileLinkDto[];
  businessDetails?: BusinessDetailsDto | null;
  directionsUrl?: string | null;
  completeness?: ProfileCompletenessDto;
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
  onboardingStatus?: OnboardingStatus;
}

// User Post Grid Item (Mobile 3-Column Grid)
export type PostType = 'IMAGE' | 'VIDEO' | 'ALBUM' | 'TEXT' | 'POLL' | 'REEL';
export type PostMediaType = 'IMAGE' | 'VIDEO' | 'ALBUM';
export type PostVisibility = 'PUBLIC' | 'FOLLOWERS';
export type MediaProcessingStatus = 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED';
export type MediaAssetType = 'IMAGE' | 'VIDEO';
export type StorageUploadPurpose = 'avatar' | 'cover' | 'story' | 'post' | 'reel';
export type FeedTab = 'for-you' | 'following';
export type FeedTypeFilter = 'ALL' | 'MEDIA' | 'REEL' | 'TEXT' | 'POLL';

export interface UserGridPostItem {
  id: string;
  thumbUrl: string | null;
  type: PostType;
  mediaCount: number;
  likeCount: number;
  commentCount: number;
  createdAt: string;
}

// User Post Grid Response with Cursor Pagination
export interface UserGridPostsResponse {
  items: UserGridPostItem[];
  nextCursor?: string;
  hasMore: boolean;
}

// Following / Followers Tab Item
export interface FollowUserItem {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  bio: string | null;
  verified: boolean;
  relationship: {
    isFollowing: boolean;
    isFollowedBy: boolean;
    requested: boolean;
  };
}

// Follow / Followers Paginated Response
export interface FollowListResponse {
  items: FollowUserItem[];
  nextCursor?: string;
  hasMore: boolean;
}

// Follow / Unfollow Action Result
export type FollowStatus = 'FOLLOWING' | 'REQUESTED' | 'NONE';

export interface FollowActionResult {
  status: FollowStatus;
  relationship: {
    isFollowing: boolean;
    requested: boolean;
  };
}

// Incoming Follow Request Item
export interface FollowRequestItem {
  id: string;
  sender: {
    id: string;
    username: string;
    displayName: string | null;
    avatar: string | null;
    verified: boolean;
  };
  createdAt: string;
}

// Verification Request DTO
export type VerificationCategory = 'CREATOR' | 'BUSINESS' | 'PUBLIC_FIGURE' | 'ORGANIZATION';
export type VerificationStatusType = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface VerificationRequestResponse {
  id: string;
  userId: string;
  category: string;
  legalName: string;
  documentType: string;
  documentUrl: string;
  additionalInfo?: string | null;
  status: VerificationStatusType;
  rejectionReason?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

// User Story Entity & DTOs
export type StoryMediaType = 'IMAGE' | 'VIDEO';

export interface StoryTextOverlayDto {
  id: string;
  text: string;
  color: string;
  bgColor: string;
  alignment: 'left' | 'center' | 'right';
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  scale?: number;
  rotation?: number;
}

export interface StoryStickerDto {
  id: string;
  type: 'message' | 'location' | 'link';
  prompt?: string;
  x: number;
  y: number;
  scale?: number;
  data?: Record<string, any>;
}

export interface StoryAudioDto {
  trackId: string;
  title: string;
  artist: string;
  audioUrl: string;
  volume: number; // 0-100
  startOffset?: number;
  duration?: number;
}

export interface StoryBackgroundDto {
  type: 'solid' | 'gradient';
  value: string;
}

export interface StoryPollDto {
  id: string;
  storyId: string;
  question: string;
  optionA: string;
  optionB: string;
  votesACount: number;
  votesBCount: number;
  totalVotes: number;
  userVotedOption?: 'A' | 'B' | null;
}

export interface StoryPollVoteInput {
  option: 'A' | 'B';
}

export interface UploadedMediaResponse {
  publicUrl: string;
  fileKey: string;
  filePath: string;
  mimetype: string;
  size: number;
}

export interface StoryDto {
  id: string;
  userId: string;
  mediaUrl: string | null;
  mediaPath?: string | null;
  mediaSize?: number | null;
  mediaMimeType?: string | null;
  mediaType: StoryMediaType;
  duration: number;
  caption?: string | null;
  location?: string | null;
  linkText?: string | null;
  linkUrl?: string | null;
  textOverlays?: StoryTextOverlayDto[] | null;
  stickers?: StoryStickerDto[] | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
  poll?: StoryPollDto | null;
  viewCount: number;
  hasViewed: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface UserStoryGroupDto {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isVerified: boolean;
  image: string;
  hasUnseen: boolean;
  stories: StoryDto[];
}

export interface CreateStoryDto {
  mediaUrl?: string | null;
  mediaPath?: string | null;
  mediaSize?: number | null;
  mediaMimeType?: string | null;
  mediaType?: StoryMediaType;
  duration?: number;
  caption?: string;
  location?: string;
  linkText?: string;
  linkUrl?: string;
  textOverlays?: StoryTextOverlayDto[];
  stickers?: StoryStickerDto[];
  audio?: StoryAudioDto;
  background?: StoryBackgroundDto;
  poll?: {
    question: string;
    optionA: string;
    optionB: string;
  };
}

export interface UpdateStoryDto {
  mediaUrl?: string | null;
  mediaPath?: string | null;
  mediaSize?: number | null;
  mediaMimeType?: string | null;
  mediaType?: StoryMediaType;
  duration?: number;
  caption?: string | null;
  location?: string | null;
  linkText?: string | null;
  linkUrl?: string | null;
  textOverlays?: StoryTextOverlayDto[] | null;
  stickers?: StoryStickerDto[] | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
}

export interface StoryViewUserDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  viewedAt: string;
}

// ==========================================
// POSTS, POLLS, COMMENTS & FEED DTOs
// ==========================================

export interface PostMediaDto {
  id: string;
  url: string;
  path?: string | null;
  thumbnailUrl?: string | null;
  thumbnailPath?: string | null;
  type: MediaAssetType;
  mimeType?: string | null;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  processingStatus: MediaProcessingStatus;
  order: number;
}

export interface PostPollOptionDto {
  id: string;
  text: string;
  order: number;
  voteCount: number;
}

export interface PostPollDto {
  id: string;
  postId: string;
  question: string;
  expiresAt?: string | null;
  isClosed: boolean;
  totalVotes: number;
  options: PostPollOptionDto[];
  userVotedOptionId?: string | null;
}

export interface PostAuthorDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  location?: string | null;
  isFollowing: boolean;
}

export interface PostCommentDto {
  id: string;
  postId: string;
  parentId?: string | null;
  text: string;
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    isVerified: boolean;
  };
  replyCount?: number;
  replies?: PostCommentDto[];
}

export interface FeedPostDto {
  id: string;
  authorId: string;
  author: PostAuthorDto;
  type: PostType;
  visibility: PostVisibility;
  caption?: string | null;
  location?: string | null;
  tags: string[];
  media: PostMediaDto[];
  textOverlays?: StoryTextOverlayDto[] | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
  durationMs?: number | null;
  processingStatus: MediaProcessingStatus;
  processingError?: string | null;
  poll?: PostPollDto | null;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  viewCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
  likedByPreviewUser?: string | null;
  commentsPreview?: PostCommentDto[];
  createdAt: string;
  updatedAt: string;
}

export interface FeedResponseDto {
  items: FeedPostDto[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface CreatePostMediaInputDto {
  url: string;
  path?: string | null;
  thumbnailUrl?: string | null;
  thumbnailPath?: string | null;
  type: MediaAssetType;
  mimeType?: string | null;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  order?: number;
}

export interface CreatePostPollInputDto {
  question: string;
  options: string[];
  expiresInHours?: number | null;
}

export interface CreatePostDto {
  type: PostType;
  caption?: string;
  visibility?: PostVisibility;
  location?: string;
  tags?: string[];
  media?: CreatePostMediaInputDto[];
  textOverlays?: StoryTextOverlayDto[];
  audio?: StoryAudioDto;
  background?: StoryBackgroundDto;
  durationMs?: number;
  poll?: CreatePostPollInputDto;
}

export interface CreatePostCommentDto {
  text: string;
  parentId?: string;
}

export interface VotePostPollDto {
  optionId: string;
}

export interface PostCommentsResponseDto {
  items: PostCommentDto[];
  nextCursor?: string;
  hasMore: boolean;
}

// ==========================================
// LIVE STREAMING DTOs
// ==========================================

export type LiveStatus = 'LIVE' | 'ENDED';

export interface LiveHostDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface LiveSessionDto {
  id: string;
  hostId: string;
  host: LiveHostDto;
  title?: string | null;
  status: LiveStatus;
  roomName: string;
  provider: string;
  thumbnailUrl?: string | null;
  viewerCount: number;
  peakViewerCount: number;
  startedAt: string;
  endedAt?: string | null;
}

export interface StartLiveResponseDto {
  session: LiveSessionDto;
  livekitUrl?: string | null;
  token?: string | null;
}

export interface LiveTokenResponseDto {
  liveId: string;
  roomName: string;
  provider: string;
  livekitUrl?: string | null;
  token?: string | null;
}

export interface LiveCommentDto {
  id: string;
  liveSessionId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  text: string;
  createdAt: string;
}

// ==========================================
// MODERATION & REPORTS DTOs
// ==========================================

export type ReportTargetType = 'POST' | 'STORY' | 'USER' | 'COMMENT' | 'LIVE';
export type ReportStatus = 'PENDING' | 'REVIEWED' | 'DISMISSED' | 'ACTION_TAKEN';
export type ReportModerationAction = 'NONE' | 'HIDE_CONTENT';

export interface CreateReportDto {
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details?: string;
}

export interface ReportDto {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  postId?: string | null;
  reason: string;
  details?: string | null;
  status: ReportStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportsListResponseDto {
  items: ReportDto[];
  nextCursor?: string;
  hasMore: boolean;
}


