import { LIST_MAX_PAGE_SIZE } from '@fullstack-lab/constants';
import type { LearningItemDto, LearningTrackDto, LearningTrackKey } from '@fullstack-lab/types';
import { ForbiddenError, describeApiError } from '../auth/authApi';
import type { AuthContextValue } from '../auth/AuthProvider';
import { LEARNING_API, type LearningItemRow } from './learning';

type Fetcher = AuthContextValue['authorizedFetch'];

/** A refused learning request: `code` is the API's `error` code, e.g. VERSION_CONFLICT. */
export class LearningApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    readonly body: Record<string, unknown>,
    readonly fieldErrors: Record<string, string>
  ) {
    super(
      typeof body.msg === 'string'
        ? body.msg
        : typeof body.message === 'string'
          ? body.message
          : `Request failed (${status}${code ? `, ${code}` : ''})`
    );
  }
}

/** Calls `${LEARNING_API}${path}` and returns its JSON body, or throws LearningApiError. */
export async function learningRequest<T>(
  fetcher: Fetcher,
  path: string,
  method = 'GET',
  body?: unknown
): Promise<T> {
  const response = await fetcher(
    `${LEARNING_API}${path}`,
    body === undefined
      ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );
  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return payload as T;
  const fieldErrors: Record<string, string> = {};
  let code: string | undefined;
  if (Array.isArray(payload.error)) {
    for (const e of payload.error as { field?: string; message?: string }[]) {
      if (e.field && e.message) fieldErrors[e.field] ??= e.message;
    }
  } else if (typeof payload.error === 'string') {
    code = payload.error;
  }
  throw new LearningApiError(response.status, code, payload, fieldErrors);
}

export const fetchTrack = (fetcher: Fetcher, track: LearningTrackKey) =>
  learningRequest<LearningTrackDto>(fetcher, `/tracks/${track}`);

export const fetchItem = (fetcher: Fetcher, id: string) =>
  learningRequest<LearningItemDto>(fetcher, `/items/${encodeURIComponent(id)}`);

/** Every item of a track in the API's default order, a page at a time. */
export async function fetchTrackItems(
  fetcher: Fetcher,
  track: LearningTrackKey
): Promise<LearningItemRow[]> {
  const items: LearningItemRow[] = [];
  for (;;) {
    const range = JSON.stringify([items.length, items.length + LIST_MAX_PAGE_SIZE - 1]);
    const query = new URLSearchParams({ filter: JSON.stringify({ track }), range });
    const page = await learningRequest<LearningItemRow[]>(fetcher, `/items?${query}`);
    items.push(...page);
    if (page.length < LIST_MAX_PAGE_SIZE) return items;
  }
}

/**
 * The message for a failed request, or null for a 403 (the panel-wide notice already says it).
 * Validation errors list each field the API refused.
 */
export function explainLearningError(error: unknown): string | null {
  if (error instanceof ForbiddenError) return null;
  if (!(error instanceof LearningApiError)) return describeApiError(error);
  const fields = Object.entries(error.fieldErrors).map(
    ([field, message]) => `${field}: ${message}`
  );
  return fields.length ? `${error.message} ${fields.join('; ')}` : error.message;
}

/** What happened to the sites after a release or a rollback, in the Operator's words. */
export function describeRebuild(rebuild: string): string {
  if (rebuild === 'dispatched') return 'The site rebuild was requested.';
  if (rebuild === 'skipped') {
    return 'No rebuild was requested (no GITHUB_DISPATCH_TOKEN), so the site picks it up on its next build.';
  }
  return 'The rebuild request failed; the site picks it up on its next build.';
}
