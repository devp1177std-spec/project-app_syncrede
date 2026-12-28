import {
  AccountType,
  BusinessDetailsDto,
  BusinessHoursMap,
  DayOfWeek,
  OnboardingStatus,
} from '@social/types';
import {
  countGraphemes,
  parseBioTokens,
  computeProfileCompleteness,
  normalizeUsername,
  isReservedUsername,
  isValidHttpsUrl,
  USERNAME_REGEX,
  E164_PHONE_REGEX,
} from '@social/validation';

export {
  countGraphemes,
  parseBioTokens,
  computeProfileCompleteness,
  normalizeUsername,
  isReservedUsername,
  isValidHttpsUrl,
  USERNAME_REGEX,
  E164_PHONE_REGEX,
};

export function computeOnboardingStatus(user: {
  onboardingCompletedAt?: Date | string | null;
  onboardingSkipped?: boolean;
  username?: string | null;
}): OnboardingStatus {
  if ('username' in user && (!user.username || !user.username.trim())) {
    return 'NOT_COMPLETED';
  }
  if (user.onboardingCompletedAt) return 'COMPLETED';
  if (user.onboardingSkipped) return 'SKIPPED';
  return 'NOT_COMPLETED';
}

const DAY_LABELS: Record<DayOfWeek, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

const WEEKDAY_INDEX_TO_DAY: Record<string, DayOfWeek> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun',
};

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'pm' : 'am';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour12}${period}` : `${hour12}:${String(m).padStart(2, '0')}${period}`;
}

export function formatBusinessHoursSummary(
  category?: string | null,
  hours?: BusinessHoursMap | null,
): string {
  const parts: string[] = [];
  if (category?.trim()) {
    parts.push(category.trim());
  }

  if (hours) {
    const ordered: DayOfWeek[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const openDays = ordered.filter((d) => hours[d] && !hours[d]?.closed);
    if (openDays.length > 0) {
      const first = hours[openDays[0]!]!;
      const allSameTime = openDays.every(
        (d) => hours[d]?.open === first.open && hours[d]?.close === first.close,
      );
      if (allSameTime && openDays.length === 5 && openDays[0] === 'mon' && openDays[4] === 'fri') {
        parts.push(`Mon–Fri ${formatTime12h(first.open)}–${formatTime12h(first.close)}`);
      } else if (allSameTime && openDays.length === 7) {
        parts.push(`Daily ${formatTime12h(first.open)}–${formatTime12h(first.close)}`);
      } else {
        const range =
          openDays.length > 1
            ? `${DAY_LABELS[openDays[0]!]}–${DAY_LABELS[openDays[openDays.length - 1]!]}`
            : DAY_LABELS[openDays[0]!];
        parts.push(`${range} ${formatTime12h(first.open)}–${formatTime12h(first.close)}`);
      }
    }
  }

  return parts.join(' · ');
}

export function computeOpenNowStatus(
  hours?: BusinessHoursMap | null,
  timezone?: string | null,
  now: Date = new Date(),
): { isOpen: boolean; label: string } | null {
  if (!hours || Object.keys(hours).length === 0) return null;

  try {
    const tz = timezone?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const weekdayPart = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
    const hourPart = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minutePart = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const dayKey = WEEKDAY_INDEX_TO_DAY[weekdayPart] ?? 'mon';
    const entry = hours[dayKey];

    if (!entry || entry.closed) {
      return { isOpen: false, label: 'Closed now' };
    }

    const [openH, openM] = entry.open.split(':').map(Number);
    const [closeH, closeM] = entry.close.split(':').map(Number);
    const currentMinutes = (hourPart === 24 ? 0 : hourPart) * 60 + minutePart;
    const openMinutes = (openH || 0) * 60 + (openM || 0);
    const closeMinutes = (closeH || 0) * 60 + (closeM || 0);

    const isOpen =
      closeMinutes >= openMinutes
        ? currentMinutes >= openMinutes && currentMinutes < closeMinutes
        : currentMinutes >= openMinutes || currentMinutes < closeMinutes;

    return {
      isOpen,
      label: isOpen ? `Open now · Closes ${formatTime12h(entry.close)}` : 'Closed now',
    };
  } catch {
    return null;
  }
}

export function buildDirectionsUrl(
  addressOrLocation?: string | null,
  lat?: number | null,
  lng?: number | null,
): string | null {
  if (addressOrLocation && addressOrLocation.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressOrLocation.trim())}`;
  }
  if (typeof lat === 'number' && typeof lng === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  return null;
}

export function getFieldsForAccountType(accountType: AccountType) {
  return {
    showCategoryAndHours: accountType === 'CREATOR' || accountType === 'BUSINESS',
    showHoursEditor: accountType === 'BUSINESS',
    showContactFields: accountType === 'BUSINESS',
    showContactChips: accountType === 'BUSINESS',
    showLinks: true,
    showLocation: true,
  };
}

export type { BusinessDetailsDto };
