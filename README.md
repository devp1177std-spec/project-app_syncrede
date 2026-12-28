# Production Social Media Application

A scalable, production-grade social media platform architecture built feature-by-feature using modern full-stack web and backend technologies.

## Tech Stack Overview

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | Next.js 15, React 19, TypeScript | Fast, SEO-friendly UI, App Router |
| **Styling & UI** | Tailwind CSS, shadcn/ui | Consistent, accessible design system |
| **Backend** | NestJS, TypeScript | REST APIs, business logic, WebSocket gateways |
| **Database** | PostgreSQL | Relational persistence |
| **ORM** | Prisma | Schema modeling & type-safe queries |
| **Cache & Realtime** | Redis, Socket.IO | Real-time chat/presence, fast session/feed caching |
| **Background Tasks** | BullMQ | Asynchronous job queues |
| **File Storage & CDN** | Cloudflare R2, Cloudflare CDN | S3-compatible media storage & fast edge delivery |
| **Video Processing** | FFmpeg (via BullMQ) | Asynchronous transcoding and thumbnail generation |
| **Search Engine** | OpenSearch | Full-text search for users, posts, and hashtags |
| **Authentication** | Firebase Authentication | User authentication & identity management |
| **Notifications** | Web Push, FCM | Real-time and push notifications |

---

## Monorepo Architecture

```text
social-media-app/
├── apps/
│   ├── web/               # Next.js 15 web client
│   ├── api/               # NestJS backend application
│   └── worker/            # BullMQ background worker service
│
├── packages/
│   ├── database/          # Prisma schema, migrations, database client
│   ├── types/             # Shared TypeScript types, Socket events, API responses
│   ├── config/            # Shared base tsconfig and lint rules
│   └── validation/        # Shared Zod validation schemas
│
├── docker-compose.yml     # Local PostgreSQL, Redis, and OpenSearch
├── turbo.json             # Turborepo build pipeline
└── package.json           # npm workspaces configuration
```

---

## Getting Started

### 1. Prerequisites
- **Node.js**: v20 or v22+ (tested with v24)
- **npm**: v10+
- **Docker** *(Optional)*: For running local Postgres, Redis, and OpenSearch

### 2. Environment Setup
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

### 3. Start Local Infrastructure (Optional)
If running local database and cache services:
```bash
docker compose up -d
```

### 4. Install Dependencies
```bash
npm install
```

### 5. Generate Database Client & Apply Migrations
```bash
npm run db:generate

# Fresh database:
npm run db:migrate:deploy

# Existing dev DB previously created with `db:push` (mark baseline applied first):
npx prisma migrate resolve --applied 0000_baseline --schema packages/database/prisma/schema.prisma
npm run db:migrate:deploy
```

### 6. FFmpeg & Storage Configuration (Worker Video Processing & Cleanup)
- **Media binaries**: `apps/worker` checks `FFMPEG_PATH` and `FFPROBE_PATH` first, then falls back to `ffmpeg-static` / `ffprobe-static` (dev fallback) or system `ffmpeg` / `ffprobe` on `PATH`. The worker exits fast on startup if neither is available.
- **Storage path & limits**: `LOCAL_STORAGE_DIR` resolves identically in API and worker via `resolveLocalStorageDir()` (`<repo>/uploads` by default). Direct uploads stay capped at `50MB`; larger videos up to `MAX_VIDEO_UPLOAD_MB` use S3/MinIO presigned URLs (`POST /api/storage/presigned-url`).
- **Duration & concurrency**: `MAX_REEL_DURATION_SEC` (default `30`), `MAX_VIDEO_DURATION_SEC` (default `180`), `FFMPEG_TIMEOUT_MS` (default `300000`), `VIDEO_WORKER_CONCURRENCY` (default `2`), `STUCK_PROCESSING_MINUTES` (default `15`).
- **Orphan sweeper (local storage only in M3)**: Daily `storage:cleanup_orphans` runs in **dry-run log-only mode** by default. Real file deletion only happens when `ENABLE_ORPHAN_CLEANUP_DELETE=true`, and never touches files younger than 24 hours, DB-referenced media, or `UPLOADING`/`PROCESSING` post assets. `SOFT_DELETE_MEDIA_GRACE_DAYS` (default `7`) controls delayed media purge after soft-delete.

### 7. Run the Application
Run all services simultaneously using Turbo:
```bash
npm run dev
```

Or run individual workspaces:
```bash
# Next.js Web App (http://localhost:3000)
npm run dev --workspace=@social/web

# NestJS API (http://localhost:4000/api)
npm run dev --workspace=@social/api

# BullMQ Worker
npm run dev --workspace=@social/worker
```

### 8. Next.js Dev Server Troubleshooting & Clean Restart

The web app (`apps/web`) uses safe dev startup and clean-restart scripts to prevent and recover from `ChunkLoadError` (such as `Loading chunk app/layout failed (timeout: http://localhost:3000/_next/static/chunks/app/layout.js)`).

#### Commands
```bash
# Normal startup (checks port 3000, preserves .next cache, never kills other processes)
npm run dev
npm run dev --workspace=@social/web

# Clean restart (safely stops this project's Next.js server, clears apps/web/.next, restarts)
npm run dev:clean
npm run dev:clean --workspace=@social/web
```

#### Common `ChunkLoadError` Causes
- Multiple `next dev` instances running simultaneously against the same `apps/web/.next` directory.
- Manually deleting `apps/web/.next` while the Next.js dev server is still running.
- Stale browser tabs or cached scripts referencing chunks from a previous build or interrupted compile.
- An unresolved Next.js compilation error preventing `app/layout` chunks from finishing.

#### Prevention Steps
- Keep only **one** Next.js dev server running on port `3000`. Normal startup automatically blocks a second instance if this project's server is already running.
- Never delete `apps/web/.next` manually while `next dev` is running.
- Do **not** clear `.next` for ordinary syntax, import, or TypeScript compilation errors—fix the code error shown in the terminal first.
- Use `npm run dev:clean` only when you need an intentional clean restart.

#### Recovery Procedure (`ChunkLoadError`)
1. Check whether the development server is responding at `http://localhost:3000`.
2. Check the terminal output for Next.js compilation errors and fix them first.
3. Check for stale browser chunks (close extra tabs or check DevTools network errors).
4. Perform a hard refresh in the browser (`Ctrl + Shift + R`).
5. If the problem persists, run `npm run dev:clean`.
6. If it still fails after `npm run dev:clean`, review the diagnostic output printed in the terminal (port ownership, server HTTP response, Node.js version, and original error stack) instead of repeatedly clearing the cache.

#### Troubleshooting Port Conflicts
- If port `3000` is occupied by **this project**, reuse the running server at `http://localhost:3000` or run `npm run dev:clean`.
- If port `3000` is occupied by an **unrelated process**, neither `npm run dev` nor `npm run dev:clean` will terminate it. Stop that process manually or run on another port (for example, `PORT=3001 npm run dev --workspace=@social/web`).
- To preview what `dev:clean` would do without stopping anything or deleting files, run:
  ```bash
  node scripts/dev-clean.js --dry-run
  ```

---

## Feature-by-Feature Roadmap
- [x] **Feature 0: Monorepo Foundation & Core Infrastructure**
- [x] **Feature 1: Authentication & User Accounts (Firebase Authentication + NestJS Guards)**
- [x] **Feature 2: User Profiles & Follows System**
- [x] **Feature 3: Posts, Polls, & Dual Storage (S3/MinIO + Local Disk)**
- [x] **Feature 4: Comments, Likes, Saves & Reports Moderation**
- [x] **Feature 5: Mixed Home Feed (`GET /api/feed` + Redis Public Cache)**
- [x] **Feature 6: Live Streaming & Realtime Gateway (Socket.IO Redis Adapter + LiveKit WebRTC)**
- [x] **Feature 7: Video Processing Pipeline (BullMQ + FFmpeg + Orphan Sweeper)**
- [ ] **Feature 8: Push Notifications Dispatch (FCM / Web Push — currently log-only)**
- [ ] **Feature 9: Full-Text Search (OpenSearch) & Chat Backend**
