export type LearningTrackKey = 'js' | 'dsa' | 'architecture';
export type LearningProgress = 'todo' | 'in_progress' | 'done';
export type LearningStatus = 'draft' | 'published' | 'archived';
export type LearningDifficulty = 'easy' | 'medium' | 'hard';

/**
 * One `## ` section of a Markdown note. `title` is the heading text after `## ` ('' for the
 * part before the first heading, which holds the `# ` title), `body` is everything after the
 * heading line up to the next one. Joining sections reproduces the note byte for byte.
 */
export interface LearningSection {
  title: string;
  body: string;
}

export interface LearningGlossaryEntry {
  term: string;
  definition: string;
}

export interface LearningSubTopic {
  title: string;
  detail: string;
}

export interface LearningPracticeStep {
  /** Label before the colon, e.g. "Step 1 (Identify Architectural Drivers)"; '' if none. */
  title: string;
  detail: string;
  /** Links or short notes proving the step was done. */
  evidence: string[];
  done: boolean;
}

/** Architecture curriculum for one topic, from the roadmap. Text is plain, not Markdown. */
export interface LearningCurriculum {
  /** Roadmap heading, e.g. "Module 1: Browser Internals & Rendering Pipeline". */
  heading: string;
  /** `section`: a full roadmap section; `overview`: only the overview-table row exists. */
  source: 'section' | 'overview';
  overview: string;
  glossary: LearningGlossaryEntry[];
  subTopics: LearningSubTopic[];
  practiceSteps: LearningPracticeStep[];
}

export interface LearningComplexity {
  time?: string;
  space?: string;
}

/** What the repo's CI last reported for an item's code folder. */
export interface LearningCodeReport {
  present: boolean;
  testsPassing: boolean;
  commit: string;
  ref: string;
  reportedAt: Date | string;
}

export interface LearningItemBase {
  track: LearningTrackKey;
  /** Code folder relative to the repo's content root, e.g. `core/throttle`. Unique per track. */
  key: string;
  title: string;
  /** Key of one of the track's groups. */
  group: string;
  /** Position inside its group, from 0. */
  order: number;
  summary?: string;
  /**
   * Problem statement, as the playground extracts it from the solution file's leading comment.
   * Kept verbatim (indentation is significant for ASCII diagrams).
   */
  problem?: string;
  tags: string[];
  /** The item's Markdown note (JS/DSA approach, architecture topic note). */
  sections: LearningSection[];
  progress: LearningProgress;
  status: LearningStatus;
  difficulty?: LearningDifficulty;
  complexity?: LearningComplexity;
  livesIn?: string;
  curriculum?: LearningCurriculum;
  /**
   * Imported content nobody has checked yet. Releases show such an item as in progress at most,
   * even when `progress` is done, until an Operator clears the flag.
   */
  needsReview?: boolean;
}

/** The note fields of an item (`LEARNING_CONTENT_FIELDS`). */
export type LearningItemContent = Pick<
  LearningItemBase,
  | 'title'
  | 'summary'
  | 'problem'
  | 'tags'
  | 'sections'
  | 'difficulty'
  | 'complexity'
  | 'livesIn'
  | 'curriculum'
>;

/**
 * Unfinished edits of a published item: the new value of each changed content field, `null`
 * to clear an optional one. Releases keep using the item's own fields until the edits are
 * applied (`POST /learning/items/:id/edits/apply`).
 */
export type LearningPendingEdits = {
  [K in keyof LearningItemContent]?: LearningItemContent[K] | null;
};

export interface LearningItemDto extends LearningItemBase {
  id: string;
  version: number;
  codeReport?: LearningCodeReport;
  pendingEdits?: LearningPendingEdits;
  pendingEditsAt?: Date | string;
  pendingEditsBy?: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/** Body of POST /learning/items. */
export type LearningItemCreateInput = Omit<
  LearningItemBase,
  'order' | 'tags' | 'sections' | 'progress' | 'status'
> &
  Partial<Pick<LearningItemBase, 'order' | 'tags' | 'sections' | 'progress' | 'status'>>;

/**
 * Body of PUT /learning/items/:id; `version` must equal the stored version. On a published item,
 * content fields go to `pendingEdits`; group, order, progress, status and needsReview apply now.
 */
export type LearningItemUpdateInput = Partial<Omit<LearningItemBase, 'track' | 'key'>> & {
  version: number;
};

/** Body of POST /learning/items/:id/edits/apply. */
export interface LearningApplyEditsInput {
  version: number;
}

/** Earlier values of an item, kept when an edit, apply, discard, import or delete replaces them. */
export interface LearningItemRevisionDto {
  id: string;
  itemId: string;
  track: LearningTrackKey;
  key: string;
  action: 'update' | 'delete' | 'apply-edits' | 'discard-edits' | 'import';
  /** Item version the values belonged to. */
  version: number;
  /** Field → value before the change (`pendingEdits` for edits that were replaced or discarded). */
  before: Record<string, unknown>;
  by: string;
  at: Date | string;
}

export interface LearningGroup {
  key: string;
  title: string;
}

export interface LearningTrackDto {
  id: string;
  key: LearningTrackKey;
  title: string;
  description: string;
  repository: string;
  groups: LearningGroup[];
  /** Release the sites build from; null before the first release. */
  currentRelease: number | null;
  latestRelease: number;
  /** Bumped by every item or order change in the track. */
  version: number;
  updatedAt: Date | string;
}

/** Public, unauthenticated view of a track. */
export type LearningTrackPublicDto = Pick<
  LearningTrackDto,
  'key' | 'title' | 'description' | 'currentRelease'
>;

/**
 * Body of PUT /learning/tracks/:track/order: every group of the track in display order, each
 * with the ids of all its items in display order. `version` is the track version the
 * Operator saw; any item or order change since answers 409.
 */
export interface LearningReorderInput {
  version: number;
  groups: (LearningGroup & { items: string[] })[];
}

/** One item as it appears in a release: published content only, no CI or editing state. */
export type LearningReleaseItem = Omit<LearningItemBase, 'track' | 'status' | 'needsReview'>;

/** The JSON written to R2 for a release and read by the sites at build time. */
export interface LearningReleaseSnapshot {
  schemaVersion: number;
  track: LearningTrackKey;
  number: number;
  title: string;
  description: string;
  createdAt: string;
  groups: (LearningGroup & { items: LearningReleaseItem[] })[];
}

/** Item keys that differ from the release the sites build from now. */
export interface LearningReleaseChanges {
  added: string[];
  removed: string[];
  changed: string[];
  /** A group was added, removed, renamed or moved. */
  groups: boolean;
}

export type LearningRebuildResult = 'dispatched' | 'skipped' | 'failed';

export interface LearningReleaseDto {
  id: string;
  track: LearningTrackKey;
  number: number;
  objectKey: string;
  checksum: string;
  itemCount: number;
  changes: LearningReleaseChanges;
  notes?: string;
  createdBy: string;
  createdAt: Date | string;
  /** True when the track's sites build from this release. */
  current: boolean;
}

/** Body of POST /learning/tracks/:track/releases. */
export interface LearningReleaseCreateInput {
  notes?: string;
  /** Track version the Operator previewed; 409 if items or order changed since. */
  trackVersion?: number;
}

export interface LearningReleaseResultDto {
  release: LearningReleaseDto;
  rebuild: LearningRebuildResult;
}

/** Preview of what a new release would change, compared with the current one. */
export interface LearningReleasePreviewDto {
  track: LearningTrackKey;
  basedOn: number | null;
  trackVersion: number;
  itemCount: number;
  changes: LearningReleaseChanges;
  /** Published items with unfinished edits; the release keeps their earlier content. */
  pendingEdits: string[];
  /** Published items not reviewed yet; the release shows them as in progress at most. */
  needsReview: string[];
}

/** Body of POST /learning/ci/code-report, sent by a repo's CI with a GitHub OIDC token. */
export interface LearningCodeReportInput {
  commit: string;
  units: { key: string; testsPassing: boolean }[];
}

export interface LearningCodeReportResultDto {
  track: LearningTrackKey;
  updated: number;
  missing: string[];
  unknown: string[];
}
