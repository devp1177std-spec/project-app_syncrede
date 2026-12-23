'use client';

import { useState } from 'react';
import { AvatarCrop, CoverFocal } from '@social/types';
import { apiClient } from '@/lib/api-client';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'Please select a JPEG, PNG, or WebP image.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image must be 10 MB or smaller.';
  }
  return null;
}

export function useAvatarUpload(options?: {
  initialUrl?: string | null;
  initialCrop?: AvatarCrop | null;
}) {
  const [isUploading, setIsUploading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(options?.initialUrl ?? null);
  const [avatarCrop, setAvatarCrop] = useState<AvatarCrop | null>(
    options?.initialCrop ?? { zoom: 1.15, x: 0.5, y: 0.5 },
  );
  const [selectedRawImage, setSelectedRawImage] = useState<string | null>(null);
  const [isCropperOpen, setIsCropperOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileSelect = (file: File) => {
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setUploadError(validationErr);
      return;
    }

    setUploadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedRawImage(reader.result as string);
      setIsCropperOpen(true);
    };
    reader.readAsDataURL(file);
  };

  const handleCropComplete = async (
    croppedBlob: Blob,
    previewUrl: string,
    cropMeta?: AvatarCrop,
  ) => {
    const previousUrl = avatarUrl;
    setAvatarUrl(previewUrl);
    if (cropMeta) {
      setAvatarCrop(cropMeta);
    }
    setIsUploading(true);
    setUploadError(null);

    try {
      const filename = `avatar-${Date.now()}.jpg`;
      const uploadResult = await apiClient.storage.uploadFile(
        croppedBlob,
        filename,
        'image/jpeg',
        undefined,
        'avatar',
      );

      if (uploadResult.success && uploadResult.publicUrl) {
        setAvatarUrl(uploadResult.publicUrl);
      } else {
        setAvatarUrl(previousUrl);
        setUploadError(uploadResult.error || 'Avatar upload failed. Please try again.');
      }
    } catch (e: any) {
      setAvatarUrl(previousUrl);
      setUploadError(e?.message || 'Avatar upload failed due to a network error.');
    } finally {
      setIsUploading(false);
    }
  };

  const closeCropper = () => {
    setIsCropperOpen(false);
    setSelectedRawImage(null);
  };

  return {
    avatarUrl,
    setAvatarUrl,
    avatarCrop,
    setAvatarCrop,
    isUploading,
    uploadError,
    setUploadError,
    isCropperOpen,
    selectedRawImage,
    handleFileSelect,
    handleCropComplete,
    closeCropper,
  };
}

export function useCoverUpload(options?: {
  initialUrl?: string | null;
  initialFocal?: CoverFocal | null;
}) {
  const [isUploading, setIsUploading] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(options?.initialUrl ?? null);
  const [coverFocal, setCoverFocal] = useState<CoverFocal>(
    options?.initialFocal ?? { x: 0.5, y: 0.5 },
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleCoverFileSelect = async (file: File) => {
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setUploadError(validationErr);
      return;
    }

    const previousUrl = coverUrl;
    const objectPreview = URL.createObjectURL(file);
    setCoverUrl(objectPreview);
    setIsUploading(true);
    setUploadError(null);

    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const filename = `cover-${Date.now()}.${ext}`;
      const uploadResult = await apiClient.storage.uploadFile(
        file,
        filename,
        file.type,
        undefined,
        'cover',
      );

      if (uploadResult.success && uploadResult.publicUrl) {
        setCoverUrl(uploadResult.publicUrl);
        setCoverFocal({ x: 0.5, y: 0.5 });
      } else {
        setCoverUrl(previousUrl);
        setUploadError(uploadResult.error || 'Cover upload failed. Please try again.');
      }
    } catch (e: any) {
      setCoverUrl(previousUrl);
      setUploadError(e?.message || 'Cover upload failed due to a network error.');
    } finally {
      setIsUploading(false);
    }
  };

  return {
    coverUrl,
    setCoverUrl,
    coverFocal,
    setCoverFocal,
    isUploading,
    uploadError,
    setUploadError,
    handleCoverFileSelect,
  };
}
