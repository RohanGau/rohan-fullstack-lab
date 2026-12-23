import {
  captureRouterTransitionStart,
  consoleLoggingIntegration,
  init as initSentry,
} from '@sentry/nextjs';
import { resolveTracesSampleRate, sentryDataCollection } from '@/lib/monitoring/sentry-options';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  initSentry({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    tracesSampleRate: resolveTracesSampleRate(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
    dataCollection: sentryDataCollection,
    integrations: [
      consoleLoggingIntegration({
        levels: ['warn', 'error'],
      }),
    ],
  });
}

export const onRouterTransitionStart = captureRouterTransitionStart;
