'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  EMOJI_CATALOG,
  EMOJI_CATEGORIES,
  type EmojiCategoryId,
} from '@/lib/emoji-data';

interface EmojiPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
}

export function EmojiPicker({ isOpen, onClose, onSelect }: EmojiPickerProps) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<EmojiCategoryId>('smileys');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return EMOJI_CATALOG.filter((e) => e.category === activeCategory);
    }
    return EMOJI_CATALOG.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [search, activeCategory]);

  if (!isOpen) return null;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Emoji picker"
      className="absolute bottom-full left-0 mb-2 w-72 sm:w-80 rounded-2xl bg-white border border-slate-200/90 shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      {/* Search bar */}
      <div className="p-2 border-b border-slate-100 flex items-center gap-1.5">
        <div className="flex-1 flex items-center gap-1.5 bg-slate-100 rounded-xl px-2.5 h-8">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search emojis..."
            className="w-full bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear emoji search"
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Category tabs */}
      {!search.trim() && (
        <div className="flex items-center justify-between px-1.5 py-1 border-b border-slate-100 bg-slate-50/70">
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              title={cat.label}
              aria-label={cat.label}
              className={`flex-1 h-7 rounded-lg text-sm flex items-center justify-center transition ${
                activeCategory === cat.id
                  ? 'bg-white shadow-xs ring-1 ring-slate-200'
                  : 'hover:bg-slate-100 opacity-75 hover:opacity-100'
              }`}
            >
              {cat.icon}
            </button>
          ))}
        </div>
      )}

      {/* Emoji grid */}
      <div className="max-h-52 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <p className="text-center text-xs text-slate-400 py-6">No emojis found</p>
        ) : (
          <div className="grid grid-cols-7 gap-1">
            {filtered.map((entry) => (
              <button
                key={`${entry.category}-${entry.emoji}`}
                type="button"
                onClick={() => onSelect(entry.emoji)}
                title={entry.name}
                aria-label={entry.name}
                className="w-9 h-9 rounded-lg hover:bg-slate-100 active:scale-90 text-xl flex items-center justify-center transition"
              >
                {entry.emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
