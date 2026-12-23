'use client';

import React from 'react';
import Link from 'next/link';

interface BioTextProps {
  text: string;
  className?: string;
}

const BIO_TOKEN_REGEX = /(@[a-zA-Z0-9_]{1,30}|#[a-zA-Z0-9_]{1,50})/g;

export function BioText({ text, className = '' }: BioTextProps) {
  const parts = text.split(BIO_TOKEN_REGEX);

  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (part.startsWith('@') && part.length > 1) {
          const handle = part.slice(1).toLowerCase();
          return (
            <Link
              key={`${part}-${index}`}
              href={`/profile/${encodeURIComponent(handle)}`}
              onClick={(e) => e.stopPropagation()}
              className="text-blue-600 font-semibold hover:underline"
            >
              {part}
            </Link>
          );
        }
        if (part.startsWith('#') && part.length > 1) {
          return (
            <Link
              key={`${part}-${index}`}
              href={`/search?q=${encodeURIComponent(part)}`}
              onClick={(e) => e.stopPropagation()}
              className="text-blue-600 font-semibold hover:underline"
            >
              {part}
            </Link>
          );
        }
        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </span>
  );
}
