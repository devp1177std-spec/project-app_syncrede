'use client';

import React, { useState } from 'react';
import {
  MapPin,
  Plus,
  Trash2,
  Phone,
  Mail,
  Compass,
  Clock,
  X,
  Loader2,
} from 'lucide-react';
import {
  AccountType,
  BusinessDetailsDto,
  BusinessHoursMap,
  DayOfWeek,
  ProfileLinkDto,
} from '@social/types';
import {
  buildDirectionsUrl,
  formatBusinessHoursSummary,
  getFieldsForAccountType,
  isValidHttpsUrl,
} from '@/lib/onboarding';
import { Button } from '@/components/ui/button';

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: 'PERSONAL', label: 'Personal' },
  { value: 'CREATOR', label: 'Creator' },
  { value: 'BUSINESS', label: 'Business' },
];

const DAYS_LIST: Array<{ key: DayOfWeek; label: string }> = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
];

const DEFAULT_HOURS: BusinessHoursMap = {
  mon: { open: '09:00', close: '18:00', closed: false },
  tue: { open: '09:00', close: '18:00', closed: false },
  wed: { open: '09:00', close: '18:00', closed: false },
  thu: { open: '09:00', close: '18:00', closed: false },
  fri: { open: '09:00', close: '18:00', closed: false },
  sat: { open: '10:00', close: '16:00', closed: true },
  sun: { open: '10:00', close: '16:00', closed: true },
};

interface AccountContactFieldsProps {
  accountType: AccountType;
  onAccountTypeChange: (value: AccountType) => void;
  businessDetails: BusinessDetailsDto;
  onBusinessDetailsChange: (value: BusinessDetailsDto) => void;
  links: ProfileLinkDto[];
  onLinksChange: (links: ProfileLinkDto[]) => void;
  location: string;
  onLocationChange: (location: string) => void;
  lat: number | null;
  lng: number | null;
  onCoordsChange: (lat: number | null, lng: number | null) => void;
  disabled?: boolean;
  linkErrors?: string | null;
  contactError?: string | null;
}

export function AccountContactFields({
  accountType,
  onAccountTypeChange,
  businessDetails,
  onBusinessDetailsChange,
  links,
  onLinksChange,
  location,
  onLocationChange,
  lat,
  lng,
  onCoordsChange,
  disabled = false,
  linkErrors,
  contactError,
}: AccountContactFieldsProps) {
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  const [draftCategory, setDraftCategory] = useState(businessDetails.category || '');
  const [draftHours, setDraftHours] = useState<BusinessHoursMap>(
    businessDetails.hours || DEFAULT_HOURS,
  );
  const [draftTimezone, setDraftTimezone] = useState(
    businessDetails.timezone ||
      (typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : 'America/Los_Angeles'),
  );

  const fieldVisibility = getFieldsForAccountType(accountType);

  const openCategorySheet = () => {
    setDraftCategory(businessDetails.category || '');
    setDraftHours(businessDetails.hours || DEFAULT_HOURS);
    setDraftTimezone(
      businessDetails.timezone ||
        (typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : 'America/Los_Angeles'),
    );
    setIsSheetOpen(true);
  };

  const saveCategorySheet = () => {
    onBusinessDetailsChange({
      ...businessDetails,
      category: draftCategory.trim() || null,
      hours: accountType === 'BUSINESS' ? draftHours : businessDetails.hours,
      timezone: accountType === 'BUSINESS' ? draftTimezone : businessDetails.timezone,
    });
    setIsSheetOpen(false);
  };

  const summaryText =
    formatBusinessHoursSummary(
      businessDetails.category,
      accountType === 'BUSINESS' ? businessDetails.hours : null,
    ) ||
    (accountType === 'BUSINESS'
      ? 'Set category & opening hours'
      : 'Select creator category');

  const handleAddLink = () => {
    if (links.length >= 5) return;
    onLinksChange([...links, { url: '', position: links.length, title: null }]);
  };

  const handleLinkChange = (index: number, rawUrl: string) => {
    const next = [...links];
    next[index] = { ...next[index], url: rawUrl, position: index };
    onLinksChange(next);
  };

  const handleLinkBlur = (index: number) => {
    const current = links[index]?.url?.trim() || '';
    if (current && !current.includes('://') && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(current)) {
      const next = [...links];
      next[index] = { ...next[index], url: `https://${current}`, position: index };
      onLinksChange(next);
    }
  };

  const handleRemoveLink = (index: number) => {
    const next = links
      .filter((_, i) => i !== index)
      .map((item, i) => ({ ...item, position: i }));
    onLinksChange(next);
  };

  const handleAutoLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoNotice('Geolocation unavailable in this browser. Enter your city manually.');
      return;
    }

    setIsLocating(true);
    setGeoNotice(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLng = Number(pos.coords.longitude.toFixed(5));
        onCoordsChange(nextLat, nextLng);

        const reverseUrl = process.env.NEXT_PUBLIC_REVERSE_GEOCODE_URL;
        if (reverseUrl) {
          try {
            const res = await fetch(
              `${reverseUrl}${reverseUrl.includes('?') ? '&' : '?'}lat=${nextLat}&lng=${nextLng}`,
            );
            if (res.ok) {
              const data = await res.json();
              if (data?.city || data?.label) {
                onLocationChange(data.city || data.label);
                setIsLocating(false);
                return;
              }
            }
          } catch {
            // Fall back to manual entry prompt below
          }
        }

        setGeoNotice(
          'Coordinates captured for Directions. Enter your city name manually for display.',
        );
        setIsLocating(false);
      },
      () => {
        setGeoNotice('Location permission denied. Enter your city manually.');
        setIsLocating(false);
      },
      { timeout: 8000 },
    );
  };

  const hasPhone = Boolean(businessDetails.phone?.trim());
  const hasEmail = Boolean(businessDetails.contactEmail?.trim());
  const directionsQuery = businessDetails.address?.trim() || location.trim();
  const directionsUrl = buildDirectionsUrl(directionsQuery, lat, lng);
  const hasDirections = Boolean(directionsUrl);

  const visibleLinks = links.length > 0 ? links : [{ url: '', position: 0, title: null }];

  return (
    <div className="w-full space-y-3.5">
      {/* Account Type Segmented Control */}
      <div className="space-y-2">
        <span className="block text-[14px] font-bold text-[#0F172A]">Account type</span>
        <div
          role="radiogroup"
          aria-label="Account type"
          className="flex flex-wrap items-center gap-2"
        >
          {ACCOUNT_TYPES.map((item) => {
            const active = accountType === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onAccountTypeChange(item.value)}
                className={`min-h-[44px] inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full`}
              >
                <span
                  className={`px-[14px] py-[8px] rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F1F3F7] text-[#475569] hover:bg-slate-200/80'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category & Hours Summary Row (Creator & Business) */}
      {fieldVisibility.showCategoryAndHours && (
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[#475569]">
            {accountType === 'BUSINESS' ? 'Business Category & Hours' : 'Creator Category'}
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={openCategorySheet}
            className="w-full min-h-[44px] bg-[#F1F3F7] hover:bg-slate-200/60 border border-[#E2E8F0] rounded-[12px] px-[14px] py-2.5 flex items-center justify-between gap-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <span
              className={`text-[13px] font-medium truncate ${
                businessDetails.category ? 'text-[#0F172A]' : 'text-[#8A94A6]'
              }`}
            >
              {summaryText}
            </span>
            <Clock className="w-4 h-4 text-[#8A94A6] shrink-0" />
          </button>
        </div>
      )}

      {/* Website Links (max 5, HTTPS only) */}
      {fieldVisibility.showLinks && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="onboarding-link-0"
              className="text-xs font-semibold text-[#475569]"
            >
              Website Links
            </label>
            <button
              type="button"
              disabled={disabled || links.length >= 5}
              onClick={handleAddLink}
              className="min-h-[44px] -my-2 px-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-[#2563EB] hover:text-blue-700 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              Add link
            </button>
          </div>

          <div className="space-y-2">
            {visibleLinks.map((link, index) => {
              const trimmed = link.url.trim();
              const isInvalid = Boolean(trimmed && !isValidHttpsUrl(trimmed));
              return (
                <div key={index} className="flex items-center gap-1.5">
                  <input
                    id={`onboarding-link-${index}`}
                    type="url"
                    value={link.url}
                    disabled={disabled}
                    onChange={(e) => handleLinkChange(index, e.target.value)}
                    onBlur={() => handleLinkBlur(index)}
                    placeholder="https://oliviamartinez.studio"
                    aria-invalid={isInvalid}
                    className={`flex-1 min-h-[44px] px-[14px] py-2.5 text-[13px] font-medium text-[#0F172A] rounded-[12px] border placeholder:text-[#8A94A6] transition-colors focus:outline-none focus:bg-white ${
                      isInvalid
                        ? 'bg-white border-[#DC2626]'
                        : 'bg-[#F1F3F7] border-[#E2E8F0] focus:border-[#2563EB]'
                    }`}
                  />
                  {visibleLinks.length > 1 && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemoveLink(index)}
                      aria-label={`Remove link ${index + 1}`}
                      className="min-w-[44px] min-h-[44px] rounded-[12px] bg-[#F1F3F7] hover:bg-red-50 text-[#8A94A6] hover:text-[#DC2626] flex items-center justify-center transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {linkErrors && (
            <p className="text-xs font-medium text-[#DC2626]" role="alert">
              {linkErrors}
            </p>
          )}
        </div>
      )}

      {/* Location + Auto button */}
      {fieldVisibility.showLocation && (
        <div className="space-y-1.5">
          <label
            htmlFor="onboarding-location"
            className="block text-xs font-semibold text-[#475569]"
          >
            Location
          </label>
          <div className="w-full min-h-[44px] bg-[#F1F3F7] border border-[#E2E8F0] focus-within:bg-white focus-within:border-[#2563EB] rounded-[12px] px-[14px] flex items-center justify-between gap-2 transition-colors">
            <input
              id="onboarding-location"
              type="text"
              maxLength={100}
              value={location}
              disabled={disabled}
              onChange={(e) => onLocationChange(e.target.value)}
              placeholder="San Francisco, CA"
              className="flex-1 min-h-[42px] bg-transparent text-[13px] font-medium text-[#0F172A] placeholder:text-[#8A94A6] focus:outline-none"
            />
            <button
              type="button"
              disabled={disabled || isLocating}
              onClick={handleAutoLocation}
              aria-label="Auto-detect location"
              className="min-h-[44px] -mr-1.5 flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full"
            >
              <span className="inline-flex items-center gap-1 bg-[#EFF6FF] text-[#2563EB] text-[11px] font-semibold px-2.5 py-1 rounded-full">
                {isLocating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <MapPin className="w-3 h-3" />
                )}
                Auto
              </span>
            </button>
          </div>
          {geoNotice && <p className="text-[11px] text-[#475569]">{geoNotice}</p>}
        </div>
      )}

      {/* Minimal Contact & Public Address Fields for Business */}
      {fieldVisibility.showContactFields && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <label
              htmlFor="onboarding-business-address"
              className="block text-xs font-semibold text-[#475569]"
            >
              Business address
            </label>
            <input
              id="onboarding-business-address"
              type="text"
              maxLength={200}
              value={businessDetails.address || ''}
              disabled={disabled}
              onChange={(e) =>
                onBusinessDetailsChange({ ...businessDetails, address: e.target.value })
              }
              placeholder="123 Market St, San Francisco, CA 94105"
              className="w-full min-h-[44px] px-3.5 py-2 text-[13px] font-medium text-[#0F172A] bg-[#F1F3F7] border border-[#E2E8F0] rounded-[12px] placeholder:text-[#8A94A6] focus:outline-none focus:bg-white focus:border-[#2563EB]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="onboarding-business-phone"
                className="block text-xs font-semibold text-[#475569]"
              >
                Business phone
              </label>
              <input
                id="onboarding-business-phone"
                type="tel"
                value={businessDetails.phone || ''}
                disabled={disabled}
                onChange={(e) =>
                  onBusinessDetailsChange({ ...businessDetails, phone: e.target.value })
                }
                placeholder="+14155551234"
                className="w-full min-h-[44px] px-3 py-2 text-[13px] font-medium text-[#0F172A] bg-[#F1F3F7] border border-[#E2E8F0] rounded-[12px] placeholder:text-[#8A94A6] focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="onboarding-business-email"
                className="block text-xs font-semibold text-[#475569]"
              >
                Contact email
              </label>
              <input
                id="onboarding-business-email"
                type="email"
                value={businessDetails.contactEmail || ''}
                disabled={disabled}
                onChange={(e) =>
                  onBusinessDetailsChange({ ...businessDetails, contactEmail: e.target.value })
                }
                placeholder="studio@olivia.design"
                className="w-full min-h-[44px] px-3 py-2 text-[13px] font-medium text-[#0F172A] bg-[#F1F3F7] border border-[#E2E8F0] rounded-[12px] placeholder:text-[#8A94A6] focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>
          </div>
        </div>
      )}

      {contactError && (
        <p className="text-xs font-medium text-[#DC2626]" role="alert">
          {contactError}
        </p>
      )}

      {/* Call / Email / Get Directions Preview Chips (Business) */}
      {fieldVisibility.showContactChips && (
        <div className="grid grid-cols-2 xs:grid-cols-3 gap-2" aria-label="Public profile contact button preview">
          <a
            href={hasPhone ? `tel:${businessDetails.phone?.trim()}` : undefined}
            aria-disabled={!hasPhone}
            onClick={(e) => {
              if (!hasPhone) e.preventDefault();
            }}
            className={`min-h-[44px] rounded-full px-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
              hasPhone
                ? 'bg-[#F1F3F7] hover:bg-slate-200 text-[#0F172A]'
                : 'bg-[#F1F3F7]/60 text-[#8A94A6] cursor-not-allowed'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Call</span>
          </a>

          <a
            href={hasEmail ? `mailto:${businessDetails.contactEmail?.trim()}` : undefined}
            aria-disabled={!hasEmail}
            onClick={(e) => {
              if (!hasEmail) e.preventDefault();
            }}
            className={`min-h-[44px] rounded-full px-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
              hasEmail
                ? 'bg-[#F1F3F7] hover:bg-slate-200 text-[#0F172A]'
                : 'bg-[#F1F3F7]/60 text-[#8A94A6] cursor-not-allowed'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Email</span>
          </a>

          <a
            href={hasDirections ? directionsUrl! : undefined}
            target={hasDirections ? '_blank' : undefined}
            rel={hasDirections ? 'noopener noreferrer' : undefined}
            aria-disabled={!hasDirections}
            onClick={(e) => {
              if (!hasDirections) e.preventDefault();
            }}
            className={`col-span-2 xs:col-span-1 min-h-[44px] rounded-full px-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
              hasDirections
                ? 'bg-[#F1F3F7] hover:bg-slate-200 text-[#0F172A]'
                : 'bg-[#F1F3F7]/60 text-[#8A94A6] cursor-not-allowed'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Get Directions</span>
          </a>
        </div>
      )}

      {/* Category & Hours Sheet */}
      {isSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Category and opening hours"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 p-0 md:p-4"
        >
          <div className="absolute inset-0" onClick={() => setIsSheetOpen(false)} />
          <div className="relative z-10 w-full md:max-w-md max-h-[88dvh] bg-white rounded-t-3xl md:rounded-3xl p-4 xs:p-5 flex flex-col gap-4 overflow-y-auto pb-safe md:pb-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#0F172A]">
                {accountType === 'BUSINESS' ? 'Category & Hours' : 'Creator Category'}
              </h3>
              <button
                type="button"
                onClick={() => setIsSheetOpen(false)}
                aria-label="Close category sheet"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sheet-category"
                className="block text-xs font-semibold text-[#475569]"
              >
                Category
              </label>
              <input
                id="sheet-category"
                type="text"
                maxLength={80}
                value={draftCategory}
                onChange={(e) => setDraftCategory(e.target.value)}
                placeholder={
                  accountType === 'BUSINESS' ? 'Architecture Studio' : 'Visual Designer'
                }
                className="w-full min-h-[44px] px-3.5 py-2 text-[13px] font-medium bg-[#F1F3F7] border border-[#E2E8F0] rounded-[12px] focus:bg-white focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            {accountType === 'BUSINESS' && (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="sheet-timezone"
                    className="block text-xs font-semibold text-[#475569]"
                  >
                    Timezone
                  </label>
                  <input
                    id="sheet-timezone"
                    type="text"
                    value={draftTimezone}
                    onChange={(e) => setDraftTimezone(e.target.value)}
                    placeholder="America/Los_Angeles"
                    className="w-full min-h-[44px] px-3.5 py-2 text-[13px] font-medium bg-[#F1F3F7] border border-[#E2E8F0] rounded-[12px] focus:bg-white focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#475569]">
                    Opening Hours
                  </span>
                  <div className="space-y-2">
                    {DAYS_LIST.map(({ key, label }) => {
                      const entry = draftHours[key] || {
                        open: '09:00',
                        close: '18:00',
                        closed: false,
                      };
                      return (
                        <div
                          key={key}
                          className="flex flex-wrap items-center justify-between gap-2 bg-[#F1F3F7] rounded-xl px-3 py-2"
                        >
                          <div className="flex items-center gap-3">
                            <span className="w-9 text-xs font-semibold text-[#0F172A]">
                              {label}
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] min-h-[36px]">
                              <input
                                type="checkbox"
                                checked={Boolean(entry.closed)}
                                onChange={(e) =>
                                  setDraftHours((prev) => ({
                                    ...prev,
                                    [key]: { ...entry, closed: e.target.checked },
                                  }))
                                }
                              />
                              Closed
                            </label>
                          </div>
                          {!entry.closed && (
                            <div className="flex items-center gap-1 ml-auto">
                              <input
                                type="time"
                                aria-label={`${label} open time`}
                                value={entry.open}
                                onChange={(e) =>
                                  setDraftHours((prev) => ({
                                    ...prev,
                                    [key]: { ...entry, open: e.target.value },
                                  }))
                                }
                                className="text-xs bg-white border border-[#E2E8F0] rounded-lg px-1.5 py-1"
                              />
                              <span className="text-xs text-[#8A94A6]">–</span>
                              <input
                                type="time"
                                aria-label={`${label} close time`}
                                value={entry.close}
                                onChange={(e) =>
                                  setDraftHours((prev) => ({
                                    ...prev,
                                    [key]: { ...entry, close: e.target.value },
                                  }))
                                }
                                className="text-xs bg-white border border-[#E2E8F0] rounded-lg px-1.5 py-1"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsSheetOpen(false)}
                className="flex-1 rounded-full h-11"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={saveCategorySheet}
                className="flex-1 rounded-full h-11 bg-[#2563EB] hover:bg-blue-700 text-white"
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
