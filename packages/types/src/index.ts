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
  CHAT_POLL_UPDATED: 'chat:poll_updated',
  CHAT_READ: 'chat:read',
  CHAT_READ_ALL: 'chat:read_all',

  // Notifications
  NEW_NOTIFICATION: 'notification:new',

  // Message Requests
  MESSAGE_REQUEST_NEW: 'message_request:new',
  MESSAGE_REQUEST_ACCEPTED: 'message_request:accepted',
  MESSAGE_REQUEST_REJECTED: 'message_request:rejected',

  // Group Messaging
  GROUP_CREATED: 'group:created',
  GROUP_UPDATED: 'group:updated',
  GROUP_DELETED: 'group:deleted',
  GROUP_NEW_MESSAGE: 'group:new_message',
  GROUP_READ: 'group:read',
  GROUP_MEMBER_JOINED: 'group:member_joined',
  GROUP_MEMBER_LEFT: 'group:member_left',
  GROUP_MEMBER_REMOVED: 'group:member_removed',
  GROUP_MEMBER_ROLE_UPDATED: 'group:member_role_updated',
  GROUP_JOIN_REQUEST_CREATED: 'group:join_request_created',
  GROUP_JOIN_REQUEST_RESOLVED: 'group:join_request_resolved',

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

  // Social Graph
  USER_FOLLOWER_COUNT_UPDATED: 'user:follower_count_updated',

  // Post Engagement & Lifecycle
  POST_ENGAGEMENT_UPDATED: 'post:engagement_updated',
  POST_CREATED: 'post:created',
  POST_DELETED: 'post:deleted',

  // One-to-One Voice & Video Calls
  CALL_INCOMING: 'call:incoming',
  CALL_RINGING: 'call:ringing',
  CALL_ACCEPTED: 'call:accepted',
  CALL_DECLINED: 'call:declined',
  CALL_CANCELLED: 'call:cancelled',
  CALL_MISSED: 'call:missed',
  CALL_BUSY: 'call:busy',
  CALL_CONNECTED: 'call:connected',
  CALL_ENDED: 'call:ended',
  CALL_HANDLED: 'call:handled',

  // Group Voice & Video Calls
  GROUP_CALL_JOIN_ROOM: 'group_call:join_room',
  GROUP_CALL_LEAVE_ROOM: 'group_call:leave_room',
  GROUP_CALL_INCOMING: 'group_call:incoming',
  GROUP_CALL_STARTED: 'group_call:started',
  GROUP_CALL_UPDATED: 'group_call:updated',
  GROUP_CALL_INVITED: 'group_call:invited',
  GROUP_CALL_PARTICIPANT_UPDATED: 'group_call:participant_updated',
  GROUP_CALL_MEDIA_STATE: 'group_call:media_state',
  GROUP_CALL_TYPE_UPGRADED: 'group_call:type_upgraded',
  GROUP_CALL_ENDED: 'group_call:ended',
  GROUP_CALL_HANDLED: 'group_call:handled',

  // Real-Time Admin Recommendation Analytics
  ADMIN_ANALYTICS_SUBSCRIBE: 'admin:analytics:subscribe',
  ADMIN_ANALYTICS_UNSUBSCRIBE: 'admin:analytics:unsubscribe',
  ADMIN_ANALYTICS_WATCH_USER: 'admin:analytics:watch_user',
  ADMIN_ANALYTICS_UNWATCH_USER: 'admin:analytics:unwatch_user',
  ADMIN_ANALYTICS_LIVE_METRICS: 'admin:analytics:live_metrics',
  ADMIN_ANALYTICS_EVENT_BATCH: 'admin:analytics:event_batch',
  ADMIN_ANALYTICS_BATCH_CREATED: 'admin:analytics:batch_created',
  ADMIN_ANALYTICS_PROFILE_UPDATED: 'admin:analytics:profile_updated',
  ADMIN_ANALYTICS_EXHAUSTION_ALERT: 'admin:analytics:exhaustion_alert',
  ADMIN_ANALYTICS_CONFIG_UPDATED: 'admin:analytics:config_updated',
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
  role?: string;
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
export type PostType = 'IMAGE' | 'VIDEO' | 'ALBUM' | 'TEXT' | 'POLL' | 'REEL' | 'LIVE';
export type PostMediaType = 'IMAGE' | 'VIDEO' | 'ALBUM';
export type PostVisibility = 'PUBLIC' | 'FOLLOWERS';
export type MediaProcessingStatus = 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED';
export type MediaAssetType = 'IMAGE' | 'VIDEO';
export type StorageUploadPurpose = 'avatar' | 'cover' | 'story' | 'post' | 'reel' | 'chat';
export type FeedTab = 'for-you' | 'following';
export type FeedTypeFilter = 'ALL' | 'MEDIA' | 'REEL' | 'TEXT' | 'POLL';
export type ProfilePostCategory = 'ALL' | 'VIDEO' | 'REEL' | 'POLL' | 'TEXT_POST' | 'LIVE';
export type ProfilePostSort = 'latest' | 'popular' | 'oldest';

export interface UserGridPostAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface UserGridPostMediaItem {
  id?: string;
  url: string;
  thumbnailUrl?: string | null;
  type: MediaAssetType;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  order?: number;
}

export interface UserGridPostItem {
  id: string;
  thumbUrl: string | null;
  type: PostType;
  mediaCount: number;
  likeCount: number;
  commentCount: number;
  shareCount?: number;
  viewCount?: number;
  createdAt: string;
  author?: UserGridPostAuthor;
  caption?: string | null;
  media?: UserGridPostMediaItem[];
  durationMs?: number | null;
  background?: { type?: string; value?: string; [key: string]: unknown } | null;
  processingStatus?: MediaProcessingStatus;
  poll?: PostPollDto | null;
  liveSession?: PostLiveSessionDto | null;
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

// Discover / People Search Item
export interface UserSearchItem extends FollowUserItem {
  isPrivate: boolean;
  followerCount: number;
}

// Discover / People Search Paginated Response
export interface UserSearchResponse {
  items: UserSearchItem[];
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
  followerCount?: number;
  followingCount?: number;
}

export interface FollowerCountUpdatedPayload {
  userId: string;
  username: string;
  followerCount: number;
}

export interface PostEngagementUpdatedPayload {
  postId: string;
  authorId: string;
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
  viewCount?: number;
  updatedAt: string;
}

export interface PostCreatedPayload {
  postId: string;
  authorId: string;
  postType: PostType;
  createdAt: string;
}

export interface PostDeletedPayload {
  postId: string;
  authorId: string;
  deletedAt: string;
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

export interface StoryMediaEditDto {
  offsetX: number;
  offsetY: number;
  zoom: number;
  rotation90: number;
  fineRotation: number;
  flipX: boolean;
  flipY: boolean;
  crop: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  cropPreset: '9:16' | '4:5' | '1:1' | '16:9' | 'free';
  fitMode: 'fill' | 'fit';
  fitBgType: 'blur' | 'solid';
  fitBgColor: string;
  trimStart?: number;
  trimEnd?: number;
  sourceDuration?: number;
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
  mediaEdit?: StoryMediaEditDto;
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
  isPrivate?: boolean;
  followerCount?: number;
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
  topics?: TopicDto[];
  hashtags?: string[];
  media: PostMediaDto[];
  textOverlays?: StoryTextOverlayDto[] | null;
  audio?: StoryAudioDto | null;
  background?: StoryBackgroundDto | null;
  durationMs?: number | null;
  processingStatus: MediaProcessingStatus;
  processingError?: string | null;
  poll?: PostPollDto | null;
  liveSession?: PostLiveSessionDto | null;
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
  topicIds?: string[];
  hashtags?: string[];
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

export interface PostLiveSessionDto {
  id: string;
  hostId: string;
  title?: string | null;
  status: LiveStatus;
  roomName: string;
  provider: string;
  thumbnailUrl?: string | null;
  playbackUrl?: string | null;
  recordingUrl?: string | null;
  viewerCount: number;
  peakViewerCount: number;
  startedAt: string;
  endedAt?: string | null;
}

export interface LiveSessionDto {
  id: string;
  hostId: string;
  postId?: string | null;
  host: LiveHostDto;
  title?: string | null;
  status: LiveStatus;
  roomName: string;
  provider: string;
  thumbnailUrl?: string | null;
  playbackUrl?: string | null;
  recordingUrl?: string | null;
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

// ==========================================
// ADMIN PANEL DTOs
// ==========================================

export type UserRole = 'user' | 'admin';

export interface AdminStatsDto {
  totalUsers: number;
  newUsersLast7Days: number;
  totalPosts: number;
  activeStories: number;
  activeLiveStreams: number;
  pendingReports: number;
  pendingVerifications: number;
}

export interface AdminPaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface AdminUserSummaryDto {
  id: string;
  name: string;
  username: string | null;
  image: string | null;
  isVerified: boolean;
}

export interface AdminUserDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  username: string | null;
  image: string | null;
  bio: string | null;
  isVerified: boolean;
  isPrivate: boolean;
  role: UserRole;
  followerCount: number;
  followingCount: number;
  postCount: number;
  createdAt: string;
  updatedAt: string;
}

export type AdminUsersListResponseDto = AdminPaginatedResponse<AdminUserDto>;

export interface AdminCreateUserDto {
  name: string;
  email: string;
  username?: string;
  bio?: string;
  role?: UserRole;
  isVerified?: boolean;
  isPrivate?: boolean;
}

export interface AdminUpdateUserDto {
  name?: string;
  username?: string;
  bio?: string | null;
  role?: UserRole;
  isVerified?: boolean;
  isPrivate?: boolean;
}

export interface AdminPostDto {
  id: string;
  authorId: string;
  author: AdminUserSummaryDto;
  type: PostType;
  visibility: PostVisibility;
  caption: string | null;
  thumbnailUrl: string | null;
  mediaCount: number;
  likeCount: number;
  commentCount: number;
  viewCount: number;
  processingStatus: MediaProcessingStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AdminPostsListResponseDto = AdminPaginatedResponse<AdminPostDto>;

export interface AdminUpdatePostDto {
  caption?: string | null;
  visibility?: PostVisibility;
}

export interface AdminStoryDto {
  id: string;
  userId: string;
  author: AdminUserSummaryDto;
  mediaUrl: string | null;
  mediaType: StoryMediaType;
  caption: string | null;
  viewCount: number;
  expiresAt: string;
  createdAt: string;
}

export type AdminStoriesListResponseDto = AdminPaginatedResponse<AdminStoryDto>;

export interface AdminVerificationItemDto {
  id: string;
  userId: string;
  user: AdminUserSummaryDto & { email: string };
  category: string;
  legalName: string;
  documentType: string;
  documentUrl: string;
  additionalInfo: string | null;
  status: VerificationStatusType;
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export type AdminVerificationsListResponseDto = AdminPaginatedResponse<AdminVerificationItemDto>;

export interface AdminLiveSessionDto {
  id: string;
  hostId: string;
  host: AdminUserSummaryDto;
  title: string | null;
  status: LiveStatus;
  roomName: string;
  provider: string;
  thumbnailUrl: string | null;
  viewerCount: number;
  peakViewerCount: number;
  startedAt: string;
  endedAt: string | null;
}

export type AdminLiveListResponseDto = AdminPaginatedResponse<AdminLiveSessionDto>;

// ==========================================
// GROUPS & GROUP MESSAGING DTOs
// ==========================================

export type GroupMemberRole = 'ADMIN' | 'MEMBER';

export type GroupMembershipStatus = 'JOINED' | 'NOT_JOINED' | 'REQUEST_PENDING';

export type GroupJoinRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface GroupJoinRequestDto {
  id: string;
  groupId: string;
  userId: string;
  status: GroupJoinRequestStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  user?: GroupUserPreviewDto;
}

export interface GroupUserPreviewDto {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  isOnline?: boolean;
}

export interface GroupMemberDto {
  id: string;
  groupId: string;
  userId: string;
  role: GroupMemberRole;
  joinedAt: string;
  user: GroupUserPreviewDto;
}

export interface GroupDto {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  isPrivate: boolean;
  creatorId: string;
  memberCount: number;
  isMember: boolean;
  membershipStatus?: GroupMembershipStatus;
  conversationId: string | null;
  conversationType?: 'GROUP';
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastMessageSenderId: string | null;
  hasUnread?: boolean;
  unreadCount?: number;
  lastReadAt?: string | null;
  lastReadMessageId?: string | null;
  createdAt: string;
  updatedAt: string;
  members?: GroupMemberDto[];
}

export interface CreateGroupDto {
  name: string;
  description?: string;
  imageUrl?: string | null;
  memberIds?: string[];
  isPrivate?: boolean;
}

export interface UpdateGroupDto {
  name?: string;
  description?: string | null;
  imageUrl?: string | null;
  isPrivate?: boolean;
}

export interface GroupMessageDto {
  id: string;
  groupId: string;
  conversationId: string;
  senderId: string;
  sender: GroupUserPreviewDto;
  type: ChatMessageType;
  text: string;
  attachments: ChatAttachmentDto[];
  poll?: ChatPollDto | null;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
  sharedPost?: SharedPostPreviewDto | null;
  callId?: string | null;
  call?: CallDto | null;
  groupCallId?: string | null;
  groupCall?: GroupCallDto | null;
  time: string;
  createdAt: string;
}

export interface GroupListResponseDto {
  items: GroupDto[];
  total: number;
  nextCursor?: string | null;
  hasMore?: boolean;
}

// ==========================================
// CHAT ATTACHMENTS, VOICE & POLLS DTOs
// ==========================================

export type ChatMessageType =
  | 'TEXT'
  | 'IMAGE'
  | 'VIDEO'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'VOICE'
  | 'POLL'
  | 'LOCATION'
  | 'SHARED_POST'
  | 'CALL';

export type CallType = 'VOICE' | 'VIDEO';

export type CallStatus =
  | 'INITIATING'
  | 'RINGING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DECLINED'
  | 'MISSED'
  | 'CANCELLED'
  | 'ENDED'
  | 'FAILED'
  | 'BUSY';

export interface CallUserPreviewDto {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
}

export interface CallDto {
  id: string;
  conversationId: string;
  callerId: string;
  recipientId: string;
  type: CallType;
  status: CallStatus;
  roomName: string;
  provider: string;
  endReason?: string | null;
  startedAt: string;
  answeredAt?: string | null;
  endedAt?: string | null;
  durationSec?: number | null;
  createdAt: string;
  caller: CallUserPreviewDto;
  recipient: CallUserPreviewDto;
}

export interface CallTokenResponseDto {
  provider: string;
  livekitUrl: string | null;
  token: string | null;
}

export interface InitiateCallResponseDto {
  call: CallDto;
  livekitUrl: string | null;
  token: string | null;
  provider: string;
  offline?: boolean;
  busy?: boolean;
}

export interface AcceptCallResponseDto {
  call: CallDto;
  livekitUrl: string | null;
  token: string | null;
  provider: string;
}

export interface CallHandledPayload {
  callId: string;
  action: 'accepted' | 'declined' | 'cancelled' | 'ended';
}

// ==========================================
// GROUP VOICE & VIDEO CALLS DTOs
// ==========================================

export type GroupCallStatus = 'RINGING' | 'ACTIVE' | 'ENDED';

export type CallParticipantStatus =
  | 'INVITED'
  | 'RINGING'
  | 'JOINED'
  | 'DECLINED'
  | 'LEFT'
  | 'DISCONNECTED'
  | 'MISSED';

export interface GroupCallGroupPreviewDto {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface GroupCallParticipantDto {
  id: string;
  callId: string;
  userId: string;
  status: CallParticipantStatus;
  invitedById?: string | null;
  isMuted: boolean;
  isCameraOn: boolean;
  invitedAt: string;
  respondedAt?: string | null;
  joinedAt?: string | null;
  leftAt?: string | null;
  user: CallUserPreviewDto;
}

export interface GroupCallDto {
  id: string;
  groupId: string;
  conversationId: string;
  initiatorId: string;
  type: CallType;
  status: GroupCallStatus;
  roomName: string;
  provider: string;
  endReason?: string | null;
  startedAt: string;
  activatedAt?: string | null;
  endedAt?: string | null;
  durationSec?: number | null;
  createdAt: string;
  group: GroupCallGroupPreviewDto;
  initiator: CallUserPreviewDto;
  participants: GroupCallParticipantDto[];
  activeParticipantCount: number;
}

export interface InitiateGroupCallResponseDto {
  call: GroupCallDto;
  livekitUrl: string | null;
  token: string | null;
  provider: string;
  skippedInviteeIds: string[];
}

export interface JoinGroupCallResponseDto {
  call: GroupCallDto;
  livekitUrl: string | null;
  token: string | null;
  provider: string;
}

export interface GroupCallTokenResponseDto {
  provider: string;
  livekitUrl: string | null;
  token: string | null;
}

export interface InviteGroupCallMembersResponseDto {
  call: GroupCallDto;
  invitedIds: string[];
  skippedIds: string[];
}

export interface GroupCallHistoryResponseDto {
  items: GroupCallDto[];
  nextCursor?: string | null;
}

export interface GroupCallIncomingPayload {
  call: GroupCallDto;
  group: GroupCallGroupPreviewDto;
  caller: CallUserPreviewDto;
  participantCount: number;
}

export interface GroupCallStartedPayload {
  groupId: string;
  callId: string;
  type: CallType;
  status: GroupCallStatus;
  initiator: CallUserPreviewDto;
  activeParticipantCount: number;
  startedAt: string;
}

export interface GroupCallUpdatedPayload {
  groupId: string;
  callId: string;
  type: CallType;
  status: GroupCallStatus;
  activeParticipantCount: number;
}

export interface GroupCallParticipantUpdatedPayload {
  callId: string;
  groupId: string;
  participant: GroupCallParticipantDto;
  activeParticipantCount: number;
}

export interface GroupCallMediaStatePayload {
  callId: string;
  userId: string;
  isMuted?: boolean;
  isCameraOn?: boolean;
}

export interface GroupCallTypeUpgradedPayload {
  callId: string;
  groupId: string;
  type: 'VIDEO';
  upgradedByUserId: string;
}

export interface GroupCallEndedPayload {
  callId: string;
  groupId: string;
  status: 'ENDED';
  endReason?: string | null;
  endedAt: string;
  durationSec?: number | null;
  endedByUserId?: string | null;
}

export interface GroupCallHandledPayload {
  callId: string;
  action: 'accepted' | 'declined' | 'left' | 'ended';
  deviceId?: string | null;
}

export type SharedPostUnavailableReason =
  | 'DELETED'
  | 'PRIVATE'
  | 'BLOCKED'
  | 'PROCESSING'
  | 'NOT_FOUND';

export interface SharedPostPreviewDto {
  id: string;
  available: boolean;
  unavailableReason?: SharedPostUnavailableReason;
  type?: PostType;
  caption?: string | null;
  thumbnailUrl?: string | null;
  mediaUrl?: string | null;
  mediaType?: MediaAssetType | null;
  mediaCount?: number;
  author?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    isVerified: boolean;
  };
  createdAt?: string;
}

export interface ChatLocationDto {
  latitude: number;
  longitude: number;
  label?: string | null;
  address?: string | null;
}

export interface ChatAttachmentDto {
  id: string;
  storageKey: string;
  url: string;
  downloadUrl?: string;
  thumbnailUrl?: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  waveform?: number[] | null;
  uploadStatus: string;
  order: number;
}

export interface ChatAttachmentInputDto {
  storageKey: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  thumbnailKey?: string | null;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  waveform?: number[] | null;
  order?: number;
}

export interface ChatPollOptionDto {
  id: string;
  text: string;
  order: number;
  voteCount: number;
  percentage: number;
}

export interface ChatPollDto {
  id: string;
  directMessageId?: string | null;
  groupMessageId?: string | null;
  question: string;
  allowMultiple: boolean;
  showResults: boolean;
  allowVoteChange: boolean;
  totalVotes: number;
  totalVoters: number;
  expiresAt?: string | null;
  options: ChatPollOptionDto[];
  userVotedOptionIds: string[];
}

export interface CreateChatPollInputDto {
  question: string;
  options: string[];
  allowMultiple?: boolean;
  showResults?: boolean;
  allowVoteChange?: boolean;
  expiresInHours?: number | null;
}

export interface SendChatMessagePayload {
  type?: ChatMessageType;
  text?: string;
  attachments?: ChatAttachmentInputDto[];
  poll?: CreateChatPollInputDto;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
}

export interface ShareContentToChatPayload {
  postId: string;
  conversationIds: string[];
  text?: string;
  attachments?: ChatAttachmentInputDto[];
  poll?: CreateChatPollInputDto;
  location?: ChatLocationDto | null;
}

export interface ShareContentToChatResultDto {
  postId: string;
  shareCount: number;
  sent: DirectMessageDto[];
  failed: Array<{
    conversationId: string;
    code: string;
    message: string;
  }>;
}

export interface VoteChatPollPayload {
  optionIds: string[];
}

export interface ChatPollUpdatedPayload {
  pollId: string;
  directMessageId?: string | null;
  groupMessageId?: string | null;
  conversationId: string;
  groupId?: string | null;
  poll: Omit<ChatPollDto, 'userVotedOptionIds'>;
}

export interface DirectMessageDto {
  id: string;
  conversationId: string;
  pairKey: string;
  senderId: string;
  type: ChatMessageType;
  text: string;
  attachments: ChatAttachmentDto[];
  poll?: ChatPollDto | null;
  location?: ChatLocationDto | null;
  sharedPostId?: string | null;
  sharedPost?: SharedPostPreviewDto | null;
  callId?: string | null;
  call?: CallDto | null;
  groupCallId?: string | null;
  groupCall?: GroupCallDto | null;
  time: string;
  createdAt: string;
}

// ==========================================
// UNREAD TRACKING & READ RECEIPT DTOs
// ==========================================

export interface MarkConversationReadPayload {
  upTo?: string;
  lastMessageId?: string;
}

export interface MarkConversationReadResponseDto {
  conversationId: string;
  pairKey?: string;
  groupId?: string;
  type: 'DIRECT' | 'GROUP';
  lastReadAt: string;
  lastReadMessageId: string | null;
  unreadCount: number;
  hasUnread: boolean;
}

export interface MarkAllReadResponseDto {
  markedDirectCount: number;
  markedGroupCount: number;
  readAt: string;
}

export interface ChatReadSocketPayload {
  conversationId: string;
  pairKey: string;
  userId: string;
  lastReadAt: string;
  lastReadMessageId: string | null;
  unreadCount: number;
  hasUnread: boolean;
}

export interface GroupReadSocketPayload {
  groupId: string;
  conversationId: string;
  userId: string;
  lastReadAt: string;
  lastReadMessageId: string | null;
  unreadCount: number;
  hasUnread: boolean;
}

export interface ChatReadAllSocketPayload {
  userId: string;
  readAt: string;
}

// ==========================================
// TOPICS, HASHTAGS & RECOMMENDATIONS (Phase 1)
// ==========================================

export interface TopicDto {
  id: string;
  slug: string;
  name: string;
  isSystem?: boolean;
  sortOrder: number;
}

export interface HashtagDto {
  id: string;
  tag: string;
  postCount: number;
}

// ==========================================
// NOT INTERESTED & SUGGESTED ACCOUNTS (Phase 2)
// ==========================================

export type SuggestionReason = 'mutual_friends' | 'shared_interests' | 'popular';

export interface SuggestedAccountDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isVerified: boolean;
  isPrivate: boolean;
  followerCount: number;
  reason: SuggestionReason;
  mutualCount: number;
  sharedTopics: string[];
  isFollowing: boolean;
}

// ==========================================
// BEHAVIOUR TRACKING / EVENTS (Real-Time Upgrade)
// ==========================================

export type FeedSurface = 'HOME' | 'REELS' | 'PROFILE' | 'SEARCH';

export type ImpressionOutcome =
  | 'RECOMMENDED'
  | 'DISPLAYED'
  | 'WATCHED'
  | 'COMPLETED'
  | 'SKIPPED';

export type PoolExhaustionLevel =
  | 'NONE'
  | 'BUFFER_LOW'
  | 'CANDIDATE_POOL_LOW'
  | 'GLOBAL_EXHAUSTED';

export type ExhaustionType =
  | 'NONE'
  | 'RELATED_CONTENT_FINISHED'
  | 'RELATED_REELS_FINISHED'
  | 'CANDIDATE_POOL_EXHAUSTED'
  | 'ALL_CONTENT_FINISHED';

export type ExhaustionContinueStatus = 'LOADED' | 'EMPTY' | 'FAILED';

export interface ExhaustedTopicInfoDto {
  id: string;
  slug: string;
  name: string;
  available: number;
  remaining: number;
}

export interface ExhaustionInfoDto {
  type: ExhaustionType;
  level: PoolExhaustionLevel;
  surface: 'HOME' | 'REELS';
  feedType: FeedTypeFilter;
  batchId: string | null;
  message: string;
  detail?: string | null;
  exhaustedTopics: ExhaustedTopicInfoDto[];
  lowTopics?: ExhaustedTopicInfoDto[];
  exhaustedHashtags: string[];
  remainingRelatedCount: number;
  remainingPoolCount: number;
  remainingEligibleCount: number;
  canContinueWithRemaining: boolean;
}

export interface ExhaustionAlertRecordDto {
  id: string;
  batchId: string | null;
  userId: string;
  username: string;
  surface: 'HOME' | 'REELS' | string;
  feedType: string;
  exhaustionLevel: PoolExhaustionLevel | string;
  exhaustionType: ExhaustionType;
  exhaustionMessage: string;
  exhaustedCategory: string | null;
  relatedExhausted: boolean;
  exhaustedTopics: ExhaustedTopicInfoDto[];
  lowTopics: ExhaustedTopicInfoDto[];
  exhaustedHashtags: string[];
  remainingCount: number;
  remainingEligibleCount: number;
  expandedCount: number;
  continuedAt: string | null;
  continuedStatus: ExhaustionContinueStatus | null;
  loadedAfterContinueCount: number | null;
  continuedByBatchId: string | null;
  ts: string;
  isLive?: boolean;
}

export interface ExhaustionSummaryStatsDto {
  totalEvents: number;
  bySurface: {
    HOME: number;
    REELS: number;
  };
  byType: Record<ExhaustionType, number>;
  topCategories: Array<{ category: string; count: number }>;
  continuedCount: number;
  continueRatePct: number;
  loadedSuccessCount: number;
  loadedSuccessRatePct: number;
  emptyAfterContinueCount: number;
  failedAfterContinueCount: number;
}

export interface ExhaustionAlertsResponseDto {
  items: ExhaustionAlertRecordDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
  summary: ExhaustionSummaryStatsDto;
}

export interface DynamicFeedResponseDto extends FeedResponseDto {
  batchId: string | null;
  exhaustionLevel: PoolExhaustionLevel;
  exhaustion: ExhaustionInfoDto;
  configId: string;
  configVersion: number;
}

export type RecommendationConfigId = 'home' | 'reels' | 'default';

export type BatchTriggerReason =
  | 'INITIAL'
  | 'PAGINATION'
  | 'INTEREST_SHIFT'
  | 'EXHAUSTION_EXPAND';

export type UserEventType =
  | 'IMPRESSION'
  | 'PLAYBACK_START'
  | 'WATCH_PROGRESS'
  | 'COMPLETION'
  | 'REPLAY'
  | 'QUICK_SKIP'
  | 'VIDEO_PAUSE'
  | 'VIDEO_RESUME'
  | 'MUTE_TOGGLE'
  | 'SHARE'
  | 'NOT_INTERESTED'
  | 'REPORT_CONTENT'
  | 'FOLLOW_FROM_POST'
  | 'UNFOLLOW'
  | 'LIKE'
  | 'UNLIKE'
  | 'SAVE'
  | 'UNSAVE'
  | 'COMMENT'
  | 'COMMENT_DELETE'
  | 'PROFILE_VIEW'
  | 'HASHTAG_CLICK'
  | 'TOPIC_CLICK'
  | 'SEARCH_QUERY'
  | 'SEARCH_RESULT_CLICK'
  | 'SESSION_START'
  | 'SESSION_END';

export type ClientUserEventType = Exclude<
  UserEventType,
  'LIKE' | 'UNLIKE' | 'SAVE' | 'UNSAVE' | 'COMMENT' | 'COMMENT_DELETE'
>;

export interface TrackEventItemDto {
  eventId: string;
  postId?: string | null;
  type: ClientUserEventType;
  watchPct?: number | null;
  watchDurationMs?: number | null;
  activeDurationMs?: number | null;
  replayCount?: number | null;
  feedSurface?: FeedSurface | null;
  targetEntityId?: string | null;
  metadata?: Record<string, unknown> | null;
  sourceTab?: string | null;
  sessionId?: string | null;
  createdAt?: string;
}

export interface VideoWatchSessionUpdateDto {
  watchSessionId: string;
  postId: string;
  sessionId?: string | null;
  feedSurface: FeedSurface;
  batchId?: string | null;
  videoDurationMs: number;
  totalWatchMs: number;
  activeWatchMs: number;
  backgroundPlayMs?: number;
  maxPositionMs: number;
  completionPct: number;
  completed: boolean;
  replayCount: number;
  skipped: boolean;
  timeToScrollMs?: number | null;
  pauseCount: number;
  resumeCount: number;
  wasMuted: boolean;
  muteToggles: number;
  wasVisible: boolean;
  startedAt?: string;
  endedAt?: string | null;
}

export interface TrackEventsBatchDto {
  events: TrackEventItemDto[];
  watchSessions?: VideoWatchSessionUpdateDto[];
}

export interface TrackEventsResponseDto {
  accepted: number;
  deduplicated: number;
  rejected: number;
  watchSessionsUpserted?: number;
  shouldRerank?: boolean;
}

export interface SessionStartDto {
  clientSessionId: string;
  surface?: FeedSurface;
  deviceInfo?: Record<string, unknown>;
}

export interface SessionHeartbeatDto {
  clientSessionId: string;
  activeDurationMs: number;
  totalDurationMs: number;
  homeFeedMs?: number;
  reelsFeedMs?: number;
  videoWatchMs?: number;
  currentSurface?: FeedSurface | null;
  currentPostId?: string | null;
  videosDisplayed?: number;
  videosWatched?: number;
  videosSkipped?: number;
  interactionsCount?: number;
}

export interface SessionEndDto extends SessionHeartbeatDto {
  endedAt?: string;
}

export interface DynamicFeedRequestDto {
  tab?: 'for-you' | 'following';
  type?: 'ALL' | 'MEDIA' | 'REEL' | 'TEXT' | 'POLL';
  surface?: 'HOME' | 'REELS';
  limit?: number;
  sessionId?: string | null;
  excludePostIds?: string[];
  triggerReason?: BatchTriggerReason;
  batchIndex?: number;
  includeRemaining?: boolean;
  includeSeen?: boolean;
  exhaustionBatchId?: string | null;
}

export interface ClearActivityHistoryResponseDto {
  deletedEvents: number;
  clearedAt: string;
}

// ==========================================
// PERSONALIZED RANKING & CONFIG (Phase 4)
// ==========================================

export interface RecommendationWeightsConfigDto {
  eventWeights: {
    watchOver50: number;
    completion: number;
    replay?: number;
    like: number;
    unlike?: number;
    comment: number;
    save: number;
    unsave?: number;
    share: number;
    followFromPost?: number;
    unfollow?: number;
    profileView?: number;
    hashtagClick?: number;
    topicClick?: number;
    searchClick?: number;
    quickSkip: number;
    notInterested: number;
    reportContent?: number;
  };
  rankingWeights: {
    interestMatch: number;
    hashtagMatch?: number;
    authorAffinity: number;
    recency: number;
    engagementRate: number;
    isFollowing: number;
    negativePenalty?: number;
  };
  halfLifeDays: number;
  recencyHalfLifeHours?: number;
  shortTermWeight?: number;
  shortTermHalfLifeMinutes?: number;
  maxPerAuthorPerPage: number;
  explorationRatio: number;
  candidatePoolSize: number;
  rerankThreshold?: number;
  rerankDebounceMs?: number;
}

export interface ScoreBreakdownDto {
  interestMatch: number;
  hashtagMatch?: number;
  authorAffinity: number;
  recency: number;
  engagementRate: number;
  isFollowing: number;
  negativePenalty?: number;
  totalScore: number;
}

export interface RecommendationConfigResponseDto {
  id: string;
  version?: number;
  config: RecommendationWeightsConfigDto;
  updatedBy: string | null;
  updatedAt: string;
}







