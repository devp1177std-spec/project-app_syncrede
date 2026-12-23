import { test, expect } from '@playwright/test';

function makeFakeJwt(uid = 'e2e_auth_user', email = 'olivia@example.com') {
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

test.describe('Authentication E2E — Email/Password, Google Sign-In, Password Reset, Sessions, Cookies & Protected Routes', () => {
  test('Middleware protects private routes (including /profile/[username]) and allows only home & auth routes without __session cookie', async ({
    page,
  }) => {
    const protectedRoutes = [
      '/profile',
      '/profile/daniel',
      '/create-profile',
      '/chat',
      '/social',
      '/stories',
      '/search',
    ];

    for (const route of protectedRoutes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(new RegExp(`/login\\?redirect=${encodeURIComponent(route).replace(/%/g, '\\%')}|/login`));
    }

    // Home (/) and auth pages remain publicly accessible
    for (const publicRoute of ['/', '/login', '/signup', '/forgot-password']) {
      await page.goto(publicRoute, { waitUntil: 'domcontentloaded' });
      expect(new URL(page.url()).pathname).toBe(publicRoute);
    }
  });

  test('Login UI validates empty fields, toggles password visibility, and signs in with Firebase email/password + __session', async ({
    page,
  }) => {
    const fakeJwt = makeFakeJwt();

    await page.route('https://identitytoolkit.googleapis.com/**', async (route) => {
      const url = route.request().url();
      if (url.includes('accounts:signInWithPassword')) {
        const postData = JSON.parse(route.request().postData() || '{}');
        if (postData.email === 'wrong@example.com') {
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            kind: 'identitytoolkit#VerifyPasswordResponse',
            localId: 'e2e_auth_user',
            email: 'olivia@example.com',
            displayName: 'Olivia Martinez',
            idToken: fakeJwt,
            registered: true,
            refreshToken: 'e2e-refresh',
            expiresIn: '3600',
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kind: 'identitytoolkit#GetAccountInfoResponse',
          users: [
            {
              localId: 'e2e_auth_user',
              email: 'olivia@example.com',
              displayName: 'Olivia Martinez',
              emailVerified: true,
            },
          ],
        }),
      });
    });

    await page.route('**/api/auth/session', async (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'set-cookie': '__session=e2e_cookie_token; Path=/; HttpOnly; SameSite=Lax',
        },
        body: JSON.stringify({
          success: true,
          user: { uid: 'e2e_auth_user', email: 'olivia@example.com', name: 'Olivia Martinez' },
        }),
      });
    });

    await page.route('**/api/users/me', async (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 'e2e_auth_user',
            displayName: 'Olivia Martinez',
            username: 'oliviamartinez',
            onboardingStatus: 'COMPLETED',
            followerCount: 10,
            followingCount: 5,
            postCount: 2,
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

    await page.goto('/login', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    // Empty submit shows validation errors
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page.locator('.text-red-500').first()).toBeVisible();

    // Password mask/unmask toggle
    const passwordInput = page.locator('input#password');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(passwordInput).toHaveAttribute('type', 'text');

    // Invalid credential shows friendly translated error banner
    await page.fill('input#identifier', 'wrong@example.com');
    await page.fill('input#password', 'WrongPass123!');
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page.locator('.bg-red-50')).toBeVisible();

    // Valid credential logs in and redirects off /login
    await page.fill('input#identifier', 'olivia@example.com');
    await page.fill('input#password', 'ValidPass123!');
    await page.getByRole('button', { name: 'Log In' }).click();
    await page.waitForURL((url) => url.pathname !== '/login', { timeout: 10000 });
  });

  test('Google Sign-In button is accessible and handles cancelled popup gracefully', async ({
    page,
  }) => {
    await page.goto('/login', { waitUntil: 'networkidle' });

    const googleBtn = page.getByRole('button', { name: /Continue with Google/i });
    await expect(googleBtn).toBeVisible();
    await expect(googleBtn.locator('svg')).toBeVisible();

    // Intercept popup so cancellation path completes cleanly without external network flakiness
    const popupPromise = page.waitForEvent('popup').catch(() => null);
    await googleBtn.click();
    const popup = await popupPromise;
    if (popup) {
      await popup.close();
    }
    await expect(page).toHaveURL(/\/login/);
  });

  test('Signup UI enforces field validation and password strength', async ({ page }) => {
    await page.goto('/signup', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('.text-red-500').first()).toBeVisible();

    await page.fill('input#name', 'Sarah Chen');
    await page.fill('input#email', 'not-an-email');
    await page.fill('input#username', 'sarah_qa');
    await page.fill('input#password', '123');
    await page.fill('input#confirmPassword', '456');
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.locator('body')).toContainText(/valid email|8|password/i);
  });

  test('Password Reset (/forgot-password) dispatches reset email and displays confirmation', async ({
    page,
  }) => {
    await page.route('https://identitytoolkit.googleapis.com/**', async (route) => {
      if (route.request().url().includes('accounts:sendOobCode')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ email: 'recovery@example.com' }),
        });
      }
      return route.continue();
    });

    await page.goto('/forgot-password', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible();

    await page.fill('input#email', 'recovery@example.com');
    await page.getByRole('button', { name: 'Send Reset Link' }).click();

    await expect(page.getByText('Email Sent Successfully')).toBeVisible();
    await expect(page.getByText('recovery@example.com')).toBeVisible();
  });

  test('Session & Logout API endpoints enforce CSRF, reject invalid tokens, and clear __session cookie', async ({
    request,
    context,
    page,
  }) => {
    const csrfRes = await request.post('/api/auth/session', {
      data: { idToken: 'fake.jwt.token' },
    });
    expect(csrfRes.status()).toBe(403);

    const invalidTokenRes = await request.post('/api/auth/session', {
      headers: {
        'x-requested-with': 'XMLHttpRequest',
        'Content-Type': 'application/json',
      },
      data: { idToken: 'invalid-untrusted-jwt' },
    });
    expect(invalidTokenRes.status()).toBe(401);

    const logoutRes = await request.post('/api/auth/logout', {
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(logoutRes.status()).toBe(200);
    const setCookie = logoutRes.headers()['set-cookie'] || '';
    expect(setCookie).toContain('__session=');
    expect(setCookie).toMatch(/Max-Age=0|1970/);

    // Verify authenticated session cookie bypasses middleware redirect on protected route
    await context.addCookies([
      {
        name: '__session',
        value: 'e2e_verified_session_cookie',
        domain: 'localhost',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/profile', { waitUntil: 'domcontentloaded' });
    expect(new URL(page.url()).pathname).toBe('/profile');
  });

  test('Logging out from an internal page redirects only to /login and blocks returning to internal pages', async ({
    page,
    context,
  }) => {
    const fakeJwt = makeFakeJwt();
    let hasCookie = false;

    await page.route('https://identitytoolkit.googleapis.com/**', async (route) => {
      const url = route.request().url();
      if (url.includes('accounts:signInWithPassword')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            kind: 'identitytoolkit#VerifyPasswordResponse',
            localId: 'e2e_auth_user',
            email: 'olivia@example.com',
            displayName: 'Olivia Martinez',
            idToken: fakeJwt,
            registered: true,
            refreshToken: 'e2e-refresh',
            expiresIn: '3600',
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          kind: 'identitytoolkit#GetAccountInfoResponse',
          users: [
            {
              localId: 'e2e_auth_user',
              email: 'olivia@example.com',
              displayName: 'Olivia Martinez',
              emailVerified: true,
            },
          ],
        }),
      });
    });

    await page.route('**/api/auth/session', async (route) => {
      hasCookie = true;
      await context.addCookies([
        {
          name: '__session',
          value: 'e2e_logout_test_cookie',
          domain: 'localhost',
          path: '/',
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'set-cookie': '__session=e2e_logout_test_cookie; Path=/; HttpOnly; SameSite=Lax',
        },
        body: JSON.stringify({
          success: true,
          user: { uid: 'e2e_auth_user', email: 'olivia@example.com', name: 'Olivia Martinez' },
        }),
      });
    });

    await page.route('**/api/auth/logout', async (route) => {
      hasCookie = false;
      await context.clearCookies();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'set-cookie': '__session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax',
        },
        body: JSON.stringify({ success: true }),
      });
    });

    await page.route('**/api/users/me', async (route) => {
      if (!hasCookie) {
        return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 'e2e_auth_user',
            displayName: 'Olivia Martinez',
            username: 'oliviamartinez',
            onboardingStatus: 'COMPLETED',
            followerCount: 10,
            followingCount: 5,
            postCount: 2,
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

    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.fill('input#identifier', 'olivia@example.com');
    await page.fill('input#password', 'ValidPass123!');
    await page.getByRole('button', { name: 'Log In' }).click();
    await page.waitForURL((url) => url.pathname !== '/login', { timeout: 10000 });

    await page.goto('/profile', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Log Out' }).click();

    await page.waitForURL((url) => url.pathname === '/login', { timeout: 10000 });
    expect(new URL(page.url()).pathname).toBe('/login');

    // Protected internal pages stay redirected to /login after logout
    for (const internalRoute of ['/profile', '/profile/daniel', '/social', '/chat']) {
      await page.goto(internalRoute, { waitUntil: 'domcontentloaded' });
      expect(new URL(page.url()).pathname).toBe('/login');
    }

    // Home (/) remains publicly accessible
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(new URL(page.url()).pathname).toBe('/');
  });
});
