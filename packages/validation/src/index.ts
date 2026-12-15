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
  purpose: z.enum(['avatar', 'cover', 'story', 'post', 'reel']).optional(),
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


