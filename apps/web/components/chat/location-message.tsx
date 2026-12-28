'use client';

import React from 'react';
import { MapPin, ExternalLink } from 'lucide-react';
import type { ChatLocationDto } from '@social/types';
import {
  buildGoogleMapsUrl,
  buildOpenStreetMapEmbedUrl,
  formatCoordinates,
} from '@/lib/chat-media';

interface LocationMessageProps {
  location: ChatLocationDto;
  isMe: boolean;
}

export function LocationMessage({ location, isMe }: LocationMessageProps) {
  const { latitude, longitude, label, address } = location;
  const mapsUrl = buildGoogleMapsUrl(latitude, longitude);
  const embedUrl = buildOpenStreetMapEmbedUrl(latitude, longitude);
  const coords = formatCoordinates(latitude, longitude);

  return (
    <div className="w-[230px] sm:w-[270px] space-y-2">
      <div className="rounded-xl overflow-hidden border border-black/10 bg-slate-200 h-32 relative">
        <iframe
          title={label || 'Shared location map'}
          src={embedUrl}
          className="w-full h-full border-0 pointer-events-none"
          loading="lazy"
        />
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${label || 'location'} in Google Maps`}
          className="absolute inset-0"
        />
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <MapPin
            className={`w-4 h-4 mt-0.5 shrink-0 ${
              isMe ? 'text-blue-100' : 'text-sky-600'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">
              {label || 'Shared Location'}
            </p>
            {address && (
              <p
                className={`text-[11px] truncate ${
                  isMe ? 'text-blue-100' : 'text-slate-600'
                }`}
              >
                {address}
              </p>
            )}
            <p
              className={`text-[10px] font-mono ${
                isMe ? 'text-blue-100/90' : 'text-slate-400'
              }`}
            >
              {coords}
            </p>
          </div>
        </div>

        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`p-1.5 rounded-lg shrink-0 transition ${
            isMe
              ? 'bg-white/15 hover:bg-white/25 text-white'
              : 'bg-sky-50 hover:bg-sky-100 text-sky-700'
          }`}
          aria-label="Open in Maps"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
