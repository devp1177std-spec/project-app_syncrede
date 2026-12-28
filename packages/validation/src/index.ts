import { z } from 'zod';

export const RESERVED_USERNAMES = [
  'admin',
  'root',
  'support',
  'help',
  'billing',
  'api',
  'auth',
  'system',
  'superuser',
  'moderator',
  'staff',
  'official',
  'security',
  'privacy',
  'terms',
  'about',
  'settings',
  'profile',
  'login',
  'signup',
  'create',
  'stories',
  'chat',
  'search',
  'social',
  'syncrede',
  'socialfeed',
] as const;

const RESERVED_USERNAME_SET = new Set<string>(RESERVED_USERNAMES);

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAME_SET.has(username.trim().toLowerCase());
}

export function normalizeUsername(username: string): string {
  return username.trim().replace(/^@+/, '').toLowerCase();
}

export function countGraphemes(text: string): number {
  if (!text) return 0;
  const SegmenterCtor = (
    Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: 'grapheme' | 'word' | 'sentence' },
      ) => { segment(input: string): Iterable<{ segment: string }> };
    }
  )?.Segmenter;
  if (typeof Intl !== 'undefined' && typeof SegmenterCtor === 'function') {
    const segmenter = new SegmenterCtor(undefined, { granularity: 'grapheme' });
    let count = 0;
    for (const _ of segmenter.segment(text)) {
      count++;
    }
    return count;
  }
  return Array.from(text).length;
}

export function parseBioTokens(bio: string): { mentions: string[]; hashtags: string[] } {
  const mentions: string[] = [];
  const hashtags: string[] = [];
  const seenMentions = new Set<string>();
  const seenHashtags = new Set<string>();

  if (!bio) return { mentions, hashtags };

  const regex = /(^|[\s(])([@#])([a-zA-Z0-9_]{1,50})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(bio)) !== null) {
    const prefix = match[2];
    const body = match[3];
    if (!prefix || !body) continue;
    const token = `${prefix}${body}`;
    if (prefix === '@') {
      const lower = token.toLowerCase();
      if (!seenMentions.has(lower) && body.length <= 30) {
        seenMentions.add(lower);
        mentions.push(token);
      }
    } else {
      const lower = token.toLowerCase();
      if (!seenHashtags.has(lower)) {
        seenHashtags.add(lower);
        hashtags.push(token);
      }
    }
  }

  return { mentions, hashtags };
}

export interface CompletenessInput {
  accountType?: 'PERSONAL' | 'CREATOR' | 'BUSINESS' | null;
  avatarUrl?: string | null;
  coverImage?: string | null;
  bio?: string | null;
  location?: string | null;
  website?: string | null;
  links?: Array<{ url: string }> | null;
  businessDetails?: {
    category?: string | null;
    address?: string | null;
    hours?: Record<string, unknown> | null;
    phone?: string | null;
    contactEmail?: string | null;
  } | null;
}

export function computeProfileCompleteness(input: CompletenessInput) {
  const accountType = input.accountType ?? 'PERSONAL';
  const hasAvatar = Boolean(input.avatarUrl && input.avatarUrl.trim().length > 0);
  const hasCover = Boolean(input.coverImage && input.coverImage.trim().length > 0);
  const hasBio = Boolean(input.bio && input.bio.trim().length > 0);
  const hasLinks =
    (Array.isArray(input.links) && input.links.length > 0) ||
    Boolean(input.website && input.website.trim().length > 0);
  const hasLocation = Boolean(input.location && input.location.trim().length > 0);
  const hasBusinessDetails = Boolean(
    input.businessDetails?.category?.trim() &&
      (input.businessDetails?.address?.trim() ||
        input.businessDetails?.phone?.trim() ||
        input.businessDetails?.contactEmail?.trim() ||
        (input.businessDetails?.hours && Object.keys(input.businessDetails.hours).length > 0)),
  );

  let earned = 0;
  const missing: string[] = [];

  if (hasAvatar) earned += 20;
  else missing.push('avatar');

  if (hasCover) earned += 15;
  else missing.push('cover');

  if (hasBio) earned += 20;
  else missing.push('bio');

  if (hasLinks) earned += 15;
  else missing.push('links');

  if (hasLocation) earned += 10;
  else missing.push('location');

  let totalWeight = 80;
  if (accountType === 'BUSINESS') {
    totalWeight = 100;
    if (hasBusinessDetails) earned += 20;
    else missing.push('businessDetails');
  }

  const percentage = Math.min(100, Math.round((earned / totalWeight) * 100));

  return {
    percentage,
    missing,
    breakdown: {
      avatar: hasAvatar,
      cover: hasCover,
      bio: hasBio,
      links: hasLinks,
      location: hasLocation,
      businessDetails: hasBusinessDetails,
    },
  };
}

export const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
export const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

export function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export const httpsUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL is too long')
  .refine(isValidHttpsUrl, 'Must be a valid https:// URL');

export const usernameFieldSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/^@+/, '').toLowerCase())
  .pipe(
    z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username must not exceed 30 characters')
      .regex(USERNAME_REGEX, 'Username can only contain letters, numbers, and underscores')
      .refine((val) => !isReservedUsername(val), 'This username is reserved'),
  );

export const avatarCropSchema = z.object({
  zoom: z.number().min(0.25).max(4).default(1),
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
});

export const coverFocalSchema = z.object({
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
});

export const accountTypeSchema = z.enum(['PERSONAL', 'CREATOR', 'BUSINESS']);

export const businessDayHoursSchema = z.object({
  open: z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:MM)'),
  close: z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:MM)'),
  closed: z.boolean().optional(),
});

export const businessHoursMapSchema = z.object({
  mon: businessDayHoursSchema.optional(),
  tue: businessDayHoursSchema.optional(),
  wed: businessDayHoursSchema.optional(),
  thu: businessDayHoursSchema.optional(),
  fri: businessDayHoursSchema.optional(),
  sat: businessDayHoursSchema.optional(),
  sun: businessDayHoursSchema.optional(),
});

export const businessDetailsSchema = z.object({
  category: z.string().trim().max(80, 'Category cannot exceed 80 characters').optional().nullable(),
  address: z.string().trim().max(200, 'Business address cannot exceed 200 characters').optional().nullable(),
  hours: businessHoursMapSchema.optional().nullable(),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => !val || E164_PHONE_REGEX.test(val),
      'Phone must be in E.164 format (e.g. +14155551234)',
    )
    .optional()
    .nullable(),
  contactEmail: z
    .string()
    .trim()
    .refine((val) => !val || z.string().email().safeParse(val).success, 'Invalid contact email')
    .optional()
    .nullable(),
  timezone: z.string().trim().max(64).optional().nullable(),
});

export const profileLinkInputSchema = z.object({
  id: z.string().optional(),
  url: httpsUrlSchema,
  title: z.string().trim().max(60).optional().nullable(),
  position: z.number().int().min(0).max(4).optional(),
});

export const replaceLinksSchema = z.object({
  links: z.array(profileLinkInputSchema).max(5, 'Maximum 5 website links allowed'),
});

export const onboardingStep1Schema = z.object({
  name: z.string().trim().min(2, 'Display name must be at least 2 characters').max(50, 'Display name cannot exceed 50 characters'),
  username: usernameFieldSchema,
});

export const onboardingStep2Schema = z.object({
  avatarUrl: z.string().url('Invalid avatar URL').optional().nullable().or(z.literal('')),
  coverImage: z.string().url('Invalid cover URL').optional().nullable().or(z.literal('')),
  avatarCrop: avatarCropSchema.optional().nullable(),
  coverFocal: coverFocalSchema.optional().nullable(),
});

export const onboardingStep3Schema = z.object({
  bio: z
    .string()
    .refine((val) => countGraphemes(val) <= 150, 'Bio cannot exceed 150 characters')
    .optional()
    .default(''),
});

export const onboardingStep4Schema = z.object({
  accountType: accountTypeSchema.default('PERSONAL'),
  location: z.string().trim().max(100, 'Location cannot exceed 100 characters').optional().nullable(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  links: z.array(profileLinkInputSchema).max(5, 'Maximum 5 website links allowed').optional(),
  businessDetails: businessDetailsSchema.optional().nullable(),
});

export const paginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().min(1).max(50).default(20),
});

export const signUpSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(100, 'Password is too long'),
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(30, 'Username must not exceed 30 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
  termsVersion: z.string().min(1, 'Terms version is required'),
});

export const signInSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const onboardingProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50).optional(),
  username: usernameFieldSchema.optional(),
  bio: z
    .string()
    .refine((val) => countGraphemes(val) <= 150, 'Bio cannot exceed 150 characters')
    .optional(),
  location: z.string().trim().max(100).optional().nullable(),
  website: httpsUrlSchema.optional().nullable().or(z.literal('')),
  avatarUrl: z
    .string()
    .url('Invalid avatar URL')
    .or(z.string().startsWith('data:image/'))
    .optional()
    .nullable()
    .or(z.literal('')),
  coverImage: z
    .string()
    .url('Invalid cover URL')
    .or(z.string().startsWith('data:image/'))
    .optional()
    .nullable()
    .or(z.literal('')),
  avatarCrop: avatarCropSchema.optional().nullable(),
  coverFocal: coverFocalSchema.optional().nullable(),
  accountType: accountTypeSchema.optional(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  links: z.array(profileLinkInputSchema).max(5, 'Maximum 5 website links allowed').optional(),
  businessDetails: businessDetailsSchema.optional().nullable(),
  onboardingStep: z.number().int().min(1).max(4).optional(),
  skip: z.boolean().default(false),
  completeOnboarding: z.boolean().optional(),
});

export const presignedUrlSchema = z.object({
  filename: z.string().min(1, 'Filename is required'),
  contentType: z.string().min(1, 'Content type is required'),
  fileSize: z.number().positive().max(200 * 1024 * 1024, 'File size exceeds maximum limit of 200MB').optional(),
  purpose: z.enum(['avatar', 'cover', 'story', 'post', 'reel', 'chat']).optional(),
});

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  API_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  LOCAL_STORAGE_DIR: z.string().optional(),
  STORAGE_ENDPOINT: z.string().optional(),
  STORAGE_REGION: z.string().default('auto'),
  STORAGE_ACCESS_KEY_ID: z.string().optional(),
  STORAGE_SECRET_ACCESS_KEY: z.string().optional(),
  STORAGE_BUCKET_NAME: z.string().default('social-media-assets'),
  STORAGE_PUBLIC_URL: z.string().url().optional(),
  STORAGE_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().optional(),
  R2_PUBLIC_URL: z.string().optional(),
  THROTTLE_TTL: z.coerce.number().default(60),
  THROTTLE_LIMIT: z.coerce.number().default(100),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  APPLE_CLIENT_ID: z.string().optional(),
  APPLE_CLIENT_SECRET: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_KEY: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: z.string().optional(),
  OPENSEARCH_NODE: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  LIVEKIT_URL: z.string().optional().default('http://localhost:7880'),
  LIVEKIT_API_KEY: z.string().optional().default('devkey'),
  LIVEKIT_API_SECRET: z.string().optional().default('secret'),
  NEXT_PUBLIC_LIVEKIT_URL: z.string().optional().default('ws://localhost:7880'),
  LIVE_PROVIDER: z.enum(['auto', 'livekit', 'mock']).optional().default('auto'),
  CALL_RING_TIMEOUT_SEC: z.coerce.number().int().min(10).max(120).optional().default(30),
  CALL_TOKEN_TTL_SEC: z.coerce.number().int().min(60).max(3600).optional().default(900),
  FFMPEG_PATH: z.string().optional(),
  FFPROBE_PATH: z.string().optional(),
  MAX_VIDEO_UPLOAD_MB: z.coerce.number().int().min(1).max(500).default(50),
  MAX_VIDEO_DURATION_SEC: z.coerce.number().int().min(5).max(600).default(180),
  MAX_REEL_DURATION_SEC: z.coerce.number().int().min(5).max(120).default(30),
  FFMPEG_TIMEOUT_MS: z.coerce.number().int().min(10000).max(1800000).default(300000),
  VIDEO_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  STUCK_PROCESSING_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  ENABLE_ORPHAN_CLEANUP_DELETE: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
  SOFT_DELETE_MEDIA_GRACE_DAYS: z.coerce.number().int().min(1).max(90).default(7),
});

export type PaginationInput = z.infer<typeof paginationSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type PresignedUrlInput = z.infer<typeof presignedUrlSchema>;
export const loginFormSchema = z.object({
  identifier: z.string().min(1, 'Email or username is required'),
  password: z.string().min(1, 'Password is required'),
});

export const clientSignUpSchema = z
  .object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(50),
    email: z.string().email('Please enter a valid email address'),
    username: z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username must not exceed 30 characters')
      .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(100, 'Password is too long'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    agreeTerms: z.boolean().refine((val) => val === true, {
      message: 'You must agree to the Terms of Service and Privacy Policy',
    }),
    termsVersion: z.string().default('1.0'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  });

export const clientProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50).optional(),
  username: usernameFieldSchema.optional(),
  bio: z
    .string()
    .refine((val) => countGraphemes(val) <= 150, 'Bio cannot exceed 150 characters')
    .optional()
    .default(''),
  location: z.string().trim().max(100).optional().default(''),
  website: httpsUrlSchema.optional().or(z.literal('')).default(''),
  avatarUrl: z.string().optional().default(''),
  coverImage: z.string().optional().default(''),
  accountType: accountTypeSchema.optional(),
  skip: z.boolean().default(false),
  completeOnboarding: z.boolean().optional(),
});

export type AccountTypeInput = z.infer<typeof accountTypeSchema>;
export type AvatarCropInput = z.infer<typeof avatarCropSchema>;
export type CoverFocalInput = z.infer<typeof coverFocalSchema>;
export type BusinessDetailsInput = z.infer<typeof businessDetailsSchema>;
export type ProfileLinkInput = z.infer<typeof profileLinkInputSchema>;
export type ReplaceLinksInput = z.infer<typeof replaceLinksSchema>;
export type OnboardingStep1Input = z.infer<typeof onboardingStep1Schema>;
export type OnboardingStep2Input = z.infer<typeof onboardingStep2Schema>;
export type OnboardingStep3Input = z.infer<typeof onboardingStep3Schema>;
export type OnboardingStep4Input = z.infer<typeof onboardingStep4Schema>;

export type LoginFormInput = z.infer<typeof loginFormSchema>;
export type ClientSignUpInput = z.infer<typeof clientSignUpSchema>;
export type ClientProfileInput = z.infer<typeof clientProfileSchema>;
export type EnvConfig = z.infer<typeof envSchema>;
export type OnboardingProfileInput = z.infer<typeof onboardingProfileSchema>;

export const userPostsQuerySchema = z.object({
  sort: z.enum(['latest', 'popular', 'old']).default('latest'),
  cursor: z.string().optional(),
  limit: z.coerce.number().min(1).max(50).default(18),
});

export const createVerificationSchema = z.object({
  category: z.enum(['CREATOR', 'BUSINESS', 'PUBLIC_FIGURE', 'ORGANIZATION']),
  legalName: z.string().min(2, 'Legal name must be at least 2 characters').max(100),
  documentType: z.string().min(2, 'Document type is required').max(50),
  documentUrl: z.string().url('Invalid document URL'),
  additionalInfo: z.string().max(500).optional(),
});

export const reviewVerificationSchema = z.object({
  reason: z.string().max(500).optional(),
});

export const storyTextOverlaySchema = z.object({
  id: z.string(),
  text: z.string().min(1).max(500),
  color: z.string().default('#ffffff'),
  bgColor: z.string().default('rgba(0, 0, 0, 0.65)'),
  alignment: z.enum(['left', 'center', 'right']).default('center'),
  x: z.number().min(0).max(100).default(50),
  y: z.number().min(0).max(100).default(42),
  scale: z.number().optional().default(1),
  rotation: z.number().optional().default(0),
});

export const storyStickerSchema = z.object({
  id: z.string(),
  type: z.enum(['message', 'location', 'link']),
  prompt: z.string().max(100).optional(),
  x: z.number().min(0).max(100).default(80),
  y: z.number().min(0).max(100).default(75),
  scale: z.number().optional().default(1),
  data: z.record(z.any()).optional(),
});

export const storyAudioSchema = z.object({
  trackId: z.string(),
  title: z.string(),
  artist: z.string(),
  audioUrl: z.string(),
  volume: z.number().min(0).max(100).default(100),
  startOffset: z.number().min(0).optional().default(0),
  duration: z.number().optional(),
});

export const storyBackgroundSchema = z.object({
  type: z.enum(['solid', 'gradient']),
  value: z.string().min(1),
});

export const storyPollInputSchema = z.object({
  question: z.string().min(1, 'Question is required').max(120),
  optionA: z.string().min(1, 'Option A is required').max(40),
  optionB: z.string().min(1, 'Option B is required').max(40),
});

export const votePollSchema = z.object({
  option: z.enum(['A', 'B']),
});

export const createStorySchema = z.object({
  mediaUrl: z.string().url('Invalid media URL').optional().nullable(),
  mediaPath: z.string().optional().nullable(),
  mediaSize: z.number().positive().optional().nullable(),
  mediaMimeType: z.string().optional().nullable(),
  mediaType: z.enum(['IMAGE', 'VIDEO']).default('IMAGE'),
  duration: z.coerce.number().min(1000).max(60000).default(5000),
  caption: z.string().max(300, 'Caption cannot exceed 300 characters').optional(),
  location: z.string().max(100).optional(),
  linkText: z.string().max(50).optional(),
  linkUrl: z.string().url('Invalid link URL').optional().or(z.literal('')),
  textOverlays: z.array(storyTextOverlaySchema).optional(),
  stickers: z.array(storyStickerSchema).optional(),
  audio: storyAudioSchema.optional(),
  background: storyBackgroundSchema.optional(),
  poll: storyPollInputSchema.optional(),
});

export const postTypeSchema = z.enum(['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL']);
export const postVisibilitySchema = z.enum(['PUBLIC', 'FOLLOWERS']);
export const feedTabSchema = z.enum(['for-you', 'following']);
export const feedTypeFilterSchema = z.enum(['ALL', 'MEDIA', 'REEL', 'TEXT', 'POLL']);

export const createPostMediaSchema = z.object({
  url: z.string().url('Invalid media URL'),
  path: z.string().optional().nullable(),
  thumbnailUrl: z.string().url('Invalid thumbnail URL').optional().nullable(),
  thumbnailPath: z.string().optional().nullable(),
  type: z.enum(['IMAGE', 'VIDEO']),
  mimeType: z.string().optional().nullable(),
  size: z.number().positive().optional().nullable(),
  width: z.number().int().positive().optional().nullable(),
  height: z.number().int().positive().optional().nullable(),
  durationMs: z.number().int().positive().max(180000).optional().nullable(),
  order: z.number().int().min(0).max(20).optional(),
});

export const createPostPollSchema = z.object({
  question: z.string().trim().min(1, 'Poll question is required').max(200),
  options: z
    .array(z.string().trim().min(1, 'Poll option cannot be empty').max(60))
    .min(2, 'Poll must have at least 2 options')
    .max(4, 'Poll cannot have more than 4 options'),
  expiresInHours: z.coerce.number().int().min(1).max(168).optional().nullable(),
});

export const createPostSchema = z
  .object({
    type: postTypeSchema.default('IMAGE'),
    caption: z.string().trim().max(2000, 'Caption cannot exceed 2000 characters').optional(),
    visibility: postVisibilitySchema.default('PUBLIC'),
    location: z.string().trim().max(100).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    topicIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1, 'Select at least 1 topic')
      .max(3, 'Select up to 3 topics')
      .optional(),
    hashtags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
    media: z.array(createPostMediaSchema).max(10).optional(),
    textOverlays: z.array(storyTextOverlaySchema).optional(),
    audio: storyAudioSchema.optional(),
    background: storyBackgroundSchema.optional(),
    durationMs: z.coerce.number().int().min(1000).max(180000).optional(),
    poll: createPostPollSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const media = data.media ?? [];
    const hasMedia = media.length > 0;
    const hasCaption = Boolean(data.caption && data.caption.trim().length > 0);

    if (data.type === 'TEXT') {
      if (!hasCaption) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'TEXT posts require a non-empty caption',
          path: ['caption'],
        });
      }
      if (hasMedia) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'TEXT posts cannot include media',
          path: ['media'],
        });
      }
    }

    if (data.type === 'POLL') {
      if (!data.poll) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'POLL posts require a poll payload',
          path: ['poll'],
        });
      }
      if (hasMedia) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'POLL posts cannot include media',
          path: ['media'],
        });
      }
    }

    if (data.type === 'IMAGE') {
      if (media.length !== 1 || media[0]?.type !== 'IMAGE') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'IMAGE posts require exactly 1 IMAGE media item',
          path: ['media'],
        });
      }
    }

    if (data.type === 'VIDEO') {
      if (media.length !== 1 || media[0]?.type !== 'VIDEO') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'VIDEO posts require exactly 1 VIDEO media item',
          path: ['media'],
        });
      }
    }

    if (data.type === 'ALBUM') {
      if (media.length < 2 || media.length > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'ALBUM posts require between 2 and 10 media items',
          path: ['media'],
        });
      }
    }

    if (data.type === 'REEL') {
      if (media.length !== 1 || media[0]?.type !== 'VIDEO') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'REEL posts require exactly 1 VIDEO media item',
          path: ['media'],
        });
      }
    }
  });

export const feedQuerySchema = z.object({
  tab: feedTabSchema.default('for-you'),
  type: feedTypeFilterSchema.default('ALL'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

export const createPostCommentSchema = z.object({
  text: z.string().trim().min(1, 'Comment cannot be empty').max(1000, 'Comment cannot exceed 1000 characters'),
  parentId: z.string().min(1).optional(),
});

export const votePostPollSchema = z.object({
  optionId: z.string().min(1, 'Poll option ID is required'),
});

export const startLiveSchema = z.object({
  title: z.string().trim().max(120).optional(),
  thumbnailUrl: z.string().url('Invalid thumbnail URL').optional(),
});

export const liveCommentSchema = z.object({
  liveId: z.string().min(1, 'Live session ID is required'),
  text: z.string().trim().min(1, 'Comment cannot be empty').max(300, 'Comment cannot exceed 300 characters'),
});

export const createReportSchema = z.object({
  targetType: z.enum(['POST', 'STORY', 'USER', 'COMMENT', 'LIVE']),
  targetId: z.string().min(1, 'Target ID is required'),
  reason: z.string().trim().min(2, 'Reason is required').max(120),
  details: z.string().trim().max(1000).optional(),
});

export const reviewReportSchema = z.object({
  status: z.enum(['REVIEWED', 'DISMISSED', 'ACTION_TAKEN']),
  action: z.enum(['NONE', 'HIDE_CONTENT']).default('NONE'),
});

export type UserPostsQueryInput = z.infer<typeof userPostsQuerySchema>;
export type CreateVerificationInput = z.infer<typeof createVerificationSchema>;
export type ReviewVerificationInput = z.infer<typeof reviewVerificationSchema>;
export type CreateStoryInput = z.infer<typeof createStorySchema>;
export type VotePollInput = z.infer<typeof votePollSchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
export type FeedQueryInput = z.infer<typeof feedQuerySchema>;
export type CreatePostCommentInput = z.infer<typeof createPostCommentSchema>;
export type VotePostPollInput = z.infer<typeof votePostPollSchema>;
export type StartLiveInput = z.infer<typeof startLiveSchema>;
export type LiveCommentInput = z.infer<typeof liveCommentSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type ReviewReportInput = z.infer<typeof reviewReportSchema>;

// ==========================================
// ADMIN PANEL VALIDATION SCHEMAS
// ==========================================

export const adminUserRoleSchema = z.enum(['user', 'admin']);

export const adminListUsersQuerySchema = z.object({
  q: z.string().trim().optional(),
  role: adminUserRoleSchema.optional(),
  isVerified: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminCreateUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address'),
  username: z
    .string()
    .trim()
    .transform((val) => val.replace(/^@+/, '').toLowerCase())
    .pipe(
      z
        .string()
        .min(3, 'Username must be at least 3 characters')
        .max(30, 'Username must not exceed 30 characters')
        .regex(USERNAME_REGEX, 'Username can only contain letters, numbers, and underscores'),
    )
    .optional(),
  bio: z.string().trim().max(300, 'Bio cannot exceed 300 characters').optional(),
  role: adminUserRoleSchema.default('user'),
  isVerified: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});

export const adminUpdateUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80).optional(),
  username: z
    .string()
    .trim()
    .transform((val) => val.replace(/^@+/, '').toLowerCase())
    .pipe(
      z
        .string()
        .min(3, 'Username must be at least 3 characters')
        .max(30, 'Username must not exceed 30 characters')
        .regex(USERNAME_REGEX, 'Username can only contain letters, numbers, and underscores'),
    )
    .optional(),
  bio: z.string().trim().max(300, 'Bio cannot exceed 300 characters').nullable().optional(),
  role: adminUserRoleSchema.optional(),
  isVerified: z.boolean().optional(),
  isPrivate: z.boolean().optional(),
});

export const adminListPostsQuerySchema = z.object({
  q: z.string().trim().optional(),
  type: z.enum(['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL', 'LIVE']).optional(),
  authorId: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminUpdatePostSchema = z.object({
  caption: z.string().trim().max(2000, 'Caption cannot exceed 2000 characters').nullable().optional(),
  visibility: postVisibilitySchema.optional(),
});

export const adminListStoriesQuerySchema = z.object({
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminListVerificationsQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminListLiveQuerySchema = z.object({
  status: z.enum(['LIVE', 'ENDED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminListUsersQueryInput = z.infer<typeof adminListUsersQuerySchema>;
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
export type AdminListPostsQueryInput = z.infer<typeof adminListPostsQuerySchema>;
export type AdminUpdatePostInput = z.infer<typeof adminUpdatePostSchema>;
export type AdminListStoriesQueryInput = z.infer<typeof adminListStoriesQuerySchema>;
export type AdminListVerificationsQueryInput = z.infer<typeof adminListVerificationsQuerySchema>;
export type AdminListLiveQueryInput = z.infer<typeof adminListLiveQuerySchema>;

// ==========================================
// CHAT ATTACHMENTS, VOICE & POLLS SCHEMAS
// ==========================================

export const chatMessageTypeSchema = z.enum([
  'TEXT',
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'DOCUMENT',
  'VOICE',
  'POLL',
  'LOCATION',
]);

export const chatLocationSchema = z.object({
  latitude: z.number().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
  longitude: z.number().min(-180, 'Longitude must be >= -180').max(180, 'Longitude must be <= 180'),
  label: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
});

export const chatAttachmentInputSchema = z.object({
  storageKey: z.string().trim().min(1, 'Storage key is required').max(500),
  fileName: z.string().trim().min(1, 'File name is required').max(255),
  mimeType: z.string().trim().min(1, 'MIME type is required').max(150),
  fileSize: z.number().int().positive().max(50 * 1024 * 1024),
  thumbnailKey: z.string().trim().max(500).optional().nullable(),
  durationMs: z.number().int().min(0).max(60 * 60 * 1000).optional().nullable(),
  width: z.number().int().positive().max(10000).optional().nullable(),
  height: z.number().int().positive().max(10000).optional().nullable(),
  waveform: z.array(z.number().min(0).max(1)).max(120).optional().nullable(),
  order: z.number().int().min(0).max(20).optional(),
});

export const createChatPollSchema = z.object({
  question: z.string().trim().min(1, 'Poll question is required').max(300),
  options: z
    .array(z.string().trim().min(1, 'Option cannot be empty').max(100))
    .min(2, 'Poll must have at least 2 options')
    .max(10, 'Poll cannot have more than 10 options'),
  allowMultiple: z.boolean().default(false),
  showResults: z.boolean().default(true),
  allowVoteChange: z.boolean().default(true),
  expiresInHours: z.coerce.number().int().min(1).max(720).optional().nullable(),
});

export const sendChatMessageSchema = z
  .object({
    type: chatMessageTypeSchema.default('TEXT'),
    text: z.string().max(4000).optional().default(''),
    attachments: z.array(chatAttachmentInputSchema).max(10).optional().default([]),
    poll: createChatPollSchema.optional(),
    location: chatLocationSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const hasText = Boolean(data.text && data.text.trim().length > 0);
    const hasAttachments = data.attachments && data.attachments.length > 0;
    if (data.type === 'TEXT' && !hasText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Message text cannot be empty',
        path: ['text'],
      });
    }
    if (
      ['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE'].includes(data.type) &&
      !hasAttachments
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${data.type} messages require at least one attachment`,
        path: ['attachments'],
      });
    }
    if (data.type === 'POLL' && !data.poll) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'POLL messages require poll details',
        path: ['poll'],
      });
    }
    if (data.type === 'LOCATION' && !data.location) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'LOCATION messages require valid coordinates',
        path: ['location'],
      });
    }
  });

export const voteChatPollSchema = z.object({
  optionIds: z.array(z.string().min(1)).max(10),
});

export type ChatAttachmentInput = z.infer<typeof chatAttachmentInputSchema>;
export type CreateChatPollInput = z.infer<typeof createChatPollSchema>;
export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;
export type VoteChatPollInput = z.infer<typeof voteChatPollSchema>;

// ==========================================
// TOPICS & HASHTAGS (Phase 1)
// ==========================================

export const SEEDED_TOPIC_SLUGS = [
  'sports',
  'comedy',
  'food',
  'tech',
  'music',
  'travel',
  'fashion',
  'education',
  'gaming',
  'fitness',
] as const;

export const UNCATEGORIZED_TOPIC_SLUG = 'uncategorized';

export const MAX_POST_TOPICS = 3;
export const MIN_POST_TOPICS = 1;
export const MAX_POST_HASHTAGS = 20;

export function normalizeHashtag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 50);
}

/**
 * Extracts unique normalized hashtags (without leading '#') from text.
 */
export function extractHashtags(text: string | null | undefined, maxCount = MAX_POST_HASHTAGS): string[] {
  if (!text) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const regex = /(^|[\s(])#([a-zA-Z0-9_]{1,50})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[2];
    if (!raw) continue;
    const normalized = normalizeHashtag(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    results.push(normalized);
    if (results.length >= maxCount) break;
  }
  return results;
}

// ==========================================
// BEHAVIOUR TRACKING / EVENTS (Real-Time Upgrade)
// ==========================================

export const feedSurfaceSchema = z.enum(['HOME', 'REELS', 'PROFILE', 'SEARCH']);

export const impressionOutcomeSchema = z.enum([
  'RECOMMENDED',
  'DISPLAYED',
  'WATCHED',
  'COMPLETED',
  'SKIPPED',
]);

export const poolExhaustionLevelSchema = z.enum([
  'NONE',
  'BUFFER_LOW',
  'CANDIDATE_POOL_LOW',
  'GLOBAL_EXHAUSTED',
]);

export const exhaustionTypeSchema = z.enum([
  'NONE',
  'RELATED_CONTENT_FINISHED',
  'RELATED_REELS_FINISHED',
  'CANDIDATE_POOL_EXHAUSTED',
  'ALL_CONTENT_FINISHED',
]);

export const adminExhaustionAlertsQuerySchema = z.object({
  surface: z.enum(['ALL', 'HOME', 'REELS']).optional().default('ALL'),
  exhaustionType: exhaustionTypeSchema.optional(),
  category: z.string().trim().max(100).optional(),
  user: z.string().trim().max(100).optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const recommendationConfigIdSchema = z.enum(['home', 'reels', 'default']);

export const batchTriggerReasonSchema = z.enum([
  'INITIAL',
  'PAGINATION',
  'INTEREST_SHIFT',
  'EXHAUSTION_EXPAND',
]);

export const clientUserEventTypeSchema = z.enum([
  'IMPRESSION',
  'PLAYBACK_START',
  'WATCH_PROGRESS',
  'COMPLETION',
  'REPLAY',
  'QUICK_SKIP',
  'VIDEO_PAUSE',
  'VIDEO_RESUME',
  'MUTE_TOGGLE',
  'SHARE',
  'NOT_INTERESTED',
  'REPORT_CONTENT',
  'FOLLOW_FROM_POST',
  'UNFOLLOW',
  'PROFILE_VIEW',
  'HASHTAG_CLICK',
  'TOPIC_CLICK',
  'SEARCH_QUERY',
  'SEARCH_RESULT_CLICK',
  'SESSION_START',
  'SESSION_END',
]);

const POST_OPTIONAL_EVENT_TYPES = new Set([
  'PROFILE_VIEW',
  'HASHTAG_CLICK',
  'TOPIC_CLICK',
  'SEARCH_QUERY',
  'SEARCH_RESULT_CLICK',
  'SESSION_START',
  'SESSION_END',
]);

export const trackEventItemSchema = z
  .object({
    eventId: z.string().trim().min(4).max(160),
    postId: z.string().trim().min(1).max(100).optional().nullable(),
    type: clientUserEventTypeSchema,
    watchPct: z.coerce.number().min(0).max(100).optional().nullable(),
    watchDurationMs: z.coerce.number().int().min(0).max(3_600_000).optional().nullable(),
    activeDurationMs: z.coerce.number().int().min(0).max(3_600_000).optional().nullable(),
    replayCount: z.coerce.number().int().min(0).max(500).optional().nullable(),
    feedSurface: feedSurfaceSchema.optional().nullable(),
    targetEntityId: z.string().trim().max(160).optional().nullable(),
    metadata: z.record(z.unknown()).optional().nullable(),
    sourceTab: z.string().trim().max(40).optional().nullable(),
    sessionId: z.string().trim().max(120).optional().nullable(),
    createdAt: z.string().datetime().optional(),
  })
  .superRefine((ev, ctx) => {
    if (!POST_OPTIONAL_EVENT_TYPES.has(ev.type) && !ev.postId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `postId is required for ${ev.type} events`,
        path: ['postId'],
      });
    }
  });

export const videoWatchSessionUpdateSchema = z.object({
  watchSessionId: z.string().trim().min(4).max(160),
  postId: z.string().trim().min(1).max(100),
  sessionId: z.string().trim().max(120).optional().nullable(),
  feedSurface: feedSurfaceSchema.default('REELS'),
  batchId: z.string().trim().max(120).optional().nullable(),
  videoDurationMs: z.coerce.number().int().min(0).max(3_600_000).default(0),
  totalWatchMs: z.coerce.number().int().min(0).max(7_200_000).default(0),
  activeWatchMs: z.coerce.number().int().min(0).max(7_200_000).default(0),
  backgroundPlayMs: z.coerce.number().int().min(0).max(7_200_000).default(0),
  maxPositionMs: z.coerce.number().int().min(0).max(3_600_000).default(0),
  completionPct: z.coerce.number().min(0).max(100).default(0),
  completed: z.boolean().default(false),
  replayCount: z.coerce.number().int().min(0).max(500).default(0),
  skipped: z.boolean().default(false),
  timeToScrollMs: z.coerce.number().int().min(0).max(3_600_000).optional().nullable(),
  pauseCount: z.coerce.number().int().min(0).max(500).default(0),
  resumeCount: z.coerce.number().int().min(0).max(500).default(0),
  wasMuted: z.boolean().default(true),
  muteToggles: z.coerce.number().int().min(0).max(500).default(0),
  wasVisible: z.boolean().default(true),
  startedAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional().nullable(),
});

export const trackEventsBatchSchema = z
  .object({
    events: z.array(trackEventItemSchema).max(50).default([]),
    watchSessions: z.array(videoWatchSessionUpdateSchema).max(25).optional(),
  })
  .superRefine((data, ctx) => {
    const hasEvents = data.events.length > 0;
    const hasSessions = (data.watchSessions?.length ?? 0) > 0;
    if (!hasEvents && !hasSessions) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide at least one event or watchSession update',
        path: ['events'],
      });
    }
  });

export const sessionStartSchema = z.object({
  clientSessionId: z.string().trim().min(4).max(120),
  surface: feedSurfaceSchema.optional().default('HOME'),
  deviceInfo: z.record(z.unknown()).optional(),
});

export const sessionHeartbeatSchema = z.object({
  clientSessionId: z.string().trim().min(4).max(120),
  activeDurationMs: z.coerce.number().int().min(0).max(86_400_000),
  totalDurationMs: z.coerce.number().int().min(0).max(86_400_000),
  homeFeedMs: z.coerce.number().int().min(0).max(86_400_000).optional().default(0),
  reelsFeedMs: z.coerce.number().int().min(0).max(86_400_000).optional().default(0),
  videoWatchMs: z.coerce.number().int().min(0).max(86_400_000).optional().default(0),
  currentSurface: feedSurfaceSchema.optional().nullable(),
  currentPostId: z.string().trim().max(100).optional().nullable(),
  videosDisplayed: z.coerce.number().int().min(0).max(100_000).optional().default(0),
  videosWatched: z.coerce.number().int().min(0).max(100_000).optional().default(0),
  videosSkipped: z.coerce.number().int().min(0).max(100_000).optional().default(0),
  interactionsCount: z.coerce.number().int().min(0).max(100_000).optional().default(0),
});

export const sessionEndSchema = sessionHeartbeatSchema.extend({
  endedAt: z.string().datetime().optional(),
});

export const dynamicFeedRequestSchema = z.object({
  tab: feedTabSchema.default('for-you'),
  type: feedTypeFilterSchema.default('ALL'),
  surface: z.enum(['HOME', 'REELS']).default('HOME'),
  limit: z.coerce.number().int().min(1).max(30).default(10),
  sessionId: z.string().trim().max(120).optional().nullable(),
  excludePostIds: z.array(z.string().trim().min(1).max(100)).max(500).optional().default([]),
  triggerReason: batchTriggerReasonSchema.optional().default('INITIAL'),
  batchIndex: z.coerce.number().int().min(0).max(10_000).optional().default(0),
  includeRemaining: z.boolean().optional().default(false),
  includeSeen: z.boolean().optional().default(false),
  exhaustionBatchId: z.string().trim().min(1).max(120).optional().nullable(),
});

export type AdminExhaustionAlertsQueryInput = z.infer<typeof adminExhaustionAlertsQuerySchema>;

export type TrackEventItemInput = z.infer<typeof trackEventItemSchema>;
export type VideoWatchSessionUpdateInput = z.infer<typeof videoWatchSessionUpdateSchema>;
export type TrackEventsBatchInput = z.infer<typeof trackEventsBatchSchema>;
export type SessionStartInput = z.infer<typeof sessionStartSchema>;
export type SessionHeartbeatInput = z.infer<typeof sessionHeartbeatSchema>;
export type SessionEndInput = z.infer<typeof sessionEndSchema>;
export type DynamicFeedRequestInput = z.infer<typeof dynamicFeedRequestSchema>;

// ==========================================
// RECOMMENDATION CONFIG (Independent Home & Reels)
// ==========================================

export const DEFAULT_RECOMMENDATION_CONFIG = {
  eventWeights: {
    watchOver50: 1,
    completion: 3,
    like: 3,
    comment: 5,
    save: 6,
    share: 6,
    quickSkip: -1,
    notInterested: -8,
  },
  rankingWeights: {
    interestMatch: 0.30,
    authorAffinity: 0.25,
    recency: 0.20,
    engagementRate: 0.15,
    isFollowing: 0.10,
  },
  halfLifeDays: 14,
  maxPerAuthorPerPage: 2,
  explorationRatio: 0.10,
  candidatePoolSize: 500,
} as const;

export const DEFAULT_HOME_RECOMMENDATION_CONFIG = {
  eventWeights: {
    watchOver50: 1,
    completion: 3,
    replay: 3.5,
    like: 3,
    unlike: -1.5,
    comment: 5,
    save: 6,
    unsave: -2.5,
    share: 6,
    followFromPost: 3,
    unfollow: -4,
    profileView: 0.8,
    hashtagClick: 2.5,
    topicClick: 2.5,
    searchClick: 2,
    quickSkip: -1,
    notInterested: -8,
    reportContent: -10,
  },
  rankingWeights: {
    interestMatch: 0.25,
    hashtagMatch: 0.08,
    authorAffinity: 0.22,
    recency: 0.20,
    engagementRate: 0.15,
    isFollowing: 0.10,
    negativePenalty: 0.35,
  },
  halfLifeDays: 14,
  recencyHalfLifeHours: 72,
  shortTermWeight: 0.35,
  shortTermHalfLifeMinutes: 90,
  maxPerAuthorPerPage: 2,
  explorationRatio: 0.12,
  candidatePoolSize: 500,
  rerankThreshold: 3,
  rerankDebounceMs: 4000,
} as const;

export const DEFAULT_REELS_RECOMMENDATION_CONFIG = {
  eventWeights: {
    watchOver50: 1.5,
    completion: 4,
    replay: 5,
    like: 3,
    unlike: -1.5,
    comment: 5,
    save: 6,
    unsave: -2.5,
    share: 6,
    followFromPost: 3,
    unfollow: -4,
    profileView: 0.8,
    hashtagClick: 2.5,
    topicClick: 2.5,
    searchClick: 2,
    quickSkip: -1.8,
    notInterested: -8,
    reportContent: -10,
  },
  rankingWeights: {
    interestMatch: 0.30,
    hashtagMatch: 0.12,
    authorAffinity: 0.18,
    recency: 0.12,
    engagementRate: 0.20,
    isFollowing: 0.08,
    negativePenalty: 0.45,
  },
  halfLifeDays: 7,
  recencyHalfLifeHours: 36,
  shortTermWeight: 0.55,
  shortTermHalfLifeMinutes: 45,
  maxPerAuthorPerPage: 2,
  explorationRatio: 0.18,
  candidatePoolSize: 500,
  rerankThreshold: 2.5,
  rerankDebounceMs: 4000,
} as const;

export const recommendationWeightsConfigSchema = z.object({
  eventWeights: z.object({
    watchOver50: z.number().min(-20).max(20),
    completion: z.number().min(-20).max(20),
    replay: z.number().min(-20).max(20).optional(),
    like: z.number().min(-20).max(20),
    unlike: z.number().min(-20).max(20).optional(),
    comment: z.number().min(-20).max(20),
    save: z.number().min(-20).max(20),
    unsave: z.number().min(-20).max(20).optional(),
    share: z.number().min(-20).max(20),
    followFromPost: z.number().min(-20).max(20).optional(),
    unfollow: z.number().min(-20).max(20).optional(),
    profileView: z.number().min(-20).max(20).optional(),
    hashtagClick: z.number().min(-20).max(20).optional(),
    topicClick: z.number().min(-20).max(20).optional(),
    searchClick: z.number().min(-20).max(20).optional(),
    quickSkip: z.number().min(-20).max(20),
    notInterested: z.number().min(-20).max(20),
    reportContent: z.number().min(-20).max(20).optional(),
  }),
  rankingWeights: z.object({
    interestMatch: z.number().min(0).max(1),
    hashtagMatch: z.number().min(0).max(1).optional(),
    authorAffinity: z.number().min(0).max(1),
    recency: z.number().min(0).max(1),
    engagementRate: z.number().min(0).max(1),
    isFollowing: z.number().min(0).max(1),
    negativePenalty: z.number().min(0).max(2).optional(),
  }),
  halfLifeDays: z.number().min(1).max(365),
  recencyHalfLifeHours: z.number().min(1).max(720).optional(),
  shortTermWeight: z.number().min(0).max(1).optional(),
  shortTermHalfLifeMinutes: z.number().min(5).max(1440).optional(),
  maxPerAuthorPerPage: z.number().int().min(1).max(10),
  explorationRatio: z.number().min(0).max(0.5),
  candidatePoolSize: z.number().int().min(50).max(2000),
  rerankThreshold: z.number().min(0.5).max(50).optional(),
  rerankDebounceMs: z.number().int().min(1000).max(60000).optional(),
});

export type RecommendationWeightsConfigInput = z.infer<typeof recommendationWeightsConfigSchema>;





