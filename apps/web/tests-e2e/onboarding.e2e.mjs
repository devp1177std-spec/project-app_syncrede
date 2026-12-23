import { createRequire } from 'node:module';
import assert from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright-core');
} catch {
  playwright = require('C:/Users/AFIZ/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright-core');
}
const { chromium } = playwright;

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const SCREENSHOT_DIR = path.resolve('apps/web/tests-e2e/verification-screenshots');

if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function makeFakeJwt(uid = 'e2e_user_1', email = 'olivia@example.com') {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://securetoken.google.com/social-media-app-dev',
      aud: 'social-media-app-dev',
      user_id: uid,
      sub: uid,
      email,
      email_verified: true,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

async function setupAuthenticatedContext(browser, initialState = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  await context.addCookies([
    {
      name: '__session',
      value: 'e2e_mock_session_cookie',
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);

  const state = {
    step: initialState.step ?? 1,
    onboardingCompletedAt: null,
    onboardingSkipped: false,
    name: initialState.name ?? 'Olivia Martinez',
    username: initialState.username ?? null,
    avatarUrl: initialState.avatarUrl ?? null,
    coverImage: initialState.coverImage ?? null,
    avatarCrop: initialState.avatarCrop ?? { zoom: 1.15, x: 0.5, y: 0.5 },
    coverFocal: initialState.coverFocal ?? { x: 0.5, y: 0.5 },
    bio: initialState.bio ?? '',
    accountType: initialState.accountType ?? 'PERSONAL',
    location: initialState.location ?? '',
    lat: null,
    lng: null,
    links: initialState.links ?? [],
    businessDetails: initialState.businessDetails ?? null,
    profilePatchCalls: [],
  };

  const page = await context.newPage();
  const fakeJwt = makeFakeJwt();

  // Mock Firebase Auth REST endpoints so signIn/signUp produces a persistent Firebase user
  await page.route('https://identitytoolkit.googleapis.com/**', async (route) => {
    const url = route.request().url();
    if (url.includes('accounts:signUp') || url.includes('accounts:signInWithPassword')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kind: 'identitytoolkit#SignupNewUserResponse',
          idToken: fakeJwt,
          email: 'olivia@example.com',
          refreshToken: 'e2e-refresh-token',
          expiresIn: '3600',
          localId: 'e2e_user_1',
          displayName: state.name,
        }),
      });
    }
    if (url.includes('accounts:lookup')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kind: 'identitytoolkit#GetAccountInfoResponse',
          users: [
            {
              localId: 'e2e_user_1',
              email: 'olivia@example.com',
              displayName: state.name,
              emailVerified: true,
            },
          ],
        }),
      });
    }
    if (url.includes('accounts:update')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          localId: 'e2e_user_1',
          email: 'olivia@example.com',
          displayName: state.name,
          idToken: fakeJwt,
          refreshToken: 'e2e-refresh-token',
          expiresIn: '3600',
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('https://securetoken.googleapis.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: fakeJwt,
        id_token: fakeJwt,
        refresh_token: 'e2e-refresh-token',
        expires_in: '3600',
        user_id: 'e2e_user_1',
      }),
    }),
  );

  // Next.js session endpoints
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) }),
  );
  await page.route('**/api/auth/logout', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) }),
  );

  // Backend API endpoints
  await page.route('**/api/users/check-username**', (route) => {
    const u = new URL(route.request().url()).searchParams.get('u')?.toLowerCase() || '';
    if (u === 'olivia') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { available: false, reason: 'TAKEN', suggestions: ['olivia_m', 'olivia_1'] },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { available: true, reason: 'AVAILABLE' },
      }),
    });
  });

  await page.route('**/api/users/me/onboarding', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          step: state.step,
          status: state.onboardingCompletedAt
            ? 'COMPLETED'
            : state.onboardingSkipped
              ? 'SKIPPED'
              : 'NOT_COMPLETED',
          values: {
            name: state.name,
            username: state.username,
            avatarUrl: state.avatarUrl,
            coverImage: state.coverImage,
            avatarCrop: state.avatarCrop,
            coverFocal: state.coverFocal,
            bio: state.bio,
            accountType: state.accountType,
            location: state.location,
            lat: state.lat,
            lng: state.lng,
            links: state.links,
            businessDetails: state.businessDetails,
          },
          completeness: {
            percentage: 25,
            missing: ['cover', 'bio'],
            breakdown: {
              avatar: Boolean(state.avatarUrl),
              cover: Boolean(state.coverImage),
              bio: Boolean(state.bio),
              links: state.links.length > 0,
              location: Boolean(state.location),
              businessDetails: false,
            },
          },
        },
      }),
    }),
  );

  await page.route('**/api/users/me/onboarding/complete', (route) => {
    state.onboardingCompletedAt = new Date().toISOString();
    state.onboardingSkipped = false;
    state.step = 4;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          id: 'e2e_user_1',
          displayName: state.name,
          username: state.username || 'olivia_m',
          bio: state.bio,
          avatar: state.avatarUrl,
          cover: state.coverImage,
          location: state.location,
          verified: false,
          isOnline: true,
          isPrivate: false,
          followerCount: 0,
          followingCount: 0,
          postCount: 0,
          relationship: {
            isFollowing: false,
            isFollowedBy: false,
            isBlocked: false,
            requested: false,
          },
          onboardingStatus: 'COMPLETED',
          onboardingCompletedAt: state.onboardingCompletedAt,
          onboardingSkipped: false,
        },
      }),
    });
  });

  await page.route('**/api/users/me/profile', async (route) => {
    const body = route.request().postDataJSON() || {};
    state.profilePatchCalls.push(body);
    if (body.name !== undefined) state.name = body.name;
    if (body.username !== undefined) state.username = body.username;
    if (body.bio !== undefined) state.bio = body.bio;
    if (body.avatarUrl !== undefined) state.avatarUrl = body.avatarUrl;
    if (body.coverImage !== undefined) state.coverImage = body.coverImage;
    if (body.avatarCrop !== undefined) state.avatarCrop = body.avatarCrop;
    if (body.coverFocal !== undefined) state.coverFocal = body.coverFocal;
    if (body.accountType !== undefined) state.accountType = body.accountType;
    if (body.location !== undefined) state.location = body.location;
    if (body.links !== undefined) state.links = body.links;
    if (body.businessDetails !== undefined) state.businessDetails = body.businessDetails;
    if (body.onboardingStep !== undefined) {
      state.step = Math.max(state.step, body.onboardingStep);
    }
    if (body.skip) {
      state.onboardingSkipped = true;
      state.onboardingCompletedAt = null;
    } else if (body.completeOnboarding === true) {
      state.onboardingCompletedAt = new Date().toISOString();
      state.onboardingSkipped = false;
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          id: 'e2e_user_1',
          name: state.name,
          email: 'olivia@example.com',
          username: state.username,
          avatarUrl: state.avatarUrl,
          coverImage: state.coverImage,
          bio: state.bio,
          location: state.location,
          accountType: state.accountType,
          onboardingStep: state.step,
          isVerified: false,
          onboardingCompletedAt: state.onboardingCompletedAt,
          onboardingSkipped: state.onboardingSkipped,
          onboardingStatus: state.onboardingCompletedAt
            ? 'COMPLETED'
            : state.onboardingSkipped
              ? 'SKIPPED'
              : 'NOT_COMPLETED',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      }),
    });
  });

  await page.route('**/api/users/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          id: 'e2e_user_1',
          displayName: state.name,
          username: state.username || 'olivia_m',
          bio: state.bio,
          avatar: state.avatarUrl,
          cover: state.coverImage,
          location: state.location,
          verified: false,
          isOnline: true,
          isPrivate: false,
          followerCount: 0,
          followingCount: 0,
          postCount: 0,
          relationship: {
            isFollowing: false,
            isFollowedBy: false,
            isBlocked: false,
            requested: false,
          },
          onboardingStep: state.step,
          onboardingCompletedAt: state.onboardingCompletedAt,
          onboardingSkipped: state.onboardingSkipped,
          onboardingStatus: state.onboardingCompletedAt
            ? 'COMPLETED'
            : state.onboardingSkipped
              ? 'SKIPPED'
              : 'NOT_COMPLETED',
        },
      }),
    }),
  );

  // Sign in via /login so Firebase Client SDK sets auth.currentUser in IndexedDB
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('input#identifier', 'olivia@example.com');
  await page.fill('input#password', 'Password123!');
  await page.click('button:has-text("Log In")');
  await page.waitForURL('**/create-profile', { timeout: 15000 });

  return { context, page, state };
}

async function runTests() {
  console.log('Running 4-Step Onboarding Playwright E2E Suite...');
  const browser = await chromium.launch({ headless: true });

  try {
    // 1. Happy path + username taken -> suggestion applied
    console.log('1) Testing username taken -> suggestion -> 4-step happy path...');
    {
      const { context, page, state } = await setupAuthenticatedContext(browser);

      await page.waitForSelector('h1:has-text("Claim your handle")');
      await page.fill('input#onboarding-display-name', 'Olivia Martinez');
      await page.fill('input#onboarding-username', 'olivia');

      await page.waitForSelector('text=@olivia is already taken', { timeout: 5000 });
      const continueBtn = page.locator('button:has-text("Continue")');
      assert.strictEqual(await continueBtn.isDisabled(), true, 'Continue must be disabled when taken');

      await page.click('button:has-text("Try @olivia_m")');
      await page.waitForSelector('text=Available', { timeout: 5000 });
      assert.strictEqual(await continueBtn.isDisabled(), false, 'Continue must enable once available');

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'onboarding-step1.png') });
      await continueBtn.click();

      // Step 2: Visuals
      await page.waitForSelector('h1:has-text("Photo & cover image")', { timeout: 5000 });
      await page.waitForSelector('text=Step 2 of 4');
      await page.waitForSelector('text=Drag to reposition');
      await page.waitForSelector('text=Circular crop preview');
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'onboarding-step2.png') });
      await page.click('button:has-text("Continue")');

      // Step 3: Bio
      await page.waitForSelector('h1:has-text("Write your bio")', { timeout: 5000 });
      await page.waitForSelector('text=Step 3 of 4');
      await page.fill(
        'textarea#onboarding-bio',
        'Spatial architect & minimalist designer with @studio_north #Architecture',
      );
      await page.click('button[aria-label="Insert ✨ emoji"]');
      await page.waitForSelector('text=@studio_north');
      await page.waitForSelector('text=#Architecture');
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'onboarding-step3.png') });
      await page.click('button:has-text("Continue")');

      // Step 4: Account & contact (Business)
      await page.waitForSelector('text=Step 4 of 4', { timeout: 5000 });
      await page.click('button[role="radio"]:has-text("Business")');
      await page.waitForSelector('text=Business Category & Hours');
      await page.click('button:has-text("Set category & opening hours")');
      await page.fill('input#sheet-category', 'Architecture Studio');
      await page.click('div[role="dialog"] button:has-text("Save")');

      await page.fill('input#onboarding-link-0', 'https://oliviamartinez.studio');
      await page.fill('input#onboarding-location', 'San Francisco, CA');
      await page.fill('input#onboarding-business-address', '123 Market St, San Francisco, CA 94105');
      await page.fill('input#onboarding-business-phone', '+14155551234');
      await page.fill('input#onboarding-business-email', 'studio@olivia.design');

      const getDirectionsHref = await page
        .locator('a:has-text("Get Directions")')
        .getAttribute('href');
      assert.strictEqual(
        getDirectionsHref,
        'https://www.google.com/maps/search/?api=1&query=123%20Market%20St%2C%20San%20Francisco%2C%20CA%2094105',
      );
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'onboarding-step4.png') });

      await page.click('button:has-text("Finish setup")');
      await page.waitForURL(`${BASE_URL}/`, { timeout: 10000 });
      assert.ok(state.onboardingCompletedAt, 'Onboarding should be marked completed');
      console.log('   ✓ Happy path & username suggestion passed');
      await context.close();
    }

    // 2. Resume at server onboardingStep after refresh
    console.log('2) Testing resume at server onboardingStep after refresh...');
    {
      const { context, page } = await setupAuthenticatedContext(browser, {
        step: 3,
        username: 'olivia_m',
        bio: 'Saved bio from server #Design',
      });

      await page.waitForSelector('text=Step 3 of 4', { timeout: 5000 });
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('text=Step 3 of 4', { timeout: 10000 });
      const bioVal = await page.inputValue('textarea#onboarding-bio');
      assert.strictEqual(bioVal, 'Saved bio from server #Design');
      console.log('   ✓ Resume after refresh passed');
      await context.close();
    }

    // 3. Skip Step 1 advances without writing & Skip setup for now exits onboarding
    console.log('3) Testing Skip step 1 without writing & Skip setup for now...');
    {
      const { context, page, state } = await setupAuthenticatedContext(browser);
      await page.waitForSelector('h1:has-text("Claim your handle")');
      const callsBefore = state.profilePatchCalls.length;
      await page.click('button:text-is("Skip")');
      await page.waitForSelector('h1:has-text("Photo & cover image")', { timeout: 5000 });
      assert.strictEqual(
        state.profilePatchCalls.length,
        callsBefore,
        'Step 1 Skip should advance without writing',
      );

      await page.click('button:has-text("Skip setup for now")');
      await page.waitForURL(`${BASE_URL}/`, { timeout: 10000 });
      assert.strictEqual(state.onboardingSkipped, true);
      console.log('   ✓ Skip paths passed');
      await context.close();
    }

    console.log('All onboarding Playwright E2E checks passed!');
  } finally {
    await browser.close();
  }
}

runTests().catch((err) => {
  console.error('Onboarding E2E failed:', err);
  process.exit(1);
});
