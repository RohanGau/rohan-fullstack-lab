import type { NextConfig } from 'next';
import createBundleAnalyzer from '@next/bundle-analyzer';
import { withSentryConfig } from '@sentry/nextjs/config';
import { getSecurityHeaders } from './security-headers.mjs';

const withBundleAnalyzer = createBundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

const disableImageOptimization = process.env.NEXT_DISABLE_IMAGE_OPTIMIZATION === 'true';
const isDev = process.env.NODE_ENV !== 'production';

const nextConfig: NextConfig = {
  // Keep Sentry out of the webpack server chunks so OpenNext bundles its workerd build once
  // (otherwise it is inlined per chunk and the Worker exceeds the 3 MiB free-plan limit).
  serverExternalPackages: ['@sentry/nextjs'],
  // `pnpm local:proxy` serves the dev server at https://local.rohangautam.dev
  allowedDevOrigins: ['local.rohangautam.dev'],
  images: {
    unoptimized: disableImageOptimization,
    remotePatterns: [
      { protocol: 'https', hostname: 'assets.rohangautam.dev' },
      { protocol: 'https', hostname: 'assets-stage.rohangautam.dev' },
      { protocol: 'https', hostname: 'pub-92ca52f522664b02af9bc8a7906e3013.r2.dev' },
      { protocol: 'https', hostname: 'cdn.discordapp.com' },
      { protocol: 'https', hostname: 'pelocal.com' },
    ],
  },
  // SECURITY: Single-source security headers shared with public/_headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: getSecurityHeaders({ isDev }),
      },
    ];
  },
};

export default withSentryConfig(withBundleAnalyzer(nextConfig), {
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
