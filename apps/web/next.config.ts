import type { NextConfig } from 'next';
import path from 'path';
import dotenv from 'dotenv';

const isProduction = process.env.NODE_ENV === 'production';

// Load monorepo root environment variables for local development only
if (!isProduction) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });
}

const apiProxyTarget = (
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4000'
).replace(/\/$/, '');

function getAllowedImageHosts(): NonNullable<NextConfig['images']>['remotePatterns'] {
  const patterns: NonNullable<NextConfig['images']>['remotePatterns'] = [
    { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
    { protocol: 'https', hostname: 'firebasestorage.googleapis.com' },
    { protocol: 'https', hostname: '*.googleusercontent.com' },
  ];

  // Dynamically allow the configured API / media hostnames
  const candidateUrls = [
    process.env.NEXT_PUBLIC_API_URL,
    process.env.STORAGE_PUBLIC_URL,
    process.env.NEXT_PUBLIC_MEDIA_URL,
  ];
  const seenHosts = new Set(patterns.map((p) => p.hostname));

  for (const rawUrl of candidateUrls) {
    if (!rawUrl) continue;
    try {
      const parsed = new URL(rawUrl);
      const protocol = parsed.protocol === 'http:' ? 'http' : 'https';
      if (!seenHosts.has(parsed.hostname)) {
        seenHosts.add(parsed.hostname);
        patterns.push({ protocol, hostname: parsed.hostname });
      }
    } catch {
      // Ignore invalid URLs
    }
  }

  if (!isProduction) {
    patterns.push(
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
    );
  }

  return patterns;
}

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@social/types', '@social/validation', '@social/shared'],
  serverExternalPackages: ['firebase-admin', 'ws'],
  compress: true,
  poweredByHeader: false,
  devIndicators: false,
  compiler: {
    removeConsole: isProduction ? { exclude: ['error', 'warn'] } : false,
  },
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  async rewrites() {
    return {
      afterFiles: [
        {
          // Proxy backend /api/* calls through Next.js while preserving local /api/auth/* and /api/health routes
          source: '/api/:path((?!auth(?:/|$)|health(?:/|$)).*)',
          destination: `${apiProxyTarget}/api/:path`,
        },
      ],
    };
  },
  async headers() {
    const baseHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(self), microphone=(self), geolocation=(self)',
      },
    ];

    if (isProduction) {
      baseHeaders.push({
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains',
      });
    }

    return [
      {
        source: '/:path*',
        headers: baseHeaders,
      },
    ];
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: getAllowedImageHosts(),
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
