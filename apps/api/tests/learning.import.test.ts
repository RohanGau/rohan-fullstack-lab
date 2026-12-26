/**
 * The learning importer (ADR-0005, step 3): parsers mirror the sites' own rules, every field
 * rebuilds its source, and applying twice changes nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDb, startTestDb, stopTestDb } from './helpers/db';
import LearningItem from '../src/models/LearningItem';
import LearningItemRevision from '../src/models/LearningItemRevision';
import LearningTrack from '../src/models/LearningTrack';
import { ensureLearningTracks } from '../src/services/learning/tracks';
import { TrackAlreadyReleasedError, applyImport } from '../src/services/learning/import/apply';
import { parseArchitecture, parseTopicDefs } from '../src/services/learning/import/architecture';
import { complexityOf, parseCodeTrack } from '../src/services/learning/import/codeTrack';
import { validateImport, verifyImport } from '../src/services/learning/import/verify';

const JS_TRACKER = `| Topic | Folder | Status | Notes |
| --- | --- | --- | --- |
| throttle | \`src/core/throttle\` | done | |
| arrayMap | \`src/polyfills/arrayMap\` | done | |
| poll | \`src/core/poll\` | wip | WS4 |
| gone | \`src/core/gone\` | done | |
`;

const jsFiles = () => ({
  'core/throttle/throttle.ts':
    '/**\n * Throttle a function.\n *\n *   t=0 ---- t=100\n */\nexport {};\n',
  'core/throttle/throttle.test.ts': '',
  'core/throttle/approach.md': '# throttle\n\nIntro.\n\n## 1. What it is\n\nA limiter.\n',
  'core/poll/poll.ts': 'export {};\n',
  'core/poll/poll.demo.ts': '',
  'core/untracked/untracked.ts': '// Untracked topic.\nexport {};\n',
  'polyfills/arrayMap/arrayMap.ts': 'export {};\n',
  'polyfills/notes-only/readme.md': '# not a unit\n',
});

const js = () =>
  parseCodeTrack({ track: 'js', root: 'src/', tracker: JS_TRACKER, files: jsFiles() });

describe('parseCodeTrack', () => {
  it('builds units, groups and order the way the playground does', () => {
    const imp = js();
    expect(imp.groups).toEqual([
      { key: 'core', title: 'core' },
      { key: 'polyfills', title: 'polyfills' },
    ]);
    expect(imp.items.map((i) => [i.key, i.group, i.order, i.title, i.progress])).toEqual([
      ['core/throttle', 'core', 0, 'throttle', 'done'],
      ['polyfills/arrayMap', 'polyfills', 0, 'arrayMap', 'done'],
      ['core/poll', 'core', 1, 'poll', 'in_progress'],
      // Not in TRACKER: last, titled by folder, and wip by the gate's rule.
      ['core/untracked', 'core', 2, 'untracked', 'in_progress'],
    ]);
    expect(imp.skipped).toEqual([
      'src/polyfills/notes-only/readme.md: no code in its folder, not a unit',
      'src/core/gone: TRACKER row without a code folder',
    ]);
  });

  it('keeps the problem statement verbatim and the note losslessly', () => {
    const throttle = js().items[0]!;
    expect(throttle.problem).toBe('Throttle a function.\n\n  t=0 ---- t=100');
    expect(throttle.sections).toEqual([
      { title: '', body: '# throttle\n\nIntro.\n\n' },
      { title: '1. What it is', body: '\nA limiter.\n' },
    ]);
    expect(js().items[3]!.problem).toBe('Untracked topic.');
  });

  it('joins several notes in one folder in file-name order', () => {
    const imp = parseCodeTrack({
      track: 'dsa',
      root: 'problems/',
      tracker: '| Rev | `problems/rev` | solved | |\n',
      files: {
        'rev/rev.ts': 'export {};\n',
        'rev/b-approach.md': '# B\n',
        'rev/a-approach.md':
          '# A\n\n## 4. Complexity\n\n- **Time Complexity: `O(n)`** ok\n- **Space `O(1)`**\n',
      },
    });
    expect(imp.sources.rev!.noteFiles).toEqual(['rev/a-approach.md', 'rev/b-approach.md']);
    expect(imp.items[0]!.complexity).toEqual({ time: 'O(n)', space: 'O(1)' });
    expect(verifyImport(imp, imp.items)).toEqual([]);
  });

  it('finds no complexity without a Complexity section', () => {
    expect(complexityOf('# x\n\n## Pitch\n\n**Time `O(1)`**\n')).toBeUndefined();
  });
});

const TOPICS_TS = `
const core = (slug: string, tracker: string, n: number): TopicDef => ({ slug });
export const TOPICS = [
  core('browser-internals', 'Browser internals', 1),
  core('component-design', 'Component design', 2),
  special(
    'pragmatic',
    'Pragmatic architecture ("just enough")',
    "Pragmatic Software Architecture"
  ),
];`;

const ARCH_TRACKER = `# Tracker

## Core modules

| # | Topic | Lives in | Status |
| - | ----- | -------- | ------ |
| 1 | Browser internals | \`apps/web\` | todo |
| 2 | Component design | \`apps/admin-panel\` | done |

## Special topics

| Topic | Lives in | Status |
| ----- | -------- | ------ |
| Pragmatic architecture ("just enough") | \`docs/\` here | in progress ([note](topics/pragmatic.md)) |
`;

const ROADMAP = `Frontend Architecture
Module #
Topic
Key terms
Practice
	Module 2
	Component Design
	Atomic Design, Compound Components (slots, context)
	Refactor a component.

Module 1: Browser Internals
What This Topic Covers
How pixels get drawn.
Second paragraph.
Key Terminology Glossary
* Critical Rendering Path: the steps to first paint.
* Reflow
Hands-On Practice Task (On Your System)
* Step 1 (Trace): record a trace.

Special Topic: Pragmatic Software Architecture ("Just Enough")
Sub-Topics & Study Breakdown
* Drivers: what matters most.
`;

const arch = (over: Partial<Parameters<typeof parseArchitecture>[0]> = {}) =>
  parseArchitecture({
    topicsSource: TOPICS_TS,
    tracker: ARCH_TRACKER,
    roadmap: ROADMAP,
    notes: { pragmatic: '# Pragmatic\n\n## Goal\n\nShip.\n', stray: '# x\n' },
    ...over,
  });

describe('parseArchitecture', () => {
  it('reads topics.ts calls, including multi-line ones and both quote styles', () => {
    expect(parseTopicDefs(TOPICS_TS).map((t) => [t.slug, t.group, t.roadmap])).toEqual([
      ['browser-internals', 'core', 'Module 1'],
      ['component-design', 'core', 'Module 2'],
      ['pragmatic', 'special', 'Special Topic: Pragmatic Software Architecture'],
    ]);
  });

  it('turns roadmap sections and overview rows into structured curriculum', () => {
    const imp = arch();
    const [browser, component, pragmatic] = imp.items;
    expect(browser!.curriculum).toEqual({
      heading: 'Module 1: Browser Internals',
      source: 'section',
      overview: 'How pixels get drawn.\nSecond paragraph.',
      glossary: [
        { term: 'Critical Rendering Path', definition: 'the steps to first paint.' },
        { term: 'Reflow', definition: '' },
      ],
      subTopics: [],
      practiceSteps: [
        { title: 'Step 1 (Trace)', detail: 'record a trace.', evidence: [], done: false },
      ],
    });
    expect(component!.curriculum).toMatchObject({
      heading: 'Module 2: Component Design',
      source: 'overview',
      glossary: [{ term: 'Atomic Design' }, { term: 'Compound Components (slots, context)' }],
    });
    expect(pragmatic).toMatchObject({
      group: 'special',
      order: 0,
      progress: 'in_progress',
      livesIn: '`docs/` here',
    });
    expect(component!.progress).toBe('done');
    expect(verifyImport(imp, imp.items)).toEqual([]);
    expect(imp.skipped).toContain('docs/topics/stray.md: no topic with this slug in topics.ts');
  });

  it('fails on a roadmap line it cannot place, instead of dropping it', () => {
    expect(() => arch({ roadmap: ROADMAP.replace('* Reflow', 'Reflow without a bullet') })).toThrow(
      /unexpected line "Reflow without a bullet"/
    );
  });

  it('fails when TRACKER and topics.ts drift apart', () => {
    expect(() => arch({ tracker: ARCH_TRACKER.replace('Component design', 'Components') })).toThrow(
      /no row "Component design"/
    );
  });
});

describe('verifyImport and validateImport', () => {
  it('reports a stored item that lost text', () => {
    const imp = js();
    const stored = imp.items.map((i) => ({ ...i, sections: i.sections.slice(0, 1) }));
    stored[1] = { ...stored[1]!, problem: 'changed' };
    expect(verifyImport(imp, stored.slice(0, 3))).toEqual([
      'js/core/throttle: note does not rebuild core/throttle/approach.md',
      'js/polyfills/arrayMap: problem statement differs from the source file',
      'js/core/untracked: missing',
    ]);
  });

  it('reports an item the API would refuse', () => {
    const imp = js();
    imp.items[0]!.key = 'bad key';
    expect(validateImport(imp)).toEqual([expect.stringMatching(/^js\/bad key: "key"/)]);
  });
});

describe('applyImport', () => {
  beforeAll(startTestDb, 60000);
  beforeEach(async () => {
    await clearTestDb();
    await ensureLearningTracks();
  });
  afterAll(stopTestDb);

  const stored = (track: string) => LearningItem.find({ track }).sort({ key: 1 }).lean();

  it('writes nothing on a dry run', async () => {
    const s = await applyImport(js(), { dryRun: true });
    expect(s.created).toHaveLength(4);
    expect(await LearningItem.countDocuments()).toBe(0);
    expect((await LearningTrack.findOne({ key: 'js' }).lean())!.version).toBe(0);
  });

  it('creates published items flagged for review, verifies them, and changes nothing the second time', async () => {
    const imp = js();
    const first = await applyImport(imp, { dryRun: false });
    expect(first).toMatchObject({ updated: [], unchanged: 0, groupsChanged: true });
    expect(verifyImport(imp, await stored('js'))).toEqual([]);
    const items = await stored('js');
    expect(items.every((i) => i.status === 'published' && i.version === 1 && i.needsReview)).toBe(
      true
    );
    const track = (await LearningTrack.findOne({ key: 'js' }).lean())!;
    expect(track.groups.map((g) => g.key)).toEqual(['core', 'polyfills']);
    expect(track.version).toBe(1);

    const again = await applyImport(js(), { dryRun: false });
    expect(again).toEqual({
      created: [],
      updated: [],
      unchanged: 4,
      extra: [],
      groupsChanged: false,
      released: 0,
    });
    expect((await LearningTrack.findOne({ key: 'js' }).lean())!.version).toBe(1);
  });

  it('updates changed items once, and keeps what only the database has', async () => {
    await applyImport(js(), { dryRun: false });
    await LearningItem.updateOne(
      { track: 'js', key: 'core/poll' },
      { status: 'draft', tags: ['async'], difficulty: 'easy', needsReview: false }
    );
    await LearningItem.create({
      track: 'js',
      key: 'core/extra',
      title: 'Extra',
      group: 'admin-only',
      order: 0,
    });
    await LearningTrack.updateOne(
      { key: 'js' },
      { $push: { groups: { key: 'admin-only', title: 'Admin only' } } }
    );

    const files = jsFiles();
    const imp = parseCodeTrack({
      track: 'js',
      root: 'src/',
      tracker: JS_TRACKER.replace('| wip | WS4 |', '| done | |'),
      files: { ...files, 'core/poll/approach.md': '# poll\n' },
    });
    const s = await applyImport(imp, { dryRun: false });
    expect(s).toMatchObject({ updated: ['core/poll'], unchanged: 3, extra: ['core/extra'] });

    const poll = (await LearningItem.findOne({ track: 'js', key: 'core/poll' }).lean())!;
    expect(poll).toMatchObject({
      version: 2,
      progress: 'done',
      status: 'draft',
      tags: ['async'],
      difficulty: 'easy',
      needsReview: true,
    });
    expect(poll.sections).toEqual([{ title: '', body: '# poll\n' }]);
    const revision = (await LearningItemRevision.findOne({ key: 'core/poll' }).lean())!;
    expect(revision).toMatchObject({ action: 'import', version: 1, by: 'import' });
    expect(revision.before).toMatchObject({ progress: 'in_progress', sections: [] });
    const track = (await LearningTrack.findOne({ key: 'js' }).lean())!;
    expect(track.groups.map((g) => g.key)).toEqual(['core', 'polyfills', 'admin-only']);
  });

  it('keeps practice-step evidence and done when the step text is unchanged', async () => {
    const imp = arch();
    await applyImport(imp, { dryRun: false });
    await LearningItem.updateOne(
      { track: 'architecture', key: 'browser-internals' },
      {
        $set: {
          'curriculum.practiceSteps.0.evidence': ['https://example.com/trace'],
          'curriculum.practiceSteps.0.done': true,
        },
      }
    );
    const again = await applyImport(arch(), { dryRun: false });
    expect(again.unchanged).toBe(3);
    const item = (await LearningItem.findOne({ key: 'browser-internals' }).lean())!;
    expect(item.curriculum!.practiceSteps[0]).toMatchObject({
      evidence: ['https://example.com/trace'],
      done: true,
    });
    expect(verifyImport(imp, await stored('architecture'))).toEqual([]);
  });

  it('refuses to write over a released track unless forced', async () => {
    await applyImport(js(), { dryRun: false });
    await LearningTrack.updateOne({ key: 'js' }, { $set: { latestRelease: 2, currentRelease: 2 } });
    await LearningItem.updateOne(
      { key: 'core/throttle' },
      { $set: { title: 'Edited in admin', pendingEdits: { title: 'Pending in admin' } } }
    );

    await expect(applyImport(js(), { dryRun: false })).rejects.toBeInstanceOf(
      TrackAlreadyReleasedError
    );
    expect((await LearningItem.findOne({ key: 'core/throttle' }).lean())!.title).toBe(
      'Edited in admin'
    );
    expect(await applyImport(js(), { dryRun: true })).toMatchObject({
      updated: ['core/throttle'],
      released: 2,
    });

    await applyImport(js(), { dryRun: false, force: true });
    const forced = (await LearningItem.findOne({ key: 'core/throttle' }).lean())!;
    expect(forced.title).toBe('throttle');
    // A later Apply must not undo the import, so the pending edit goes to history.
    expect(forced.pendingEdits).toBeUndefined();
    expect(
      (await LearningItemRevision.findOne({ key: 'core/throttle' }).lean())!.before
    ).toMatchObject({ title: 'Edited in admin', pendingEdits: { title: 'Pending in admin' } });
  });
});
