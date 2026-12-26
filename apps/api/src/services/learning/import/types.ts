import type { LearningGroup, LearningItemBase, LearningTrackKey } from '@fullstack-lab/types';

/** An item as the importer builds it from a repo. Status is decided when it is written. */
export type ImportedItem = Omit<LearningItemBase, 'status'>;

/**
 * The original text each imported field came from. Verification rebuilds every field from the
 * stored item and compares it with these, so a parser or storage loss fails the import.
 */
export interface ImportSource {
  /** Every note of the item, concatenated in file-name order with one '\n' between files. */
  note: string;
  noteFiles: string[];
  /** The problem statement exactly as the playground extracts it ('' when there is none). */
  problem: string;
  /** Architecture: the roadmap lines the curriculum came from (non-empty, trimmed). */
  curriculumLines?: string[];
}

export interface TrackImport {
  track: LearningTrackKey;
  groups: LearningGroup[];
  items: ImportedItem[];
  sources: Record<string, ImportSource>;
  /** Content the importer leaves in git on purpose, with the reason. */
  skipped: string[];
}
