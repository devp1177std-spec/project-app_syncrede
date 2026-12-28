import {
  ApiResponse,
  UserProfile,
  UsernameCheckResponse,
  PresignedUrlResponse,
  UserProfileResponse,
  UserGridPostsResponse,
  ProfilePostCategory,
  ProfilePostSort,
  FollowListResponse,
  UserSearchResponse,
  FollowActionResult,
  UserStoryGroupDto,
  StoryDto,
  CreateStoryDto,
  UpdateStoryDto,
  StoryPollDto,
  StoryViewUserDto,
  OnboardingStateResponse,
  ProfileLinkDto,
  ProfileCompletenessDto,
  BusinessDetailsDto,
  FeedPostDto,
  CreatePostDto,
  PostCommentDto,
  PostCommentsResponseDto,
  CreatePostCommentDto,
  PostPollDto,
  StorageUploadPurpose,
  FeedResponseDto,
  FeedTab,
  FeedTypeFilter,
  LiveSessionDto,
  LiveCommentDto,
  LiveTokenResponseDto,
  StartLiveResponseDto,
  CreateReportDto,
  ReportDto,
  ReportsListResponseDto,
  ReportStatus,
  ReportModerationAction,
  AdminStatsDto,
  AdminUserDto,
  AdminUsersListResponseDto,
  AdminCreateUserDto,
  AdminUpdateUserDto,
  AdminPostDto,
  AdminPostsListResponseDto,
  AdminUpdatePostDto,
  AdminStoriesListResponseDto,
  AdminVerificationsListResponseDto,
  AdminLiveListResponseDto,
  PostType,
  VerificationStatusType,
  LiveStatus,
  UserRole,
  VerificationRequestResponse,
  GroupDto,
  GroupJoinRequestDto,
  GroupListResponseDto,
  CreateGroupDto,
  UpdateGroupDto,
  GroupMemberRole,
  GroupMessageDto,
  ChatPollDto,
  MarkAllReadResponseDto,
  MarkConversationReadPayload,
  MarkConversationReadResponseDto,
  SendChatMessagePayload,
  ShareContentToChatPayload,
  ShareContentToChatResultDto,
  UploadedMediaResponse,
  AcceptCallResponseDto,
  CallDto,
  CallTokenResponseDto,
  CallType,
  InitiateCallResponseDto,
  GroupCallDto,
  GroupCallHistoryResponseDto,
  GroupCallTokenResponseDto,
  InitiateGroupCallResponseDto,
  InviteGroupCallMembersResponseDto,
  JoinGroupCallResponseDto,
  TopicDto,
  SuggestedAccountDto,
  TrackEventItemDto,
  TrackEventsResponseDto,
  VideoWatchSessionUpdateDto,
  SessionStartDto,
  SessionHeartbeatDto,
  SessionEndDto,
  DynamicFeedRequestDto,
  DynamicFeedResponseDto,
  PoolExhaustionLevel,
  ClearActivityHistoryResponseDto,
} from '@social/types';
import {
  OnboardingProfileInput,
  isReservedUsername,
  normalizeUsername,
  USERNAME_REGEX,
} from '@social/validation';
import { auth } from '@/lib/firebase/client';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Resolves the API base URL for both server-side and browser callers.
 * When accessed from a non-localhost origin (e.g. a phone browser on LAN or a tunnel)
 * and NEXT_PUBLIC_API_URL is unset or points to localhost, returns '' so requests
 * route through same-origin Next.js `/api/*` rewrites instead of failing against the phone's loopback.
 */
export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();

  if (typeof window === 'undefined') {
    return (process.env.API_URL?.trim() || configured || 'http://localhost:4000').replace(/\/$/, '');
  }

  const currentHost = window.location.hostname.toLowerCase();
  const isBrowserLoopback = LOOPBACK_HOSTS.has(currentHost);

  if (!configured || isLoopbackUrl(configured)) {
    if (!isBrowserLoopback) {
      return '';
    }
    return (configured || 'http://localhost:4000').replace(/\/$/, '');
  }

  return configured.replace(/\/$/, '');
}

function buildApiUrl(endpoint: string): string {
  const cleanBase = getApiBaseUrl();
  const cleanEndpoint = endpoint.replace(/^\//, '');
  return cleanBase ? `${cleanBase}/${cleanEndpoint}` : `/${cleanEndpoint}`;
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('social_auth_token');
}

export function setAuthToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem('social_auth_token', token);
  } else {
    localStorage.removeItem('social_auth_token');
  }
}

export async function fetchApi<T = unknown>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const url = buildApiUrl(endpoint);

  try {
    let token: string | null = null;
    if (typeof window !== 'undefined') {
      if (!auth.currentUser && typeof auth.authStateReady === 'function') {
        try {
          await auth.authStateReady();
        } catch {
          // ignore error waiting for auth state ready
        }
      }

      if (auth.currentUser) {
        try {
          // Automatically fetch valid ID token from Firebase (or silently refreshes if expiring)
          token = await auth.currentUser.getIdToken(false);
          setAuthToken(token);
        } catch {
          setAuthToken(null);
          token = null;
        }
      }
    }

    let res = await fetch(url, {
      cache: options.cache ?? 'no-store',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      credentials: 'include',
    });

    // If 401 Unauthorized occurs, force-refresh the ID token once and retry
    if (res.status === 401 && typeof window !== 'undefined' && auth.currentUser) {
      try {
        const freshToken = await auth.currentUser.getIdToken(true);
        setAuthToken(freshToken);
        res = await fetch(url, {
          cache: options.cache ?? 'no-store',
          ...options,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${freshToken}`,
            ...options.headers,
          },
          credentials: 'include',
        });
      } catch {
        // Force refresh failed, reset token
        setAuthToken(null);
      }
    }

    const data = await res.json();
    return data as ApiResponse<T>;
  } catch (error) {
    return {
      success: false,
      error: {
        code: 'NETWORK_ERROR',
        message: error instanceof Error ? error.message : 'Unknown network error',
      },
    };
  }
}

export const apiClient = {
  users: {
    async checkUsername(
      username: string,
      signal?: AbortSignal,
    ): Promise<UsernameCheckResponse> {
      const cleanUsername = normalizeUsername(username);
      if (
        !cleanUsername ||
        cleanUsername.length < 3 ||
        cleanUsername.length > 30 ||
        !USERNAME_REGEX.test(cleanUsername)
      ) {
        return { available: false, reason: 'INVALID' };
      }

      try {
        let token: string | null = null;
        if (typeof window !== 'undefined' && auth.currentUser) {
          try {
            token = await auth.currentUser.getIdToken(false);
          } catch {
            token = null;
          }
        }

        const res = await fetch(
          buildApiUrl(`api/users/check-username?u=${encodeURIComponent(cleanUsername)}`),
          {
            credentials: 'include',
            signal,
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          },
        );
        if (res.ok) {
          const json = await res.json();
          if (json && typeof json.available === 'boolean') {
            return json;
          }
          if (json?.data && typeof json.data.available === 'boolean') {
            return json.data;
          }
        }
      } catch (e: any) {
        if (e?.name === 'AbortError') {
          throw e;
        }
        console.warn('Backend check-username unreachable, using local validation:', e);
      }

      // Check reserved usernames locally if backend is unavailable or offline
      const isReserved = isReservedUsername(cleanUsername);
      return {
        available: !isReserved,
        reason: isReserved ? 'RESERVED' : 'AVAILABLE',
        suggestions: isReserved
          ? [`${cleanUsername}_m`, `${cleanUsername}_1`, `${cleanUsername}_studio`]
          : [],
      };
    },

    async updateProfile(data: OnboardingProfileInput): Promise<ApiResponse<UserProfile>> {
      return fetchApi<UserProfile>('api/users/me/profile', {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async getOnboarding(): Promise<ApiResponse<OnboardingStateResponse>> {
      return fetchApi<OnboardingStateResponse>('api/users/me/onboarding');
    },

    async completeOnboarding(): Promise<ApiResponse<UserProfileResponse>> {
      return fetchApi<UserProfileResponse>('api/users/me/onboarding/complete', {
        method: 'POST',
      });
    },

    async skipOnboarding(): Promise<ApiResponse<{ status: 'SKIPPED' }>> {
      return fetchApi<{ status: 'SKIPPED' }>('api/users/me/onboarding/skip', {
        method: 'POST',
      });
    },

    async replaceLinks(
      links: ProfileLinkDto[],
    ): Promise<ApiResponse<{ links: ProfileLinkDto[]; completeness: ProfileCompletenessDto }>> {
      return fetchApi<{ links: ProfileLinkDto[]; completeness: ProfileCompletenessDto }>(
        'api/users/me/links',
        {
          method: 'PUT',
          body: JSON.stringify({ links }),
        },
      );
    },

    async upsertBusinessDetails(
      details: BusinessDetailsDto,
    ): Promise<ApiResponse<{ businessDetails: BusinessDetailsDto; completeness: ProfileCompletenessDto }>> {
      return fetchApi<{ businessDetails: BusinessDetailsDto; completeness: ProfileCompletenessDto }>(
        'api/users/me/business',
        {
          method: 'PUT',
          body: JSON.stringify(details),
        },
      );
    },

    async getMe(): Promise<ApiResponse<UserProfileResponse>> {
      return fetchApi<UserProfileResponse>('api/users/me');
    },

    async getProfile(username: string): Promise<ApiResponse<UserProfileResponse>> {
      return fetchApi<UserProfileResponse>(`api/users/${encodeURIComponent(username)}`);
    },

    async getUserPosts(
      username: string,
      query: {
        type?: ProfilePostCategory;
        sort?: ProfilePostSort | 'old';
        cursor?: string;
        limit?: number;
      } = {},
    ): Promise<ApiResponse<UserGridPostsResponse>> {
      const params = new URLSearchParams();
      if (query.type) params.set('type', query.type);
      if (query.sort) params.set('sort', query.sort);
      if (query.cursor) params.set('cursor', query.cursor);
      if (query.limit) params.set('limit', String(query.limit));
      const queryString = params.toString();
      const endpoint = `api/users/${encodeURIComponent(username)}/posts${queryString ? `?${queryString}` : ''}`;
      return fetchApi<UserGridPostsResponse>(endpoint);
    },

    async search(
      query: { q?: string; cursor?: string; limit?: number } = {},
      signal?: AbortSignal,
    ): Promise<ApiResponse<UserSearchResponse>> {
      const params = new URLSearchParams();
      if (query.q?.trim()) params.set('q', query.q.trim());
      if (query.cursor) params.set('cursor', query.cursor);
      if (query.limit) params.set('limit', String(query.limit));
      const queryString = params.toString();
      const endpoint = `api/users/search${queryString ? `?${queryString}` : ''}`;
      return fetchApi<UserSearchResponse>(endpoint, { signal });
    },

    async getFollowing(
      username: string,
      query: { cursor?: string; limit?: number } = {},
    ): Promise<ApiResponse<FollowListResponse>> {
      const params = new URLSearchParams();
      if (query.cursor) params.set('cursor', query.cursor);
      if (query.limit) params.set('limit', String(query.limit));
      const queryString = params.toString();
      const endpoint = `api/users/${encodeURIComponent(username)}/following${queryString ? `?${queryString}` : ''}`;
      return fetchApi<FollowListResponse>(endpoint);
    },

    async follow(username: string): Promise<ApiResponse<FollowActionResult>> {
      return fetchApi<FollowActionResult>(`api/users/${encodeURIComponent(username)}/follow`, {
        method: 'POST',
      });
    },

    async unfollow(username: string): Promise<ApiResponse<FollowActionResult>> {
      return fetchApi<FollowActionResult>(`api/users/${encodeURIComponent(username)}/follow`, {
        method: 'DELETE',
      });
    },

    async block(username: string): Promise<ApiResponse<{ isBlocked: boolean }>> {
      return fetchApi<{ isBlocked: boolean }>(`api/users/${encodeURIComponent(username)}/block`, {
        method: 'POST',
      });
    },

    async mute(username: string): Promise<ApiResponse<{ isMuted: boolean }>> {
      return fetchApi<{ isMuted: boolean }>(`api/users/${encodeURIComponent(username)}/mute`, {
        method: 'POST',
      });
    },
  },

  storage: {
    async uploadChatFile(
      fileBlob: Blob,
      filename: string,
      onProgress?: (percent: number) => void,
    ): Promise<ApiResponse<UploadedMediaResponse>> {
      const url = buildApiUrl('api/storage/upload?purpose=chat');
      const formData = new FormData();
      formData.append('file', fileBlob, filename);

      let token: string | null = null;
      if (typeof window !== 'undefined' && auth.currentUser) {
        try {
          token = await auth.currentUser.getIdToken(false);
          setAuthToken(token);
        } catch {
          token = null;
        }
      }

      return new Promise<ApiResponse<UploadedMediaResponse>>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.withCredentials = true;
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && onProgress) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText);
            resolve(parsed as ApiResponse<UploadedMediaResponse>);
          } catch {
            resolve({
              success: false,
              error: { code: 'UPLOAD_FAILED', message: `Upload failed (${xhr.status})` },
            });
          }
        };
        xhr.onerror = () => {
          resolve({
            success: false,
            error: { code: 'NETWORK_ERROR', message: 'Network error during file upload' },
          });
        };
        xhr.send(formData);
      });
    },

    async getPresignedUrl(
      filename: string,
      contentType: string,
    ): Promise<ApiResponse<PresignedUrlResponse>> {
      return fetchApi<PresignedUrlResponse>('api/storage/presigned-url', {
        method: 'POST',
        body: JSON.stringify({ filename, contentType }),
      });
    },

    async uploadToPresignedUrl(
      uploadUrl: string,
      fileBlob: Blob,
      contentType: string,
    ): Promise<boolean> {
      try {
        const res = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
          },
          body: fileBlob,
        });
        return res.ok;
      } catch (e: any) {
        console.warn('[Storage] Presigned URL upload unreachable, attempting direct fallback:', e?.message || e);
        return false;
      }
    },

    async uploadDirect(
      fileBlob: Blob,
      filename: string,
    ): Promise<ApiResponse<{ publicUrl: string; fileKey: string }>> {
      const rawType = (fileBlob.type || '').split(';')[0]?.trim().toLowerCase() || '';
      const normalizedType = rawType === 'video/x-matroska' ? 'video/webm' : rawType;
      const uploadBlob =
        normalizedType && fileBlob.type !== normalizedType
          ? new Blob([fileBlob], { type: normalizedType })
          : fileBlob;

      const formData = new FormData();
      formData.append('file', uploadBlob, filename);

      const url = buildApiUrl('api/storage/upload');

      try {
        let token: string | null = null;
        if (typeof window !== 'undefined' && auth.currentUser) {
          try {
            token = await auth.currentUser.getIdToken(false);
          } catch {
            token = null;
          }
        }

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: formData,
          credentials: 'include',
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          return {
            success: false,
            error: {
              code: 'UPLOAD_FAILED',
              message: errData?.error?.message || 'Direct upload failed',
            },
          };
        }

        const json = await res.json();
        return json;
      } catch (err: any) {
        return {
          success: false,
          error: {
            code: 'NETWORK_ERROR',
            message: err?.message || 'Direct upload network failure',
          },
        };
      }
    },

    async uploadFile(
      fileBlob: Blob,
      filename: string,
      contentType: string,
      onProgress?: (percentage: number) => void,
      purpose?: StorageUploadPurpose,
    ): Promise<{
      success: boolean;
      publicUrl?: string;
      fileKey?: string;
      filePath?: string;
      size?: number;
      mimetype?: string;
      error?: string;
    }> {
      const rawType = (contentType || fileBlob.type || '').split(';')[0]?.trim().toLowerCase() || '';
      const normalizedType = rawType === 'video/x-matroska' ? 'video/webm' : rawType;
      const uploadBlob =
        normalizedType && fileBlob.type !== normalizedType
          ? new Blob([fileBlob], { type: normalizedType })
          : fileBlob;

      const formData = new FormData();
      formData.append('file', uploadBlob, filename);

      const query = purpose ? `?purpose=${encodeURIComponent(purpose)}` : '';
      const url = buildApiUrl(`api/storage/upload${query}`);

      return new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.withCredentials = true;

        if (xhr.upload && onProgress) {
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
              const percent = Math.round((event.loaded / event.total) * 100);
              onProgress(percent);
            }
          };
        }

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300 && json.success && json.data) {
              resolve({
                success: true,
                publicUrl: json.data.publicUrl,
                fileKey: json.data.fileKey,
                filePath: json.data.filePath,
                size: json.data.size,
                mimetype: json.data.mimetype,
              });
            } else {
              resolve({
                success: false,
                error: json?.error?.message || 'Upload failed',
              });
            }
          } catch {
            resolve({
              success: false,
              error: 'Invalid response from storage service',
            });
          }
        };

        xhr.onerror = () => {
          resolve({
            success: false,
            error: 'Network connection failure during upload',
          });
        };

        if (typeof window !== 'undefined' && auth.currentUser) {
          auth.currentUser
            .getIdToken(false)
            .then((token) => {
              if (token) {
                xhr.setRequestHeader('Authorization', `Bearer ${token}`);
              }
              xhr.send(formData);
            })
            .catch(() => {
              xhr.send(formData);
            });
        } else {
          xhr.send(formData);
        }
      });
    },
  },

  health: {
    async check(): Promise<ApiResponse<{ status: string; dbConnected: boolean }>> {
      return fetchApi('api/health');
    },
  },

  stories: {
    async getFeed(): Promise<ApiResponse<UserStoryGroupDto[]>> {
      return fetchApi<UserStoryGroupDto[]>('api/stories/feed');
    },

    async getByUsername(username: string): Promise<ApiResponse<UserStoryGroupDto>> {
      return fetchApi<UserStoryGroupDto>(`api/stories/user/${encodeURIComponent(username)}`);
    },

    async create(dto: CreateStoryDto): Promise<ApiResponse<StoryDto>> {
      return fetchApi<StoryDto>('api/stories', {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async update(storyId: string, dto: UpdateStoryDto): Promise<ApiResponse<StoryDto>> {
      return fetchApi<StoryDto>(`api/stories/${encodeURIComponent(storyId)}`, {
        method: 'PATCH',
        body: JSON.stringify(dto),
      });
    },

    async votePoll(storyId: string, option: 'A' | 'B'): Promise<ApiResponse<StoryPollDto>> {
      return fetchApi<StoryPollDto>(`api/stories/${encodeURIComponent(storyId)}/poll/vote`, {
        method: 'POST',
        body: JSON.stringify({ option }),
      });
    },

    async recordView(storyId: string): Promise<ApiResponse<{ viewed: boolean; storyId: string; viewedAt: string }>> {
      return fetchApi<{ viewed: boolean; storyId: string; viewedAt: string }>(`api/stories/${encodeURIComponent(storyId)}/view`, {
        method: 'POST',
      });
    },

    async delete(storyId: string): Promise<ApiResponse<{ success: boolean; deletedStoryId: string }>> {
      return fetchApi<{ success: boolean; deletedStoryId: string }>(`api/stories/${encodeURIComponent(storyId)}`, {
        method: 'DELETE',
      });
    },

    async getViewers(storyId: string): Promise<ApiResponse<StoryViewUserDto[]>> {
      return fetchApi<StoryViewUserDto[]>(`api/stories/${encodeURIComponent(storyId)}/views`);
    },
  },

  topics: {
    async list(): Promise<ApiResponse<TopicDto[]>> {
      return fetchApi<TopicDto[]>('api/topics');
    },
  },

  posts: {
    async create(dto: CreatePostDto): Promise<ApiResponse<FeedPostDto>> {
      return fetchApi<FeedPostDto>('api/posts', {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async getById(postId: string): Promise<ApiResponse<FeedPostDto>> {
      return fetchApi<FeedPostDto>(`api/posts/${encodeURIComponent(postId)}`);
    },

    async recordView(
      postId: string,
    ): Promise<ApiResponse<{ postId: string; viewCount: number; counted: boolean }>> {
      return fetchApi<{ postId: string; viewCount: number; counted: boolean }>(
        `api/posts/${encodeURIComponent(postId)}/view`,
        { method: 'POST' },
      );
    },

    async delete(postId: string): Promise<ApiResponse<{ success: boolean; deletedPostId: string }>> {
      return fetchApi<{ success: boolean; deletedPostId: string }>(`api/posts/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
    },

    async like(postId: string): Promise<ApiResponse<{ liked: boolean; likeCount: number }>> {
      return fetchApi<{ liked: boolean; likeCount: number }>(`api/posts/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
      });
    },

    async unlike(postId: string): Promise<ApiResponse<{ liked: boolean; likeCount: number }>> {
      return fetchApi<{ liked: boolean; likeCount: number }>(`api/posts/${encodeURIComponent(postId)}/like`, {
        method: 'DELETE',
      });
    },

    async save(postId: string): Promise<ApiResponse<{ saved: boolean }>> {
      return fetchApi<{ saved: boolean }>(`api/posts/${encodeURIComponent(postId)}/save`, {
        method: 'POST',
      });
    },

    async unsave(postId: string): Promise<ApiResponse<{ saved: boolean }>> {
      return fetchApi<{ saved: boolean }>(`api/posts/${encodeURIComponent(postId)}/save`, {
        method: 'DELETE',
      });
    },

    async notInterested(
      postId: string,
    ): Promise<ApiResponse<{ hidden: boolean; postId: string }>> {
      return fetchApi<{ hidden: boolean; postId: string }>(
        `api/posts/${encodeURIComponent(postId)}/not-interested`,
        { method: 'POST' },
      );
    },

    async undoNotInterested(
      postId: string,
    ): Promise<ApiResponse<{ hidden: boolean; postId: string }>> {
      return fetchApi<{ hidden: boolean; postId: string }>(
        `api/posts/${encodeURIComponent(postId)}/not-interested`,
        { method: 'DELETE' },
      );
    },

    async getComments(
      postId: string,
      params?: { cursor?: string; limit?: number; parentId?: string; order?: 'asc' | 'desc' },
    ): Promise<ApiResponse<PostCommentsResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.cursor) sp.set('cursor', params.cursor);
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.parentId) sp.set('parentId', params.parentId);
      if (params?.order) sp.set('order', params.order);
      const q = sp.toString();
      return fetchApi<PostCommentsResponseDto>(
        `api/posts/${encodeURIComponent(postId)}/comments${q ? `?${q}` : ''}`,
      );
    },

    async addComment(postId: string, dto: CreatePostCommentDto): Promise<ApiResponse<PostCommentDto>> {
      return fetchApi<PostCommentDto>(`api/posts/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async deleteComment(
      postId: string,
      commentId: string,
    ): Promise<ApiResponse<{ success: boolean; deletedCommentId: string }>> {
      return fetchApi<{ success: boolean; deletedCommentId: string }>(
        `api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
        { method: 'DELETE' },
      );
    },

    async votePoll(postId: string, optionId: string): Promise<ApiResponse<PostPollDto>> {
      return fetchApi<PostPollDto>(`api/posts/${encodeURIComponent(postId)}/poll/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
    },

    async share(
      postId: string,
      body?: { surface?: 'HOME' | 'REELS'; channel?: string },
    ): Promise<ApiResponse<{ postId: string; shareCount: number }>> {
      return fetchApi<{ postId: string; shareCount: number }>(
        `api/posts/${encodeURIComponent(postId)}/share`,
        {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        },
      );
    },
  },

  feed: {
    async getFeed(
      params?: {
        tab?: FeedTab;
        type?: FeedTypeFilter;
        cursor?: string;
        limit?: number;
      },
      options?: { signal?: AbortSignal },
    ): Promise<ApiResponse<FeedResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.tab) sp.set('tab', params.tab);
      if (params?.type) sp.set('type', params.type);
      if (params?.cursor) sp.set('cursor', params.cursor);
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<FeedResponseDto>(`api/feed${q ? `?${q}` : ''}`, {
        signal: options?.signal,
      });
    },

    async getNextBatch(
      payload: DynamicFeedRequestDto,
      options?: { signal?: AbortSignal },
    ): Promise<ApiResponse<DynamicFeedResponseDto>> {
      return fetchApi<DynamicFeedResponseDto>('api/feed/next', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: options?.signal,
      });
    },

    async getSuggestions(limit = 8): Promise<ApiResponse<SuggestedAccountDto[]>> {
      return fetchApi<SuggestedAccountDto[]>(`api/feed/suggestions?limit=${encodeURIComponent(String(limit))}`);
    },
  },

  events: {
    async trackBatch(
      events: TrackEventItemDto[],
      watchSessions?: VideoWatchSessionUpdateDto[],
      options?: { keepalive?: boolean; endpoint?: 'events' | 'beacon' },
    ): Promise<ApiResponse<TrackEventsResponseDto>> {
      const path = options?.endpoint === 'beacon' ? 'api/events/beacon' : 'api/events';
      return fetchApi<TrackEventsResponseDto>(path, {
        method: 'POST',
        body: JSON.stringify({ events, ...(watchSessions?.length ? { watchSessions } : {}) }),
        ...(options?.keepalive ? { keepalive: true } : {}),
      });
    },

    async clearHistory(): Promise<ApiResponse<ClearActivityHistoryResponseDto>> {
      return fetchApi<ClearActivityHistoryResponseDto>('api/events/history', {
        method: 'DELETE',
      });
    },
  },

  sessions: {
    async start(payload: SessionStartDto): Promise<ApiResponse<{ sessionId: string; clientSessionId: string; startedAt: string }>> {
      return fetchApi('api/sessions/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async heartbeat(payload: SessionHeartbeatDto): Promise<ApiResponse<{ ok: boolean }>> {
      return fetchApi('api/sessions/heartbeat', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async end(payload: SessionEndDto, options?: { keepalive?: boolean }): Promise<ApiResponse<{ ok: boolean }>> {
      return fetchApi('api/sessions/end', {
        method: 'POST',
        body: JSON.stringify(payload),
        ...(options?.keepalive ? { keepalive: true } : {}),
      });
    },
  },

  live: {
    async getActive(): Promise<ApiResponse<LiveSessionDto[]>> {
      return fetchApi<LiveSessionDto[]>('api/live/active');
    },

    async getById(liveId: string): Promise<ApiResponse<LiveSessionDto>> {
      return fetchApi<LiveSessionDto>(`api/live/${encodeURIComponent(liveId)}`);
    },

    async start(dto?: { title?: string; thumbnailUrl?: string }): Promise<ApiResponse<StartLiveResponseDto>> {
      return fetchApi<StartLiveResponseDto>('api/live/start', {
        method: 'POST',
        body: JSON.stringify(dto || {}),
      });
    },

    async end(liveId: string, dto?: { recordingUrl?: string }): Promise<ApiResponse<LiveSessionDto>> {
      return fetchApi<LiveSessionDto>(`api/live/${encodeURIComponent(liveId)}/end`, {
        method: 'POST',
        ...(dto ? { body: JSON.stringify(dto) } : {}),
      });
    },

    async getToken(liveId: string): Promise<ApiResponse<LiveTokenResponseDto>> {
      return fetchApi<LiveTokenResponseDto>(`api/live/${encodeURIComponent(liveId)}/token`, {
        method: 'POST',
      });
    },

    async getComments(liveId: string, limit = 50): Promise<ApiResponse<LiveCommentDto[]>> {
      return fetchApi<LiveCommentDto[]>(
        `api/live/${encodeURIComponent(liveId)}/comments?limit=${limit}`,
      );
    },

    async addComment(liveId: string, text: string): Promise<ApiResponse<LiveCommentDto>> {
      return fetchApi<LiveCommentDto>(`api/live/${encodeURIComponent(liveId)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
    },
  },

  reports: {
    async create(dto: CreateReportDto): Promise<ApiResponse<ReportDto>> {
      return fetchApi<ReportDto>('api/reports', {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async list(params?: {
      status?: ReportStatus;
      cursor?: string;
      limit?: number;
    }): Promise<ApiResponse<ReportsListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.status) sp.set('status', params.status);
      if (params?.cursor) sp.set('cursor', params.cursor);
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<ReportsListResponseDto>(`api/reports${q ? `?${q}` : ''}`);
    },

    async review(
      reportId: string,
      dto: { status: Exclude<ReportStatus, 'PENDING'>; action?: ReportModerationAction },
    ): Promise<ApiResponse<ReportDto>> {
      return fetchApi<ReportDto>(`api/reports/${encodeURIComponent(reportId)}`, {
        method: 'PATCH',
        body: JSON.stringify(dto),
      });
    },
  },

  admin: {
    async getStats(): Promise<ApiResponse<AdminStatsDto>> {
      return fetchApi<AdminStatsDto>('api/admin/stats');
    },

    async listUsers(params?: {
      q?: string;
      role?: UserRole;
      isVerified?: boolean;
      page?: number;
      limit?: number;
    }): Promise<ApiResponse<AdminUsersListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.q?.trim()) sp.set('q', params.q.trim());
      if (params?.role) sp.set('role', params.role);
      if (typeof params?.isVerified === 'boolean') sp.set('isVerified', String(params.isVerified));
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<AdminUsersListResponseDto>(`api/admin/users${q ? `?${q}` : ''}`);
    },

    async getUser(id: string): Promise<ApiResponse<AdminUserDto>> {
      return fetchApi<AdminUserDto>(`api/admin/users/${encodeURIComponent(id)}`);
    },

    async createUser(dto: AdminCreateUserDto): Promise<ApiResponse<AdminUserDto>> {
      return fetchApi<AdminUserDto>('api/admin/users', {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async updateUser(id: string, dto: AdminUpdateUserDto): Promise<ApiResponse<AdminUserDto>> {
      return fetchApi<AdminUserDto>(`api/admin/users/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(dto),
      });
    },

    async deleteUser(id: string): Promise<ApiResponse<{ success: boolean; deletedUserId: string }>> {
      return fetchApi<{ success: boolean; deletedUserId: string }>(
        `api/admin/users/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
    },

    async listPosts(params?: {
      q?: string;
      type?: PostType;
      authorId?: string;
      page?: number;
      limit?: number;
    }): Promise<ApiResponse<AdminPostsListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.q?.trim()) sp.set('q', params.q.trim());
      if (params?.type) sp.set('type', params.type);
      if (params?.authorId) sp.set('authorId', params.authorId);
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<AdminPostsListResponseDto>(`api/admin/posts${q ? `?${q}` : ''}`);
    },

    async updatePost(id: string, dto: AdminUpdatePostDto): Promise<ApiResponse<AdminPostDto>> {
      return fetchApi<AdminPostDto>(`api/admin/posts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(dto),
      });
    },

    async deletePost(id: string): Promise<ApiResponse<{ success: boolean; deletedPostId: string }>> {
      return fetchApi<{ success: boolean; deletedPostId: string }>(
        `api/admin/posts/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
    },

    async listStories(params?: {
      q?: string;
      page?: number;
      limit?: number;
    }): Promise<ApiResponse<AdminStoriesListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.q?.trim()) sp.set('q', params.q.trim());
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<AdminStoriesListResponseDto>(`api/admin/stories${q ? `?${q}` : ''}`);
    },

    async listVerifications(params?: {
      status?: VerificationStatusType;
      page?: number;
      limit?: number;
    }): Promise<ApiResponse<AdminVerificationsListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.status) sp.set('status', params.status);
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<AdminVerificationsListResponseDto>(
        `api/admin/verifications${q ? `?${q}` : ''}`,
      );
    },

    async approveVerification(id: string): Promise<ApiResponse<VerificationRequestResponse>> {
      return fetchApi<VerificationRequestResponse>(
        `api/admin/verifications/${encodeURIComponent(id)}/approve`,
        { method: 'POST' },
      );
    },

    async rejectVerification(
      id: string,
      reason: string,
    ): Promise<ApiResponse<VerificationRequestResponse>> {
      return fetchApi<VerificationRequestResponse>(
        `api/admin/verifications/${encodeURIComponent(id)}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ reason }),
        },
      );
    },

    async listLive(params?: {
      status?: LiveStatus;
      page?: number;
      limit?: number;
    }): Promise<ApiResponse<AdminLiveListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.status) sp.set('status', params.status);
      if (params?.page) sp.set('page', String(params.page));
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<AdminLiveListResponseDto>(`api/admin/live${q ? `?${q}` : ''}`);
    },
  },

  messages: {
    async sendRequest(recipientId: string): Promise<ApiResponse<any>> {
      return fetchApi<any>('api/messages/requests', {
        method: 'POST',
        body: JSON.stringify({ recipientId }),
      });
    },

    async getPendingRequests(): Promise<ApiResponse<any[]>> {
      return fetchApi<any[]>('api/messages/requests/pending');
    },

    async getStatusWithUser(targetUserId: string): Promise<
      ApiResponse<{
        status: 'none' | 'requested' | 'accepted' | 'incoming_pending';
        requestId?: string;
        conversationId?: string;
        pairKey?: string;
      }>
    > {
      return fetchApi(`api/messages/requests/status/${encodeURIComponent(targetUserId)}`);
    },

    async acceptRequest(requestId: string): Promise<ApiResponse<{ request: any; conversation: any }>> {
      return fetchApi(`api/messages/requests/${encodeURIComponent(requestId)}/accept`, {
        method: 'POST',
      });
    },

    async rejectRequest(requestId: string): Promise<ApiResponse<any>> {
      return fetchApi(`api/messages/requests/${encodeURIComponent(requestId)}/reject`, {
        method: 'POST',
      });
    },

    async getConversations(): Promise<ApiResponse<any[]>> {
      return fetchApi<any[]>('api/messages/conversations');
    },

    async getMessages(conversationIdOrPeerId: string): Promise<ApiResponse<any[]>> {
      return fetchApi<any[]>(
        `api/messages/conversations/${encodeURIComponent(conversationIdOrPeerId)}/messages`,
      );
    },

    async sendMessage(
      conversationIdOrPeerId: string,
      input: string | SendChatMessagePayload,
    ): Promise<ApiResponse<any>> {
      const body = typeof input === 'string' ? { type: 'TEXT', text: input } : input;
      return fetchApi<any>(
        `api/messages/conversations/${encodeURIComponent(conversationIdOrPeerId)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
    },

    async getPoll(pollId: string): Promise<ApiResponse<ChatPollDto>> {
      return fetchApi<ChatPollDto>(`api/messages/polls/${encodeURIComponent(pollId)}`);
    },

    async votePoll(pollId: string, optionIds: string[]): Promise<ApiResponse<ChatPollDto>> {
      return fetchApi<ChatPollDto>(`api/messages/polls/${encodeURIComponent(pollId)}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionIds }),
      });
    },

    async sharePost(
      payload: ShareContentToChatPayload,
    ): Promise<ApiResponse<ShareContentToChatResultDto>> {
      return fetchApi<ShareContentToChatResultDto>('api/messages/share', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    async markRead(
      conversationIdOrPeerId: string,
      payload?: MarkConversationReadPayload,
    ): Promise<ApiResponse<MarkConversationReadResponseDto>> {
      return fetchApi<MarkConversationReadResponseDto>(
        `api/messages/conversations/${encodeURIComponent(conversationIdOrPeerId)}/read`,
        {
          method: 'POST',
          body: JSON.stringify(payload || {}),
        },
      );
    },

    async markAllRead(): Promise<ApiResponse<MarkAllReadResponseDto>> {
      return fetchApi<MarkAllReadResponseDto>('api/messages/read-all', {
        method: 'POST',
      });
    },
  },

  groups: {
    async create(dto: CreateGroupDto): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>('api/groups', {
        method: 'POST',
        body: JSON.stringify(dto),
      });
    },

    async list(
      params?: {
        q?: string;
        joinedOnly?: boolean;
        limit?: number;
        cursor?: string;
      },
      signal?: AbortSignal,
    ): Promise<ApiResponse<GroupListResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.q?.trim()) sp.set('q', params.q.trim());
      if (params?.joinedOnly) sp.set('joinedOnly', 'true');
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.cursor) sp.set('cursor', params.cursor);
      const q = sp.toString();
      return fetchApi<GroupListResponseDto>(`api/groups${q ? `?${q}` : ''}`, { signal });
    },

    async getById(groupId: string): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(`api/groups/${encodeURIComponent(groupId)}`);
    },

    async update(groupId: string, dto: UpdateGroupDto): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(`api/groups/${encodeURIComponent(groupId)}`, {
        method: 'PATCH',
        body: JSON.stringify(dto),
      });
    },

    async delete(groupId: string): Promise<ApiResponse<{ deleted: boolean; groupId: string }>> {
      return fetchApi<{ deleted: boolean; groupId: string }>(
        `api/groups/${encodeURIComponent(groupId)}`,
        { method: 'DELETE' },
      );
    },

    async addMembers(groupId: string, memberIds: string[]): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(`api/groups/${encodeURIComponent(groupId)}/members`, {
        method: 'POST',
        body: JSON.stringify({ memberIds }),
      });
    },

    async removeMember(groupId: string, userId: string): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(
        `api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      );
    },

    async updateMemberRole(
      groupId: string,
      userId: string,
      role: GroupMemberRole,
    ): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(
        `api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/role`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role }),
        },
      );
    },

    async join(groupId: string): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(`api/groups/${encodeURIComponent(groupId)}/join`, {
        method: 'POST',
      });
    },

    async leave(groupId: string): Promise<ApiResponse<GroupDto>> {
      return fetchApi<GroupDto>(`api/groups/${encodeURIComponent(groupId)}/leave`, {
        method: 'DELETE',
      });
    },

    async requestJoin(groupId: string): Promise<ApiResponse<GroupJoinRequestDto>> {
      return fetchApi<GroupJoinRequestDto>(
        `api/groups/${encodeURIComponent(groupId)}/requests`,
        { method: 'POST' },
      );
    },

    async cancelJoinRequest(
      groupId: string,
    ): Promise<ApiResponse<{ cancelled: boolean; groupId: string }>> {
      return fetchApi<{ cancelled: boolean; groupId: string }>(
        `api/groups/${encodeURIComponent(groupId)}/requests/me`,
        { method: 'DELETE' },
      );
    },

    async listJoinRequests(groupId: string): Promise<ApiResponse<GroupJoinRequestDto[]>> {
      return fetchApi<GroupJoinRequestDto[]>(
        `api/groups/${encodeURIComponent(groupId)}/requests`,
      );
    },

    async approveJoinRequest(
      groupId: string,
      requestId: string,
    ): Promise<ApiResponse<{ request: GroupJoinRequestDto; group: GroupDto }>> {
      return fetchApi<{ request: GroupJoinRequestDto; group: GroupDto }>(
        `api/groups/${encodeURIComponent(groupId)}/requests/${encodeURIComponent(requestId)}/approve`,
        { method: 'POST' },
      );
    },

    async rejectJoinRequest(
      groupId: string,
      requestId: string,
    ): Promise<ApiResponse<{ request: GroupJoinRequestDto }>> {
      return fetchApi<{ request: GroupJoinRequestDto }>(
        `api/groups/${encodeURIComponent(groupId)}/requests/${encodeURIComponent(requestId)}/reject`,
        { method: 'POST' },
      );
    },

    async getMessages(groupId: string): Promise<ApiResponse<GroupMessageDto[]>> {
      return fetchApi<GroupMessageDto[]>(`api/groups/${encodeURIComponent(groupId)}/messages`);
    },

    async sendMessage(
      groupId: string,
      input: string | SendChatMessagePayload,
    ): Promise<ApiResponse<GroupMessageDto>> {
      const body = typeof input === 'string' ? { type: 'TEXT', text: input } : input;
      return fetchApi<GroupMessageDto>(`api/groups/${encodeURIComponent(groupId)}/messages`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },

    async markRead(
      groupId: string,
      payload?: MarkConversationReadPayload,
    ): Promise<ApiResponse<MarkConversationReadResponseDto>> {
      return fetchApi<MarkConversationReadResponseDto>(
        `api/groups/${encodeURIComponent(groupId)}/read`,
        {
          method: 'POST',
          body: JSON.stringify(payload || {}),
        },
      );
    },
  },

  calls: {
    async initiate(
      conversationId: string,
      type: CallType,
    ): Promise<ApiResponse<InitiateCallResponseDto>> {
      return fetchApi<InitiateCallResponseDto>('api/calls', {
        method: 'POST',
        body: JSON.stringify({ conversationId, type }),
      });
    },

    async getActive(): Promise<ApiResponse<CallDto | null>> {
      return fetchApi<CallDto | null>('api/calls/active');
    },

    async getById(callId: string): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}`);
    },

    async getForConversation(
      conversationId: string,
      limit = 30,
    ): Promise<ApiResponse<CallDto[]>> {
      return fetchApi<CallDto[]>(
        `api/calls/conversation/${encodeURIComponent(conversationId)}?limit=${encodeURIComponent(String(limit))}`,
      );
    },

    async markRinging(callId: string): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}/ringing`, {
        method: 'POST',
      });
    },

    async accept(
      callId: string,
      deviceId?: string,
    ): Promise<ApiResponse<AcceptCallResponseDto>> {
      return fetchApi<AcceptCallResponseDto>(`api/calls/${encodeURIComponent(callId)}/accept`, {
        method: 'POST',
        body: JSON.stringify(deviceId ? { deviceId } : {}),
      });
    },

    async decline(callId: string): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}/decline`, {
        method: 'POST',
      });
    },

    async cancel(callId: string): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}/cancel`, {
        method: 'POST',
      });
    },

    async markConnected(callId: string): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}/connected`, {
        method: 'POST',
      });
    },

    async end(
      callId: string,
      params?: { status?: 'ENDED' | 'FAILED'; reason?: string },
    ): Promise<ApiResponse<CallDto>> {
      return fetchApi<CallDto>(`api/calls/${encodeURIComponent(callId)}/end`, {
        method: 'POST',
        body: JSON.stringify(params || {}),
      });
    },

    async refreshToken(callId: string): Promise<ApiResponse<CallTokenResponseDto>> {
      return fetchApi<CallTokenResponseDto>(`api/calls/${encodeURIComponent(callId)}/token`, {
        method: 'POST',
      });
    },
  },

  groupCalls: {
    async initiate(
      groupId: string,
      type: CallType,
      inviteeIds: string[],
    ): Promise<ApiResponse<InitiateGroupCallResponseDto>> {
      return fetchApi<InitiateGroupCallResponseDto>('api/group-calls', {
        method: 'POST',
        body: JSON.stringify({ groupId, type, inviteeIds }),
      });
    },

    async getActive(): Promise<ApiResponse<GroupCallDto | null>> {
      return fetchApi<GroupCallDto | null>('api/group-calls/active');
    },

    async getActiveForGroup(groupId: string): Promise<ApiResponse<GroupCallDto | null>> {
      return fetchApi<GroupCallDto | null>(
        `api/group-calls/group/${encodeURIComponent(groupId)}/active`,
      );
    },

    async getHistoryForGroup(
      groupId: string,
      params?: { limit?: number; cursor?: string },
    ): Promise<ApiResponse<GroupCallHistoryResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.cursor) sp.set('cursor', params.cursor);
      const q = sp.toString();
      return fetchApi<GroupCallHistoryResponseDto>(
        `api/group-calls/group/${encodeURIComponent(groupId)}/history${q ? `?${q}` : ''}`,
      );
    },

    async getById(callId: string): Promise<ApiResponse<GroupCallDto>> {
      return fetchApi<GroupCallDto>(`api/group-calls/${encodeURIComponent(callId)}`);
    },

    async markRinging(callId: string): Promise<ApiResponse<GroupCallDto>> {
      return fetchApi<GroupCallDto>(
        `api/group-calls/${encodeURIComponent(callId)}/ringing`,
        { method: 'POST' },
      );
    },

    async accept(
      callId: string,
      deviceId?: string,
    ): Promise<ApiResponse<JoinGroupCallResponseDto>> {
      return fetchApi<JoinGroupCallResponseDto>(
        `api/group-calls/${encodeURIComponent(callId)}/accept`,
        {
          method: 'POST',
          body: JSON.stringify(deviceId ? { deviceId } : {}),
        },
      );
    },

    async decline(callId: string): Promise<ApiResponse<GroupCallDto>> {
      return fetchApi<GroupCallDto>(
        `api/group-calls/${encodeURIComponent(callId)}/decline`,
        { method: 'POST' },
      );
    },

    async join(
      callId: string,
      deviceId?: string,
    ): Promise<ApiResponse<JoinGroupCallResponseDto>> {
      return fetchApi<JoinGroupCallResponseDto>(
        `api/group-calls/${encodeURIComponent(callId)}/join`,
        {
          method: 'POST',
          body: JSON.stringify(deviceId ? { deviceId } : {}),
        },
      );
    },

    async invite(
      callId: string,
      userIds: string[],
    ): Promise<ApiResponse<InviteGroupCallMembersResponseDto>> {
      return fetchApi<InviteGroupCallMembersResponseDto>(
        `api/group-calls/${encodeURIComponent(callId)}/invite`,
        {
          method: 'POST',
          body: JSON.stringify({ userIds }),
        },
      );
    },

    async leave(callId: string): Promise<ApiResponse<GroupCallDto>> {
      return fetchApi<GroupCallDto>(
        `api/group-calls/${encodeURIComponent(callId)}/leave`,
        { method: 'POST' },
      );
    },

    async endForAll(
      callId: string,
      reason?: string,
    ): Promise<ApiResponse<GroupCallDto>> {
      return fetchApi<GroupCallDto>(
        `api/group-calls/${encodeURIComponent(callId)}/end`,
        {
          method: 'POST',
          body: JSON.stringify(reason ? { reason } : {}),
        },
      );
    },

    async refreshToken(callId: string): Promise<ApiResponse<GroupCallTokenResponseDto>> {
      return fetchApi<GroupCallTokenResponseDto>(
        `api/group-calls/${encodeURIComponent(callId)}/token`,
        { method: 'POST' },
      );
    },

    async updateMediaState(
      callId: string,
      patch: { isMuted?: boolean; isCameraOn?: boolean },
    ): Promise<ApiResponse<{ ok: boolean }>> {
      return fetchApi<{ ok: boolean }>(
        `api/group-calls/${encodeURIComponent(callId)}/media-state`,
        {
          method: 'POST',
          body: JSON.stringify(patch),
        },
      );
    },
  },
};

export const api = apiClient;


