'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, WifiOff, AlertCircle } from 'lucide-react';
import {
  AccountType,
  AvatarCrop,
  BusinessDetailsDto,
  CoverFocal,
  ProfileLinkDto,
} from '@social/types';
import {
  onboardingStep1Schema,
  onboardingStep3Schema,
  onboardingStep4Schema,
  countGraphemes,
  isValidHttpsUrl,
  E164_PHONE_REGEX,
} from '@social/validation';
import { z } from 'zod';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useUsernameCheck } from '@/hooks/use-username-check';
import { useAvatarUpload, useCoverUpload } from '@/hooks/use-avatar-upload';
import { ImageCropperModal } from '@/components/image-cropper-modal';
import { Button } from '@/components/ui/button';
import { PageLoader } from '@/components/ui/loader';
import { DisplayNameField, UsernameField } from '@/components/profile/fields/handle-fields';
import { VisualsFields } from '@/components/profile/fields/visuals-fields';
import { BioFields } from '@/components/profile/fields/bio-fields';
import { AccountContactFields } from '@/components/profile/fields/account-contact-fields';

const onboardingFormSchema = z.object({
  name: z.string(),
  username: z.string(),
  bio: z.string(),
  accountType: z.enum(['PERSONAL', 'CREATOR', 'BUSINESS']),
  location: z.string(),
});

type OnboardingFormValues = z.infer<typeof onboardingFormSchema>;

const STEP_META: Record<number, { headerTitle: string; percent: number }> = {
  1: { headerTitle: 'Create profile', percent: 25 },
  2: { headerTitle: 'Profile visuals', percent: 50 },
  3: { headerTitle: 'Tell your story', percent: 75 },
  4: { headerTitle: 'Account & contact', percent: 100 },
};

export function OnboardingFlow() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    user,
    isAuthenticated,
    isLoading: isAuthLoading,
    isOnboarded,
    onboardingStatus,
    updateProfile,
  } = useAuth();

  const [step, setStep] = useState<number>(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [isSkippingAll, setIsSkippingAll] = useState<boolean>(false);
  const hasHydratedRef = useRef<boolean>(false);

  const [links, setLinks] = useState<ProfileLinkDto[]>([{ url: '', position: 0, title: null }]);
  const [businessDetails, setBusinessDetails] = useState<BusinessDetailsDto>({
    category: '',
    address: '',
    hours: null,
    phone: '',
    contactEmail: '',
    timezone:
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : 'America/Los_Angeles',
  });
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null,
  });

  const avatarUpload = useAvatarUpload({
    initialUrl: user?.avatarUrl ?? null,
    initialCrop: user?.avatarCrop ?? { zoom: 1.15, x: 0.5, y: 0.5 },
  });

  const coverUpload = useCoverUpload({
    initialUrl: user?.coverImage ?? null,
    initialFocal: user?.coverFocal ?? { x: 0.5, y: 0.5 },
  });

  const {
    control,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<OnboardingFormValues>({
    resolver: zodResolver(onboardingFormSchema),
    defaultValues: {
      name: user?.name || '',
      username: user?.username || '',
      bio: user?.bio || '',
      accountType: user?.accountType || 'PERSONAL',
      location: user?.location || '',
    },
  });

  // Track browser online/offline state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Auth guard: unauthenticated -> /login
  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthLoading, isAuthenticated, router]);

  const onboardingQuery = useQuery({
    queryKey: ['onboarding-state', user?.id],
    queryFn: async () => {
      const res = await apiClient.users.getOnboarding();
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Could not load onboarding progress');
      }
      return res.data;
    },
    enabled: Boolean(isAuthenticated && user?.id),
    retry: 1,
    staleTime: 30_000,
  });

  const getRealUsername = (value?: string | null) => {
    const trimmed = value?.trim() || '';
    if (!trimmed) return '';
    if (user?.id && trimmed === user.id) return '';
    return trimmed;
  };

  const savedServerUsername = getRealUsername(onboardingQuery.data?.values?.username);
  const savedUserUsername = getRealUsername(user?.username);
  const hasSavedUsername = Boolean(savedServerUsername || savedUserUsername);
  const isServerOnboarded =
    hasSavedUsername &&
    (onboardingQuery.data?.status === 'COMPLETED' || onboardingQuery.data?.status === 'SKIPPED');

  // Onboarding guard: already completed or skipped (with a real username) -> /
  useEffect(() => {
    if (
      !isAuthLoading &&
      isAuthenticated &&
      hasSavedUsername &&
      (onboardingStatus === 'COMPLETED' ||
        onboardingStatus === 'SKIPPED' ||
        isOnboarded ||
        isServerOnboarded)
    ) {
      router.push('/');
    }
  }, [
    isAuthLoading,
    isAuthenticated,
    hasSavedUsername,
    onboardingStatus,
    isOnboarded,
    isServerOnboarded,
    router,
  ]);

  // Hydrate form & step from server state once on load
  useEffect(() => {
    if (hasHydratedRef.current) return;

    if (onboardingQuery.data) {
      const { step: serverStep, values } = onboardingQuery.data;
      const serverUsername = getRealUsername(values.username);
      const hasUsernameInServer = Boolean(serverUsername);
      hasHydratedRef.current = true;
      setStep(hasUsernameInServer ? Math.min(4, Math.max(1, serverStep || 1)) : 1);
      reset({
        name: values.name || user?.name || '',
        username: serverUsername || getRealUsername(user?.username),
        bio: values.bio || '',
        accountType: values.accountType || 'PERSONAL',
        location: values.location || '',
      });
      if (values.avatarUrl) avatarUpload.setAvatarUrl(values.avatarUrl);
      if (values.avatarCrop) avatarUpload.setAvatarCrop(values.avatarCrop);
      if (values.coverImage) coverUpload.setCoverUrl(values.coverImage);
      if (values.coverFocal) coverUpload.setCoverFocal(values.coverFocal);
      if (values.links && values.links.length > 0) {
        setLinks(values.links);
      }
      if (values.businessDetails) {
        setBusinessDetails(values.businessDetails);
      }
      setCoords({ lat: values.lat ?? null, lng: values.lng ?? null });
    } else if (onboardingQuery.isError && user) {
      hasHydratedRef.current = true;
      if (user.onboardingStep) {
        setStep(Math.min(4, Math.max(1, user.onboardingStep)));
      }
      reset({
        name: user.name || '',
        username: getRealUsername(user.username),
        bio: user.bio || '',
        accountType: user.accountType || 'PERSONAL',
        location: user.location || '',
      });
    }
  }, [
    onboardingQuery.data,
    onboardingQuery.isError,
    user,
    reset,
    avatarUpload,
    coverUpload,
  ]);

  const nameValue = watch('name') || '';
  const usernameValue = watch('username') || '';
  const bioValue = watch('bio') || '';
  const accountTypeValue = watch('accountType') || 'PERSONAL';
  const locationValue = watch('location') || '';

  const usernameCheck = useUsernameCheck(
    usernameValue,
    savedServerUsername || savedUserUsername || null,
  );

  const saveStepMutation = useMutation({
    mutationFn: async (payload: Parameters<typeof apiClient.users.updateProfile>[0]) => {
      const res = await apiClient.users.updateProfile(payload);
      if (!res.success) {
        const err = new Error(res.error?.message || 'Failed to save progress') as Error & {
          code?: string;
          details?: unknown;
        };
        err.code = res.error?.code;
        err.details = res.error?.details;
        throw err;
      }
      return res.data!;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['onboarding-state'] });
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.users.completeOnboarding();
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Could not complete setup');
      }
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['onboarding-state'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
  });

  const handleHeaderBack = () => {
    setStepError(null);
    if (step > 1) {
      setStep((s) => Math.max(1, s - 1));
    } else {
      router.back();
    }
  };

  const handleSkipAllOnboarding = async () => {
    if (isSkippingAll || saveStepMutation.isPending || completeMutation.isPending) return;
    if (!hasSavedUsername) {
      setStep(1);
      setStepError('Please choose a valid username before skipping the remaining steps.');
      return;
    }
    setStepError(null);
    setIsSkippingAll(true);
    try {
      await updateProfile({ skip: true });
      router.push('/');
    } finally {
      setIsSkippingAll(false);
    }
  };

  const handleStep1Continue = async () => {
    setStepError(null);
    const parsed = onboardingStep1Schema.safeParse({
      name: nameValue,
      username: usernameValue,
    });
    if (!parsed.success) {
      setStepError(parsed.error.errors[0]?.message || 'Please enter a valid name and username.');
      return;
    }
    if (usernameCheck.status !== 'available') {
      setStepError('Please choose an available username before continuing.');
      return;
    }

    try {
      await saveStepMutation.mutateAsync({
        name: parsed.data.name,
        username: parsed.data.username,
        onboardingStep: 2,
        completeOnboarding: false,
        skip: false,
      });
      setStep(2);
    } catch (e: any) {
      setStepError(e?.message || 'Unable to save step 1.');
    }
  };

  const handleStep2Continue = async () => {
    setStepError(null);
    if (avatarUpload.isUploading || coverUpload.isUploading) {
      setStepError('Please wait for your photo upload to finish.');
      return;
    }

    try {
      await saveStepMutation.mutateAsync({
        avatarUrl: avatarUpload.avatarUrl || '',
        coverImage: coverUpload.coverUrl || '',
        avatarCrop: avatarUpload.avatarCrop || undefined,
        coverFocal: coverUpload.coverFocal,
        onboardingStep: 3,
        completeOnboarding: false,
        skip: false,
      });
      setStep(3);
    } catch (e: any) {
      setStepError(e?.message || 'Unable to save visuals.');
    }
  };

  const handleStep3Continue = async () => {
    setStepError(null);
    const parsed = onboardingStep3Schema.safeParse({ bio: bioValue });
    if (!parsed.success) {
      setStepError(parsed.error.errors[0]?.message || 'Bio exceeds 150 characters.');
      return;
    }

    try {
      await saveStepMutation.mutateAsync({
        bio: parsed.data.bio,
        onboardingStep: 4,
        completeOnboarding: false,
        skip: false,
      });
      setStep(4);
    } catch (e: any) {
      setStepError(e?.message || 'Unable to save bio.');
    }
  };

  const handleStep4Finish = async () => {
    setStepError(null);
    setLinkError(null);
    setContactError(null);

    const nonEmptyLinks = links
      .map((l, idx) => ({ ...l, url: l.url.trim(), position: idx }))
      .filter((l) => l.url.length > 0);

    for (const item of nonEmptyLinks) {
      if (!isValidHttpsUrl(item.url)) {
        setLinkError('All website links must be valid https:// URLs.');
        return;
      }
    }

    if (accountTypeValue === 'BUSINESS') {
      const phone = businessDetails.phone?.trim() || '';
      if (phone && !E164_PHONE_REGEX.test(phone)) {
        setContactError('Phone must be in E.164 format (e.g. +14155551234).');
        return;
      }
      const email = businessDetails.contactEmail?.trim() || '';
      if (email && !z.string().email().safeParse(email).success) {
        setContactError('Please enter a valid contact email address.');
        return;
      }
    }

    const payload = {
      accountType: accountTypeValue as AccountType,
      location: locationValue.trim() || null,
      lat: coords.lat,
      lng: coords.lng,
      links: nonEmptyLinks.map((l, idx) => ({
        url: l.url,
        title: l.title ?? null,
        position: idx,
      })),
      businessDetails:
        accountTypeValue === 'PERSONAL'
          ? null
          : {
              category: businessDetails.category?.trim() || null,
              address:
                accountTypeValue === 'BUSINESS'
                  ? businessDetails.address?.trim() || null
                  : null,
              hours: accountTypeValue === 'BUSINESS' ? businessDetails.hours || null : null,
              phone: accountTypeValue === 'BUSINESS' ? businessDetails.phone?.trim() || null : null,
              contactEmail:
                accountTypeValue === 'BUSINESS'
                  ? businessDetails.contactEmail?.trim() || null
                  : null,
              timezone: accountTypeValue === 'BUSINESS' ? businessDetails.timezone || null : null,
            },
    };

    const parsed = onboardingStep4Schema.safeParse(payload);
    if (!parsed.success) {
      setStepError(parsed.error.errors[0]?.message || 'Please check your account details.');
      return;
    }

    try {
      await saveStepMutation.mutateAsync({
        ...parsed.data,
        onboardingStep: 4,
        completeOnboarding: false,
        skip: false,
      });

      await completeMutation.mutateAsync();

      await updateProfile({
        ...parsed.data,
        completeOnboarding: true,
        skip: false,
      });

      router.push('/');
    } catch (e: any) {
      setStepError(e?.message || 'Could not finish setup.');
    }
  };

  if (
    isAuthLoading ||
    (isAuthenticated &&
      hasSavedUsername &&
      (onboardingStatus === 'COMPLETED' ||
        onboardingStatus === 'SKIPPED' ||
        isOnboarded ||
        isServerOnboarded))
  ) {
    return <PageLoader label="Preparing your profile..." />;
  }

  if (onboardingQuery.isLoading && !hasHydratedRef.current) {
    return <PageLoader label="Loading onboarding progress..." />;
  }

  const meta = STEP_META[step] || STEP_META[1];
  const isBusy =
    saveStepMutation.isPending ||
    completeMutation.isPending ||
    isSkippingAll ||
    avatarUpload.isUploading ||
    coverUpload.isUploading;

  const isStep1Disabled =
    isBusy ||
    isOffline ||
    nameValue.trim().length < 2 ||
    usernameCheck.status !== 'available';

  const isStep3Disabled = isBusy || isOffline || countGraphemes(bioValue) > 150;

  return (
    <div className="flex-1 flex flex-col bg-white">
      {/* Shared Top App Header */}
      <div className="w-full h-[51px] px-4 border-b border-[#F1F5F9] flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={handleHeaderBack}
          aria-label="Go back"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full text-[#0F172A] hover:bg-slate-100 active:scale-95 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
          {meta.headerTitle}
        </h2>

        <div className="min-w-[44px] flex items-center justify-end">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              disabled={isBusy}
              className="min-h-[44px] px-1 text-[13px] font-semibold text-[#2563EB] hover:text-blue-700 disabled:opacity-50"
            >
              Back
            </button>
          ) : null}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 px-4 sm:px-6 pt-[14px] pb-6 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          {/* Progress Bar */}
          <div className="space-y-1.5" aria-label={`Onboarding progress: Step ${step} of 4, ${meta.percent}%`}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#2563EB]">Step {step} of 4</span>
              <span className="font-semibold text-[#8A94A6]">{meta.percent}%</span>
            </div>
            <div className="w-full h-[5px] bg-[#F1F3F7] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#2563EB] rounded-full transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${meta.percent}%` }}
              />
            </div>
          </div>

          {/* Offline Notice */}
          {isOffline && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2"
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>You appear offline. Reconnect to save your progress.</span>
            </div>
          )}

          {/* Load Error Banner */}
          {onboardingQuery.isError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  Could not sync saved onboarding progress.
                  {onboardingQuery.error instanceof Error && onboardingQuery.error.message
                    ? ` (${onboardingQuery.error.message})`
                    : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onboardingQuery.refetch()}
                className="font-semibold underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Step Error Banner */}
          {stepError && (
            <div
              role="alert"
              className="p-3 rounded-[12px] bg-[#FEF2F2] border border-[rgba(220,38,38,0.25)] text-[#DC2626] text-xs font-medium"
            >
              {stepError}
            </div>
          )}

          {/* STEP 1: Claim your handle */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[20px] font-bold text-[#0F172A] tracking-tight">
                  Claim your handle
                </h1>
                <p className="text-[13px] text-[#475569] leading-snug">
                  Choose a display name and unique username so people can find and mention you.
                </p>
              </div>

              <Controller
                name="name"
                control={control}
                render={({ field }) => (
                  <DisplayNameField
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.name?.message}
                    disabled={isBusy}
                  />
                )}
              />

              <Controller
                name="username"
                control={control}
                render={({ field }) => (
                  <UsernameField
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    status={usernameCheck.status}
                    reason={usernameCheck.reason}
                    suggestions={usernameCheck.suggestions}
                    normalizedUsername={usernameCheck.normalizedUsername}
                    error={errors.username?.message}
                    disabled={isBusy}
                    onApplySuggestion={(sug) =>
                      setValue('username', sug, { shouldValidate: true, shouldDirty: true })
                    }
                  />
                )}
              />
            </div>
          )}

          {/* STEP 2: Photo & cover image */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[20px] font-bold text-[#0F172A] tracking-tight">
                  Photo &amp; cover image
                </h1>
                <p className="text-[13px] text-[#475569] leading-snug">
                  Upload a circular avatar and drag your cover image to frame the focal point.
                </p>
              </div>

              <VisualsFields
                coverUrl={coverUpload.coverUrl}
                coverFocal={coverUpload.coverFocal}
                onCoverFocalChange={coverUpload.setCoverFocal}
                onCoverFileSelect={coverUpload.handleCoverFileSelect}
                isCoverUploading={coverUpload.isUploading}
                coverUploadError={coverUpload.uploadError}
                avatarUrl={avatarUpload.avatarUrl}
                avatarCrop={avatarUpload.avatarCrop}
                onAvatarFileSelect={avatarUpload.handleFileSelect}
                isAvatarUploading={avatarUpload.isUploading}
                avatarUploadError={avatarUpload.uploadError}
                disabled={isBusy}
              />
            </div>
          )}

          {/* STEP 3: Write your bio */}
          {step === 3 && (
            <div className="space-y-4">
              <h1 className="text-[20px] font-bold text-[#0F172A] tracking-tight">
                Write your bio
              </h1>

              <Controller
                name="bio"
                control={control}
                render={({ field }) => (
                  <BioFields
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.bio?.message}
                    disabled={isBusy}
                  />
                )}
              />
            </div>
          )}

          {/* STEP 4: Account & contact */}
          {step === 4 && (
            <AccountContactFields
              accountType={accountTypeValue as AccountType}
              onAccountTypeChange={(val) => setValue('accountType', val)}
              businessDetails={businessDetails}
              onBusinessDetailsChange={setBusinessDetails}
              links={links}
              onLinksChange={setLinks}
              location={locationValue}
              onLocationChange={(val) => setValue('location', val)}
              lat={coords.lat}
              lng={coords.lng}
              onCoordsChange={(lat, lng) => setCoords({ lat, lng })}
              disabled={isBusy}
              linkErrors={linkError}
              contactError={contactError}
            />
          )}
        </div>

        {/* Primary CTA + Optional Skip-for-now */}
        <div className="space-y-2 pt-2">
          {step === 1 && (
            <Button
              type="button"
              onClick={handleStep1Continue}
              isLoading={saveStepMutation.isPending}
              loadingText="Saving..."
              disabled={isStep1Disabled}
              className="w-full min-h-[46px] rounded-full bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-sm shadow-md shadow-blue-500/20"
            >
              Continue
            </Button>
          )}

          {step === 2 && (
            <Button
              type="button"
              onClick={handleStep2Continue}
              isLoading={saveStepMutation.isPending}
              loadingText="Saving..."
              disabled={isBusy || isOffline}
              className="w-full min-h-[46px] rounded-full bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-sm shadow-md shadow-blue-500/20"
            >
              Continue
            </Button>
          )}

          {step === 3 && (
            <Button
              type="button"
              onClick={handleStep3Continue}
              isLoading={saveStepMutation.isPending}
              loadingText="Saving..."
              disabled={isStep3Disabled}
              className="w-full min-h-[46px] rounded-full bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-sm shadow-md shadow-blue-500/20"
            >
              Continue
            </Button>
          )}

          {step === 4 && (
            <Button
              type="button"
              onClick={handleStep4Finish}
              isLoading={saveStepMutation.isPending || completeMutation.isPending}
              loadingText="Finishing setup..."
              disabled={isBusy || isOffline}
              className="w-full min-h-[46px] rounded-full bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-sm shadow-md shadow-blue-500/20"
            >
              Finish setup
            </Button>
          )}

          {step > 1 && hasSavedUsername && (
            <div className="text-center">
              <button
                type="button"
                onClick={handleSkipAllOnboarding}
                disabled={isBusy}
                className="min-h-[44px] px-4 text-xs font-semibold text-[#8A94A6] hover:text-[#475569] disabled:opacity-50 transition"
              >
                {isSkippingAll ? 'Skipping...' : 'Skip setup for now'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Avatar Crop Modal */}
      <ImageCropperModal
        isOpen={avatarUpload.isCropperOpen}
        imageSrc={avatarUpload.selectedRawImage}
        initialCrop={avatarUpload.avatarCrop}
        onClose={avatarUpload.closeCropper}
        onCropComplete={avatarUpload.handleCropComplete}
      />
    </div>
  );
}
