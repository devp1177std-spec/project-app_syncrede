// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { envSchema } from '@social/validation';

const ROOT_DIR = path.resolve(__dirname, '../../..');
const API_BASE_URL = process.env.API_URL || 'http://localhost:4000';

function checkTcpPort(host: string, port: number, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (result: boolean) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(result);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
    socket.connect(port, host);
  });
}

describe('Core Infrastructure — Turborepo, Docker, PostgreSQL, Redis, NestJS, Logging, Rate Limiting & Swagger', () => {
  it('defines Turborepo pipeline tasks (build, dev, lint, typecheck, test) and monorepo workspaces', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    const turboJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'turbo.json'), 'utf8'));

    expect(rootPkg.workspaces).toEqual(['apps/*', 'packages/*']);
    expect(rootPkg.scripts).toMatchObject({
      dev: 'turbo run dev --parallel',
      build: 'turbo run build',
      test: 'turbo run test',
      lint: 'turbo run lint',
      typecheck: 'turbo run typecheck',
    });

    expect(turboJson.tasks).toBeDefined();
    expect(Object.keys(turboJson.tasks)).toEqual(
      expect.arrayContaining(['build', 'dev', 'lint', 'typecheck', 'test']),
    );
    expect(turboJson.tasks.build.dependsOn).toContain('^build');
  });

  it('configures Docker services (PostgreSQL, Redis, OpenSearch, MinIO) in docker-compose.yml', () => {
    const compose = fs.readFileSync(path.join(ROOT_DIR, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('postgres:16-alpine');
    expect(compose).toContain('5433:5432');
    expect(compose).toContain('redis:7-alpine');
    expect(compose).toContain('6379:6379');
    expect(compose).toContain('opensearchproject/opensearch');
    expect(compose).toContain('minio/minio');
  });

  it('validates environment configuration schema via @social/validation envSchema', () => {
    const parsed = envSchema.safeParse({
      NODE_ENV: 'test',
      PORT: '4000',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/social',
      REDIS_URL: 'redis://localhost:6379',
      THROTTLE_TTL: '60',
      THROTTLE_LIMIT: '100',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.PORT).toBe(4000);
      expect(parsed.data.THROTTLE_TTL).toBe(60);
      expect(parsed.data.THROTTLE_LIMIT).toBe(100);
    }
  });

  it('verifies PostgreSQL (5433) and Redis (6379) TCP reachability', async () => {
    const [pgReachable, redisReachable] = await Promise.all([
      checkTcpPort('127.0.0.1', 5433),
      checkTcpPort('127.0.0.1', 6379),
    ]);

    expect(pgReachable).toBe(true);
    expect(redisReachable).toBe(true);
  });

  it('configures Pino logging, global /api prefix, ValidationPipe, and Swagger in apps/api/src/main.ts', () => {
    const mainTs = fs.readFileSync(path.join(ROOT_DIR, 'apps/api/src/main.ts'), 'utf8');
    const appModuleTs = fs.readFileSync(path.join(ROOT_DIR, 'apps/api/src/app.module.ts'), 'utf8');

    expect(mainTs).toContain("app.setGlobalPrefix('api')");
    expect(mainTs).toContain('app.useLogger(pinoLogger)');
    expect(mainTs).toContain('whitelist: true');
    expect(mainTs).toContain('forbidNonWhitelisted: true');
    expect(mainTs).toContain("SwaggerModule.setup('api/docs', app, document)");

    expect(appModuleTs).toContain('LoggerModule.forRootAsync');
    expect(appModuleTs).toContain('x-request-id');
    expect(appModuleTs).toContain('RedisThrottlerStorageService');
    expect(appModuleTs).toContain('GlobalExceptionFilter');
    expect(appModuleTs).toContain('TransformInterceptor');
  });

  it('GET /api/health verifies NestJS API, PostgreSQL & Redis status with standard envelope', async () => {
    const res = await fetch(`${API_BASE_URL}/api/health`);
    expect([200, 503]).toContain(res.status);

    const body = (await res.json()) as {
      success: boolean;
      data?: {
        status: string;
        info: Record<string, { status: string }>;
      };
      error?: {
        code: string;
        details?: Record<string, { status: string }>;
      };
      meta: { timestamp: string };
    };

    expect(typeof body.meta?.timestamp).toBe('string');

    if (res.status === 200) {
      expect(body.success).toBe(true);
      expect(body.data?.status).toBe('ok');
      expect(body.data?.info.database.status).toBe('up');
      expect(body.data?.info.redis.status).toBe('up');
    } else {
      // Terminus returns 503 via GlobalExceptionFilter when optional S3/MinIO is offline,
      // while PostgreSQL and Redis indicators still report 'up'.
      expect(body.success).toBe(false);
      expect(body.error?.details?.database.status).toBe('up');
      expect(body.error?.details?.redis.status).toBe('up');
    }
  });

  it('serves Swagger UI (/api/docs) and OpenAPI 3.0 JSON (/api/docs-json)', async () => {
    const [uiRes, jsonRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/docs`),
      fetch(`${API_BASE_URL}/api/docs-json`),
    ]);

    expect(uiRes.status).toBe(200);
    const uiHtml = await uiRes.text();
    expect(uiHtml.toLowerCase()).toContain('swagger');

    expect(jsonRes.status).toBe(200);
    const openApi = (await jsonRes.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, unknown>;
      components?: { securitySchemes?: Record<string, unknown> };
    };

    expect(openApi.openapi).toMatch(/^3\./);
    expect(openApi.info.title).toBe('Social Media Platform API');
    expect(openApi.paths).toHaveProperty('/api/health');
    expect(openApi.paths).toHaveProperty('/api/users/me');
    expect(openApi.components?.securitySchemes).toHaveProperty('bearer');
  });

  it('enforces ValidationPipe + GlobalExceptionFilter normalized error envelope', async () => {
    const res = await fetch(`${API_BASE_URL}/api/users/check-username`);
    expect(res.status).toBe(400);

    const body = (await res.json()) as {
      success: boolean;
      error: { code: string; message: string };
      meta: { timestamp: string };
    };

    expect(body.success).toBe(false);
    expect(body.error.code).toBeTruthy();
    expect(body.error.message).toContain('Username query parameter "u" is required');
    expect(body.meta?.timestamp).toBeTruthy();
  });

  it('applies Redis-backed rate limiting headers (X-RateLimit-Limit & X-RateLimit-Remaining)', async () => {
    const res1 = await fetch(`${API_BASE_URL}/api/health`);
    const res2 = await fetch(`${API_BASE_URL}/api/health`);

    const limit1 = Number(res1.headers.get('x-ratelimit-limit'));
    const rem1 = Number(res1.headers.get('x-ratelimit-remaining'));
    const rem2 = Number(res2.headers.get('x-ratelimit-remaining'));

    expect(limit1).toBeGreaterThan(0);
    expect(rem1).toBeGreaterThanOrEqual(0);
    expect(rem2).toBeLessThanOrEqual(rem1);
  });
});
