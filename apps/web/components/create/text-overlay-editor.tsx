'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Check, X, Trash2, AlignLeft, AlignCenter, AlignRight } from 'lucide-react';

export interface TextOverlayData {
  id?: string;
  text: string;
  color: string;
  bgColor: string;
  alignment: 'left' | 'center' | 'right';
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
}

const COLOR_OPTIONS = [
  { label: 'White', color: '#ffffff', bg: 'bg-white' },
  { label: 'Yellow', color: '#facc15', bg: 'bg-yellow-400' },
  { label: 'Red', color: '#ef4444', bg: 'bg-red-500' },
  { label: 'Sky', color: '#38bdf8', bg: 'bg-sky-400' },
  { label: 'Emerald', color: '#10b981', bg: 'bg-emerald-500' },
  { label: 'Purple', color: '#a855f7', bg: 'bg-purple-500' },
  { label: 'Black', color: '#000000', bg: 'bg-black' },
];

const BG_STYLE_OPTIONS = [
  { label: 'Translucent Dark', value: 'rgba(0, 0, 0, 0.65)' },
  { label: 'Translucent Light', value: 'rgba(255, 255, 255, 0.85)' },
  { label: 'Solid Black', value: '#000000' },
  { label: 'Solid White', value: '#ffffff' },
  { label: 'None', value: 'transparent' },
];

interface TextOverlayEditorProps {
  isOpen: boolean;
  initialData: TextOverlayData | null;
  onSave: (data: TextOverlayData | null) => void;
  onClose: () => void;
}

export function TextOverlayEditor({
  isOpen,
  initialData,
  onSave,
  onClose,
}: TextOverlayEditorProps) {
  const [text, setText] = useState(initialData?.text || '');
  const [color, setColor] = useState(initialData?.color || '#ffffff');
  const [bgColor, setBgColor] = useState(initialData?.bgColor || 'rgba(0, 0, 0, 0.65)');
  const [alignment, setAlignment] = useState<'left' | 'center' | 'right'>(
    initialData?.alignment || 'center',
  );

  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setText(initialData?.text || '');
      setColor(initialData?.color || '#ffffff');
      setBgColor(initialData?.bgColor || 'rgba(0, 0, 0, 0.65)');
      setAlignment(initialData?.alignment || 'center');
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  const handleSave = () => {
    if (!text.trim()) {
      onSave(null);
    } else {
      onSave({
        id: initialData?.id || `text-${Date.now()}`,
        text: text.trim(),
        color,
        bgColor,
        alignment,
        x: initialData?.x ?? 50,
        y: initialData?.y ?? 42,
        scale: initialData?.scale ?? 1,
        rotation: initialData?.rotation ?? 0,
      });
    }
    onClose();
  };

  const handleClear = () => {
    setText('');
    onSave(null);
    onClose();
  };

  const cycleAlignment = () => {
    if (alignment === 'left') setAlignment('center');
    else if (alignment === 'center') setAlignment('right');
    else setAlignment('left');
  };

  return (
    <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-between p-4 text-white animate-in fade-in duration-150">
      {/* Top action row */}
      <div className="flex items-center justify-between pt-2 xs:pt-4 pt-safe">
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
        >
          <X className="w-5 h-5 text-white" />
        </button>

        <div className="flex items-center gap-2">
          {initialData?.text && (
            <button
              type="button"
              onClick={handleClear}
              className="w-9 h-9 rounded-full bg-red-600/30 hover:bg-red-600/50 text-red-400 active:scale-95 flex items-center justify-center transition"
              title="Delete text"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={cycleAlignment}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
            title="Toggle alignment"
          >
            {alignment === 'left' && <AlignLeft className="w-4 h-4" />}
            {alignment === 'center' && <AlignCenter className="w-4 h-4" />}
            {alignment === 'right' && <AlignRight className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-1.5 rounded-full bg-white text-black font-semibold text-xs active:scale-95 flex items-center gap-1.5 shadow-lg transition"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Main Text Input Area */}
      <div className="flex-1 flex items-center justify-center px-4 my-auto">
        <div
          className="w-full max-w-xs p-3 rounded-2xl transition-all"
          style={{
            backgroundColor: bgColor,
            textAlign: alignment,
          }}
        >
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type your text..."
            rows={3}
            className="w-full bg-transparent resize-none border-none outline-none font-semibold text-lg leading-snug placeholder:text-white/40 drop-shadow-md text-center"
            style={{
              color,
              textAlign: alignment,
            }}
          />
        </div>
      </div>

      {/* Bottom Controls: Color Swatches & Background Styles */}
      <div className="space-y-3 pb-6 pb-safe">
        {/* Color Palette */}
        <div className="flex items-center sm:justify-center gap-2.5 overflow-x-auto no-scrollbar py-1 px-2">
          {COLOR_OPTIONS.map((opt) => (
            <button
              key={opt.color}
              type="button"
              onClick={() => setColor(opt.color)}
              className={`w-7 h-7 rounded-full shrink-0 ${opt.bg} transition-transform ${
                color === opt.color ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
              }`}
              title={opt.label}
            />
          ))}
        </div>

        {/* Background Style Pills */}
        <div className="flex items-center sm:justify-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-2 text-[11px]">
          {BG_STYLE_OPTIONS.map((style) => (
            <button
              key={style.label}
              type="button"
              onClick={() => setBgColor(style.value)}
              className={`px-2.5 py-1 rounded-full border shrink-0 whitespace-nowrap transition ${
                bgColor === style.value
                  ? 'bg-blue-600 border-blue-500 text-white font-medium'
                  : 'bg-white/10 border-white/10 text-white/70 hover:bg-white/20'
              }`}
            >
              {style.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

