'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Check, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';

interface StoryImageEditorProps {
  isOpen: boolean;
  imageSrc: string;
  aspectRatio?: '9:16' | '1:1';
  onClose: () => void;
  onApply: (blob: Blob, dataUrl: string) => void;
}

export function StoryImageEditor({
  isOpen,
  imageSrc,
  aspectRatio = '9:16',
  onClose,
  onApply,
}: StoryImageEditorProps) {
  const [rotation, setRotation] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageObjRef = useRef<HTMLImageElement | null>(null);

  const renderCanvas = useCallback(
    (img: HTMLImageElement, rot: number, zm: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const targetWidth = 1080;
      const targetHeight = aspectRatio === '1:1' ? 1080 : 1920;
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      ctx.clearRect(0, 0, targetWidth, targetHeight);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, targetWidth, targetHeight);

      ctx.save();
      ctx.translate(targetWidth / 2, targetHeight / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(zm, zm);

      const isRotated90or270 = rot % 180 !== 0;
      const drawW = isRotated90or270 ? img.naturalHeight : img.naturalWidth;
      const drawH = isRotated90or270 ? img.naturalWidth : img.naturalHeight;

      const scale = Math.max(targetWidth / drawW, targetHeight / drawH);
      const finalW = img.naturalWidth * scale;
      const finalH = img.naturalHeight * scale;

      ctx.drawImage(img, -finalW / 2, -finalH / 2, finalW, finalH);
      ctx.restore();
    },
    [aspectRatio],
  );

  useEffect(() => {
    if (isOpen) {
      setRotation(0);
      setZoom(1);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageObjRef.current = img;
        renderCanvas(img, 0, 1);
      };
      img.src = imageSrc;
    }
  }, [isOpen, imageSrc, renderCanvas]);

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    if (imageObjRef.current) {
      renderCanvas(imageObjRef.current, nextRot, zoom);
    }
  };

  const handleZoomChange = (newZoom: number) => {
    setZoom(newZoom);
    if (imageObjRef.current) {
      renderCanvas(imageObjRef.current, rotation, newZoom);
    }
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.toBlob(
      (blob) => {
        if (blob) {
          const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
          onApply(blob, dataUrl);
          onClose();
        }
      },
      'image/jpeg',
      0.95,
    );
  };

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 z-50 bg-black flex flex-col justify-between p-4 text-white animate-in fade-in duration-200">
      <div className="flex items-center justify-between pt-2 min-[375px]:pt-4 pt-safe pb-3">
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
          aria-label="Close image editor"
        >
          <X className="w-5 h-5 text-white" />
        </button>

        <span className="text-xs font-semibold tracking-wider uppercase text-white/80">
          Edit Photo
        </span>

        <button
          type="button"
          onClick={handleSave}
          className="px-4 py-1.5 rounded-full bg-white text-black font-semibold text-xs active:scale-95 flex items-center gap-1.5 shadow-lg transition"
        >
          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Apply</span>
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center overflow-hidden my-auto py-2">
        <div
          className={`relative ${
            aspectRatio === '1:1' ? 'aspect-square w-full max-w-[340px]' : 'aspect-[9/16] max-h-[70vh]'
          } rounded-2xl overflow-hidden shadow-2xl border border-white/10`}
        >
          <canvas ref={canvasRef} className="w-full h-full object-contain" />
        </div>
      </div>

      <div className="bg-[#181d24]/90 backdrop-blur-md rounded-2xl p-4 border border-white/10 space-y-4">
        <div className="flex items-center gap-3">
          <ZoomOut className="w-4 h-4 text-white/60" />
          <input
            type="range"
            min="1"
            max="2.5"
            step="0.05"
            value={zoom}
            onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
            className="flex-1 accent-blue-500 h-1.5 bg-white/20 rounded-lg cursor-pointer"
          />
          <ZoomIn className="w-4 h-4 text-white/60" />
        </div>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={handleRotate}
            className="px-5 py-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-xs font-semibold flex items-center gap-2 border border-white/10 transition"
          >
            <RotateCw className="w-4 h-4 text-blue-400" />
            <span>Rotate 90° ({rotation}°)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
