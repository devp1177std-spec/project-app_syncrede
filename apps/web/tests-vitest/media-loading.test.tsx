import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  appendMediaVersion,
  getAvatarInitials,
  isRenderableImageUrl,
  resolveMediaUrl,
} from '@/lib/media-url';
import { AppImage } from '@/components/ui/app-image';
import { UserAvatar } from '@/components/ui/user-avatar';

describe('resolveMediaUrl', () => {
  it('returns empty string for null, undefined, empty, and unsafe schemes', () => {
    expect(resolveMediaUrl(null)).toBe('');
    expect(resolveMediaUrl(undefined)).toBe('');
    expect(resolveMediaUrl('   ')).toBe('');
    expect(resolveMediaUrl('javascript:alert(1)')).toBe('');
    expect(resolveMediaUrl('vbscript:msgbox(1)')).toBe('');
  });

  it('preserves blob:, data:, static relative paths, and external HTTPS URLs', () => {
    expect(resolveMediaUrl('blob:http://localhost:3000/abc-123')).toBe(
      'blob:http://localhost:3000/abc-123',
    );
    expect(resolveMediaUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    );
    expect(resolveMediaUrl('/images/logo.png')).toBe('/images/logo.png');
    expect(resolveMediaUrl('/api/storage/files/users/u1/avatars/a.jpg')).toBe(
      '/api/storage/files/users/u1/avatars/a.jpg',
    );
    expect(resolveMediaUrl('https://cdn.example.com/photo.jpg?w=800')).toBe(
      'https://cdn.example.com/photo.jpg?w=800',
    );
  });

  it('rewrites legacy loopback storage and chat attachment URLs to same-origin relative paths', () => {
    expect(
      resolveMediaUrl('http://localhost:4000/api/storage/files/users/u1/posts/images/pic.jpg'),
    ).toBe('/api/storage/files/users/u1/posts/images/pic.jpg');
    expect(
      resolveMediaUrl('http://127.0.0.1:4000/api/messages/attachments/att_1/file?exp=123&sig=abc'),
    ).toBe('/api/messages/attachments/att_1/file?exp=123&sig=abc');
    expect(
      resolveMediaUrl('http://[::1]:4000/api/storage/files/users/u1/avatars/a.png'),
    ).toBe('/api/storage/files/users/u1/avatars/a.png');
  });

  it('normalizes relative storage paths missing a leading slash', () => {
    expect(resolveMediaUrl('api/storage/files/users/u1/covers/c.jpg')).toBe(
      '/api/storage/files/users/u1/covers/c.jpg',
    );
    expect(resolveMediaUrl('images/avatars/avatar-alex.jpg')).toBe(
      '/images/avatars/avatar-alex.jpg',
    );
  });
});

describe('media-url helpers', () => {
  it('appends cache-busting version except for blob/data URLs', () => {
    expect(appendMediaVersion('/api/storage/files/a.jpg', 42)).toBe(
      '/api/storage/files/a.jpg?v=42',
    );
    expect(appendMediaVersion('/api/messages/attachments/1/file?exp=9', 42)).toBe(
      '/api/messages/attachments/1/file?exp=9&v=42',
    );
    expect(appendMediaVersion('blob:http://localhost/1', 42)).toBe('blob:http://localhost/1');
    expect(appendMediaVersion('data:image/jpeg;base64,abc', 42)).toBe(
      'data:image/jpeg;base64,abc',
    );
  });

  it('derives initials and detects renderable image URLs', () => {
    expect(getAvatarInitials('Jane Doe')).toBe('JD');
    expect(getAvatarInitials('@alex')).toBe('AL');
    expect(getAvatarInitials('')).toBe('U');
    expect(isRenderableImageUrl('/api/storage/files/x.png')).toBe(true);
    expect(isRenderableImageUrl('')).toBe(false);
  });
});

describe('AppImage', () => {
  it('shows a loading skeleton initially and reveals the image on load', () => {
    render(<AppImage src="http://localhost:4000/api/storage/files/users/u1/pic.jpg" alt="Feed photo" />);
    const img = screen.getByRole('img', { name: 'Feed photo' });
    expect(img).toHaveAttribute('src', '/api/storage/files/users/u1/pic.jpg');
    expect(img.className).toContain('opacity-0');

    fireEvent.load(img);
    expect(img.className).toContain('opacity-100');
  });

  it('renders fallback once on error without infinite retry loops', () => {
    const onError = vi.fn();
    render(
      <AppImage
        src="/api/storage/files/users/u1/broken.jpg"
        alt="Broken photo"
        onError={onError}
        fallback={<span data-testid="custom-fallback">Unavailable</span>}
      />,
    );

    const img = screen.getByRole('img', { name: 'Broken photo' });
    fireEvent.error(img);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('custom-fallback')).toBeInTheDocument();
  });

  it('tries fallbackSrc once when primary fails and resets cleanly when src changes', () => {
    const { rerender } = render(
      <AppImage
        src="/api/storage/files/users/u1/old-avatar.jpg"
        fallbackSrc="/images/default-avatar.png"
        alt="Profile photo"
      />,
    );

    const img = screen.getByRole('img', { name: 'Profile photo' });
    fireEvent.error(img);
    expect(screen.getByRole('img', { name: 'Profile photo' })).toHaveAttribute(
      'src',
      '/images/default-avatar.png',
    );

    // Profile picture replacement updates src -> resets back to the new primary image
    rerender(
      <AppImage
        src="/api/storage/files/users/u1/new-avatar.jpg"
        fallbackSrc="/images/default-avatar.png"
        alt="Profile photo"
      />,
    );
    expect(screen.getByRole('img', { name: 'Profile photo' })).toHaveAttribute(
      'src',
      '/api/storage/files/users/u1/new-avatar.jpg',
    );
  });

  it('renders blob and data previews immediately without hiding behind a skeleton', () => {
    render(<AppImage src="blob:http://localhost:3000/preview-1" alt="Local preview" />);
    const img = screen.getByRole('img', { name: 'Local preview' });
    expect(img.className).toContain('opacity-100');
  });
});

describe('UserAvatar', () => {
  it('renders initials when src is missing and when image fails to load', () => {
    const { rerender } = render(<UserAvatar src={null} name="Alice Smith" />);
    expect(screen.getByText('AS')).toBeInTheDocument();

    rerender(<UserAvatar src="/api/storage/files/broken.jpg" name="Bob Jones" />);
    const img = screen.getByRole('img', { name: 'Bob Jones' });
    fireEvent.error(img);
    expect(screen.getByText('BJ')).toBeInTheDocument();
  });
});
