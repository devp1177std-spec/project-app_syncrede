# PROJECT CONTEXT: Social Media Platform Monorepo

> **Last Verified Against Codebase:** Branch `backend-of-create-page` (merged to local `main`), Milestones 1–8 complete.

---

## 1. Project Overview

This repository is a TypeScript full-stack monorepo managed with **Turborepo** and **npm workspaces** (`npm@11.8.0`). It is structured as a mobile-first social media platform featuring:

- **Implemented full-stack:** Firebase Authentication (email/password, Google Sign-In, password reset, server session cookies, Edge route guard), user profiles & social graph (follow, private follow requests, block, mute, identity verification requests, online presence, 3D stats flip card, edit profile modal), 24-hour user stories (camera capture, text overlays, audio waveform selector, poll & message stickers, interactive poll voting, view receipts, BullMQ expiration cleanup), dual media storage (S3/R2/MinIO presigned URLs + local disk multipart upload & HTTP Range streaming), **Posts & Reels** (`IMAGE`, `VIDEO`, `ALBUM`, `TEXT`, `POLL`, `REEL` with FFmpeg video transcoding, immutable 2–4 option polls, likes, saves, comments/replies, soft-delete grace purge), **Mixed Home Feed (`GET /api/feed`)** with `HomeFeedClient` + `PostCard` variants, **Live Streaming (`LiveModule`, `RealtimeGateway`, Socket.IO Redis adapter, `LiveKitProvider` / `MockLiveProvider`, Live Now strip)**, and **Content/User Moderation (`ReportsModule`)**.
- **Interactive UI prototypes (mock/client state):** Social hub (`/social`), user search (`/search`), and 1:1/group chat (`/chat`, `/chat/[id]`, chat backend out of scope).
- **Stub / Planned:** Chat backend, Web Push/FCM delivery (`notifications` worker logs events), and OpenSearch full-text indexing.

---

## 2. Technology Stack & Versions

| Area | Technology | Verified Version / Range | Notes |
| :--- | :--- | :--- | :--- |
| **Monorepo Manager** | Turborepo | `^2.4.4` (installed `2.11.7`) | Task pipeline (`build`, `lint`, `typecheck`, `test`, `dev`) |
| **Package Manager** | npm workspaces | `npm@11.8.0` | Workspaces: `apps/*`, `packages/*` |
| **Language** | TypeScript | `^5.7.3` | Strict config via `@social/config/tsconfig.base.json` |
| **Web Frontend** | Next.js / React | `next ^15.2.0`, `react ^19.0.0` | App Router, Server + Client Components, Edge Middleware |
| **Frontend Styling** | Tailwind CSS | `^3.4.17` | `clsx`, `tailwind-merge`, `tailwindcss-animate`, `lucide-react` |
| **Client State & Forms** | TanStack Query / RHF / Zod | `@tanstack/react-query ^5.66.0`, `react-hook-form ^7.54.2`, `zod ^3.24.2` | Server state caching, optimistic mutations, schema validation |
| **API Backend** | NestJS | `@nestjs/core ^11.0.11`, `@nestjs/platform-express ^11.0.11` | Modular REST API on port `4000`, global `/api` prefix |
| **Database & ORM** | PostgreSQL & Prisma | PostgreSQL 16 (Docker), `prisma ^6.4.1`, `@prisma/client ^6.4.1` | Relational DB mapped to host port `5433` |
| **Authentication** | Firebase Auth | `firebase ^13.0.0`, `firebase-admin ^14.5.0` | Client SDK + Next.js `__session` cookie + NestJS ID token verification |
| **Cache & Queues** | Redis & BullMQ | Redis 7 (Docker), `ioredis ^5.11.1` (`^5.5.0` in worker), `bullmq ^5.81.5` (`^5.41.6` in worker) | Rate-limit storage, presence, ZSET ranking, block/mute sets, async queues |
| **Object & Local Storage** | AWS SDK S3 + Local Disk | `@aws-sdk/client-s3 ^3.1146.0`, `@aws-sdk/s3-request-presigner ^3.1146.0` | MinIO/R2/S3 presigned URLs + `LocalStorageProvider` (`uploads/`) |
| **Logging & API Docs** | Pino & Swagger | `nestjs-pino ^5.3.1`, `pino ^10.4.0`, `@nestjs/swagger ^11.4.7` | Structured logs with `x-request-id`, OpenAPI at `/api/docs` |
| **Realtime** | Socket.IO + Redis Adapter | `socket.io ^4.8.1`, `@socket.io/redis-adapter`, `socket.io-client ^4.8.1` | `RealtimeGateway` with Firebase handshake auth, `RedisIoAdapter`, live rooms & viewer counts |
| **Live Streaming** | LiveKit WebRTC | `livekit/livekit-server:v1.8.2`, `livekit-server-sdk`, `livekit-client` | `LiveKitProvider` + `MockLiveProvider` fallback (`LIVE_PROVIDER=auto\|livekit\|mock`) |
| **Testing** | Jest / Vitest / Node Test / Playwright | `jest ^29.7.0`, `vitest`, Node `--test`, Playwright CLI | API Jest (21 suites, 175 tests), Worker Jest (2 suites, 15 tests), Web node tests (18), Vitest (10 files, 62 tests) |

---

## 3. Complete Project Folder Structure

```text
gg-ag-1-pr/
├── apps/
│   ├── api/                                # @social/api - NestJS 11 REST API (Port 4000)
│   │   ├── src/
│   │   │   ├── auth/                       # Firebase Admin auth service & unit tests
│   │   │   ├── bullmq/                     # BullMQ queue registration (video, notifications, stories)
│   │   │   ├── common/
│   │   │   │   ├── decorators/             # @CurrentUser(), @Roles()
│   │   │   │   ├── filters/                # GlobalExceptionFilter + spec
│   │   │   │   ├── guards/                 # AuthGuard, OptionalAuthGuard, RolesGuard, RedisThrottlerStorageService
│   │   │   │   ├── interceptors/           # TransformInterceptor ({ success, data, meta })
│   │   │   │   └── dependency-check.ts     # Pre-flight TCP check for PostgreSQL & Redis
│   │   │   ├── config/                     # ConfigModule + Zod env validation
│   │   │   ├── feed/                       # FeedController (/api/feed), FeedService, public feed cache
│   │   │   ├── health/                     # HealthController (/api/health) + spec
│   │   │   ├── live/                       # LiveController, LiveService, LiveKitProvider, MockLiveProvider
│   │   │   ├── posts/                      # PostsController, PostsService, post.mapper, DTOs + specs
│   │   │   ├── prisma/                     # PrismaModule & PrismaService
│   │   │   ├── realtime/                   # RealtimeGateway (Socket.IO) & RedisIoAdapter
│   │   │   ├── redis/                      # RedisModule & RedisService
│   │   │   ├── reports/                    # ReportsController, ReportsService (moderation + HIDE_CONTENT)
│   │   │   ├── storage/                    # StorageController, StorageService, LocalStorageProvider, DTOs
│   │   │   ├── stories/                    # StoriesController, StoriesService, Story/Poll DTOs + spec
│   │   │   ├── users/                      # UsersController, AdminVerificationsController, UsersService + specs
│   │   │   ├── app.module.ts
│   │   │   └── main.ts
│   │   ├── jest.config.js
│   │   ├── nest-cli.json
│   │   └── package.json
│   │
│   ├── web/                                # @social/web - Next.js 15 App Router frontend (Port 3000)
│   │   ├── app/
│   │   │   ├── (app)/                      # Authenticated/app shell routes
│   │   │   │   ├── profile/page.tsx        # Current user profile
│   │   │   │   ├── profile/[username]/page.tsx # Target user profile
│   │   │   │   ├── search/page.tsx         # User search prototype
│   │   │   │   ├── social/page.tsx         # Social hub prototype
│   │   │   │   ├── layout.tsx
│   │   │   │   └── page.tsx                # Server Component home feed entrypoint
│   │   │   ├── (auth)/                     # Auth flow routes
│   │   │   │   ├── create-profile/page.tsx # Step 2 onboarding + avatar cropper
│   │   │   │   ├── forgot-password/page.tsx
│   │   │   │   ├── login/page.tsx
│   │   │   │   ├── signup/page.tsx
│   │   │   │   └── layout.tsx
│   │   │   ├── api/auth/
│   │   │   │   ├── logout/route.ts         # Clears __session cookie (POST/GET)
│   │   │   │   └── session/route.ts        # Verifies Firebase ID token & sets __session cookie
│   │   │   ├── chat/                       # Chat prototype (/chat, /chat/[id])
│   │   │   ├── create/                     # Story creation camera & editor (/create)
│   │   │   ├── splash/                     # Splash redirect screen (/splash)
│   │   │   ├── stories/                    # Full-screen story viewer (/stories, /stories/[username])
│   │   │   ├── globals.css
│   │   │   ├── layout.tsx                  # Root layout (QueryProvider, AuthProvider, SocketProvider)
│   │   │   └── not-found.tsx
│   │   ├── components/
│   │   │   ├── create/                     # CreateCameraView, AudioSelectorSheet, TextOverlayEditor, PollStickerModal, MessageStickerModal, StoryImageEditor
│   │   │   ├── profile/                    # ProfileScreen, ProfileHeader, ProfileStats (3D flip), EditProfileModal, ProfilePostsGrid, etc.
│   │   │   ├── ui/                         # Base UI primitives (button, card, checkbox, input, skeleton, textarea)
│   │   │   ├── bottom-tab-bar.tsx
│   │   │   ├── chat-view.tsx
│   │   │   ├── header-brand.tsx
│   │   │   ├── home-feed-client.tsx
│   │   │   ├── image-cropper-modal.tsx
│   │   │   ├── mobile-shell.tsx
│   │   │   ├── post-card.tsx
│   │   │   ├── report-bottom-sheet.tsx
│   │   │   ├── search-bar.tsx
│   │   │   └── story-viewer.tsx
│   │   ├── hooks/                          # useCamera, useAvatarUpload, useProfile, useFollowMutation, useDebounce, useInfiniteCursorQuery, useOptimisticAction, useShareProfile
│   │   ├── lib/                            # api-client.ts, drafts-service.ts, feed-data.ts, stories-data.ts, onboarding.ts, firebase/*, profile-mock-data.ts, search-service.ts
│   │   ├── providers/                      # query-provider.tsx, auth-provider.tsx, socket-provider.tsx
│   │   ├── public/images/                  # Static logos & mock media assets
│   │   ├── tests-e2e/                      # Playwright CLI E2E scripts & verification screenshots
│   │   ├── types/post.ts
│   │   ├── middleware.ts                   # Edge route protection (__session check)
│   │   └── next.config.ts
│   │
│   └── worker/                             # @social/worker - BullMQ background worker process
│       └── src/
│           ├── queues/queue.service.ts     # video-processing, notifications, stories workers
│           ├── dependency-check.ts         # Pre-flight TCP check for PostgreSQL & Redis
│           └── index.ts                    # Worker bootstrap & graceful shutdown
│
├── packages/
│   ├── config/                             # @social/config - shared tsconfig.base.json
│   ├── database/                           # @social/database - Prisma schema & singleton client
│   ├── shared/                             # @social/shared - re-exports @social/types & @social/validation
│   ├── types/                              # @social/types - shared DTOs, API envelopes, SocketEvents
│   └── validation/                         # @social/validation - Zod schemas & envSchema
│
├── scripts/
│   └── check-services.js                   # Pre-flight TCP check (PostgreSQL 5433 & Redis 6379)
├── uploads/                                # Local media storage directory (.gitignored)
├── docker-compose.yml                      # Postgres (5433), Redis (6379), OpenSearch (9200), MinIO (9000/9001)
├── firebase.json                           # Firebase Auth emulator & OAuth config
├── package.json                            # Root workspaces & scripts
└── turbo.json                              # Turborepo task graph
```

---

## 4. Existing Application Modules & Features

| Module / Feature | Status | Implementation Summary |
| :--- | :--- | :--- |
| **Monorepo & Infra** | Implemented | Turborepo, npm workspaces, Docker Compose (Postgres, Redis, MinIO, OpenSearch), pre-flight service checks (`scripts/check-services.js`). |
| **Authentication & Onboarding** | Implemented | Firebase client SDK + Next.js `__session` cookie + Edge middleware + NestJS `AuthGuard`/`OptionalAuthGuard`/`RolesGuard` + 3-state onboarding (`COMPLETED`, `SKIPPED`, `NOT_COMPLETED`). |
| **User Profiles & Social Graph** | Implemented | Profile lookup, edit profile, username availability check (Redis cached), follow/unfollow, private follow requests, block, mute, Redis presence, 3D flip card (`ProfileStats`), posts grid (with mock fallback when API returns empty/offline). |
| **Identity Verification** | Implemented (Backend) | User submission (`POST /api/users/me/verification`), status check (`GET /api/users/me/verification`), admin approve/reject (`POST /api/admin/verifications/:id/approve\|reject`). |
| **User Stories & Interactive Polls** | Implemented | Camera capture, audio selector, text overlays, message/poll stickers, IndexedDB/localStorage drafts (`drafts-service.ts`), `POST /api/stories`, `POST /api/stories/:id/poll/vote`, view receipts, full-screen `StoryViewer`, BullMQ expired story + disk file cleanup. |
| **Media Storage** | Implemented | S3/R2/MinIO presigned URLs + `LocalStorageProvider` direct multipart upload (`POST /api/storage/upload`, 50MB limit), HTTP `Range` streaming (`GET /api/storage/files/*`), and authenticated deletion (`DELETE /api/storage/files/*`). |
| **Home Feed (`/`)** | Partially Implemented (UI Prototype + Live Stories) | Server Component reads `__session`, passes mock `INITIAL_POSTS` and `USER_STORIES` to `HomeFeedClient`; fetches live stories from `/api/stories/feed` via `requestIdleCallback`; interactive double-tap likes, comments drawer, "Not Interested" dismissal, `ReportBottomSheet` are client-side state only. |
| **Search (`/search`) & Social (`/social`)** | Partially Implemented (UI Prototype) | `/search` filters client-side `MOCK_SEARCH_USERS`; `/social` renders hardcoded mock chats, communities, bots, and feed. |
| **Chat (`/chat`, `/chat/[id]`)** | Partially Implemented (UI Prototype) | Renders `ChatView` with hardcoded conversations and simulated `setTimeout` replies. `SocketProvider` attempts connection on `/chat` and `/social`, but no NestJS WebSocket gateway exists yet. |
| **Posts CRUD, Likes, Comments, Feed** | Planned (DB models `Post`, `PostMedia` exist) | No `PostsModule` or Likes/Comments tables or endpoints exist yet. |
| **Video Processing, Push, OpenSearch** | Planned / Stubbed | `video-processing` worker is a stub; `notifications` worker logs to stdout; OpenSearch container is defined in Docker but has no backend client/indexing pipeline. |

---

## 5. Frontend Architecture (`apps/web`)

### Layout, Providers & Middleware
- **Root Layout (`apps/web/app/layout.tsx`)**: Wraps the app in:
  1. `QueryProvider` (`@tanstack/react-query` with 5-minute stale time).
  2. `AuthProvider` (`apps/web/providers/auth-provider.tsx`): Listens to Firebase `onIdTokenChanged`, syncs `__session` via `POST /api/auth/session`, exposes `loginWithCredentials`, `signUp`, `loginWithGoogle`, `sendPasswordReset`, `updateProfile`, `logout`, and reactive `onboardingStatus`.
  3. `SocketProvider` (`apps/web/providers/socket-provider.tsx`): Conditionally lazy-loads `socket.io-client` **only** when `pathname.startsWith('/chat') || pathname.startsWith('/social')` and connects to `NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000'`.
- **Edge Middleware (`apps/web/middleware.ts`)**:
  - Public routes: `/`, `/login`, `/signup`, `/forgot-password`, `/splash`, plus `/_next`, `/images`, `/api/auth`, static files.
  - Protected routes (all other paths, including `/profile`, `/create`, `/create-profile`, `/chat`, `/social`, `/stories`, `/search`): Redirects to `/login?redirect={pathname}` if `__session` cookie is absent.
  - Authenticated redirect away from `/login` and `/signup` is handled client-side in page `useEffect` hooks to avoid redirect loops on stale cookies.
- **API Client (`apps/web/lib/api-client.ts`)**:
  - `fetchApi<T>()` waits for `auth.authStateReady()`, attaches `Authorization: Bearer <idToken>`, and retries once on `401` after force-refreshing the Firebase ID token (`getIdToken(true)`).
  - `apiClient.storage.uploadFile()` uploads via `XMLHttpRequest` to `POST /api/storage/upload` with `onProgress` callback. (`getPresignedUrl`, `uploadToPresignedUrl`, and `uploadDirect` are also exposed on `apiClient.storage`).
- **Draft Persistence (`apps/web/lib/drafts-service.ts`)**:
  - Saves story media `Blob`s in IndexedDB (`social_feed_drafts` / `story_media`) and metadata (text overlays, stickers, audio, background, poll) in `localStorage` (`social_story_draft_meta`) with a 48-hour TTL.

### Route Inventory
| Route | File | Status | Notes |
| :--- | :--- | :--- | :--- |
| `/` | `app/(app)/page.tsx` | SSR + Client Prototype | Server component passes `hasSessionCookie`, `INITIAL_POSTS`, `USER_STORIES` to `HomeFeedClient`; merges live `/api/stories/feed` |
| `/splash` | `app/splash/page.tsx` | Implemented | Redirects after 2s based on auth state |
| `/login` | `app/(auth)/login/page.tsx` | Implemented | Email/password & Google Sign-In, Zod validation, `Suspense`, `?redirect=` |
| `/signup` | `app/(auth)/signup/page.tsx` | Implemented | Registration, live username check, links to `/terms` & `/privacy` (missing) |
| `/forgot-password` | `app/(auth)/forgot-password/page.tsx` | Implemented | Firebase password reset email dispatch |
| `/create-profile` | `app/(auth)/create-profile/page.tsx` | Implemented | Onboarding step 2, `ImageCropperModal`, media upload |
| `/create` | `app/create/page.tsx` | Implemented | `CreateCameraView`, `useCamera`, `AudioSelectorSheet`, `TextOverlayEditor`, `PollStickerModal`, `MessageStickerModal`, `StoryImageEditor`, draft restore |
| `/stories` | `app/stories/page.tsx` | Implemented | Query entrypoint (`?user=...`) for `StoryViewer` |
| `/stories/[username]` | `app/stories/[username]/page.tsx` | Implemented | Full-screen `StoryViewer` with progress bar, gestures, poll voting, reactions |
| `/profile` | `app/(app)/profile/page.tsx` | Implemented w/ Fallback | Calls `/api/users/me` / `:username`, 3D flip card, `EditProfileModal`, mock fallback |
| `/profile/[username]` | `app/(app)/profile/[username]/page.tsx` | Implemented w/ Fallback | Target profile view with relationship flags & follow toggles |
| `/social` | `app/(app)/social/page.tsx` | Prototype | Hardcoded mock chats, communities, bots, feed |
| `/search` | `app/(app)/search/page.tsx` | Prototype | Client-side filtering of `MOCK_SEARCH_USERS` |
| `/chat`, `/chat/[id]` | `app/chat/page.tsx`, `app/chat/[id]/page.tsx` | Prototype | Hardcoded conversations & simulated `setTimeout` replies |
| `/api/auth/session` | `app/api/auth/session/route.ts` | Implemented | CSRF-checked `POST` creating 5-day `__session` cookie |
| `/api/auth/logout` | `app/api/auth/logout/route.ts` | Implemented | `POST` & `GET` clearing `__session` cookie |

---

## 6. Backend Architecture (`apps/api` & `apps/worker`)

### NestJS API (`apps/api`)
- **Pre-flight Dependency Check (`apps/api/src/common/dependency-check.ts`)**: Tests TCP connectivity to PostgreSQL and Redis in `main.ts` before bootstrapping NestJS.
- **Global Pipeline**:
  - Global prefix: `/api`
  - CORS: `CORS_ORIGIN` (default `http://localhost:3000`) with `credentials: true`
  - `ValidationPipe`: `whitelist: true`, `transform: true`, `forbidNonWhitelisted: true`, `enableImplicitConversion: true`
  - `ThrottlerGuard`: Backed by `RedisThrottlerStorageService` (default `THROTTLE_LIMIT=100` per `THROTTLE_TTL=60`s)
  - `GlobalExceptionFilter`: Normalizes errors to `{ success: false, error: { code, message, details }, meta }`
  - `TransformInterceptor`: Wraps responses in `{ success: true, data, meta }`
  - OpenAPI / Swagger: Mounted at `/api/docs`
- **Modules**:
  - `AppConfigModule` (`src/config/`): Validates environment via `@social/validation` `envSchema`.
  - `PrismaModule`, `RedisModule`, `BullMqModule`: Core infrastructure providers.
  - `HealthModule`: PostgreSQL (`SELECT 1`), Redis (`ping`), and Storage health indicators.
  - `AuthModule`: Firebase Admin SDK initialization & ID token verification, auto-provisioning/linking PostgreSQL `User` records.
  - `UsersModule`: Profile management, username checks, social graph (follow, requests, block, mute), popular posts ZSET caching, verification requests & admin review.
  - `StoriesModule`: Story feed, user stories, creation (with rich JSON overlays/audio/background and optional `StoryPoll`), interactive poll voting, view receipts, deletion, repeatable `story:cleanup_expired` scheduling.
  - `PostsModule`: Post/Reel creation (`IMAGE`, `VIDEO`, `ALBUM`, `TEXT`, `POLL`, `REEL`), per-user concurrent `PROCESSING` limit (max 3), soft-delete + delayed `post:purge_media`, likes, saves, comments/replies, immutable polls, repeatable maintenance job scheduling.
  - `StorageModule`: S3/R2/MinIO presigned URLs + `LocalStorageProvider` (`uploads/` resolved via shared `resolveLocalStorageDir`), `purpose=avatar|cover|story|post|reel`, unified local + S3 `verifyOwnedMediaFile` (`HeadObject` + ranged `GetObject`), HTTP `Range` media streaming, and dual local+S3 deletion via `deleteStoredMediaObject`.

### Background Worker (`apps/worker`)
- Entry point: `apps/worker/src/index.ts` with pre-flight TCP dependency check (`src/dependency-check.ts`), fast FFmpeg/FFprobe binary check (`assertMediaBinariesAvailable`), and graceful `SIGINT`/`SIGTERM` shutdown.
- BullMQ workers in `apps/worker/src/queues/queue.service.ts`:
  - `video-processing` (`concurrency: VIDEO_WORKER_CONCURRENCY`, default `2`): Runs `ffprobe` validation (video stream present, `<= 4096px`, duration within `MAX_REEL_DURATION_SEC` / `MAX_VIDEO_DURATION_SEC`), transcodes to H.264/AAC `+faststart` MP4 (`<= 1080px` width), extracts poster JPEG, stores to `users/<uid>/processed/`, calls `markPostReady`, emits `notification:post_ready`, and deletes the raw file afterward.
  - `notifications`: Logs follower, verification, `notification:post_ready`, `notification:post_failed`, `notification:post_liked`, `notification:post_commented`, and `notification:live_started` events to stdout.
  - `stories`: Handles `story:cleanup_expired` — deletes expired physical media files (local + S3) via `deleteStoredMediaObject` and removes expired `Story` records from PostgreSQL.
  - `maintenance`: Handles `post:purge_media` (grace-period media cleanup skipping referenced/restored files), `post:fail_stuck_processing` (marks `PROCESSING` posts older than `STUCK_PROCESSING_MINUTES` as `FAILED`), and `storage:cleanup_orphans` (**local storage only**, **dry-run log-only** unless `ENABLE_ORPHAN_CLEANUP_DELETE=true`, skips files <24h old and any DB-referenced or `UPLOADING`/`PROCESSING` media).

---

## 7. Database Schema & Relationships (`packages/database/prisma/schema.prisma`)

Provider: **PostgreSQL** (`DATABASE_URL`, port `5433` in Docker). Legacy Better Auth tables have been removed.

```mermaid
erDiagram
    User ||--o{ Follow : "follows / followed by"
    User ||--o{ FollowRequest : "sends / receives"
    User ||--o{ Block : "blocks / blocked by"
    User ||--o{ Mute : "mutes / muted by"
    User ||--o{ Post : "authors"
    Post ||--o{ PostMedia : "contains"
    User ||--o{ VerificationRequest : "submits"
    User ||--o{ Story : "creates"
    Story ||--o{ StoryView : "tracks"
    User ||--o{ StoryView : "views"
    Story ||--o| StoryPoll : "has"
    StoryPoll ||--o{ StoryPollVote : "receives"
    User ||--o{ StoryPollVote : "casts"
```

### Models
- **`User` (`users`)**: `id`, `name`, `email` (unique), `emailVerified`, `image`, `coverImage`, `username` (unique), `displayUsername`, `bio`, `location`, `website`, `isVerified`, `isPrivate`, `role` (`"user"` | `"admin"`), counters (`followerCount`, `followingCount`, `postCount`), onboarding (`termsAcceptedAt`, `termsVersion`, `onboardingCompletedAt`, `onboardingSkipped`).
- **`Follow` (`follows`)**: `followerId`, `followingId`, unique `[followerId, followingId]`.
- **`FollowRequest` (`follow_requests`)**: `senderId`, `receiverId`, `status` (`PENDING` | `ACCEPTED` | `REJECTED` | `CANCELLED`), unique `[senderId, receiverId]`.
- **`Block` (`blocks`)**: `blockerId`, `blockedId`, unique `[blockerId, blockedId]`.
- **`Mute` (`mutes`)**: `muterId`, `mutedId`, unique `[muterId, mutedId]`.
- **`Post` (`posts`)**: `authorId`, `caption`, `type` (`IMAGE` | `VIDEO` | `ALBUM`), counters (`likeCount`, `commentCount`, `shareCount`, `viewCount`), `score`. *(No API endpoints implemented yet).*
- **`PostMedia` (`post_media`)**: `postId`, `url`, `thumbnailUrl`, `type` (`IMAGE` | `VIDEO`), `order`.
- **`VerificationRequest` (`verification_requests`)**: `userId`, `category`, `legalName`, `documentType`, `documentUrl`, `additionalInfo`, `status` (`PENDING` | `APPROVED` | `REJECTED`), `rejectionReason`, `reviewedBy`, `reviewedAt`.
- **`Story` (`stories`)**: `userId`, `mediaUrl` (nullable for text stories), `mediaPath`, `mediaType` (`IMAGE` | `VIDEO`), `mediaSize`, `mediaMimeType`, `duration` (default `5000`ms), `caption`, `location`, `linkText`, `linkUrl`, JSON fields (`textOverlays`, `stickers`, `audio`, `background`), `expiresAt`.
- **`StoryView` (`story_views`)**: `storyId`, `viewerId`, unique `[storyId, viewerId]`.
- **`StoryPoll` (`story_polls`)**: `storyId` (unique), `question`, `optionA`, `optionB`, `votesACount`, `votesBCount`.
- **`StoryPollVote` (`story_poll_votes`)**: `pollId`, `userId`, `option` (`"A"` | `"B"`), unique `[pollId, userId]`.

---

## 8. API Endpoints (`apps/api`, prefix `/api`)

### Health (`/api/health`)
- `GET /api/health` — Checks PostgreSQL, Redis, and Storage connectivity.

### Users (`/api/users`) & Admin (`/api/admin/verifications`)
- `GET /api/users/check-username?u=` — Username availability & suggestions (rate-limited: 10/60s, Redis cached).
- `GET /api/users/me` *(Auth)* — Current authenticated user profile.
- `PATCH /api/users/me/profile` *(Auth)* — Update profile & onboarding status.
- `GET /api/users/me/follow-requests` *(Auth)* — Pending incoming follow requests.
- `POST /api/users/follow-requests/:id/accept` *(Auth)* — Accept follow request.
- `POST /api/users/follow-requests/:id/reject` *(Auth)* — Reject follow request.
- `POST /api/users/me/verification` *(Auth)* — Submit verification request.
- `GET /api/users/me/verification` *(Auth)* — Get latest verification request status.
- `GET /api/users/:username` *(OptionalAuth)* — Profile with relationship flags & Redis presence.
- `GET /api/users/:username/posts` *(OptionalAuth)* — Cursor-paginated grid posts (`sort=latest|popular|old`).
- `GET /api/users/:username/following` *(OptionalAuth)* — Cursor-paginated following list.
- `GET /api/users/:username/followers` *(OptionalAuth)* — Cursor-paginated followers list.
- `POST /api/users/:username/follow` *(Auth)* — Follow user or create follow request.
- `DELETE /api/users/:username/follow` *(Auth)* — Unfollow or cancel request.
- `POST /api/users/:username/block` *(Auth)* — Block user & sever mutual follows.
- `DELETE /api/users/:username/block` *(Auth)* — Unblock user.
- `POST /api/users/:username/mute` *(Auth)* — Mute user.
- `DELETE /api/users/:username/mute` *(Auth)* — Unmute user.
- `POST /api/admin/verifications/:id/approve` *(Auth + Admin)* — Approve verification.
- `POST /api/admin/verifications/:id/reject` *(Auth + Admin)* — Reject verification.

### Stories (`/api/stories`)
- `GET /api/stories/feed` *(OptionalAuth)* — Active unexpired story groups sorted by unseen status.
- `GET /api/stories/user/:username` *(OptionalAuth)* — Active stories for a username.
- `POST /api/stories` *(Auth)* — Create 24h story (media or text-only, overlays, stickers, audio, optional poll).
- `POST /api/stories/:id/poll/vote` *(Auth)* — Cast vote (`"A"` | `"B"`) on a story poll.
- `POST /api/stories/:id/view` *(Auth)* — Record story view receipt.
- `DELETE /api/stories/:id` *(Auth)* — Delete story (creator or admin).
- `GET /api/stories/:id/views` *(Auth)* — List story viewers (creator only).

### Posts (`/api/posts`) & Feed (`/api/feed`)
- `GET /api/feed` *(OptionalAuth)* — Mixed home feed (`tab=for-you|following`, `type=ALL|MEDIA|REEL|TEXT|POLL`, `cursor`, `limit`). Returns `401` for `tab=following` when unauthenticated; excludes blocked/muted users; caches anonymous `for-you` page 1 in Redis (`20s` TTL).
- `POST /api/posts` *(Auth, 10/min)* — Create `IMAGE`, `VIDEO`, `ALBUM`, `TEXT`, `POLL`, or `REEL` post; verifies media ownership & magic bytes; enforces max 3 concurrent `PROCESSING` posts per user; enqueues `video:process` for `VIDEO`/`REEL`.
- `GET /api/posts/:id` *(OptionalAuth)* — Fetch single post with privacy/block checks (owners can view own `PROCESSING`/`FAILED` posts).
- `DELETE /api/posts/:id` *(Auth)* — Soft-delete post, decrement `User.postCount` if `READY`, invalidate caches, and enqueue delayed `post:purge_media` (`SOFT_DELETE_MEDIA_GRACE_DAYS`).
- `POST|DELETE /api/posts/:id/like` *(Auth, 60/min)* — Idempotent transactional like/unlike; enqueues `notification:post_liked`.
- `POST|DELETE /api/posts/:id/save` *(Auth, 60/min)* — Idempotent bookmark/unbookmark.
- `GET /api/posts/:id/comments` *(OptionalAuth)* — Cursor-paginated comments/replies (`parentId`).
- `POST /api/posts/:id/comments` *(Auth, 20/min)* — Create comment/reply; enqueues `notification:post_commented`.
- `DELETE /api/posts/:id/comments/:commentId` *(Auth)* — Soft-delete comment (comment author, post author, or admin).
- `POST /api/posts/:id/poll/vote` *(Auth, 30/min)* — Cast immutable poll vote (`409` on repeat vote, `400` if expired/closed).

### Live Streaming (`/api/live` & Socket.IO)
- `GET /api/live/active` *(OptionalAuth)* — Active `LIVE` sessions for Live Now strip (excludes blocked/muted & unauthorized private hosts).
- `POST /api/live/start` *(Auth, 5/min)* — Start live session, create room, issue publish token (`LiveKitProvider` or `MockLiveProvider`), emit `live:started`, enqueue `notification:live_started`.
- `GET /api/live/:id` *(OptionalAuth)* — Live session details.
- `POST /api/live/:id/end` *(Auth)* — End live session (host/admin), persist `peakViewerCount`, clear Redis viewer ZSET, emit `live:ended`.
- `POST /api/live/:id/token` *(Auth)* — Issue viewer token (`LiveKitProvider` / `MockLiveProvider`).
- `GET /api/live/:id/comments` *(OptionalAuth)* & `POST /api/live/:id/comments` *(Auth, 30/min)* — List or post rate-limited live comments.
- Socket.IO Events (`RealtimeGateway`, Firebase handshake auth): `live:join`, `live:leave`, `live:heartbeat`, `live:viewer_count`, `live:comment`, `live:new_comment`, `live:started`, `live:ended`.

### Moderation & Reports (`/api/reports`)
- `POST /api/reports` *(Auth, 10/min)* — Report `POST`, `STORY`, `USER`, `COMMENT`, or `LIVE` (`409` on duplicate).
- `GET /api/reports` *(Auth + Admin)* — Cursor-paginated moderation queue (`status` filter).
- `PATCH /api/reports/:id` *(Auth + Admin)* — Review report (`REVIEWED` | `DISMISSED` | `ACTION_TAKEN`, optional `action: 'HIDE_CONTENT'`).

### Storage (`/api/storage`)
- `POST /api/storage/presigned-url` — Generate S3/R2/MinIO presigned PUT URL.
- `POST /api/storage/upload` — Direct multipart upload (`file`, 50MB max) to `LocalStorageProvider`.
- `GET /api/storage/files/*` — Stream media from local disk (with HTTP `Range` / `206 Partial Content` support) or fallback to S3.
- `DELETE /api/storage/files/*` *(Auth)* — Delete uploaded media file.

---

## 9. Authentication & Security

- **Identity Provider**: Firebase Authentication (Email/Password & Google Sign-In; Auth Emulator supported on port `9099`).
- **Web Session Flow**:
  1. Client signs in via Firebase SDK.
  2. `AuthProvider` posts the Firebase ID token to `POST /api/auth/session` with CSRF checks (`origin`/`host` match or `x-requested-with`).
  3. Next.js verifies the ID token with `firebase-admin` and sets a 5-day `httpOnly`, `sameSite: 'lax'` `__session` cookie.
  4. `middleware.ts` checks `__session` presence for protected routes.
  5. `POST`/`GET /api/auth/logout` clears `__session`.
- **API Authorization**:
  - `AuthGuard` verifies `Authorization: Bearer <idToken>` via Firebase Admin (`adminAuth.verifyIdToken()`), auto-creates/links the PostgreSQL `User`, and attaches `request.user`.
  - `OptionalAuthGuard` attaches `request.user` if a valid token is present without rejecting anonymous callers.
  - `RolesGuard` enforces `@Roles('admin')`.
- **Storage Security**: `LocalStorageProvider.getFilePath()` normalizes paths and checks `path.relative()` to prevent directory traversal attacks.
- **Rate Limiting**: Global `ThrottlerGuard` backed by Redis (`THROTTLE_TTL`, `THROTTLE_LIMIT`), with stricter limits on `GET /api/users/check-username` (10 req / 60s).

---

## 10. External Integrations

- **Firebase Client & Admin SDK**: Authentication, ID token verification, session cookies.
- **PostgreSQL 16 (via Prisma)**: Primary relational persistence.
- **Redis 7 (via `ioredis`)**: Rate limiting, user presence (`user:presence:${id}`), username check cache, popular posts ZSET (`user:${userId}:popular_posts`), block/mute sets (`user:${actorId}:blocks`, `user:${actorId}:mutes`), and BullMQ backing store.
- **MinIO / Cloudflare R2 / AWS S3 (via `@aws-sdk/client-s3`)**: Presigned upload/download URLs and S3 fallback streaming.
- **OpenSearch (`opensearchproject/opensearch:2.12.0`)**: Provisioned in `docker-compose.yml` (ports `9200`, `9600`); **not yet integrated in application code**.
- **Web Push / FCM**: Environment variables defined in `.env.example`; **not yet integrated in worker/API**.

---

## 11. Application Data Flow

```mermaid
flowchart LR
    User[Browser / MobileShell] -->|Firebase Auth| FB[Firebase Auth]
    User -->|ID Token| NextSession[Next.js /api/auth/session]
    NextSession -->|__session Cookie| EdgeMW[Next.js Edge Middleware]
    User -->|Bearer Token + REST| NestAPI[NestJS API :4000]
    User -->|Multipart Media| StorageAPI[POST /api/storage/upload]
    StorageAPI -->|Write| LocalDisk[(uploads/)]
    NestAPI -->|Verify Token| FBAdmin[Firebase Admin]
    NestAPI -->|ORM| Postgres[(PostgreSQL :5433)]
    NestAPI -->|Cache / Presence / Sets| Redis[(Redis :6379)]
    NestAPI -->|Enqueue Jobs| BullMQ[BullMQ Queues]
    BullMQ -->|Consume| Worker[Worker Process]
    Worker -->|Cleanup Expired Stories & Files| Postgres
    Worker -->|Unlink Expired Media| LocalDisk
```

---

## 12. Dependencies & Configurations

All configuration is driven by environment variables (values omitted for security; see `.env.example`):

- **General / App**: `NODE_ENV`, `PORT`, `API_URL`, `CORS_ORIGIN`, `LOG_LEVEL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`
- **Database & Cache**: `DATABASE_URL`, `REDIS_URL`
- **Rate Limiting**: `THROTTLE_TTL`, `THROTTLE_LIMIT`
- **Firebase Client**: `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`
- **Firebase Admin**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_SERVICE_ACCOUNT_KEY`
- **OAuth (in `envSchema`)**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`
- **Storage**: `LOCAL_STORAGE_DIR`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_BUCKET_NAME`, `STORAGE_PUBLIC_URL`, `STORAGE_FORCE_PATH_STYLE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`, `MAX_VIDEO_UPLOAD_MB`, `ENABLE_ORPHAN_CLEANUP_DELETE`, `SOFT_DELETE_MEDIA_GRACE_DAYS`
- **Media / Worker Processing**: `FFMPEG_PATH`, `FFPROBE_PATH`, `MAX_VIDEO_DURATION_SEC`, `MAX_REEL_DURATION_SEC`, `FFMPEG_TIMEOUT_MS`, `VIDEO_WORKER_CONCURRENCY`, `STUCK_PROCESSING_MINUTES`
- **Live Streaming**: `LIVE_PROVIDER` (`auto` | `livekit` | `mock`), `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `NEXT_PUBLIC_LIVEKIT_URL`
- **Search & Push (planned)**: `OPENSEARCH_NODE`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

---

## 13. Existing Limitations & Technical Debt

1. **Prototype Routes Remaining**: `/social`, `/search`, `/chat`, `/chat/[id]`, and `/reels` still use mock/client state (chat backend & OpenSearch are out of scope).
2. **Missing Auth Legal Routes**: `apps/web/app/(auth)/signup/page.tsx` links to `/terms` and `/privacy`, which do not exist.
3. **Notification Delivery**: `notifications` worker logs events to stdout (FCM / Web Push dispatch not yet wired).
4. **Lint Scripts Are No-Ops**: `lint` in `apps/api`, `apps/web`, `apps/worker`, and `packages/*` runs `echo 0`; `apps/web/next.config.ts` sets `eslint: { ignoreDuringBuilds: true }`.

---

## 14. Development & Deployment Instructions

```bash
# 1. Start local infrastructure (Postgres :5433, Redis :6379, OpenSearch :9200, MinIO :9000/9001)
docker compose up -d

# 2. Install workspace dependencies
npm install

# 3. Verify PostgreSQL & Redis TCP availability
npm run check:services

# 4. Generate Prisma client & apply migrations
npm run db:generate
npm run db:migrate:deploy

# Note: If your existing dev DB was previously initialized with `npm run db:push`
# (no `_prisma_migrations` table yet), mark the baseline applied once first:
# npx prisma migrate resolve --applied 0000_baseline --schema packages/database/prisma/schema.prisma
# npm run db:migrate:deploy

# 5. Start all apps in parallel (Web :3000, API :4000, Worker)
npm run dev

# Or run individual workspaces:
npm run dev --workspace=@social/web
npm run dev --workspace=@social/api
npm run dev --workspace=@social/worker

# Verification commands:
npm run typecheck                        # Typechecks all 7 typed workspace packages
npm run test                             # Runs API Jest, Worker Jest, and Web node --test
npm run test:vitest --workspace=@social/web  # Runs Vitest component & integration suite
npm run build                            # Builds @social/database, @social/worker, @social/api, @social/web
```

*Note: Local PostgreSQL runs on port `5433` (`docker-compose.yml`), not `5432`.*

---

## 15. Architectural Decisions & Conventions

- **Shared Contracts First**: Shared DTOs live in `@social/types`, Zod schemas in `@social/validation`, and re-exports in `@social/shared`.
- **Standard API Envelope**: All NestJS REST responses are wrapped by `TransformInterceptor` / `GlobalExceptionFilter` into `{ success, data?, error?, meta }`.
- **Static-Before-Dynamic NestJS Routing**: `UsersController` defines `/me`, `/check-username`, and `/follow-requests/*` before `/:username` to prevent route parameter collisions.
- **Resilient Local-First Media Storage**: `LocalStorageProvider` stores files under `uploads/` and streams them with HTTP `Range` support, removing hard dependency on MinIO/S3 during local development.
- **Mobile-First Shell**: `MobileShell` constrains the app experience to a `390×844` mobile frame on desktop while full-screen experiences (`/create`, `/stories`) opt out or overlay indicators.

---

## 16. Future AI Assistant Instructions

1. **Verify Before Assuming**: Never assume a backend endpoint or Prisma model is wired just because a UI route or Docker service exists (e.g., `/chat`, `/search`, `Post`, OpenSearch).
2. **Preserve `AGENTS.md` Turborepo Block**: Keep the managed `<!-- BEGIN:turborepo-agent-rules -->` block in `AGENTS.md` intact.
3. **Check `packages/types` & `packages/validation` First**: Add or update shared DTOs and Zod schemas in the shared packages before modifying `apps/api` or `apps/web`.
4. **Route Ordering & Middleware**: Keep static NestJS routes above parameterized routes (`:username`), and remember `/` is public in `apps/web/middleware.ts` while `/login` & `/signup` redirect authenticated users client-side.
5. **Run Verification**: After changes, run `npm run typecheck`, `npm run test`, and `npm run build` from the root.
