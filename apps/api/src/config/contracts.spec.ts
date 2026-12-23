import {
  envSchema,
  createPostSchema,
  createPostPollSchema,
  feedQuerySchema,
  createReportSchema,
} from '@social/validation';

describe('M1 Shared Contracts (@social/validation)', () => {
  it('validates envSchema with new M1 defaults and reconciles optional keys', () => {
    const parsed = envSchema.safeParse({
      DATABASE_URL: 'postgresql://postgres:postgrespassword@localhost:5433/social_db?schema=public',
      ENABLE_ORPHAN_CLEANUP_DELETE: 'true',
      MAX_VIDEO_UPLOAD_MB: '75',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.LIVEKIT_URL).toBe('http://localhost:7880');
      expect(parsed.data.NEXT_PUBLIC_LIVEKIT_URL).toBe('ws://localhost:7880');
      expect(parsed.data.MAX_VIDEO_UPLOAD_MB).toBe(75);
      expect(parsed.data.MAX_REEL_DURATION_SEC).toBe(30);
      expect(parsed.data.ENABLE_ORPHAN_CLEANUP_DELETE).toBe(true);
      expect(parsed.data.SOFT_DELETE_MEDIA_GRACE_DAYS).toBe(7);
    }
  });

  it('validates TEXT, POLL, and REEL post payloads', () => {
    expect(
      createPostSchema.safeParse({
        type: 'TEXT',
        caption: 'Hello world',
        background: { type: 'gradient', value: 'linear-gradient(#000, #111)' },
      }).success,
    ).toBe(true);

    expect(
      createPostSchema.safeParse({
        type: 'TEXT',
      }).success,
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        type: 'POLL',
        poll: { question: 'Best stack?', options: ['NestJS', 'Next.js', 'Both'] },
      }).success,
    ).toBe(true);

    expect(
      createPostPollSchema.safeParse({
        question: 'Too many?',
        options: ['1', '2', '3', '4', '5'],
      }).success,
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        type: 'REEL',
        media: [{ url: 'https://cdn.example.com/clip.jpg', type: 'IMAGE' }],
      }).success,
    ).toBe(false);
  });

  it('validates feedQuerySchema without q param and with explicit type filter', () => {
    const parsed = feedQuerySchema.safeParse({ tab: 'following', type: 'MEDIA', limit: '20' });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.tab).toBe('following');
      expect(parsed.data.type).toBe('MEDIA');
      expect(parsed.data.limit).toBe(20);
    }
  });

  it('validates createReportSchema', () => {
    expect(
      createReportSchema.safeParse({
        targetType: 'POST',
        targetId: 'post_123',
        reason: 'Spam',
      }).success,
    ).toBe(true);
  });
});
