import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { feedQuerySchema } from '@social/validation';
import { FeedController } from './feed.controller';
import { FeedService } from './feed.service';
import { FeedQueryDto } from './dto/feed-query.dto';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';

describe('FeedController', () => {
  let controller: FeedController;

  const mockFeedService = {
    getFeed: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FeedController],
      providers: [{ provide: FeedService, useValue: mockFeedService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(OptionalAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<FeedController>(FeedController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('delegates GET /feed with parsed query and optional user id', async () => {
    mockFeedService.getFeed.mockResolvedValue({ items: [], hasMore: false });

    const res = await controller.getFeed({ tab: 'for-you', type: 'REEL', limit: 15 }, { id: 'u1' });
    expect(res).toEqual({ items: [], hasMore: false });
    expect(mockFeedService.getFeed).toHaveBeenCalledWith(
      { tab: 'for-you', type: 'REEL', limit: 15 },
      'u1',
    );

    await controller.getFeed({ tab: 'for-you', type: 'ALL', limit: 15 }, undefined);
    expect(mockFeedService.getFeed).toHaveBeenCalledWith(
      { tab: 'for-you', type: 'ALL', limit: 15 },
      undefined,
    );
  });

  it('rejects deprecated q parameter and unknown feed type filters in ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    });

    await expect(
      pipe.transform({ q: 'architecture', tab: 'for-you' }, { type: 'query', metatype: FeedQueryDto }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ type: 'POST' }, { type: 'query', metatype: FeedQueryDto }),
    ).rejects.toThrow();

    const valid = await pipe.transform(
      { tab: 'following', type: 'MEDIA', limit: '20' },
      { type: 'query', metatype: FeedQueryDto },
    );
    expect(valid).toEqual({ tab: 'following', type: 'MEDIA', limit: 20 });
    expect(feedQuerySchema.safeParse({ tab: 'following', type: 'MEDIA', limit: 20 }).success).toBe(
      true,
    );
  });
});
