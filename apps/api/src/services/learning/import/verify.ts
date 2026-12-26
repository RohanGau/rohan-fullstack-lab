import { joinMarkdownSections } from '@fullstack-lab/constants';
import type { LearningItemBase } from '@fullstack-lab/types';
import { learningItemCreateSchema } from '../../../validation/learning';
import { curriculumLines } from './architecture';
import type { TrackImport } from './types';

type StoredItem = Pick<
  LearningItemBase,
  'key' | 'title' | 'group' | 'order' | 'progress' | 'sections' | 'problem' | 'curriculum'
>;

/** Every way an imported item breaks the API's own input rules (limits, key patterns). */
export function validateImport(imp: TrackImport): string[] {
  const problems: string[] = [];
  for (const item of imp.items) {
    const { error } = learningItemCreateSchema.validate(item, { abortEarly: false });
    for (const d of error?.details ?? []) problems.push(`${imp.track}/${item.key}: ${d.message}`);
  }
  return problems;
}

/**
 * Compares stored items with the import: same set of keys, same title, group, order and
 * progress, and every text field rebuilds its source byte for byte (notes and problem
 * statements) or line for line (roadmap curriculum). Returns one line per difference.
 */
export function verifyImport(imp: TrackImport, stored: StoredItem[]): string[] {
  const out: string[] = [];
  const at = (key: string, what: string) => out.push(`${imp.track}/${key}: ${what}`);
  const byKey = new Map(stored.map((s) => [s.key, s]));
  for (const item of imp.items) {
    const s = byKey.get(item.key);
    if (!s) {
      at(item.key, 'missing');
      continue;
    }
    for (const f of ['title', 'group', 'order', 'progress'] as const) {
      if (s[f] !== item[f])
        at(item.key, `${f} is ${JSON.stringify(s[f])}, source says ${JSON.stringify(item[f])}`);
    }
    const src = imp.sources[item.key]!;
    if (joinMarkdownSections(s.sections ?? []) !== src.note) {
      at(item.key, `note does not rebuild ${src.noteFiles.join(' + ') || '(none)'}`);
    }
    if ((s.problem ?? '') !== src.problem)
      at(item.key, 'problem statement differs from the source file');
    if (src.curriculumLines) {
      const rebuilt = s.curriculum ? curriculumLines(s.curriculum) : [];
      if (JSON.stringify(rebuilt) !== JSON.stringify(src.curriculumLines)) {
        const i = rebuilt.findIndex((l, n) => l !== src.curriculumLines![n]);
        at(
          item.key,
          `curriculum does not rebuild the roadmap (line ${i === -1 ? rebuilt.length : i}: ${JSON.stringify(
            (src.curriculumLines[i === -1 ? rebuilt.length : i] ?? '').slice(0, 60)
          )})`
        );
      }
    }
  }
  return out;
}
