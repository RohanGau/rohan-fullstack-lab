/**
 * Builds the architecture track from frontend-architecture-lab, with the rules of its docs site
 * (`site/src/modules/content/{topics,tracker,roadmap}.ts`): `topics.ts` lists the 25 topics,
 * TRACKER gives title, "Lives in" and status, the roadmap gives the curriculum, and
 * `docs/topics/<slug>.md` is the working note. The curriculum is stored as plain text in
 * structured fields, not as the Markdown the site renders from it.
 */
import { splitMarkdownSections } from '@fullstack-lab/constants';
import type {
  LearningCurriculum,
  LearningGroup,
  LearningProgress,
  LearningPracticeStep,
} from '@fullstack-lab/types';
import type { ImportedItem, ImportSource, TrackImport } from './types';

export type TopicGroup = 'core' | 'special';
export interface TopicDef {
  slug: string;
  group: TopicGroup;
  tracker: string;
  roadmap: string;
}

export interface ArchitectureInput {
  /** Source of `site/src/modules/content/topics.ts`. */
  topicsSource: string;
  tracker: string;
  roadmap: string;
  /** `docs/topics/<slug>.md` by slug. */
  notes: Record<string, string>;
}

export const ARCHITECTURE_GROUPS: readonly LearningGroup[] = [
  { key: 'core', title: 'Core modules' },
  { key: 'special', title: 'Special topics' },
];

const STR = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`;
const unquote = (s: string): string =>
  s.startsWith('"') ? (JSON.parse(s) as string) : s.slice(1, -1).replace(/\\(.)/g, '$1');

/** Reads the `core(...)` and `special(...)` calls of the TOPICS list, in order. */
export function parseTopicDefs(source: string): TopicDef[] {
  const call = new RegExp(
    String.raw`\b(core|special)\(\s*(${STR})\s*,\s*(${STR})\s*,\s*(${STR}|\d+)\s*,?\s*\)`,
    'g'
  );
  const out: TopicDef[] = [];
  for (const m of source.matchAll(call)) {
    const [, group, slug, tracker, third] = m as unknown as [
      string,
      TopicGroup,
      string,
      string,
      string,
    ];
    out.push({
      slug: unquote(slug),
      group,
      tracker: unquote(tracker),
      roadmap: group === 'core' ? `Module ${third}` : `Special Topic: ${unquote(third)}`,
    });
  }
  return out;
}

export interface ArchTrackerRow {
  title: string;
  where: string;
  status: LearningProgress;
}

const STATUS: Record<string, LearningProgress> = {
  todo: 'todo',
  'in progress': 'in_progress',
  done: 'done',
};

function tableRows(md: string, heading: string): string[][] {
  const lines = md.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`TRACKER: missing "## ${heading}"`);
  const rows: string[][] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const cells = line
      .slice(1, line.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push(cells);
  }
  return rows.slice(1);
}

function toRow(title: string, where: string, cell: string): ArchTrackerRow {
  const key = Object.keys(STATUS).find((s) => cell === s || cell.startsWith(`${s} `));
  if (!key) throw new Error(`TRACKER: unknown status "${cell}" for "${title}"`);
  return { title, where, status: STATUS[key]! };
}

/** Core and special rows, same rule as the site's `parseTracker`. */
export function parseArchitectureTracker(md: string): ArchTrackerRow[] {
  const core = tableRows(md, 'Core modules').map(([, title = '', where = '', s = '']) =>
    toRow(title, where, s)
  );
  const special = tableRows(md, 'Special topics').map(([title = '', where = '', s = '']) =>
    toRow(title, where, s)
  );
  return [...core, ...special];
}

const SECTION = /^(Module \d+: .+|Special Topic: .+)$/;
export const ROADMAP_SUBHEADINGS = {
  overview: 'What This Topic Covers',
  glossary: 'Key Terminology Glossary',
  subTopics: 'Sub-Topics & Study Breakdown',
  practiceSteps: 'Hands-On Practice Task (On Your System)',
} as const;
type Part = keyof typeof ROADMAP_SUBHEADINGS;
const PART_OF = new Map<string, Part>(
  Object.entries(ROADMAP_SUBHEADINGS).map(([k, v]) => [v, k as Part])
);

export interface RoadmapSection {
  header: string;
  lines: string[];
}
export interface ModuleSummary {
  n: number;
  cells: [string, string, string, string];
}
export interface Roadmap {
  /** Non-empty lines before the first section: the intro and the overview table. */
  preamble: string[];
  sections: RoadmapSection[];
  modules: ModuleSummary[];
}

/** Splits on commas outside parentheses: "A, B (c, d), E" -> ["A", "B (c, d)", "E"]. */
export function splitTerms(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function parseRoadmap(text: string): Roadmap {
  const lines = text.split('\n').map((l) => l.trim());
  const preamble: string[] = [];
  const sections: RoadmapSection[] = [];
  for (const line of lines) {
    if (SECTION.test(line)) sections.push({ header: line, lines: [] });
    else if (sections.length) sections[sections.length - 1]!.lines.push(line);
    else if (line) preamble.push(line);
  }
  const modules: ModuleSummary[] = [];
  const head = lines.indexOf('Module #');
  if (head !== -1) {
    const cells = lines.slice(head + 4).filter(Boolean);
    for (let i = 0; i + 3 < cells.length; i += 4) {
      const m = /^Module (\d+)$/.exec(cells[i] ?? '');
      if (!m) break;
      modules.push({
        n: Number(m[1]),
        cells: [cells[i]!, cells[i + 1]!, cells[i + 2]!, cells[i + 3]!],
      });
    }
  }
  return { preamble, sections, modules };
}

/** "Label: text" with exactly one space after the colon, else no label. */
function labelled(item: string): { label: string; text: string } {
  const m = /^([^:]{1,100}): (\S.*)$/.exec(item);
  return m ? { label: m[1]!, text: m[2]! } : { label: '', text: item };
}
const unlabel = (label: string, text: string) => (label ? `${label}: ${text}` : text);

function findSection(roadmap: Roadmap, key: string): RoadmapSection | undefined {
  return roadmap.sections.find(
    (s) => s.header.startsWith(`${key}:`) || (key.startsWith('Special') && s.header.startsWith(key))
  );
}

/**
 * The curriculum for one topic. Throws when a line does not fit the structure, so nothing is
 * dropped silently.
 */
export function curriculumFor(
  roadmap: Roadmap,
  key: string
): { curriculum: LearningCurriculum; lines: string[] } | undefined {
  const section = findSection(roadmap, key);
  if (section) {
    const c: LearningCurriculum = {
      heading: section.header,
      source: 'section',
      overview: '',
      glossary: [],
      subTopics: [],
      practiceSteps: [],
    };
    const overview: string[] = [];
    let part: Part | undefined;
    for (const line of section.lines) {
      if (!line) continue;
      const next = PART_OF.get(line);
      if (next) {
        part = next;
        continue;
      }
      if (part === 'overview') {
        overview.push(line);
        continue;
      }
      if (!part || !line.startsWith('* ')) {
        throw new Error(`roadmap "${section.header}": unexpected line "${line.slice(0, 80)}"`);
      }
      const { label, text } = labelled(line.slice(2));
      if (part === 'glossary') {
        c.glossary.push(label ? { term: label, definition: text } : { term: text, definition: '' });
      } else if (part === 'subTopics') {
        c.subTopics.push({ title: label, detail: text });
      } else {
        c.practiceSteps.push({ title: label, detail: text, evidence: [], done: false });
      }
    }
    c.overview = overview.join('\n');
    return {
      curriculum: c,
      lines: [section.header, ...section.lines.filter(Boolean)],
    };
  }
  const n = /^Module (\d+)$/.exec(key)?.[1];
  const summary = n ? roadmap.modules.find((m) => m.n === Number(n)) : undefined;
  if (!summary) return undefined;
  const [label, title, terms, practice] = summary.cells;
  return {
    curriculum: {
      heading: `${label}: ${title}`,
      source: 'overview',
      overview: '',
      glossary: splitTerms(terms).map((term) => ({ term, definition: '' })),
      subTopics: [],
      practiceSteps: [{ title: '', detail: practice, evidence: [], done: false }],
    },
    lines: [...summary.cells],
  };
}

/** Rebuilds the roadmap lines a curriculum came from; verification compares them. */
export function curriculumLines(c: LearningCurriculum): string[] {
  if (c.source === 'overview') {
    const [label = '', title = ''] = c.heading.split(/: (.*)/s);
    return [
      label,
      title,
      c.glossary.map((g) => g.term).join(', '),
      ...c.practiceSteps.map((p) => unlabel(p.title, p.detail)),
    ];
  }
  const out = [c.heading];
  if (c.overview) out.push(ROADMAP_SUBHEADINGS.overview, ...c.overview.split('\n'));
  if (c.glossary.length) {
    out.push(ROADMAP_SUBHEADINGS.glossary);
    for (const g of c.glossary)
      out.push(`* ${unlabel(g.definition ? g.term : '', g.definition || g.term)}`);
  }
  if (c.subTopics.length) {
    out.push(ROADMAP_SUBHEADINGS.subTopics);
    for (const s of c.subTopics) out.push(`* ${unlabel(s.title, s.detail)}`);
  }
  if (c.practiceSteps.length) {
    out.push(ROADMAP_SUBHEADINGS.practiceSteps);
    for (const p of c.practiceSteps) out.push(`* ${unlabel(p.title, p.detail)}`);
  }
  return out;
}

/** Keeps evidence and done from steps an Operator already worked on, matched by text. */
export function keepPracticeProgress(
  imported: LearningPracticeStep[],
  existing: LearningPracticeStep[] | undefined
): LearningPracticeStep[] {
  if (!existing?.length) return imported;
  return imported.map((step) => {
    const old = existing.find((e) => e.title === step.title && e.detail === step.detail);
    return old ? { ...step, evidence: [...old.evidence], done: old.done } : step;
  });
}

export function parseArchitecture(input: ArchitectureInput): TrackImport {
  const topics = parseTopicDefs(input.topicsSource);
  if (!topics.length) throw new Error('topics.ts: no core(...) or special(...) entries found');
  const rows = parseArchitectureTracker(input.tracker);
  const roadmap = parseRoadmap(input.roadmap);

  const used = new Set<string>();
  const items: ImportedItem[] = [];
  const sources: Record<string, ImportSource> = {};
  const nextOrder: Record<string, number> = { core: 0, special: 0 };
  for (const t of topics) {
    const row = rows.find((r) => r.title === t.tracker);
    if (!row) throw new Error(`TRACKER: no row "${t.tracker}" (topics.ts, ${t.slug})`);
    used.add(row.title);
    const found = curriculumFor(roadmap, t.roadmap);
    if (!found) throw new Error(`roadmap: no section "${t.roadmap}" (${t.slug})`);
    const note = input.notes[t.slug] ?? '';
    const item: ImportedItem = {
      track: 'architecture',
      key: t.slug,
      title: row.title,
      group: t.group,
      order: nextOrder[t.group]!++,
      tags: [],
      sections: note ? splitMarkdownSections(note) : [],
      progress: row.status,
      curriculum: found.curriculum,
    };
    if (row.where) item.livesIn = row.where;
    items.push(item);
    sources[t.slug] = {
      note,
      noteFiles: note ? [`docs/topics/${t.slug}.md`] : [],
      problem: '',
      curriculumLines: found.lines,
    };
  }

  const unused = rows.filter((r) => !used.has(r.title)).map((r) => r.title);
  if (unused.length)
    throw new Error(`TRACKER rows without a topic in topics.ts: ${unused.join(', ')}`);

  const skipped = [
    `docs/curriculum/roadmap.txt: ${roadmap.preamble.length} intro and overview-table lines stay in git (course-level, not one topic)`,
    ...Object.keys(input.notes)
      .filter((slug) => !topics.some((t) => t.slug === slug))
      .map((slug) => `docs/topics/${slug}.md: no topic with this slug in topics.ts`),
  ];
  return { track: 'architecture', groups: [...ARCHITECTURE_GROUPS], items, sources, skipped };
}
