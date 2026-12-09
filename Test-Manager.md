# Test Manager — Vitest & Playwright Verification Report

> **Executed:** 2026-12-08  
> **Scope:** Core Infrastructure, Authentication, User Profiles, and Full Responsive Design (`320px–1440px+`)  
> **Runners:** Node `--experimental-strip-types --test`, Vitest `v5.1.2` (`apps/web/vitest.config.mts`), & Playwright Test (`apps/web/playwright.config.ts`)

---

## 1. Execution Summary

| Suite / Check | Command | Scope | Result | Duration |
| :--- | :--- | :--- | :--- | :--- |
| **TypeScript Check** | `npm run typecheck --workspace=@social/web` | `@social/web` + unit/Vitest/E2E test files | **Passed** (0 errors) | — |
| **Node Unit Tests** | `npm run test --workspace=@social/web` | 2 files (`firebase/errors.test.ts`, `onboarding.test.ts`) | **18 / 18 Passed** | `228.39ms` |
| **Vitest Unit & Integration** | `npm run test:vitest --workspace=@social/web` | 4 files (`core-infrastructure`, `authentication`, `user-profiles`, `responsive-design`) | **36 / 36 Passed** | `7.50s` |
| **Playwright E2E (Chromium)** | `npm run test:e2e --workspace=@social/web` | 4 specs (`core-infrastructure`, `authentication`, `user-profiles`, `responsive-design`) | **29 / 29 Passed** | `2.4m` |

### Environment Snapshot During Execution
- **Live Backing Services:** PostgreSQL (`127.0.0.1:5433`), Redis (`127.0.0.1:6379`), and NestJS API (`http://localhost:4000/api`) running live during both Vitest and Playwright runs.
- **Live Web App Server:** Next.js Web (`http://localhost:3000`).
- **Mocks / Isolation Notes:**
  - In Vitest `authentication.test.ts`, `firebase-admin` (`adminAuth`), `next/headers` (`cookies`), and `server-only` are mocked to test `/api/auth/session` and `/api/auth/logout` in isolation.
  - In Vitest `user-profiles.test.tsx` and `responsive-design.test.tsx`, `next/navigation`, `next/link`, `next/image`, `useAuth`, `useNavigation`, `useUsernameCheck`, and `useAvatarUpload`/`useCoverUpload` are mocked inside `jsdom`.
  - In Playwright `authentication.spec.ts`, `user-profiles.spec.ts`, and `responsive-design.spec.ts`, Firebase Identity Toolkit (`identitytoolkit.googleapis.com`) and profile/posts/stories/onboarding API responses are intercepted via `page.route()` (with `__session` cookie injection for protected routes) for deterministic browser execution without external OAuth popups or mutating database state.
  - In Playwright `core-infrastructure.spec.ts` and Vitest `core-infrastructure.test.ts`, checks hit the **live** PostgreSQL (`5433`), Redis (`6379`), and NestJS API (`4000`) endpoints directly.

---

## 2. Configuration & Test Files Created

| File | Purpose |
| :--- | :--- |
| [apps/web/vitest.config.mts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/vitest.config.mts) | Vitest config (`jsdom` default, React plugin, `@` and `@social/*` path aliases) |
| [apps/web/vitest.setup.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/vitest.setup.ts) | Conditional `jsdom` setup (`@testing-library/jest-dom/vitest`, `IntersectionObserver`, `matchMedia`) |
| [apps/web/playwright.config.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/playwright.config.ts) | Playwright Test config targeting `http://localhost:3000` with cached Chromium resolution and JSON reporter |
| [apps/web/tests-vitest/core-infrastructure.test.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-vitest/core-infrastructure.test.ts) | 9 Vitest tests for Turborepo, Docker, Postgres, Redis, NestJS API, logging, rate limiting, and Swagger |
| [apps/web/tests-vitest/authentication.test.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-vitest/authentication.test.ts) | 11 Vitest tests for Firebase error translation, onboarding status, middleware guards, and session/logout APIs |
| [apps/web/tests-vitest/user-profiles.test.tsx](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-vitest/user-profiles.test.tsx) | 5 Vitest React component tests for ProfileHeader, ProfileStats, ProfileCompletenessCard, ProfilePostsGrid, and EditProfileModal |
| [apps/web/tests-vitest/responsive-design.test.tsx](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-vitest/responsive-design.test.tsx) | 11 Vitest component tests for `ResponsiveDialog`, `ToastBanner`, `VerifiedBadge`, `Input`, `MobileShell`, `BottomTabBar`/`SideNav`, `ProfileStats` grid flip, `ReportBottomSheet`, and `AccountContactFields` |
| [apps/web/tests-e2e/specs/core-infrastructure.spec.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-e2e/specs/core-infrastructure.spec.ts) | 4 Playwright tests against live NestJS `/api/health`, `/api/docs`, validation filter, and Redis rate limiting |
| [apps/web/tests-e2e/specs/authentication.spec.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-e2e/specs/authentication.spec.ts) | 6 Playwright tests covering protected routes, email/password login, Google Sign-In, signup validation, password reset, and `__session` cookies |
| [apps/web/tests-e2e/specs/user-profiles.spec.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-e2e/specs/user-profiles.spec.ts) | 4 Playwright tests covering profile view, online presence, 3D stats flip card, completeness card, posts grid, edit modal, and `/profile/daniel` |
| [apps/web/tests-e2e/specs/responsive-design.spec.ts](file:///c:/Users/AFIZ/Documents/gg-ag-1-pr/apps/web/tests-e2e/specs/responsive-design.spec.ts) | 15 Playwright E2E tests verifying 0 horizontal overflow across 5 breakpoints × 14 routes (70 route-viewport checks), adaptive navigation, multi-column layouts, dialogs/modals, profile grid scaling, and `/create` overlay geometry |

---

## 3. Feature-by-Feature Test Details

### A. Core Infrastructure
**Covered Features:** Turborepo monorepo, Docker services, NestJS API, PostgreSQL, Redis, Pino logging, Redis rate limiting, and Swagger/OpenAPI.

#### Vitest (`apps/web/tests-vitest/core-infrastructure.test.ts`) — 9 Passed
1. `defines Turborepo pipeline tasks (build, dev, lint, typecheck, test) and monorepo workspaces` — Verifies `package.json` workspaces (`apps/*`, `packages/*`) and `turbo.json` task pipeline (`^build`). **PASSED**
2. `configures Docker services (PostgreSQL, Redis, OpenSearch, MinIO) in docker-compose.yml` — Verifies PostgreSQL 16 (`5433:5432`), Redis 7 (`6379:6379`), OpenSearch, and MinIO service definitions. **PASSED**
3. `validates environment configuration schema via @social/validation envSchema` — Verifies numeric coercion and defaults for `PORT`, `THROTTLE_TTL`, and `THROTTLE_LIMIT`. **PASSED**
4. `verifies PostgreSQL (5433) and Redis (6379) TCP reachability` — Live TCP socket checks to `127.0.0.1:5433` and `127.0.0.1:6379`. **PASSED**
5. `configures Pino logging, global /api prefix, ValidationPipe, and Swagger in apps/api/src/main.ts` — Verifies `app.useLogger(pinoLogger)`, `LoggerModule.forRootAsync`, `x-request-id`, `RedisThrottlerStorageService`, `GlobalExceptionFilter`, `TransformInterceptor`, and `SwaggerModule.setup('api/docs', ...)`. **PASSED**
6. `GET /api/health verifies NestJS API, PostgreSQL & Redis status with standard envelope` — Hits live `http://localhost:4000/api/health`, confirming `database.status === 'up'`, `redis.status === 'up'`, and `meta.timestamp`. **PASSED**
7. `serves Swagger UI (/api/docs) and OpenAPI 3.0 JSON (/api/docs-json)` — Verifies HTML Swagger UI and OpenAPI 3.0 JSON schema (`Social Media Platform API`, `/api/health`, `/api/users/me`, `bearer` security scheme). **PASSED**
8. `enforces ValidationPipe + GlobalExceptionFilter normalized error envelope` — Calls `GET /api/users/check-username` without `u`, asserting `400` and `{ success: false, error: { code, message }, meta }`. **PASSED**
9. `applies Redis-backed rate limiting headers (X-RateLimit-Limit & X-RateLimit-Remaining)` — Verifies `x-ratelimit-limit > 0` and remaining quota tracking across requests. **PASSED**

#### Playwright (`apps/web/tests-e2e/specs/core-infrastructure.spec.ts`) — 4 Passed
1. `GET /api/health confirms PostgreSQL & Redis are up with standard API envelope` — **PASSED** (`217ms`)
2. `Swagger UI (/api/docs) renders Social Media Platform API docs & OpenAPI JSON (/api/docs-json)` — Loads `/api/docs` in Chromium and verifies `.swagger-ui.swagger-container` and `Social Media Platform API` heading plus OpenAPI paths. **PASSED** (`1.3s`)
3. `ValidationPipe & GlobalExceptionFilter return normalized error envelope and preserve CORS` — Sends `Origin: http://localhost:3000` and `x-request-id`, asserting `400`, `access-control-allow-origin`, and normalized error JSON. **PASSED** (`31ms`)
4. `Redis-backed ThrottlerGuard returns X-RateLimit headers and enforces 429 on burst` — Verifies `X-RateLimit-*` headers and triggers `429` via a 32-request burst on `/api/users/check-username`. **PASSED** (`1.3s`)

---

### B. Authentication
**Covered Features:** Firebase email/password, Google Sign-In, password reset, secure sessions, HTTP-only cookies, and Edge middleware protected routes.

#### Vitest (`apps/web/tests-vitest/authentication.test.ts`) — 11 Passed
1. `maps Firebase error codes to user-friendly messages` (`auth/invalid-credential`, `auth/email-already-in-use`, `auth/weak-password`, `auth/popup-closed-by-user`, `auth/user-token-expired`, `auth/unauthorized-domain`). **PASSED**
2. `computes 3-state onboarding status cleanly` (`COMPLETED`, `SKIPPED`, `NOT_COMPLETED`). **PASSED**
3. `redirects unauthenticated requests on protected routes to /login?redirect=...` (`/profile`, `/create-profile`, `/create`, `/chat`, `/social`, `/stories`, `/search` -> `307`). **PASSED**
4. `allows public routes and public username profiles without __session cookie` (`/`, `/login`, `/signup`, `/forgot-password`, `/splash`, `/profile/daniel`, `/api/auth/session`, `/images/logo.png` -> `200`). **PASSED**
5. `allows protected routes when __session cookie is present` (`/profile` -> `200`). **PASSED**
6. `POST /api/auth/session`: `rejects cross-origin CSRF requests with 403 Forbidden`. **PASSED**
7. `POST /api/auth/session`: `rejects requests missing both origin and x-requested-with header with 403`. **PASSED**
8. `POST /api/auth/session`: `returns 400 when idToken is missing`. **PASSED**
9. `POST /api/auth/session`: `returns 401 when Firebase Admin verifyIdToken rejects an invalid token`. **PASSED**
10. `POST /api/auth/session`: `verifies ID token and sets httpOnly __session cookie with 5-day maxAge`. **PASSED**
11. `POST and GET /api/auth/logout clear __session cookie cleanly` (`maxAge: 0` + `cookies().delete('__session')`). **PASSED**

#### Playwright (`apps/web/tests-e2e/specs/authentication.spec.ts`) — 6 Passed
1. `Middleware protects private routes and allows public routes without __session cookie` — **PASSED** (`6.1s`)
2. `Login UI validates empty fields, toggles password visibility, and signs in with Firebase email/password + __session` — **PASSED** (`3.2s`)
3. `Google Sign-In button is accessible and handles cancelled popup gracefully` — **PASSED** (`3.0s`)
4. `Signup UI enforces field validation and password strength` — **PASSED** (`2.2s`)
5. `Password Reset (/forgot-password) dispatches reset email and displays confirmation` — **PASSED** (`1.8s`)
6. `Session & Logout API endpoints enforce CSRF, reject invalid tokens, and clear __session cookie` — **PASSED** (`3.7s`)

---

### C. User Profiles
**Covered Features:** Profile viewing & editing, 3D stats flip card, profile completeness, online presence indicator, and 3-column posts grid.

#### Vitest (`apps/web/tests-vitest/user-profiles.test.tsx`) — 5 Passed
1. `ProfileHeader renders identity, verified badge, creator category, and online presence dot` — Verifies `isOnline` toggling `[title="Online now"]`, verified badge, `@username`, category pill, and `More options` callback. **PASSED**
2. `ProfileStats renders formatted counts and flips 3D card between Stats and Bio/Details` — Verifies `48.2k` / `1,120` / `184` formatting, `BIO` <-> `STATS` flip tabs, website/location display, and `more`/`less` bio toggle. **PASSED**
3. `ProfileCompletenessCard computes & displays missing field nudges and presence actions` — Verifies `computeProfileCompleteness`, `countGraphemes`, `parseBioTokens`, missing field pills (`+ Add cover`), and presence action callbacks. **PASSED**
4. `ProfilePostsGrid renders loading, error/retry, empty, and 3-column post grid with media badges` — Verifies 9-tile loading skeleton, error retry button, empty state, `ALBUM`/`VIDEO` badge icons, and `onPostClick`. **PASSED**
5. `EditProfileModal validates inputs and submits profile updates via updateProfile` — Verifies editing display name and calling `updateProfile` with `completeOnboarding: true`. **PASSED**

#### Playwright (`apps/web/tests-e2e/specs/user-profiles.spec.ts`) — 4 Passed
1. `renders profile header, online presence dot, verified badge, and 3D stats flip card with bio expansion` — **PASSED** (`3.8s`)
2. `renders Profile Completeness card, Presence Management, and 3-column Posts Grid with sort chips` — **PASSED** (`2.4s`)
3. `Edit Profile modal updates display name and bio and refreshes profile view` — **PASSED** (`2.4s`)
4. `Public user profile route (/profile/daniel) displays target user info and Follow/Message actions` — **PASSED** (`2.4s`)

---

### D. Responsive Design (`320px–1440px+`)
**Responsive Test Plan Matrix:**
- **Breakpoints Covered:** Small mobile (`320×568`), Standard mobile (`375×812`), Tablet (`768×1024`), Laptop (`1280×800`), Desktop (`1440×900`).
- **Routes Audited (14 routes × 5 viewports = 70 route-viewport checks):** Public/Auth (`/login`, `/signup`, `/forgot-password`, `/splash`), App Navigation Routes (`/`, `/social`, `/search?q=olivia`, `/profile`, `/profile/oliviamartinez`), and Standalone/Fullscreen Flows (`/chat`, `/chat/daniel`, `/create`, `/stories`, `/create-profile`).
- **Core Invariants Asserted:** `document.documentElement.scrollWidth <= window.innerWidth`, `document.body.scrollWidth <= window.innerWidth`, adaptive `<768px` (`BottomTabBar`) vs `>=768px` (`SideNav`) navigation switching, centered `ResponsiveDialog` modal bounds on desktop & bottom-sheet bounds on mobile, CSS Grid 3D flip card sizing without fixed inline heights, responsive multi-column profile grid scaling (`3` -> `4` columns), split-pane chat sidebar visibility at `md+`, desktop right rail (`Active Stories`) visibility at `xl+`, and non-overlapping `/create` camera permission overlay geometry.

#### Vitest (`apps/web/tests-vitest/responsive-design.test.tsx`) — 11 Passed (`920ms`)
1. `ResponsiveDialog`: `renders mobile bottom-sheet & md+ centered modal classes and locks body scroll` — Verifies `items-end md:items-center`, `rounded-t-3xl md:rounded-3xl`, `max-h-[90dvh]`, `md:max-w-lg`, and `document.body.style.overflow` lock/restore. **PASSED**
2. `ResponsiveDialog`: `invokes onClose on Escape key press and backdrop click, and skips render when closed` — **PASSED**
3. `ToastBanner`: `renders ToastBanner with viewport-clamped width and accessible status role` — Verifies `role="status"`, `aria-live="polite"`, `max-w-[calc(100vw-2rem)]`, and `sm:max-w-sm`. **PASSED**
4. `VerifiedBadge`: `renders VerifiedBadge SVG with accessible label` (`aria-label="Verified"`). **PASSED**
5. `Input`: `renders Input with flex min-w-0 layout supporting leftIcon, rightAdornment, and error` — Verifies `flex-1 min-w-0` without hardcoded `pr-24` overlap. **PASSED**
6. `MobileShell`: `renders fluid viewport container without fixed 390px/844px frame or fake 9:41 status bar` — Verifies `min-h-[100dvh] w-full` and absence of `max-w-[390px]`, `844px`, and `9:41`. **PASSED**
7. `BottomTabBar`: `renders BottomTabBar for <md screens with primary tabs and active route highlight` — Verifies `md:hidden`, `/`, `/social`, `/create`, `/profile` links, and active `aria-current="page"`. **PASSED**
8. `SideNav`: `renders SideNav for md+ screens with Search link and auth-aware footer` — Verifies `hidden md:flex`, `/search`, `/create`, and logged-out/authenticated footer states. **PASSED**
9. `ProfileStats`: `uses CSS Grid overlay (col-start-1 row-start-1) for front and back faces without fixed inline height` — Verifies grid layering without fixed inline height and `rotate-y-180` + `more`/`less` toggle. **PASSED**
10. `ReportBottomSheet`: `renders ReportBottomSheet inside ResponsiveDialog and validates required reason` — Verifies disabled/required validation and submit callback. **PASSED**
11. `AccountContactFields`: `renders AccountContactFields responsive contact grid and Business hours sheet` — Verifies `grid-cols-2 xs:grid-cols-3` contact chip grid and category/hours modal sheet. **PASSED**

#### Playwright (`apps/web/tests-e2e/specs/responsive-design.spec.ts`) — 15 Passed
1. `Public routes have zero horizontal overflow across all 5 breakpoints — small-mobile (320x568)` — **PASSED** (`5.3s`)
2. `Public routes have zero horizontal overflow across all 5 breakpoints — standard-mobile (375x812)` — **PASSED** (`4.0s`)
3. `Public routes have zero horizontal overflow across all 5 breakpoints — tablet (768x1024)` — **PASSED** (`3.9s`)
4. `Public routes have zero horizontal overflow across all 5 breakpoints — laptop (1280x800)` — **PASSED** (`3.9s`)
5. `Public routes have zero horizontal overflow across all 5 breakpoints — desktop (1440x900)` — **PASSED** (`3.8s`)
6. `App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints — small-mobile (320x568)` — **PASSED** (`20.8s`)
7. `App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints — standard-mobile (375x812)` — **PASSED** (`12.2s`)
8. `App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints — tablet (768x1024)` — **PASSED** (`12.4s`)
9. `App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints — laptop (1280x800)` — **PASSED** (`12.6s`)
10. `App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints — desktop (1440x900)` — **PASSED** (`12.4s`)
11. `Home feed: Active Stories rail visibility at 320px/768px/1440px + Comments & Report dialogs` — **PASSED** (`4.0s`)
12. `Social discovery page: Community modal fits inside 320px and 1440px viewports` — **PASSED** (`2.8s`)
13. `Chat view: split-pane Messages sidebar adapts at <768px vs >=768px and diagram modal fits viewport` — **PASSED** (`2.2s`)
14. `Profile page: 3D flip card, EditProfileModal sizing, and grid column scaling` — Verifies `3` -> `4` CSS Grid columns (`lg:grid-cols-4`), bio flip/expansion, and dialog viewport bounds. **PASSED** (`4.2s`)
15. `Create camera view: permission overlay card does not overlap top toolbar or bottom mode toggle` — Verifies vertical separation from both flash/sound top bar (`y=112 >= bottom`) and bottom `Text` mode pill at `320px` and `1440px`. **PASSED** (`4.4s`)

---

## 4. How to Re-Run

```bash
# Typecheck web app & test files
npm run typecheck --workspace=@social/web

# Run Node native unit tests
npm run test --workspace=@social/web

# Run all Vitest unit & component tests (or filter responsive suite)
npm run test:vitest --workspace=@social/web
npx --workspace=@social/web vitest run tests-vitest/responsive-design.test.tsx

# Run all Playwright E2E tests (requires web :3000 & api :4000 running)
npm run test:e2e --workspace=@social/web
npx --workspace=@social/web playwright test tests-e2e/specs/responsive-design.spec.ts
```
