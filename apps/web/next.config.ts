import type { NextConfig } from 'next';
import createBundleAnalyzer from '@next/bundle-analyzer';
import { getSecurityHeaders } from './security-headers.mjs';

const withBundleAnalyzer = createBundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

const isDev = process.env.NODE_ENV !== 'production';

const nextConfig: NextConfig = {
  // Fully static site (ADR-0003): `next build` writes `out/`, which Cloudflare Pages serves as plain
  // files with no per-request CPU. No ISR, middleware, request-time APIs or image optimization.
  output: 'export',
  // `pnpm local:proxy` serves the dev server at https://local.rohangautam.dev
  allowedDevOrigins: ['local.rohangautam.dev'],
  images: {
    unoptimized: true,
  },
  experimental: {
    // Build-time API calls hit Fly machines that may be cold-starting.
    staticGenerationRetryCount: 3,
  },
  // Production headers come from public/_headers (same source: security-headers.mjs).
  ...(isDev && {
    async headers() {
      return [{ source: '/:path*', headers: getSecurityHeaders({ isDev }) }];
    },
  }),
};

export default withBundleAnalyzer(nextConfig);
