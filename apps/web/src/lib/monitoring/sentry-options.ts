const SCRUB = ['forwarded', '-ip', 'remote-', 'via', '-user'];

// Sentry v11 collects request data by default; keep the stricter v10 baseline.
export const sentryDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { deny: SCRUB }, response: { deny: SCRUB } },
  httpBodies: [],
  urlQueryParams: { deny: SCRUB },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: true, variables: false },
  frameContextLines: 7,
};

export function resolveTracesSampleRate(raw: string | undefined): number {
  const value = Number(raw ?? 0.1);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.1;
}
