import {
  ApiResponse,
  UserProfile,
  UsernameCheckResponse,
  PresignedUrlResponse,
  UserProfileResponse,
  UserGridPostsResponse,
  FollowListResponse,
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
      query: { sort?: 'latest' | 'popular' | 'old'; cursor?: string; limit?: number } = {},
    ): Promise<ApiResponse<UserGridPostsResponse>> {
      const params = new URLSearchParams();
      if (query.sort) params.set('sort', query.sort);
      if (query.cursor) params.set('cursor', query.cursor);
      if (query.limit) params.set('limit', String(query.limit));
      const queryString = params.toString();
      const endpoint = `api/users/${encodeURIComponent(username)}/posts${queryString ? `?${queryString}` : ''}`;
      return fetchApi<UserGridPostsResponse>(endpoint);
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
      const formData = new FormData();
      formData.append('file', fileBlob, filename);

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
      const formData = new FormData();
      formData.append('file', fileBlob, filename);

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

    async getComments(
      postId: string,
      params?: { cursor?: string; limit?: number; parentId?: string },
    ): Promise<ApiResponse<PostCommentsResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.cursor) sp.set('cursor', params.cursor);
      if (params?.limit) sp.set('limit', String(params.limit));
      if (params?.parentId) sp.set('parentId', params.parentId);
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
  },

  feed: {
    async getFeed(params?: {
      tab?: FeedTab;
      type?: FeedTypeFilter;
      cursor?: string;
      limit?: number;
    }): Promise<ApiResponse<FeedResponseDto>> {
      const sp = new URLSearchParams();
      if (params?.tab) sp.set('tab', params.tab);
      if (params?.type) sp.set('type', params.type);
      if (params?.cursor) sp.set('cursor', params.cursor);
      if (params?.limit) sp.set('limit', String(params.limit));
      const q = sp.toString();
      return fetchApi<FeedResponseDto>(`api/feed${q ? `?${q}` : ''}`);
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

    async end(liveId: string): Promise<ApiResponse<LiveSessionDto>> {
      return fetchApi<LiveSessionDto>(`api/live/${encodeURIComponent(liveId)}/end`, {
        method: 'POST',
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
  },
};

export const api = apiClient;


