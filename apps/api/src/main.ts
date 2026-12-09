
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { verifyDependencies } from './common/dependency-check';

async function bootstrap() {
  const isReady = await verifyDependencies('API');
  if (!isReady) {
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  const pinoLogger = app.get(Logger);
  app.useLogger(pinoLogger);

  app.setGlobalPrefix('api');

  app.enableCors({
    origin: [
      'http://localhost:3000',
      'http://192.168.1.10:3000', // Replace with your PC IPv4 address
    ],
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Social Media Platform API')
    .setDescription('REST API and WebSocket endpoints for the social media platform')
    .setVersion('1.0')
    .addTag('health', 'Service health checks')
    .addTag('storage', 'Presigned URL media asset storage')
    .addTag('users', 'User profile, social follow graph, grid posts, and moderation')
    .addTag('admin-verifications', 'Administrative verification request management')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 4000;
  await app.listen(port, '0.0.0.0');

  pinoLogger.log('API running on http://localhost:' + port + '/api');
  pinoLogger.log('OpenAPI documentation available on http://localhost:' + port + '/api/docs');
}

bootstrap();
