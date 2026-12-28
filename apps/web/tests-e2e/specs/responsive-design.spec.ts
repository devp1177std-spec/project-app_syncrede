import { test, expect, type BrowserContext, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: 'small-mobile', width: 320, height: 568, isDesktopNav: false },
  { name: 'standard-mobile', width: 375, height: 812, isDesktopNav: false },
  { name: 'tablet', width: 768, height: 1024, isDesktopNav: true },
  { name: 'laptop', width: 1280, height: 800, isDesktopNav: true },
  { name: 'desktop', width: 1440, height: 900, isDesktopNav: true },
] as const;

const PUBLIC_ROUTES = [
  { name: 'login', path: '/login', hasAppNav: false },
  { name: 'signup', path: '/signup', hasAppNav: false },
  { name: 'forgot-password', path: '/forgot-password', hasAppNav: false },
  { name: 'splash', path: '/splash', hasAppNav: false },
] as const;

const PROTECTED_ROUTES = [
  { name: 'home', path: '/', hasAppNav: true },
  { name: 'reels', path: '/reels', hasAppNav: true },
  { name: 'social', path: '/social', hasAppNav: true },
  { name: 'search', path: '/search?q=olivia', hasAppNav: true },
  { name: 'profile', path: '/profile', hasAppNav: true },
  { name: 'profile-user', path: '/profile/oliviamartinez', hasAppNav: true },
  { name: 'chat', path: '/chat', hasAppNav: false },
  { name: 'chat-detail', path: '/chat/daniel', hasAppNav: false },
  { name: 'create', path: '/create', hasAppNav: false },
  { name: 'stories', path: '/stories', hasAppNav: false },
  { name: 'create-profile', path: '/create-profile', hasAppNav: false },
] as const;

const MOCK_PROFILE = {
  id: 'e2e_resp_1',
  displayName: 'Olivia Martinez',
  username: 'oliviamartinez',
  bio: 'Spatial architect & minimalist designer based in San Francisco. Documenting architectural forms, light studies, sustainable habitats, modular timber pavilions, and urban geometry across global cities.',
  avatar: '/images/avatars/avatar-olivia.jpg',
  cover: 'linear-gradient(135deg, #38BDF8 0%, #2563EB 50%, #1D4ED8 100%)',
  location: 'San Francisco, CA',
  website: 'https://oliviamartinez.design',
  verified: true,
  isOnline: true,
  isPrivate: false,
  accountType: 'CREATOR',
  onboardingStatus: 'COMPLETED',
  followerCount: 48200,
  followingCount: 1120,
  postCount: 184,
  links: [{ id: 'l1', url: 'https://oliviamartinez.design', title: 'Portfolio', position: 0 }],
  businessDetails: { category: 'Architecture' },
  completeness: {
    percentage: 85,
    missing: ['cover'],
  },
  relationship: {
    isFollowing: false,
    isFollowedBy: false,
    isBlocked: false,
    isBlocking: false,
    isMuted: false,
    requested: false,
  },
};

const MOCK_POSTS = {
  items: [
    {
      id: 'p1',
      thumbUrl: '/images/post-building.png',
      type: 'IMAGE',
      likeCount: 120,
      commentCount: 4,
      createdAt: '2026-12-03T10:00:00Z',
    },
    {
      id: 'p2',
      thumbUrl: '/images/post-tokyo.jpg',
      type: 'ALBUM',
      likeCount: 450,
      commentCount: 18,
      createdAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'p3',
      thumbUrl: '/images/post-building.png',
      type: 'VIDEO',
      likeCount: 980,
      commentCount: 35,
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'p4',
      thumbUrl: '/images/post-tokyo.jpg',
      type: 'IMAGE',
      likeCount: 77,
      commentCount: 2,
      createdAt: '2026-11-30T10:00:00Z',
    },
  ],
  hasMore: false,
};

async function setupAuthenticatedMocks(
  context: BrowserContext,
  page: Page,
  onboardingStatus: 'COMPLETED' | 'PENDING' = 'COMPLETED',
) {
  await context.addCookies([
    {
      name: '__session',
      value: 'e2e_responsive_session',
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);

  const profilePayload = { ...MOCK_PROFILE, onboardingStatus };

  await page.route('**/api/users/me', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: profilePayload }),
    });
  });

  await page.route('**/api/users/me/onboarding*', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { status: onboardingStatus, step: 1 },
      }),
    });
  });

  await page.route('**/api/users/oliviamartinez', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: MOCK_PROFILE }),
    });
  });

  await page.route('**/api/users/*/posts*', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: MOCK_POSTS }),
    });
  });

  await page.route('**/api/users/search*', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { items: [MOCK_PROFILE], hasMore: false } }),
    });
  });

  await page.route('**/api/stories/feed*', async (route) => {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { groups: [] } }),
    });
  });
}

async function assertZeroHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe('Responsive Design E2E — Breakpoint Matrix & Interactive Layouts', () => {
  test.describe('Public routes have zero horizontal overflow across all 5 breakpoints', () => {
    for (const vp of VIEWPORTS) {
      test(`${vp.name} (${vp.width}x${vp.height}) — public & auth routes`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        for (const route of PUBLIC_ROUTES) {
          await page.goto(route.path, { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(150);
          await assertZeroHorizontalOverflow(page);
        }
      });
    }
  });

  test.describe('App & standalone routes have zero overflow & adaptive navigation across 5 breakpoints', () => {
    for (const vp of VIEWPORTS) {
      test(`${vp.name} (${vp.width}x${vp.height}) — app routes & nav switch`, async ({
        context,
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await setupAuthenticatedMocks(context, page, 'COMPLETED');

        for (const route of PROTECTED_ROUTES) {
          if (route.path === '/create-profile') {
            await setupAuthenticatedMocks(context, page, 'PENDING');
          }

          await page.goto(route.path, { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(200);
          await assertZeroHorizontalOverflow(page);

          if (route.hasAppNav) {
            const sideNav = page.locator('aside[aria-label="Primary navigation"]');
            const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');

            if (vp.isDesktopNav) {
              await expect(sideNav).toBeVisible();
              await expect(mobileNav).toBeHidden();
            } else {
              await expect(mobileNav).toBeVisible();
              await expect(sideNav).toBeHidden();
            }
          }

          if (route.path === '/create-profile') {
            await setupAuthenticatedMocks(context, page, 'COMPLETED');
          }
        }
      });
    }
  });

  test('Home feed: Active Stories rail visibility at 320px/768px/1440px + Comments & Report dialogs', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    // Small mobile (320px): right rail hidden; comments & report dialogs fit viewport
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByText('Active Stories')).toBeHidden();

    const firstCommentBtn = page.getByRole('button', { name: 'Comment on post' }).first();
    await firstCommentBtn.click();
    const commentDialog = page.getByRole('dialog');
    await expect(commentDialog).toBeVisible();
    const commentPanelMobile = commentDialog.locator('> div').last();
    const commentBoxMobile = await commentPanelMobile.boundingBox();
    expect(commentBoxMobile).not.toBeNull();
    expect(commentBoxMobile!.x).toBeGreaterThanOrEqual(0);
    expect(commentBoxMobile!.x + commentBoxMobile!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');
    await expect(commentDialog).toBeHidden();

    await page.getByRole('button', { name: 'Post actions' }).first().click();
    await page.getByRole('menuitem', { name: /report content/i }).click();
    const reportDialog = page.getByRole('dialog');
    await expect(reportDialog).toBeVisible();
    const reportBoxMobile = await reportDialog.locator('> div').last().boundingBox();
    expect(reportBoxMobile).not.toBeNull();
    expect(reportBoxMobile!.x + reportBoxMobile!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');

    // Tablet (768px): xl:block right rail remains hidden
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByText('Active Stories')).toBeHidden();

    // Desktop (1440px): xl:block right rail visible; centered modal fits within viewport
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByText('Active Stories')).toBeVisible();
    await firstCommentBtn.click();
    await expect(commentDialog).toBeVisible();
    const commentBoxDesktop = await commentDialog.locator('> div').last().boundingBox();
    expect(commentBoxDesktop).not.toBeNull();
    expect(commentBoxDesktop!.width).toBeLessThanOrEqual(600);
    expect(commentBoxDesktop!.x).toBeGreaterThan(100);
    await assertZeroHorizontalOverflow(page);
  });

  test('Social discovery page: Community modal fits inside 320px and 1440px viewports', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/social', { waitUntil: 'networkidle' });
    await page.getByText('UI Creators').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const boxMobile = await dialog.locator('> div').last().boundingBox();
    expect(boxMobile).not.toBeNull();
    expect(boxMobile!.x + boxMobile!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByText('UI Creators').first().click();
    await expect(dialog).toBeVisible();
    const boxDesktop = await dialog.locator('> div').last().boundingBox();
    expect(boxDesktop).not.toBeNull();
    expect(boxDesktop!.width).toBeLessThanOrEqual(600);
    expect(boxDesktop!.x).toBeGreaterThan(100);
    await assertZeroHorizontalOverflow(page);
  });

  test('Chat view: split-pane Messages sidebar adapts at <768px vs >=768px and diagram modal fits viewport', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/chat/mohan-vit', { waitUntil: 'networkidle' });
    const sidebarHeading = page.getByRole('heading', { name: 'Messages' });
    await expect(sidebarHeading).toBeHidden();

    const diagramCard = page.getByText('ONLINE SHOPPING SYSTEM - ARCHITECTURE FLOW');
    await diagramCard.scrollIntoViewIfNeeded();
    await diagramCard.click();
    const diagramDialog = page.getByRole('dialog', { name: 'System Architecture Flow' });
    await expect(diagramDialog).toBeVisible();
    const diagramMobileBox = await diagramDialog.locator('> div').last().boundingBox();
    expect(diagramMobileBox).not.toBeNull();
    expect(diagramMobileBox!.x + diagramMobileBox!.width).toBeLessThanOrEqual(320);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(sidebarHeading).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sidebarHeading).toBeVisible();
    await assertZeroHorizontalOverflow(page);
  });

  test('Profile page: 3D flip card, EditProfileModal sizing, and grid column scaling', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/profile', { waitUntil: 'networkidle' });
    await expect(page.getByText('48.2k')).toBeVisible();

    await page.getByRole('button', { name: /flip to view bio, website and location/i }).click();
    const moreBtn = page.getByRole('button', { name: 'more', exact: true });
    if (await moreBtn.isVisible()) {
      await moreBtn.click();
      await expect(page.getByRole('button', { name: 'less', exact: true })).toBeVisible();
    }

    await page.getByRole('button', { name: /edit profile/i }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible();
    const editMobileBox = await editDialog.boundingBox();
    expect(editMobileBox).not.toBeNull();
    expect(editMobileBox!.x + editMobileBox!.width).toBeLessThanOrEqual(375);
    await page.keyboard.press('Escape');

    // Verify 3-column grid on mobile vs 4-column grid on lg+
    const mobileCols = await page.evaluate(() => {
      const grid = document.querySelector('[class*="grid-cols-3"][class*="lg:grid-cols-4"]');
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
    });
    expect(mobileCols).toBe(3);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(100);
    const desktopCols = await page.evaluate(() => {
      const grid = document.querySelector('[class*="grid-cols-3"][class*="lg:grid-cols-4"]');
      return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
    });
    expect(desktopCols).toBe(4);
    await assertZeroHorizontalOverflow(page);
  });

  test('Create camera view: permission overlay card does not overlap top toolbar or bottom mode toggle', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
      await page.goto('/create', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);

      const flashBtn = page.getByRole('button', { name: 'Toggle camera flash' });
      const textModeBtn = page.getByRole('button', { name: 'Text' }).last();
      const overlayTitle = page.getByText(/Camera (Permission Denied|Unavailable)/i);

      await expect(flashBtn).toBeVisible();
      await expect(textModeBtn).toBeVisible();
      if (await overlayTitle.isVisible()) {
        const flashBox = await flashBtn.boundingBox();
        const textBox = await textModeBtn.boundingBox();
        const cardBox = await overlayTitle.locator('..').boundingBox();
        expect(flashBox).not.toBeNull();
        expect(textBox).not.toBeNull();
        expect(cardBox).not.toBeNull();
        expect(cardBox!.y).toBeGreaterThanOrEqual(flashBox!.y + flashBox!.height);
        expect(textBox!.y).toBeGreaterThanOrEqual(cardBox!.y + cardBox!.height);
      }

      await assertZeroHorizontalOverflow(page);
    }
  });

  test('Reels page: 9:16 stage sizing, zero overflow, and comments drawer vs docked panel across viewports', async ({
    context,
    page,
  }) => {
    await setupAuthenticatedMocks(context, page, 'COMPLETED');

    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/reels', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Reels' })).toBeVisible();
    const mobileFeedBox = await page.getByLabel('Reels vertical feed').boundingBox();
    expect(mobileFeedBox).not.toBeNull();
    expect(mobileFeedBox!.width).toBeGreaterThanOrEqual(320);
    expect(mobileFeedBox!.height).toBeGreaterThan(400);
    await assertZeroHorizontalOverflow(page);

    await page.getByRole('button', { name: /Comments \(/i }).first().click();
    await expect(page.getByRole('dialog', { name: 'Reel comments' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole('button', { name: 'Next reel' })).toBeVisible();
    const tabletFeedBox = await page.getByLabel('Reels vertical feed').boundingBox();
    expect(tabletFeedBox).not.toBeNull();
    expect(tabletFeedBox!.width).toBeGreaterThan(300);
    expect(tabletFeedBox!.height).toBeGreaterThan(600);
    await assertZeroHorizontalOverflow(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /Comments \(/i }).first().click();
    await expect(page.getByRole('complementary', { name: 'Reel comments' })).toBeVisible();
    await assertZeroHorizontalOverflow(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('complementary', { name: 'Reel comments' })).toBeVisible();
    await assertZeroHorizontalOverflow(page);
  });
});
