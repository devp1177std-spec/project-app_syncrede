import type { NextConfig } from 'next';
import path from 'path';
import dotenv from 'dotenv';

// Load monorepo root environment variables into Next.js runtime
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });

const apiProxyTarget = (
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4000'
).replace(/\/$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@social/types', '@social/validation', '@social/shared'],
  serverExternalPackages: ['firebase-admin', 'ws'],
  compress: true,
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  async rewrites() {
    return {
      afterFiles: [
        {
          // Proxy backend /api/* calls through Next.js while preserving local /api/auth/* routes
          source: '/api/:path((?!auth(?:/|$)).*)',
          destination: `${apiProxyTarget}/api/:path`,
        },
      ],
    };
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
      },
    ],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
