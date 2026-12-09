'use client';

import React, { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { z } from 'zod';
import {
  AccountType,
  BusinessDetailsDto,
  ProfileLinkDto,
  UserProfileResponse,
} from '@social/types';
import {
  countGraphemes,
  isValidHttpsUrl,
  E164_PHONE_REGEX,
} from '@social/validation';
import { Button } from '@/components/ui/button';
import { ImageCropperModal } from '@/components/image-cropper-modal';
import { useAuth } from '@/providers/auth-provider';
import { useUsernameCheck } from '@/hooks/use-username-check';
import { useAvatarUpload, useCoverUpload } from '@/hooks/use-avatar-upload';
import { DisplayNameField, UsernameField } from './fields/handle-fields';
import { VisualsFields } from './fields/visuals-fields';
import { BioFields } from './fields/bio-fields';
import { AccountContactFields } from './fields/account-contact-fields';

const editModalSchema = z.object({
  name: z.string().trim().min(2, 'Display name must be at least 2 characters').max(50),
  username: z.string(),
  bio: z.string().refine((val) => countGraphemes(val) <= 150, 'Bio cannot exceed 150 characters'),
  accountType: z.enum(['PERSONAL', 'CREATOR', 'BUSINESS']),
  location: z.string().max(100),
});

type EditModalFormValues = z.infer<typeof editModalSchema>;

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfileResponse;
  onProfileUpdated?: () => void;
}

export function EditProfileModal({
  isOpen,
  onClose,
  profile,
  onProfileUpdated,
}: EditProfileModalProps) {
  const { updateProfile } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);

  const [links, setLinks] = useState<ProfileLinkDto[]>([]);
  const [businessDetails, setBusinessDetails] = useState<BusinessDetailsDto>({});
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null,
  });

  const avatarUpload = useAvatarUpload({
    initialUrl: profile.avatar || null,
    initialCrop: profile.avatarCrop || { zoom: 1.15, x: 0.5, y: 0.5 },
  });

  const coverUpload = useCoverUpload({
    initialUrl: profile.cover || null,
    initialFocal: profile.coverFocal || { x: 0.5, y: 0.5 },
  });

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EditModalFormValues>({
    resolver: zodResolver(editModalSchema),
    defaultValues: {
      name: profile.displayName || '',
      username: profile.username || '',
      bio: profile.bio || '',
      accountType: profile.accountType || 'PERSONAL',
      location: profile.location || '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        name: profile.displayName || '',
        username: profile.username || '',
        bio: profile.bio || '',
        accountType: profile.accountType || 'PERSONAL',
        location: profile.location || '',
      });
      avatarUpload.setAvatarUrl(profile.avatar || null);
      avatarUpload.setAvatarCrop(profile.avatarCrop || { zoom: 1.15, x: 0.5, y: 0.5 });
      coverUpload.setCoverUrl(
        profile.cover && !profile.cover.startsWith('linear-gradient') ? profile.cover : null,
      );
      coverUpload.setCoverFocal(profile.coverFocal || { x: 0.5, y: 0.5 });

      const initialLinks =
        profile.links && profile.links.length > 0
          ? profile.links
          : profile.website
            ? [{ url: profile.website, position: 0, title: null }]
            : [{ url: '', position: 0, title: null }];
      setLinks(initialLinks);
      setBusinessDetails(profile.businessDetails || {});
      setCoords({ lat: null, lng: null });
      setFormError(null);
      setLinkError(null);
      setContactError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, profile]);

  const usernameValue = watch('username') || '';
  const accountTypeValue = watch('accountType') || 'PERSONAL';
  const locationValue = watch('location') || '';

  const isUsernameChanged =
    usernameValue.trim().toLowerCase() !== (profile.username || '').toLowerCase();

  const usernameCheck = useUsernameCheck(usernameValue, profile.username);

  const onSubmit = async (data: EditModalFormValues) => {
    setFormError(null);
    setLinkError(null);
    setContactError(null);

    if (isUsernameChanged && usernameCheck.status !== 'available') {
      setFormError('Please select a valid, available username.');
      return;
    }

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

    const res = await updateProfile({
      name: data.name,
      username: isUsernameChanged ? data.username : undefined,
      bio: data.bio,
      location: data.location.trim() || null,
      lat: coords.lat ?? undefined,
      lng: coords.lng ?? undefined,
      avatarUrl:
        avatarUpload.avatarUrl && avatarUpload.avatarUrl !== profile.avatar
          ? avatarUpload.avatarUrl
          : undefined,
      avatarCrop: avatarUpload.avatarCrop || undefined,
      coverImage:
        coverUpload.coverUrl && coverUpload.coverUrl !== profile.cover
          ? coverUpload.coverUrl
          : undefined,
      coverFocal: coverUpload.coverFocal,
      accountType: data.accountType as AccountType,
      links: nonEmptyLinks.map((l, idx) => ({
        url: l.url,
        title: l.title ?? null,
        position: idx,
      })),
      businessDetails:
        data.accountType === 'PERSONAL'
          ? null
          : {
              category: businessDetails.category?.trim() || null,
              address:
                data.accountType === 'BUSINESS'
                  ? businessDetails.address?.trim() || null
                  : null,
              hours: data.accountType === 'BUSINESS' ? businessDetails.hours || null : null,
              phone:
                data.accountType === 'BUSINESS'
                  ? businessDetails.phone?.trim() || null
                  : null,
              contactEmail:
                data.accountType === 'BUSINESS'
                  ? businessDetails.contactEmail?.trim() || null
                  : null,
              timezone:
                data.accountType === 'BUSINESS' ? businessDetails.timezone || null : null,
            },
      completeOnboarding: true,
      skip: false,
    });

    if (res.success) {
      onProfileUpdated?.();
      onClose();
    } else {
      setFormError(res.error || 'Failed to update profile');
    }
  };

  if (!isOpen) return null;

  const isBusy = isSubmitting || avatarUpload.isUploading || coverUpload.isUploading;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative w-full sm:max-w-md max-h-[92vh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 border border-slate-100 overflow-hidden animate-in slide-in-from-bottom-6 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Edit Profile</h2>
            <p className="text-xs text-slate-400">Update your public profile details</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full text-slate-500 hover:bg-slate-100 flex items-center justify-center transition"
            aria-label="Close"
          >
            <X className="w-4 h-4 stroke-[2.2]" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5 no-scrollbar">
          {formError && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-600 rounded-xl">
              {formError}
            </div>
          )}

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

          <form id="edit-profile-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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
                  status={isUsernameChanged ? usernameCheck.status : 'available'}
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
          </form>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0 bg-slate-50/50">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-11 px-4 rounded-full text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-profile-form"
            isLoading={isSubmitting}
            loadingText="Saving..."
            disabled={isBusy}
            className="h-11 px-5 bg-blue-600 hover:bg-blue-700 text-white rounded-full text-xs font-semibold shadow-sm flex items-center gap-1.5"
          >
            Save Changes
          </Button>
        </div>
      </div>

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
