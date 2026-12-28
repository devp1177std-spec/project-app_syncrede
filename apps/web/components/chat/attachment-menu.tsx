'use client';

import React, { useEffect, useRef } from 'react';
import { Image as ImageIcon, FileText, Headphones, BarChart3, Mic, MapPin } from 'lucide-react';

export type AttachmentAction = 'media' | 'document' | 'audio' | 'poll' | 'voice' | 'location';

interface AttachmentMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (action: AttachmentAction) => void;
}

const MENU_ITEMS: Array<{
  action: AttachmentAction;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  iconColor: string;
}> = [
  {
    action: 'media',
    label: 'Photos & Videos',
    description: 'Images & video clips',
    icon: ImageIcon,
    iconBg: 'bg-blue-50',
    iconColor: 'text-blue-600',
  },
  {
    action: 'document',
    label: 'Documents',
    description: 'PDF, DOC, XLS, TXT',
    icon: FileText,
    iconBg: 'bg-indigo-50',
    iconColor: 'text-indigo-600',
  },
  {
    action: 'audio',
    label: 'Audio',
    description: 'MP3, WAV, OGG, M4A',
    icon: Headphones,
    iconBg: 'bg-amber-50',
    iconColor: 'text-amber-600',
  },
  {
    action: 'poll',
    label: 'Poll',
    description: 'Ask a question & vote',
    icon: BarChart3,
    iconBg: 'bg-emerald-50',
    iconColor: 'text-emerald-600',
  },
  {
    action: 'voice',
    label: 'Voice Message',
    description: 'Record from microphone',
    icon: Mic,
    iconBg: 'bg-rose-50',
    iconColor: 'text-rose-600',
  },
  {
    action: 'location',
    label: 'Location',
    description: 'Share current or custom spot',
    icon: MapPin,
    iconBg: 'bg-sky-50',
    iconColor: 'text-sky-600',
  },
];

export function AttachmentMenu({ isOpen, onClose, onSelect }: AttachmentMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  if (!isOpen) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Attachment options"
      className="absolute bottom-full left-0 mb-2 w-60 rounded-2xl bg-white border border-slate-200/90 shadow-xl p-1.5 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      {MENU_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.action}
            type="button"
            role="menuitem"
            onClick={() => {
              onSelect(item.action);
              onClose();
            }}
            className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left hover:bg-slate-50 active:scale-[0.99] transition"
          >
            <div
              className={`w-9 h-9 rounded-xl ${item.iconBg} ${item.iconColor} flex items-center justify-center shrink-0`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900">{item.label}</p>
              <p className="text-[10px] text-slate-500 truncate">{item.description}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
