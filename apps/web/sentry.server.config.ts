import * as Sentry from '@sentry/nextjs';
import { resolveTracesSampleRate, sentryDataCollection } from './src/lib/monitoring/sentry-options';

// Used by `next dev` / `next start` (Node.js). On Workers the client is created in worker.ts.
Sentry.init({
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment:
    process.env.SENTRY_ENVIRONMENT ??
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ??
    process.env.NODE_ENV,
  tracesSampleRate: resolveTracesSampleRate(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
  dataCollection: sentryDataCollection,
});
