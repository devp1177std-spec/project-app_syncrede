
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { verifyDependencies } from './common/dependency-check';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

function isAllowedDevOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local')) {
      return true;
    }
    if (hostname.startsWith('192.168.') || hostname.startsWith('10.')) {
      return true;
    }
    const match172 = /^172\.(\d{1,3})\./.exec(hostname);
    if (match172) {
      const secondOctet = Number(match172[1]);
      return secondOctet >= 16 && secondOctet <= 31;
    }
    return false;
  } catch {
    return false;
  }
}

async function bootstrap() {
  const isReady = await verifyDependencies('API');
  if (!isReady) {
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  app.enableShutdownHooks();

  const pinoLogger = app.get(Logger);
  app.useLogger(pinoLogger);

  app.setGlobalPrefix('api');

  const configuredOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const isDev = process.env.NODE_ENV !== 'production';

  const corsOriginHandler = (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    if (!origin || configuredOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    if (isDev && isAllowedDevOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  };

  app.enableCors({
    origin: corsOriginHandler,
    credentials: true,
  });

  const redisIoAdapter = new RedisIoAdapter(app, {
    origin: corsOriginHandler,
    credentials: true,
  });
  try {
    await redisIoAdapter.connectToRedis(process.env.REDIS_URL || 'redis://localhost:6379');
    app.useWebSocketAdapter(redisIoAdapter);
  } catch (err: any) {
    pinoLogger.warn(`Socket.IO Redis adapter connection failed, falling back to default adapter: ${err?.message}`);
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const enableSwagger =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true';

  if (enableSwagger) {
    const config = new DocumentBuilder()
      .setTitle('Social Media Platform API')
      .setDescription('REST API and WebSocket endpoints for the social media platform')
      .setVersion('1.0')
      .addTag('health', 'Service health checks')
      .addTag('storage', 'Presigned URL media asset storage')
      .addTag('users', 'User profile, social follow graph, grid posts, and moderation')
      .addTag('posts', 'Posts, reels, polls, likes, saves, and comments')
      .addTag('feed', 'Mixed home feed and discovery streams')
      .addTag('live', 'Live streaming sessions, viewer counts, and live comments')
      .addTag('reports', 'Content and user moderation reports')
      .addTag('stories', '24-hour disappearing stories and story polls')
      .addTag('admin-verifications', 'Administrative verification request management')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT || 4000;
  await app.listen(port, '0.0.0.0');

  pinoLogger.log(`API running on port ${port} (/api)`);
  if (enableSwagger) {
    pinoLogger.log(`OpenAPI documentation available on /api/docs`);
  }
}

bootstrap();
