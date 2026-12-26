/** The three learning sites that read their content from the API (ADR-0005). */
export const LEARNING_TRACKS = Object.freeze({
  JS: 'js',
  DSA: 'dsa',
  ARCHITECTURE: 'architecture',
} as const);

export const LEARNING_TRACK_VALUES = Object.freeze([
  LEARNING_TRACKS.JS,
  LEARNING_TRACKS.DSA,
  LEARNING_TRACKS.ARCHITECTURE,
] as const);

export type LearningTrackValue = (typeof LEARNING_TRACK_VALUES)[number];

/** Tracks whose items have code in git; `done` needs a passing CI report for them. */
export const LEARNING_CODE_TRACKS: readonly LearningTrackValue[] = Object.freeze([
  LEARNING_TRACKS.JS,
  LEARNING_TRACKS.DSA,
]);

/** Starting title, description and source repository of each track (created at boot if missing). */
export const LEARNING_TRACK_DEFAULTS: Readonly<
  Record<LearningTrackValue, { title: string; description: string; repository: string }>
> = Object.freeze({
  [LEARNING_TRACKS.JS]: {
    title: 'JavaScript fundamentals',
    description: 'Core language concepts, polyfills and patterns, implemented from scratch.',
    repository: 'RohanGau/js-fundamentals',
  },
  [LEARNING_TRACKS.DSA]: {
    title: 'Data structures and algorithms',
    description: 'Interview problems with tested solutions and step-through visualizers.',
    repository: 'RohanGau/data-structure-and-algorithm',
  },
  [LEARNING_TRACKS.ARCHITECTURE]: {
    title: 'Frontend architecture',
    description: 'A curriculum of architecture topics, each practised on a real system.',
    repository: 'RohanGau/frontend-architecture-lab',
  },
});

export const LEARNING_PROGRESS = Object.freeze({
  TODO: 'todo',
  IN_PROGRESS: 'in_progress',
  DONE: 'done',
} as const);

export const LEARNING_PROGRESS_VALUES = Object.freeze([
  LEARNING_PROGRESS.TODO,
  LEARNING_PROGRESS.IN_PROGRESS,
  LEARNING_PROGRESS.DONE,
] as const);

export type LearningProgressValue = (typeof LEARNING_PROGRESS_VALUES)[number];

export const LEARNING_STATUS = Object.freeze({
  DRAFT: 'draft',
  PUBLISHED: 'published',
  ARCHIVED: 'archived',
} as const);

export const LEARNING_STATUS_VALUES = Object.freeze([
  LEARNING_STATUS.DRAFT,
  LEARNING_STATUS.PUBLISHED,
  LEARNING_STATUS.ARCHIVED,
] as const);

export type LearningStatusValue = (typeof LEARNING_STATUS_VALUES)[number];

export const LEARNING_DIFFICULTY_VALUES = Object.freeze(['easy', 'medium', 'hard'] as const);

export type LearningDifficultyValue = (typeof LEARNING_DIFFICULTY_VALUES)[number];

/**
 * An item key is the code folder it describes, relative to the repo's content root:
 * `core/throttle`, `linked-list/reverse/pointer`, `component-design`. Segments keep the
 * folder's case (`patterns/EventEmitter`).
 */
export const LEARNING_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\/[A-Za-z0-9][A-Za-z0-9_-]*)*$/;

/** A group key, e.g. `core`, `linked-list/palindrome`, `special`. */
export const LEARNING_GROUP_KEY_PATTERN = LEARNING_KEY_PATTERN;

export const LEARNING_LIMITS = Object.freeze({
  KEY_MAX: 200,
  TITLE_MAX: 200,
  SUMMARY_MAX: 1000,
  TAGS_MAX: 20,
  TAG_MAX: 40,
  SECTIONS_MAX: 40,
  SECTION_TITLE_MAX: 200,
  /** Longest approach note today is ~12 KB; leave room. */
  SECTION_BODY_MAX: 60_000,
  GROUPS_MAX: 100,
  GLOSSARY_MAX: 200,
  PRACTICE_STEPS_MAX: 50,
  EVIDENCE_MAX: 20,
  /** Longest problem statement in a solution file today is ~6.3 KB. */
  PROBLEM_MAX: 20_000,
  RELEASE_NOTES_MAX: 2000,
  CODE_REPORT_UNITS_MAX: 1000,
} as const);

/** Version of the release snapshot JSON; bump on a breaking change to `LearningReleaseSnapshot`. */
export const LEARNING_SNAPSHOT_SCHEMA_VERSION = 1;

/**
 * Workflow each site repo runs, through `workflow_dispatch`, after a release or rollback. A
 * workflow dispatch needs only Actions write access, so the token cannot push code.
 */
export const LEARNING_REBUILD_WORKFLOW = 'ci.yml';

/** Branch the rebuild runs on when `LEARNING_REBUILD_REF` is not set. */
export const LEARNING_REBUILD_DEFAULT_REF = 'main';

/**
 * Fields that hold a note's content. On a published item, an edit to any of them waits in
 * `pendingEdits` until an Operator applies it, so a half-finished edit never reaches a release.
 */
export const LEARNING_CONTENT_FIELDS = Object.freeze([
  'title',
  'summary',
  'problem',
  'tags',
  'sections',
  'difficulty',
  'complexity',
  'livesIn',
  'curriculum',
] as const);

export type LearningContentField = (typeof LEARNING_CONTENT_FIELDS)[number];

/** What an item revision records the earlier values of. */
export const LEARNING_REVISION_ACTIONS = Object.freeze({
  UPDATE: 'update',
  DELETE: 'delete',
  APPLY_EDITS: 'apply-edits',
  DISCARD_EDITS: 'discard-edits',
  IMPORT: 'import',
} as const);

export const LEARNING_REVISION_ACTION_VALUES = Object.freeze([
  LEARNING_REVISION_ACTIONS.UPDATE,
  LEARNING_REVISION_ACTIONS.DELETE,
  LEARNING_REVISION_ACTIONS.APPLY_EDITS,
  LEARNING_REVISION_ACTIONS.DISCARD_EDITS,
  LEARNING_REVISION_ACTIONS.IMPORT,
] as const);

export type LearningRevisionActionValue = (typeof LEARNING_REVISION_ACTION_VALUES)[number];

/** Newest revisions returned for one item. */
export const LEARNING_REVISIONS_PAGE = 50;

/**
 * CI may report code status only from these repositories and branches (GitHub OIDC claims
 * `repository` and `ref`). Architecture has no runnable code, so it has no entry.
 */
export const LEARNING_CI_SOURCES: Readonly<
  Record<string, { track: LearningTrackValue; refs: readonly string[] }>
> = Object.freeze({
  'RohanGau/js-fundamentals': {
    track: LEARNING_TRACKS.JS,
    refs: ['refs/heads/main', 'refs/heads/develop'],
  },
  'RohanGau/data-structure-and-algorithm': {
    track: LEARNING_TRACKS.DSA,
    refs: ['refs/heads/main', 'refs/heads/develop'],
  },
});

export const LEARNING_OIDC = Object.freeze({
  ISSUER: 'https://token.actions.githubusercontent.com',
  JWKS_URL: 'https://token.actions.githubusercontent.com/.well-known/jwks',
  DEFAULT_AUDIENCE: 'https://api.rohangautam.dev/learning',
} as const);

export const LEARNING_ERRORS = Object.freeze({
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  CODE_NOT_VERIFIED: 'CODE_NOT_VERIFIED',
  DUPLICATE_KEY: 'DUPLICATE_KEY',
  UNKNOWN_GROUP: 'UNKNOWN_GROUP',
  NOTHING_TO_RELEASE: 'NOTHING_TO_RELEASE',
  RELEASE_NOT_FOUND: 'RELEASE_NOT_FOUND',
  ORDER_MISMATCH: 'ORDER_MISMATCH',
  NO_PENDING_EDITS: 'NO_PENDING_EDITS',
} as const);

export interface MarkdownSection {
  title: string;
  body: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Splits a Markdown note on its `## ` headings, ignoring headings inside fenced code. The
 * first section has title '' and holds everything before the first heading (usually the
 * `# ` title). Only `## ` lines ending in `\n` split, so the split is lossless:
 * `joinMarkdownSections(splitMarkdownSections(md)) === md`.
 */
export function splitMarkdownSections(markdown: string): MarkdownSection[] {
  const sections: MarkdownSection[] = [{ title: '', body: '' }];
  let fence: string | null = null;
  for (const line of markdown.split(/(?<=\n)/)) {
    const text = line.endsWith('\n') ? line.slice(0, -1) : line;
    const fenceMatch = FENCE.exec(text);
    if (fenceMatch) {
      const [, marker = '', rest = ''] = fenceMatch;
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && !rest.trim())
        fence = null;
      sections[sections.length - 1]!.body += line;
      continue;
    }
    const heading = fence ? null : /^## ([^\r]*)$/.exec(text);
    if (heading && line.endsWith('\n')) {
      sections.push({ title: heading[1] ?? '', body: '' });
      continue;
    }
    sections[sections.length - 1]!.body += line;
  }
  return sections;
}

/** Inverse of `splitMarkdownSections`. Each titled section gets a `## title\n` line. */
export function joinMarkdownSections(sections: readonly MarkdownSection[]): string {
  return sections
    .map((s, i) => (i === 0 && s.title === '' ? s.body : `## ${s.title}\n${s.body}`))
    .join('');
}
