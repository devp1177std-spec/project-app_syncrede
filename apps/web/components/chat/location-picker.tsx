'use client';

import React, { useState } from 'react';
import { MapPin, Navigation, Loader2, X } from 'lucide-react';
import type { ChatLocationDto } from '@social/types';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { buildOpenStreetMapEmbedUrl } from '@/lib/chat-media';

interface LocationPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (location: ChatLocationDto) => Promise<void> | void;
  isSubmitting?: boolean;
}

export function LocationPicker({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting = false,
}: LocationPickerProps) {
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setLatitude('');
    setLongitude('');
    setLabel('');
    setAddress('');
    setIsLocating(false);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const latNum = latitude.trim() === '' ? NaN : Number(latitude);
  const lngNum = longitude.trim() === '' ? NaN : Number(longitude);
  const hasValidCoords =
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180;

  const handleUseCurrentLocation = () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is not supported in this browser. Enter coordinates manually.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        if (!label.trim()) {
          setLabel('Current Location');
        }
        setIsLocating(false);
      },
      (err) => {
        setIsLocating(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow access or enter coordinates manually.'
            : 'Could not determine your location. Enter coordinates manually.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidCoords) {
      setError('Please detect your location or enter valid latitude (-90..90) and longitude (-180..180).');
      return;
    }
    setError(null);
    await onSubmit({
      latitude: Number(latNum.toFixed(6)),
      longitude: Number(lngNum.toFixed(6)),
      label: label.trim() || null,
      address: address.trim() || null,
    });
    reset();
    onClose();
  };

  return (
    <ResponsiveDialog
      isOpen={isOpen}
      onClose={handleClose}
      maxWidth="md"
      ariaLabel="Share location"
      className="p-5"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <MapPin className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-base text-slate-900">Share Location</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close location picker"
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={isLocating}
          className="w-full h-10 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200/80 text-sky-700 text-xs font-semibold flex items-center justify-center gap-2 transition disabled:opacity-60"
        >
          {isLocating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Navigation className="w-4 h-4" />
          )}
          <span>{isLocating ? 'Detecting location...' : 'Use Current Location'}</span>
        </button>

        {hasValidCoords && (
          <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-40">
            <iframe
              title="Selected location preview"
              src={buildOpenStreetMapEmbedUrl(latNum, lngNum)}
              className="w-full h-full border-0"
              loading="lazy"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-700">Latitude</label>
            <input
              type="number"
              step="any"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="e.g. 37.7749"
              className="w-full h-9 px-3 rounded-xl bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-700">Longitude</label>
            <input
              type="number"
              step="any"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="e.g. -122.4194"
              className="w-full h-9 px-3 rounded-xl bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-slate-700">
            Place Name <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={120}
            placeholder="e.g. Coffee Shop, Main Gate"
            className="w-full h-9 px-3 rounded-xl bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-slate-700">
            Address / Note <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            maxLength={300}
            placeholder="Street address or landmark"
            className="w-full h-9 px-3 rounded-xl bg-slate-100 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 border border-transparent focus:border-blue-400"
          />
        </div>

        {error && <p className="text-xs text-red-600 font-medium">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="h-9 px-4 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !hasValidCoords}
            className="h-9 px-5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition"
          >
            {isSubmitting ? 'Sharing...' : 'Share Location'}
          </button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
