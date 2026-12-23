'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ZoomIn, ZoomOut, Check, X } from 'lucide-react';
import { AvatarCrop } from '@social/types';
import { Button } from './ui/button';

interface ImageCropperModalProps {
  isOpen: boolean;
  imageSrc: string | null;
  initialCrop?: AvatarCrop | null;
  onClose: () => void;
  onCropComplete: (croppedBlob: Blob, previewUrl: string, cropMeta?: AvatarCrop) => void;
}

const VIEWPORT_SIZE = 240;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.05;

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, Number(val.toFixed(3))));
}

function clampZoom(val: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(val.toFixed(2))));
}

export function formatAvatarCropSummary(crop?: AvatarCrop | null): string {
  const zoom = crop?.zoom ?? 1;
  const x = crop?.x ?? 0.5;
  const y = crop?.y ?? 0.5;
  const isCentered = Math.abs(x - 0.5) < 0.04 && Math.abs(y - 0.5) < 0.04;
  return `Zoom: ${zoom.toFixed(2)}× · ${isCentered ? 'Centered' : 'Positioned'}`;
}

export function ImageCropperModal({
  isOpen,
  imageSrc,
  initialCrop,
  onClose,
  onCropComplete,
}: ImageCropperModalProps) {
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const initZoom = clampZoom(initialCrop?.zoom ?? 1);
      const initX = initialCrop?.x ?? 0.5;
      const initY = initialCrop?.y ?? 0.5;
      setZoom(initZoom);
      setPosition({
        x: (0.5 - initX) * VIEWPORT_SIZE,
        y: (0.5 - initY) * VIEWPORT_SIZE,
      });
      if (imageRef.current?.complete && imageRef.current.naturalWidth > 0) {
        setNaturalSize({
          width: imageRef.current.naturalWidth,
          height: imageRef.current.naturalHeight,
        });
      } else {
        setNaturalSize(null);
      }
    }
  }, [isOpen, imageSrc, initialCrop]);

  const baseScale = naturalSize
    ? Math.max(VIEWPORT_SIZE / naturalSize.width, VIEWPORT_SIZE / naturalSize.height)
    : 1;
  const baseWidth = naturalSize ? naturalSize.width * baseScale : VIEWPORT_SIZE;
  const baseHeight = naturalSize ? naturalSize.height * baseScale : VIEWPORT_SIZE;

  const fitZoom = naturalSize
    ? clampZoom(
        Math.min(VIEWPORT_SIZE / naturalSize.width, VIEWPORT_SIZE / naturalSize.height) /
          baseScale,
      )
    : MIN_ZOOM;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      const maxOffsetX = Math.max(VIEWPORT_SIZE * 0.5, (baseWidth * zoom) / 2);
      const maxOffsetY = Math.max(VIEWPORT_SIZE * 0.5, (baseHeight * zoom) / 2);
      const nextX = Math.max(-maxOffsetX, Math.min(maxOffsetX, e.clientX - dragStart.x));
      const nextY = Math.max(-maxOffsetY, Math.min(maxOffsetY, e.clientY - dragStart.y));
      setPosition({ x: nextX, y: nextY });
    },
    [isDragging, dragStart, baseWidth, baseHeight, zoom],
  );

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    setZoom((prev) => clampZoom(prev - e.deltaY * 0.001));
  };

  const cropMeta: AvatarCrop = {
    zoom: Number(zoom.toFixed(2)),
    x: clamp01(0.5 - position.x / VIEWPORT_SIZE),
    y: clamp01(0.5 - position.y / VIEWPORT_SIZE),
  };

  const handleConfirmCrop = async () => {
    if (!imageRef.current || !imageSrc) return;

    const canvas = document.createElement('canvas');
    const cropSize = 320;
    canvas.width = cropSize;
    canvas.height = cropSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    ctx.arc(cropSize / 2, cropSize / 2, cropSize / 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cropSize, cropSize);

    const img = imageRef.current;
    const natW = img.naturalWidth || VIEWPORT_SIZE;
    const natH = img.naturalHeight || VIEWPORT_SIZE;
    const coverScale = Math.max(VIEWPORT_SIZE / natW, VIEWPORT_SIZE / natH);
    const canvasScale = cropSize / VIEWPORT_SIZE;
    const drawWidth = natW * coverScale * zoom * canvasScale;
    const drawHeight = natH * coverScale * zoom * canvasScale;
    const drawX = (VIEWPORT_SIZE / 2 + position.x) * canvasScale - drawWidth / 2;
    const drawY = (VIEWPORT_SIZE / 2 + position.y) * canvasScale - drawHeight / 2;

    ctx.drawImage(img, 0, 0, natW, natH, drawX, drawY, drawWidth, drawHeight);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          const previewUrl = URL.createObjectURL(blob);
          onCropComplete(blob, previewUrl, cropMeta);
          onClose();
        }
      },
      'image/jpeg',
      0.9,
    );
  };

  if (!isOpen || !imageSrc) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop profile photo"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 xs:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="w-full max-w-[380px] bg-white rounded-3xl overflow-hidden shadow-2xl flex flex-col p-4 xs:p-5 space-y-4 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Crop Profile Photo</h3>
            <p className="text-[11px] text-slate-500">{formatAvatarCropSummary(cropMeta)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cropper"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-600 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Circular Viewport */}
        <div
          className="relative w-[240px] h-[240px] mx-auto rounded-full overflow-hidden border-2 border-blue-500 shadow-inner bg-white flex items-center justify-center cursor-move select-none touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imageRef}
            src={imageSrc}
            alt="Crop Target"
            draggable={false}
            onLoad={(e) => {
              setNaturalSize({
                width: e.currentTarget.naturalWidth,
                height: e.currentTarget.naturalHeight,
              });
            }}
            className="absolute max-w-none pointer-events-none"
            style={{
              width: `${baseWidth}px`,
              height: `${baseHeight}px`,
              transform: `translate(${position.x}px, ${position.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          />
          <div className="absolute inset-0 rounded-full border border-white/40 pointer-events-none" />
        </div>

        {/* Zoom Slider */}
        <div className="space-y-2 px-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z - 0.1))}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 transition"
            >
              <ZoomOut className="w-4 h-4 shrink-0" />
            </button>
            <input
              type="range"
              aria-label="Zoom level"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={ZOOM_STEP}
              value={zoom}
              onChange={(e) => setZoom(clampZoom(parseFloat(e.target.value)))}
              className="w-full accent-blue-600 h-2 bg-slate-200 rounded-lg cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + 0.1))}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 transition"
            >
              <ZoomIn className="w-4 h-4 shrink-0" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
            <span>{Math.round(zoom * 100)}%</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setZoom(fitZoom);
                  setPosition({ x: 0, y: 0 });
                }}
                className="font-semibold text-blue-600 hover:text-blue-700 px-2 py-0.5 rounded-full bg-blue-50"
              >
                Fit full photo
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPosition({ x: 0, y: 0 });
                }}
                className="font-semibold text-slate-600 hover:text-slate-800 px-2 py-0.5 rounded-full bg-slate-100"
              >
                Reset (1×)
              </button>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="flex-1 rounded-full h-11 border-slate-200"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirmCrop}
            className="flex-1 rounded-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/20"
          >
            <Check className="w-4 h-4" />
            Apply Crop
          </Button>
        </div>
      </div>
    </div>
  );
}
