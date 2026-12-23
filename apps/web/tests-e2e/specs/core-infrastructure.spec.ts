import { test, expect } from '@playwright/test';

const API_BASE_URL = process.env.API_URL || 'http://localhost:4000';

test.describe('Core Infrastructure E2E — NestJS API, PostgreSQL, Redis, Logging, Rate Limiting & Swagger', () => {
  test('GET /api/health confirms PostgreSQL & Redis are up with standard API envelope', async ({
    request,
  }) => {
    const res = await request.get(`${API_BASE_URL}/api/health`);
    expect([200, 503]).toContain(res.status());

    const body = await res.json();
    expect(body.meta?.timestamp).toBeTruthy();

    if (res.status() === 200) {
      expect(body.success).toBe(true);
      expect(body.data.status).toBe('ok');
      expect(body.data.info.database.status).toBe('up');
      expect(body.data.info.redis.status).toBe('up');
    } else {
      expect(body.success).toBe(false);
      expect(body.error.details.database.status).toBe('up');
      expect(body.error.details.redis.status).toBe('up');
    }
  });

  test('Swagger UI (/api/docs) renders Social Media Platform API docs & OpenAPI JSON (/api/docs-json)', async ({
    page,
    request,
  }) => {
    const jsonRes = await request.get(`${API_BASE_URL}/api/docs-json`);
    expect(jsonRes.status()).toBe(200);
    const openApi = await jsonRes.json();
    expect(openApi.info.title).toBe('Social Media Platform API');
    expect(openApi.paths).toHaveProperty('/api/health');
    expect(openApi.paths).toHaveProperty('/api/users/me');

    await page.goto(`${API_BASE_URL}/api/docs`, { waitUntil: 'networkidle' });
    await expect(page.locator('.swagger-ui.swagger-container')).toBeVisible();
    await expect(page.locator('h2.title, .info .title').first()).toContainText('Social Media Platform API');
  });

  test('ValidationPipe & GlobalExceptionFilter return normalized error envelope and preserve CORS', async ({
    request,
  }) => {
    const res = await request.get(`${API_BASE_URL}/api/users/check-username`, {
      headers: {
        Origin: 'http://localhost:3000',
        'x-request-id': 'e2e-req-123',
      },
    });

    expect(res.status()).toBe(400);
    expect(res.headers()['access-control-allow-origin']).toBe('http://localhost:3000');

    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBeTruthy();
    expect(body.error.message).toContain('Username query parameter "u" is required');
    expect(body.meta?.timestamp).toBeTruthy();
  });

  test('Redis-backed ThrottlerGuard returns X-RateLimit headers and enforces 429 on burst', async ({
    request,
  }) => {
    const first = await request.get(`${API_BASE_URL}/api/users/check-username?u=rate_probe_1`);
    expect(first.status()).toBe(200);
    expect(Number(first.headers()['x-ratelimit-limit'])).toBeGreaterThan(0);
    expect(Number(first.headers()['x-ratelimit-remaining'])).toBeGreaterThanOrEqual(0);

    // Burst 32 rapid requests against check-username (30/ttl=1s) to trigger Redis rate limiting
    const burst = await Promise.all(
      Array.from({ length: 32 }, (_, idx) =>
        request.get(`${API_BASE_URL}/api/users/check-username?u=rate_probe_${idx}`),
      ),
    );
    const statuses = burst.map((r) => r.status());
    expect(statuses).toContain(429);

    // Wait 1.1s for the 1s Redis TTL window on check-username to reset cleanly
    await new Promise((r) => setTimeout(r, 1100));
  });
});
