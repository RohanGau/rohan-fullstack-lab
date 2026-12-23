import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import doQueue from '@opennextjs/cloudflare/overrides/queue/do-queue';

// ISR: prerendered/revalidated pages live in a private R2 bucket; the Durable Object queue
// deduplicates time-based revalidations. No tag cache: the app never calls revalidateTag/Path.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: doQueue,
});
