import test from 'node:test';
import assert from 'node:assert';
import {
  countGraphemes,
  parseBioTokens,
  computeProfileCompleteness,
} from '../../../packages/validation/src/index.ts';

export function computeOnboardingStatus(user: {
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
}): 'COMPLETED' | 'SKIPPED' | 'NOT_COMPLETED' {
  if (user.onboardingCompletedAt) return 'COMPLETED';
  if (user.onboardingSkipped) return 'SKIPPED';
  return 'NOT_COMPLETED';
}

test('computeOnboardingStatus returns COMPLETED when onboardingCompletedAt is set', () => {
  const status = computeOnboardingStatus({
    onboardingCompletedAt: '2026-11-06T10:00:00.000Z',
    onboardingSkipped: false,
  });
  assert.strictEqual(status, 'COMPLETED');
});

test('computeOnboardingStatus returns SKIPPED when onboardingSkipped is true and not completed', () => {
  const status = computeOnboardingStatus({
    onboardingCompletedAt: null,
    onboardingSkipped: true,
  });
  assert.strictEqual(status, 'SKIPPED');
});

test('computeOnboardingStatus returns NOT_COMPLETED for newly registered users', () => {
  const status = computeOnboardingStatus({
    onboardingCompletedAt: null,
    onboardingSkipped: false,
  });
  assert.strictEqual(status, 'NOT_COMPLETED');
});

test('computeOnboardingStatus returns COMPLETED when completing profile after previously skipping', () => {
  const status = computeOnboardingStatus({
    onboardingCompletedAt: new Date().toISOString(),
    onboardingSkipped: false,
  });
  assert.strictEqual(status, 'COMPLETED');
});

test('isOnboarded flag evaluates correctly across statuses', () => {
  const isCompletedOnboarded = ['COMPLETED', 'SKIPPED'].includes(
    computeOnboardingStatus({ onboardingCompletedAt: '2026-11-06', onboardingSkipped: false }),
  );
  assert.strictEqual(isCompletedOnboarded, true);

  const isSkippedOnboarded = ['COMPLETED', 'SKIPPED'].includes(
    computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: true }),
  );
  assert.strictEqual(isSkippedOnboarded, true);

  const isPendingOnboarded = ['COMPLETED', 'SKIPPED'].includes(
    computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: false }),
  );
  assert.strictEqual(isPendingOnboarded, false);
});

test('countGraphemes counts multi-codepoint emojis and combining marks as single graphemes', () => {
  assert.strictEqual(countGraphemes(''), 0);
  assert.strictEqual(countGraphemes('hello'), 5);
  // ZWJ family emoji has 11 UTF-16 code units but 1 grapheme
  assert.strictEqual(countGraphemes('👨‍👩‍👧‍👦'), 1);
  // Flag + variation-selector emoji
  assert.strictEqual(countGraphemes('🏛️✨'), 2);
  // Combining accent e + acute
  assert.strictEqual(countGraphemes('Cafe\u0301'), 4);
  assert.strictEqual(countGraphemes('🏛️'.repeat(150)), 150);
});

test('parseBioTokens extracts deduplicated @mentions and #hashtags preserving order', () => {
  const bio =
    'Spatial architect in SF. Documenting with @studio_north and @Studio_North #Architecture #Minimal #architecture';
  const result = parseBioTokens(bio);
  assert.deepStrictEqual(result.mentions, ['@studio_north']);
  assert.deepStrictEqual(result.hashtags, ['#Architecture', '#Minimal']);
});

test('computeProfileCompleteness computes business weights and rescales personal/creator to 100', () => {
  const personalFull = computeProfileCompleteness({
    accountType: 'PERSONAL',
    avatarUrl: 'https://cdn.example.com/a.jpg',
    coverImage: 'https://cdn.example.com/c.jpg',
    bio: 'Hello world',
    links: [{ url: 'https://example.com' }],
    location: 'San Francisco, CA',
  });
  assert.strictEqual(personalFull.percentage, 100);
  assert.deepStrictEqual(personalFull.missing, []);

  const personalPartial = computeProfileCompleteness({
    accountType: 'CREATOR',
    avatarUrl: 'https://cdn.example.com/a.jpg',
    bio: 'Creator bio',
  });
  // avatar(20) + bio(20) = 40/80 => 50%
  assert.strictEqual(personalPartial.percentage, 50);
  assert.deepStrictEqual(personalPartial.missing, ['cover', 'links', 'location']);

  const businessMissingDetails = computeProfileCompleteness({
    accountType: 'BUSINESS',
    avatarUrl: 'https://cdn.example.com/a.jpg',
    coverImage: 'https://cdn.example.com/c.jpg',
    bio: 'Studio bio',
    links: [{ url: 'https://studio.example' }],
    location: 'SF',
    businessDetails: { category: 'Architecture' }, // missing phone/email/hours
  });
  assert.strictEqual(businessMissingDetails.percentage, 80);
  assert.deepStrictEqual(businessMissingDetails.missing, ['businessDetails']);

  const businessComplete = computeProfileCompleteness({
    accountType: 'BUSINESS',
    avatarUrl: 'https://cdn.example.com/a.jpg',
    coverImage: 'https://cdn.example.com/c.jpg',
    bio: 'Studio bio',
    links: [{ url: 'https://studio.example' }],
    location: 'SF',
    businessDetails: { category: 'Architecture', phone: '+14155551234' },
  });
  assert.strictEqual(businessComplete.percentage, 100);

  const businessWithAddress = computeProfileCompleteness({
    accountType: 'BUSINESS',
    avatarUrl: 'https://cdn.example.com/a.jpg',
    coverImage: 'https://cdn.example.com/c.jpg',
    bio: 'Studio bio',
    links: [{ url: 'https://studio.example' }],
    location: 'SF',
    businessDetails: { category: 'Architecture', address: '123 Market St, SF' },
  });
  assert.strictEqual(businessWithAddress.percentage, 100);
});
