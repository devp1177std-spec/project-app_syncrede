import { describe, it, expect } from 'vitest';

export function computeOnboardingStatus(user: {
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
}): 'COMPLETED' | 'SKIPPED' | 'NOT_COMPLETED' {
  if (user.onboardingCompletedAt) return 'COMPLETED';
  if (user.onboardingSkipped) return 'SKIPPED';
  return 'NOT_COMPLETED';
}

describe('computeOnboardingStatus', () => {
  it('returns COMPLETED when onboardingCompletedAt is set', () => {
    const status = computeOnboardingStatus({
      onboardingCompletedAt: '2026-11-06T10:00:00.000Z',
      onboardingSkipped: false,
    });
    expect(status).toBe('COMPLETED');
  });

  it('returns SKIPPED when onboardingSkipped is true and not completed', () => {
    const status = computeOnboardingStatus({
      onboardingCompletedAt: null,
      onboardingSkipped: true,
    });
    expect(status).toBe('SKIPPED');
  });

  it('returns NOT_COMPLETED for newly registered users', () => {
    const status = computeOnboardingStatus({
      onboardingCompletedAt: null,
      onboardingSkipped: false,
    });
    expect(status).toBe('NOT_COMPLETED');
  });

  it('returns COMPLETED when completing profile after previously skipping', () => {
    // User had skipped previously, but now completes profile
    const status = computeOnboardingStatus({
      onboardingCompletedAt: new Date().toISOString(),
      onboardingSkipped: false,
    });
    expect(status).toBe('COMPLETED');
  });

  it('evaluates isOnboarded flag correctly across statuses', () => {
    const isCompletedOnboarded = ['COMPLETED', 'SKIPPED'].includes(
      computeOnboardingStatus({ onboardingCompletedAt: '2026-11-06', onboardingSkipped: false }),
    );
    expect(isCompletedOnboarded).toBe(true);

    const isSkippedOnboarded = ['COMPLETED', 'SKIPPED'].includes(
      computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: true }),
    );
    expect(isSkippedOnboarded).toBe(true);

    const isPendingOnboarded = ['COMPLETED', 'SKIPPED'].includes(
      computeOnboardingStatus({ onboardingCompletedAt: null, onboardingSkipped: false }),
    );
    expect(isPendingOnboarded).toBe(false);
  });
});
