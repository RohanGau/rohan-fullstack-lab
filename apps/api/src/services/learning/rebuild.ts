import {
  LEARNING_REBUILD_DEFAULT_REF,
  LEARNING_REBUILD_WORKFLOW,
  LEARNING_TRACK_DEFAULTS,
} from '@fullstack-lab/constants';
import type { LearningRebuildResult, LearningTrackKey } from '@fullstack-lab/types';
import logger from '../../utils/logger';

export interface RebuildRequest {
  track: LearningTrackKey;
  release: number;
  reason: 'release' | 'rollback';
}

export type RebuildDispatcher = (req: RebuildRequest) => Promise<LearningRebuildResult>;

/**
 * Asks the track's repo to rebuild its site from the new current release, by running its CI
 * workflow with `workflow_dispatch` on `LEARNING_REBUILD_REF` (default main; stage uses develop).
 * That needs only Actions write access, so the token cannot push code. Without
 * GITHUB_DISPATCH_TOKEN this is skipped (the release still stands; run the site's workflow by
 * hand). Never throws: a failed dispatch is reported.
 */
export const githubRebuildDispatcher: RebuildDispatcher = async ({ track, release, reason }) => {
  const token = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!token) return 'skipped';
  const repository = LEARNING_TRACK_DEFAULTS[track].repository;
  const ref = process.env.LEARNING_REBUILD_REF?.trim() || LEARNING_REBUILD_DEFAULT_REF;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repository}/actions/workflows/${LEARNING_REBUILD_WORKFLOW}/dispatches`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ref,
          inputs: { learning: `${track} release ${release} (${reason})` },
        }),
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (res.status === 204 || res.status === 200) return 'dispatched';
    logger.warn({ status: res.status, repository, ref }, 'Learning rebuild dispatch was refused');
    return 'failed';
  } catch (err) {
    logger.warn({ err, repository, ref }, 'Learning rebuild dispatch failed');
    return 'failed';
  }
};

let dispatcher: RebuildDispatcher = githubRebuildDispatcher;

export const dispatchRebuild: RebuildDispatcher = (req) => dispatcher(req);

/** Tests swap in a recorder; pass null to go back to GitHub. */
export function setRebuildDispatcher(next: RebuildDispatcher | null) {
  dispatcher = next ?? githubRebuildDispatcher;
}
