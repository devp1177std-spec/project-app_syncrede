'use client';

import React, { useRef, useState } from 'react';
import { Move, User } from 'lucide-react';
import { AvatarCrop, CoverFocal } from '@social/types';
import { Spinner } from '@/components/ui/spinner';
import { formatAvatarCropSummary } from '@/components/image-cropper-modal';
import { AppImage } from '@/components/ui/app-image';

interface VisualsFieldsProps {
  coverUrl: string | null;
  coverFocal: CoverFocal;
  onCoverFocalChange: (focal: CoverFocal) => void;
  onCoverFileSelect: (file: File) => void;
  isCoverUploading?: boolean;
  coverUploadError?: string | null;
  avatarUrl: string | null;
  avatarCrop: AvatarCrop | null;
  onAvatarFileSelect: (file: File) => void;
  isAvatarUploading?: boolean;
  avatarUploadError?: string | null;
  disabled?: boolean;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number(value.toFixed(3))));
}

export function VisualsFields({
  coverUrl,
  coverFocal,
  onCoverFocalChange,
  onCoverFileSelect,
  isCoverUploading = false,
  coverUploadError,
  avatarUrl,
  avatarCrop,
  onAvatarFileSelect,
  isAvatarUploading = false,
  avatarUploadError,
  disabled = false,
}: VisualsFieldsProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverContainerRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingCover, setIsDraggingCover] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; focalX: number; focalY: number } | null>(
    null,
  );

  const handleCoverPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!coverUrl || disabled) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsDraggingCover(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      focalX: coverFocal.x,
      focalY: coverFocal.y,
    };
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCover || !dragStartRef.current || !coverContainerRef.current) return;
    const rect = coverContainerRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragStartRef.current.x) / Math.max(1, rect.width);
    const dy = (e.clientY - dragStartRef.current.y) / Math.max(1, rect.height);
    onCoverFocalChange({
      x: clamp01(dragStartRef.current.focalX - dx),
      y: clamp01(dragStartRef.current.focalY - dy),
    });
  };

  const handleCoverPointerUp = () => {
    setIsDraggingCover(false);
    dragStartRef.current = null;
  };

  const handleCoverKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!coverUrl || disabled) return;
    const step = 0.05;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onCoverFocalChange({ ...coverFocal, x: clamp01(coverFocal.x - step) });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onCoverFocalChange({ ...coverFocal, x: clamp01(coverFocal.x + step) });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onCoverFocalChange({ ...coverFocal, y: clamp01(coverFocal.y - step) });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onCoverFocalChange({ ...coverFocal, y: clamp01(coverFocal.y + step) });
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Cover Image Container */}
      <div className="space-y-1.5">
        <input
          ref={coverInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Upload cover image"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onCoverFileSelect(file);
            e.target.value = '';
          }}
        />

        <div
          ref={coverContainerRef}
          role="region"
          aria-label="Cover image focal point editor. Use pointer drag or arrow keys to reposition."
          tabIndex={coverUrl ? 0 : -1}
          onPointerDown={handleCoverPointerDown}
          onPointerMove={handleCoverPointerMove}
          onPointerUp={handleCoverPointerUp}
          onPointerCancel={handleCoverPointerUp}
          onKeyDown={handleCoverKeyDown}
          className={`relative w-full h-[120px] rounded-[16px] overflow-hidden select-none touch-none ${
            coverUrl ? 'cursor-grab active:cursor-grabbing' : ''
          } bg-gradient-to-br from-sky-400 via-blue-600 to-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]`}
        >
          {coverUrl ? (
            <AppImage
              src={coverUrl}
              alt="Cover preview"
              draggable={false}
              objectFit="cover"
              objectPosition={`${coverFocal.x * 100}% ${coverFocal.y * 100}%`}
              className="w-full h-full object-cover pointer-events-none"
              fallback={
                <div className="absolute inset-0 bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-700 opacity-95" />
              }
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-700 opacity-95" />
          )}

          {isCoverUploading && (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center z-20">
              <Spinner size="md" tone="white" label="Uploading cover photo" />
            </div>
          )}

          {/* Top-left Drag to reposition pill */}
          <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 bg-[#0F172A]/90 text-white text-[11px] font-semibold px-[10px] py-[5px] rounded-full pointer-events-none">
            <Move className="w-3 h-3" />
            <span>Drag to reposition</span>
          </div>

          {/* Bottom-right Change photo button (>=44px touch target) */}
          <button
            type="button"
            disabled={disabled || isCoverUploading}
            onClick={() => coverInputRef.current?.click()}
            className="absolute right-3 bottom-1.5 min-h-[44px] inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full disabled:opacity-50"
          >
            <span className="bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#2563EB] text-[12px] font-semibold px-3 py-1.5 rounded-full shadow-xs transition">
              Change photo
            </span>
          </button>
        </div>

        {coverUploadError && (
          <p className="text-xs font-medium text-[#DC2626]" role="alert">
            {coverUploadError}
          </p>
        )}
      </div>

      {/* Circular Avatar Preview Card */}
      <div className="space-y-1.5">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Upload profile avatar"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onAvatarFileSelect(file);
            e.target.value = '';
          }}
        />

        <div className="w-full bg-[#F1F3F7] rounded-[16px] p-[14px] flex items-center gap-[14px]">
          <div className="relative w-[72px] h-[72px] rounded-full overflow-hidden bg-slate-200 border-2 border-white shadow-xs shrink-0 flex items-center justify-center">
            {avatarUrl ? (
              <AppImage
                src={avatarUrl}
                alt="Circular avatar preview"
                objectFit="cover"
                className="w-full h-full object-cover"
                fallback={<User className="w-8 h-8 text-slate-400" />}
              />
            ) : (
              <User className="w-8 h-8 text-slate-400" />
            )}
            {isAvatarUploading && (
              <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                <Spinner size="sm" tone="white" label="Uploading avatar" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col items-start">
            <p className="text-[13px] font-bold text-[#0F172A] leading-tight">
              Circular crop preview
            </p>
            <p className="text-[11px] font-medium text-[#8A94A6] mt-1">
              {formatAvatarCropSummary(avatarCrop)}
            </p>
            <button
              type="button"
              disabled={disabled || isAvatarUploading}
              onClick={() => avatarInputRef.current?.click()}
              className="mt-1 min-h-[44px] inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full disabled:opacity-50"
            >
              <span className="bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#2563EB] text-[12px] font-semibold px-3 py-1.5 rounded-full shadow-2xs transition">
                Change photo
              </span>
            </button>
          </div>
        </div>

        {avatarUploadError && (
          <p className="text-xs font-medium text-[#DC2626]" role="alert">
            {avatarUploadError}
          </p>
        )}
      </div>
    </div>
  );
}
