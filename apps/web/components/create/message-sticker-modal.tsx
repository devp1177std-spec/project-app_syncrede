'use client';

import React, { useState, useEffect } from 'react';
import { X, Check, MessageSquare, Trash2, Sparkles } from 'lucide-react';

export interface MessageStickerData {
  prompt: string;
  isActive: boolean;
  x?: number;
  y?: number;
}

const PRESET_PROMPTS = [
  'text message button',
  'Send me a message!',
  'Ask me anything ✨',
  'What should I post next?',
  'Drop your recommendations 👇',
];

interface MessageStickerModalProps {
  isOpen: boolean;
  initialData: MessageStickerData;
  onSave: (data: MessageStickerData) => void;
  onClose: () => void;
}

export function MessageStickerModal({
  isOpen,
  initialData,
  onSave,
  onClose,
}: MessageStickerModalProps) {
  const [prompt, setPrompt] = useState(initialData.prompt || 'text message button');

  useEffect(() => {
    if (isOpen) {
      setPrompt(initialData.prompt || 'text message button');
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  const handleSave = () => {
    onSave({
      prompt: prompt.trim() || 'text message button',
      isActive: true,
    });
    onClose();
  };

  const handleRemove = () => {
    onSave({
      prompt: 'text message button',
      isActive: false,
    });
    onClose();
  };

  return (
    <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-md flex flex-col justify-end text-white animate-in fade-in duration-200">
      <div className="flex-1" onClick={onClose} />

      <div className="bg-[#1c1c1e] border-t border-white/10 rounded-t-3xl max-h-[80%] flex flex-col overflow-hidden shadow-2xl p-4 xs:p-5 pb-safe animate-in slide-in-from-bottom duration-200">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-600/30 text-blue-400 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm">Text Message Sticker</h3>
              <p className="text-[11px] text-white/50">Allow viewers to reply with direct messages</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 flex items-center justify-center transition"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Live Sticker Preview */}
        <div className="my-5 flex flex-col items-center justify-center p-4 bg-white/5 rounded-2xl border border-white/10">
          <span className="text-[10px] text-white/50 mb-2 uppercase tracking-wider font-semibold">Live Preview</span>
          <div className="bg-white/90 backdrop-blur-md text-slate-800 px-4 py-2 rounded-2xl shadow-lg flex items-center gap-2 max-w-xs transition-all">
            <MessageSquare className="w-4 h-4 text-slate-700 shrink-0" />
            <span className="text-xs font-medium truncate">{prompt || 'text message button'}</span>
          </div>
        </div>

        {/* Input */}
        <div className="space-y-3">
          <label className="text-xs font-semibold text-white/80">Sticker Label / Prompt</label>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. text message button"
            maxLength={60}
            className="w-full bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-blue-500"
          />

          {/* Quick Ideas */}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-white/60 mb-2">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>Suggested prompts:</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPrompt(p)}
                  className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-white/80 transition"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-6 mt-auto">
          {initialData.isActive && (
            <button
              type="button"
              onClick={handleRemove}
              className="flex-1 py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-400 text-xs font-semibold flex items-center justify-center gap-1.5 border border-red-500/30 active:scale-98 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="flex-2 w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/30 active:scale-98 transition"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Apply Sticker</span>
          </button>
        </div>
      </div>
    </div>
  );
}

