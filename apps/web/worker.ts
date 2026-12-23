// Cloudflare Worker entry: wraps the OpenNext handler with Sentry (server-side error + trace capture).
// Excluded from tsconfig: `.open-next/worker.js` only exists after `opennextjs-cloudflare build`.
import * as Sentry from '@sentry/nextjs/cloudflare';
import handler from './.open-next/worker.js';
import { resolveTracesSampleRate, sentryDataCollection } from './src/lib/monitoring/sentry-options';

export { DOQueueHandler } from './.open-next/worker.js';

type Env = {
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  SENTRY_TRACES_SAMPLE_RATE?: string;
};

export default Sentry.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT,
    tracesSampleRate: resolveTracesSampleRate(env.SENTRY_TRACES_SAMPLE_RATE),
    dataCollection: sentryDataCollection,
  }),
  handler
);
