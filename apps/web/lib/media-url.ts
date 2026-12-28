const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export const DEFAULT_AVATAR_PATH = '/images/default-avatar.png';

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Normalizes any media URL (avatar, cover, post, story, reel, group, chat attachment)
 * so it resolves reliably across localhost, LAN devices, and HTTPS tunnels.
 *
 * - Preserves `blob:` and `data:` URLs for local previews.
 * - Rewrites legacy hardcoded `http://localhost:4000/api/storage/files/...` (or any
 *   loopback host serving `/api/storage/files/` or `/api/messages/attachments/`) to a
 *   same-origin relative path so Next.js rewrites proxy it without CORS or LAN failures.
 * - Normalizes relative storage paths to start with `/`.
 * - Preserves external `https://` and non-loopback `http://` URLs unchanged.
 */
export function resolveMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  // Reject clearly unsafe schemes
  if (/^(javascript|vbscript):/i.test(trimmed)) {
    return '';
  }

  // Preserve in-memory object URLs and inline image data URLs
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }

  // Already a relative path (static /images/*, /api/storage/files/*, /api/messages/attachments/*)
  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  // Protocol-relative URL (e.g. //cdn.example.com/...)
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }

  // Relative storage path missing leading slash (e.g. "api/storage/files/...")
  if (
    trimmed.startsWith('api/storage/files/') ||
    trimmed.startsWith('api/messages/attachments/') ||
    trimmed.startsWith('images/')
  ) {
    return `/${trimmed}`;
  }

  // Absolute HTTP(S) URL: rewrite loopback API media URLs to same-origin relative paths
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const isAppMediaPath =
        parsed.pathname.startsWith('/api/storage/files/') ||
        parsed.pathname.startsWith('/api/messages/attachments/');

      if (isAppMediaPath && isLoopbackHostname(parsed.hostname)) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return trimmed;
    } catch {
      return '';
    }
  }

  return '';
}

/**
 * Appends a cache-busting query parameter when explicitly needed (e.g. after in-place
 * replacement). Safe for relative paths and absolute URLs; ignores `blob:` and `data:`.
 */
export function appendMediaVersion(url: string, version?: string | number | null): string {
  if (!url || version === undefined || version === null || version === '') return url;
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}v=${encodeURIComponent(String(version))}`;
}

/**
 * Derives up to 2 uppercase initials for avatar fallbacks.
 */
export function getAvatarInitials(name?: string | null): string {
  if (!name) return 'U';
  const parts = name
    .trim()
    .replace(/^@+/, '')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase() || 'U';
}

/**
 * Returns true if the value looks like a renderable image URL (and not a CSS gradient).
 */
export function isRenderableImageUrl(value?: string | null): boolean {
  if (!value) return false;
  const resolved = resolveMediaUrl(value);
  return Boolean(resolved);
}
