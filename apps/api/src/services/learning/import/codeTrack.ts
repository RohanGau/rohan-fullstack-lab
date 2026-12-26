/**
 * Builds the js and dsa tracks from a repo checkout, with the same rules as the shared
 * playground shell (`playground/shell/{unit,tracker,doc}.ts` in both repos): a unit is a folder
 * with source files directly in it, the TRACKER row gives its title, status and order, and the
 * problem statement is the main file's leading comment.
 */
import { splitMarkdownSections } from '@fullstack-lab/constants';
import type { LearningComplexity, LearningGroup, LearningProgress } from '@fullstack-lab/types';
import type { ImportedItem, ImportSource, TrackImport } from './types';

export interface CodeTrackInput {
  track: 'js' | 'dsa';
  /** Content root as TRACKER writes it, e.g. `src/` or `problems/`. */
  root: string;
  tracker: string;
  /** Every `.ts`, `.js` and `.md` file under the content root, keyed by path relative to it. */
  files: Record<string, string>;
}

interface TrackerRow {
  title: string;
  status?: string;
  order: number;
}

const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const isTestFile = (p: string) => /\.test\.(ts|js)$/.test(p);
const isDemoFile = (p: string) => /\.demo\.(ts|js)$/.test(p);
const isSource = (p: string) => /\.(ts|js)$/.test(p) && !p.endsWith('.d.ts');

/** Same rule as `parseTracker` in the playground shell and `scripts/gate.mjs`. */
export function parseCodeTracker(markdown: string, root: string): Record<string, TrackerRow> {
  const out: Record<string, TrackerRow> = {};
  let order = 0;
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    const folder = /^`([^`]+)`$/.exec(cells[2] ?? '')?.[1];
    if (!folder || !folder.startsWith(root)) continue;
    const id = folder.slice(root.length).replace(/\/$/, '');
    if (out[id]) continue;
    out[id] = { title: cells[1] || id, status: cells[3], order: order++ };
  }
  return out;
}

/** done/solved are finished; wip and a folder missing from TRACKER count as wip (gate.mjs). */
export function progressOf(status: string | undefined): LearningProgress {
  return status === 'done' || status === 'solved' ? 'done' : 'in_progress';
}

function pickMain(folder: string, sources: string[]): string {
  const plain = sources.filter((p) => !isTestFile(p) && !isDemoFile(p));
  const name = baseOf(folder);
  for (const r of [`${name}.ts`, 'index.ts', `${name}.js`, 'index.js']) {
    const hit = plain.find((p) => baseOf(p) === r);
    if (hit) return hit;
  }
  return plain.find((p) => p.endsWith('.ts')) ?? plain[0] ?? sources[0]!;
}

const stripBlock = (block: string): string =>
  block
    .replace(/^\s*\/\*\*?/, '')
    .replace(/\*\/\s*$/, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\* ?/, ''))
    .join('\n')
    .replace(/^\n+/, '')
    .trimEnd();

const stripLineRun = (lines: string[]): string =>
  lines
    .map((l) => l.replace(/^\s*\/\/ ?/, ''))
    .join('\n')
    .trim();

const isComment = (l: string | undefined) => l !== undefined && l.trimStart().startsWith('//');
const isBlank = (l: string | undefined) => l !== undefined && l.trim() === '';

/** The leading doc block of a source file, as `extractDoc(src).problem` in the shell. */
export function extractProblem(src: string): string {
  const lines = src.split('\n');
  let i = 0;
  while (isBlank(lines[i])) i++;
  if (lines[i]?.trimStart().startsWith('/*')) {
    let j = i;
    while (j < lines.length && !lines[j]!.includes('*/')) j++;
    return stripBlock(lines.slice(i, j + 1).join('\n'));
  }
  if (isComment(lines[i])) {
    let j = i;
    while (isComment(lines[j]) || isBlank(lines[j])) j++;
    return stripLineRun(lines.slice(i, j));
  }
  return '';
}

/**
 * Time and space from a "Complexity" section, written as "**Time ...: `O(n)`**" in the DSA
 * notes. Best effort: an item without a match keeps no complexity.
 */
export function complexityOf(note: string): LearningComplexity | undefined {
  const section = splitMarkdownSections(note).find((s) => /complexity/i.test(s.title));
  if (!section) return undefined;
  const find = (label: string) =>
    new RegExp(`\\*\\*\\s*${label}(?: complexity)?\\s*:?\\s*\`([^\`]+)\``, 'i').exec(
      section.body
    )?.[1];
  const time = find('Time');
  const space = find('Space');
  if (!time && !space) return undefined;
  return { ...(time ? { time } : {}), ...(space ? { space } : {}) };
}

export function parseCodeTrack(input: CodeTrackInput): TrackImport {
  const tracker = parseCodeTracker(input.tracker, input.root);
  const byFolder = new Map<string, string[]>();
  for (const f of Object.keys(input.files)) {
    const dir = dirOf(f);
    if (!dir) continue;
    let list = byFolder.get(dir);
    if (!list) byFolder.set(dir, (list = []));
    list.push(f);
  }

  const skipped: string[] = [];
  const units: { id: string; group: string; main: string; notes: string[] }[] = [];
  for (const [id, all] of byFolder) {
    const notes = all.filter((p) => p.endsWith('.md')).sort();
    const rank = (p: string) =>
      (p.endsWith('.js') ? 4 : 0) + (isTestFile(p) ? 2 : isDemoFile(p) ? 1 : 0);
    const sources = all.filter(isSource).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    if (!sources.some((p) => !isTestFile(p) && !isDemoFile(p))) {
      for (const n of notes) skipped.push(`${input.root}${n}: no code in its folder, not a unit`);
      continue;
    }
    units.push({
      id,
      group: id.includes('/') ? dirOf(id) : id,
      main: pickMain(id, sources),
      notes,
    });
  }
  const orderOf = (id: string) => tracker[id]?.order ?? Number.MAX_SAFE_INTEGER;
  units.sort((a, b) => orderOf(a.id) - orderOf(b.id) || a.id.localeCompare(b.id));

  for (const id of Object.keys(tracker)) {
    if (!byFolder.has(id) || !units.some((u) => u.id === id)) {
      skipped.push(`${input.root}${id}: TRACKER row without a code folder`);
    }
  }

  const groups: LearningGroup[] = [];
  const nextOrder = new Map<string, number>();
  const items: ImportedItem[] = [];
  const sources: Record<string, ImportSource> = {};
  for (const u of units) {
    if (!nextOrder.has(u.group)) {
      groups.push({ key: u.group, title: u.group });
      nextOrder.set(u.group, 0);
    }
    const order = nextOrder.get(u.group)!;
    nextOrder.set(u.group, order + 1);

    const note = u.notes.map((n) => input.files[n]!).join('\n');
    const problem = extractProblem(input.files[u.main]!);
    const row = tracker[u.id];
    const item: ImportedItem = {
      track: input.track,
      key: u.id,
      title: row?.title ?? baseOf(u.id),
      group: u.group,
      order,
      tags: [],
      sections: note ? splitMarkdownSections(note) : [],
      progress: progressOf(row?.status),
    };
    if (problem) item.problem = problem;
    if (input.track === 'dsa') {
      const complexity = complexityOf(note);
      if (complexity) item.complexity = complexity;
    }
    items.push(item);
    sources[u.id] = { note, noteFiles: u.notes, problem };
  }

  return { track: input.track, groups, items, sources, skipped };
}
