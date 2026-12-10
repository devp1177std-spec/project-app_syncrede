import { ValidationPipe } from '@nestjs/common';
import {
  createPostSchema,
  createPostCommentSchema,
  votePostPollSchema,
} from '@social/validation';
import { CreatePostDto } from './create-post.dto';
import { CreatePostCommentDto, VotePostPollDto } from './post-actions.dto';

describe('Posts DTO vs @social/validation Zod Drift Guard', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });

  async function validateDto(metatype: any, payload: unknown): Promise<boolean> {
    try {
      await pipe.transform(payload, { type: 'body', metatype });
      return true;
    } catch {
      return false;
    }
  }

  const imageItem = {
    url: 'http://localhost:4000/api/storage/files/users/u1/posts/images/a.jpg',
    path: 'users/u1/posts/images/a.jpg',
    type: 'IMAGE',
  };

  const videoItem = {
    url: 'http://localhost:4000/api/storage/files/users/u1/reels/videos/a.mp4',
    path: 'users/u1/reels/videos/a.mp4',
    type: 'VIDEO',
  };

  const createPostCases: Array<{ name: string; payload: Record<string, unknown>; expectedValid: boolean }> = [
    {
      name: 'TEXT with non-empty caption',
      payload: { type: 'TEXT', caption: 'Hello world!' },
      expectedValid: true,
    },
    {
      name: 'TEXT with whitespace-only caption (reject)',
      payload: { type: 'TEXT', caption: '   ' },
      expectedValid: false,
    },
    {
      name: 'TEXT with media (reject)',
      payload: { type: 'TEXT', caption: 'Hello', media: [imageItem] },
      expectedValid: false,
    },
    {
      name: 'POLL with 2 options and no media',
      payload: { type: 'POLL', poll: { question: 'A or B?', options: ['A', 'B'] } },
      expectedValid: true,
    },
    {
      name: 'POLL with 4 options and expiry',
      payload: {
        type: 'POLL',
        poll: { question: 'Best?', options: ['1', '2', '3', '4'], expiresInHours: 24 },
      },
      expectedValid: true,
    },
    {
      name: 'POLL with 5 options (reject)',
      payload: {
        type: 'POLL',
        poll: { question: 'Too many?', options: ['1', '2', '3', '4', '5'] },
      },
      expectedValid: false,
    },
    {
      name: 'POLL with 1 option (reject)',
      payload: { type: 'POLL', poll: { question: 'One?', options: ['Only'] } },
      expectedValid: false,
    },
    {
      name: 'POLL with media (reject)',
      payload: {
        type: 'POLL',
        poll: { question: 'A or B?', options: ['A', 'B'] },
        media: [imageItem],
      },
      expectedValid: false,
    },
    {
      name: 'IMAGE with exactly 1 image + attached poll',
      payload: {
        type: 'IMAGE',
        caption: 'Look at this',
        media: [imageItem],
        poll: { question: 'Rate it?', options: ['Great', 'Ok'] },
      },
      expectedValid: true,
    },
    {
      name: 'IMAGE with 0 media (reject)',
      payload: { type: 'IMAGE', caption: 'No image' },
      expectedValid: false,
    },
    {
      name: 'IMAGE with 2 images (reject)',
      payload: { type: 'IMAGE', media: [imageItem, imageItem] },
      expectedValid: false,
    },
    {
      name: 'IMAGE with 1 video (reject)',
      payload: { type: 'IMAGE', media: [videoItem] },
      expectedValid: false,
    },
    {
      name: 'VIDEO with exactly 1 video',
      payload: { type: 'VIDEO', media: [videoItem] },
      expectedValid: true,
    },
    {
      name: 'VIDEO with 1 image (reject)',
      payload: { type: 'VIDEO', media: [imageItem] },
      expectedValid: false,
    },
    {
      name: 'ALBUM with 2 mixed media items',
      payload: { type: 'ALBUM', media: [imageItem, videoItem] },
      expectedValid: true,
    },
    {
      name: 'ALBUM with 1 media item (reject)',
      payload: { type: 'ALBUM', media: [imageItem] },
      expectedValid: false,
    },
    {
      name: 'ALBUM with 11 media items (reject)',
      payload: { type: 'ALBUM', media: Array.from({ length: 11 }, () => imageItem) },
      expectedValid: false,
    },
    {
      name: 'REEL with 1 video + audio',
      payload: {
        type: 'REEL',
        media: [videoItem],
        durationMs: 15000,
        audio: {
          trackId: 'track-1',
          title: 'Golden Hour',
          artist: 'Nova',
          audioUrl: 'https://cdn.example.com/a.mp3',
          volume: 80,
        },
      },
      expectedValid: true,
    },
    {
      name: 'REEL with 1 image (reject)',
      payload: { type: 'REEL', media: [imageItem] },
      expectedValid: false,
    },
    {
      name: 'REEL with 2 videos (reject)',
      payload: { type: 'REEL', media: [videoItem, videoItem] },
      expectedValid: false,
    },
    {
      name: 'Invalid visibility (reject)',
      payload: { type: 'TEXT', caption: 'Hi', visibility: 'FRIENDS_ONLY' },
      expectedValid: false,
    },
  ];

  it.each(createPostCases)(
    'agrees between CreatePostDto and createPostSchema: $name',
    async ({ payload, expectedValid }) => {
      const zodResult = createPostSchema.safeParse(payload);
      const dtoValid = await validateDto(CreatePostDto, payload);

      expect(zodResult.success).toBe(expectedValid);
      expect(dtoValid).toBe(expectedValid);
      expect(dtoValid).toBe(zodResult.success);
    },
  );

  it('agrees between CreatePostCommentDto and createPostCommentSchema', async () => {
    const cases = [
      { payload: { text: 'Nice post!' }, expectedValid: true },
      { payload: { text: 'Reply!', parentId: 'c_1' }, expectedValid: true },
      { payload: { text: '   ' }, expectedValid: false },
      { payload: { text: '' }, expectedValid: false },
    ];

    for (const c of cases) {
      const zodValid = createPostCommentSchema.safeParse(c.payload).success;
      const dtoValid = await validateDto(CreatePostCommentDto, c.payload);
      expect(zodValid).toBe(c.expectedValid);
      expect(dtoValid).toBe(c.expectedValid);
    }
  });

  it('agrees between VotePostPollDto and votePostPollSchema', async () => {
    const cases = [
      { payload: { optionId: 'opt_1' }, expectedValid: true },
      { payload: { optionId: '' }, expectedValid: false },
      { payload: {}, expectedValid: false },
    ];

    for (const c of cases) {
      const zodValid = votePostPollSchema.safeParse(c.payload).success;
      const dtoValid = await validateDto(VotePostPollDto, c.payload);
      expect(zodValid).toBe(c.expectedValid);
      expect(dtoValid).toBe(c.expectedValid);
    }
  });
});
