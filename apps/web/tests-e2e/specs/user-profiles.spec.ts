import { test, expect } from '@playwright/test';

const MOCK_PROFILE_RESPONSE = {
  id: 'e2e_profile_1',
  displayName: 'Olivia Martinez',
  username: 'oliviamartinez',
  bio: 'Spatial architect & minimalist designer based in San Francisco. Documenting architectural forms, light studies, and urban geometry.',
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

const MOCK_POSTS_LATEST = {
  items: [
    { id: 'p1', thumbUrl: '/images/post-building.png', type: 'IMAGE', likeCount: 120, commentCount: 4, createdAt: '2026-12-03T10:00:00Z' },
    { id: 'p2', thumbUrl: '/images/post-tokyo.jpg', type: 'ALBUM', likeCount: 450, commentCount: 18, createdAt: '2026-12-02T10:00:00Z' },
    { id: 'p3', thumbUrl: '/images/post-building.png', type: 'VIDEO', likeCount: 980, commentCount: 35, createdAt: '2026-12-01T10:00:00Z' },
  ],
  hasMore: false,
};

test.describe('User Profiles E2E — Viewing, Editing, Stats Flip Card, Completeness, Online Presence & Posts Grid', () => {
  test.beforeEach(async ({ context, page }) => {
    await context.addCookies([
      {
        name: '__session',
        value: 'e2e_profile_session_cookie',
        domain: 'localhost',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);

    let currentProfile = { ...MOCK_PROFILE_RESPONSE };

    await page.route('**/api/users/me', async (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: currentProfile }),
      });
    });

    await page.route('**/api/users/me/profile', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      currentProfile = {
        ...currentProfile,
        displayName: body.name || currentProfile.displayName,
        bio: body.bio ?? currentProfile.bio,
        location: body.location ?? currentProfile.location,
      };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: currentProfile.id,
            name: currentProfile.displayName,
            email: 'olivia@example.com',
            username: currentProfile.username,
            bio: currentProfile.bio,
            location: currentProfile.location,
            isVerified: true,
            onboardingStatus: 'COMPLETED',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: new Date().toISOString(),
          },
        }),
      });
    });

    await page.route('**/api/users/me/links', async (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            links: currentProfile.links,
            completeness: currentProfile.completeness,
          },
        }),
      });
    });

    await page.route('**/api/users/*/posts*', async (route) => {
      const url = new URL(route.request().url());
      const sort = url.searchParams.get('sort') || 'latest';
      const items =
        sort === 'popular'
          ? [...MOCK_POSTS_LATEST.items].sort((a, b) => b.likeCount - a.likeCount)
          : MOCK_POSTS_LATEST.items;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { items, hasMore: false },
        }),
      });
    });
  });

  test('renders profile header, online presence dot, verified badge, and 3D stats flip card with bio expansion', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profile', { waitUntil: 'networkidle' });

    // Profile Header & Online Presence
    await expect(page.getByRole('heading', { name: 'Olivia Martinez' })).toBeVisible();
    await expect(page.getByText('@oliviamartinez')).toBeVisible();
    await expect(page.locator('[title="Verified account"]')).toBeVisible();
    await expect(page.locator('[title="Online now"]')).toBeVisible();

    // Stats Flip Card Front
    await expect(page.getByText('48.2k')).toBeVisible();
    await expect(page.getByText('1,120')).toBeVisible();
    await expect(page.getByText('184').first()).toBeVisible();

    // Flip to Bio side
    await page.getByRole('button', { name: /Flip to view bio/i }).click();
    await expect(page.getByText('San Francisco, CA')).toBeVisible();
    await expect(page.getByText('oliviamartinez.design').first()).toBeVisible();

    const moreBtn = page.getByRole('button', { name: 'more', exact: true });
    if (await moreBtn.isVisible()) {
      await moreBtn.click();
      await expect(page.getByRole('button', { name: 'less', exact: true })).toBeVisible();
    }

    // Flip back to Stats side
    await page.getByRole('button', { name: /Flip back to profile statistics/i }).click();
    await expect(page.getByRole('button', { name: /Flip to view bio/i })).toBeEnabled();
  });

  test('renders Profile Completeness card, Presence Management, and 3-column Posts Grid with sort chips', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profile', { waitUntil: 'networkidle' });

    // Completeness card
    await expect(page.getByText('Profile completeness')).toBeVisible();
    await expect(page.getByText('85% complete')).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add cover' })).toBeVisible();

    // Presence & Management section
    await expect(page.getByText('Presence & Management')).toBeVisible();
    await page.getByRole('button', { name: /Branding & Link-in-Bio/i }).click();
    await expect(page.getByText(/Customize your profile theme/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close panel' }).click();

    // Posts Grid & Sort Chips
    await expect(page.getByAltText('Post thumbnail')).toHaveCount(3);
    await expect(page.locator('[title="Album (multiple items)"]')).toBeVisible();
    await expect(page.locator('[title="Video item"]')).toBeVisible();

    await page.getByRole('button', { name: 'Popular' }).click();
    await expect(page.getByRole('button', { name: 'Popular' })).toHaveClass(/bg-blue-600/);
  });

  test('Edit Profile modal updates display name and bio and refreshes profile view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profile', { waitUntil: 'networkidle' });

    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Profile' })).toBeVisible();

    const nameInput = page.locator('#onboarding-display-name');
    await nameInput.fill('Olivia M. Studio');
    await page.locator('#onboarding-bio').fill('Updated architectural bio #Minimal');

    await page.getByRole('button', { name: 'Save Changes' }).click();

    await expect(page.getByRole('heading', { name: 'Edit Profile' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Olivia M. Studio' })).toBeVisible();
  });

  test('Public user profile route (/profile/daniel) displays target user info and Follow/Message actions', async ({
    page,
  }) => {
    await page.route('**/api/users/daniel', async (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 'user_daniel',
            displayName: 'Daniel',
            username: 'daniel',
            bio: 'Senior product designer & UI specialist.',
            avatar: '/images/avatars/avatar-daniel.jpg',
            cover: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
            verified: true,
            isOnline: true,
            isPrivate: false,
            followerCount: 24300,
            followingCount: 680,
            postCount: 52,
            relationship: {
              isFollowing: false,
              isFollowedBy: false,
              isBlocked: false,
              isBlocking: false,
              isMuted: false,
              requested: false,
            },
          },
        }),
      });
    });

    await page.goto('/profile/daniel', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Daniel' })).toBeVisible();
    await expect(page.getByText('@daniel')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Follow' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Message' })).toBeVisible();
    await expect(page.getByText('Profile completeness')).not.toBeVisible();
  });
});
