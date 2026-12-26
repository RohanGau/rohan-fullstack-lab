import { describe, expect, it } from 'vitest';
import { LEARNING_KEY_PATTERN, joinMarkdownSections, splitMarkdownSections } from '../src/learning';

describe('splitMarkdownSections', () => {
  it('splits on ## headings and keeps the preamble as an untitled section', () => {
    const md = '# Throttle\n\nIntro.\n\n## 1. Pitch\nFast.\n\n## 2. Code\nSee below.\n';
    expect(splitMarkdownSections(md)).toEqual([
      { title: '', body: '# Throttle\n\nIntro.\n\n' },
      { title: '1. Pitch', body: 'Fast.\n\n' },
      { title: '2. Code', body: 'See below.\n' },
    ]);
  });

  it('ignores ## lines inside fenced code, including longer and tilde fences', () => {
    const md =
      '## A\n````ts\n## not a heading\n```\n## still code\n````\n~~~\n## tilde\n~~~\n## B\nend';
    const sections = splitMarkdownSections(md);
    expect(sections.map((s) => s.title)).toEqual(['', 'A', 'B']);
    expect(sections[1]?.body).toContain('## still code');
    expect(sections[1]?.body).toContain('## tilde');
  });

  it.each([
    ['empty', ''],
    ['no trailing newline', '## Only\nbody'],
    ['heading at end', 'text\n## Last'],
    ['### is not split', '# T\n### Sub\nx\n'],
    ['CRLF line endings stay in the body', '# T\r\n## H\r\nbody\r\n'],
    ['unclosed fence', '```\n## inside\n'],
    ['blank heading', '## \nx\n'],
  ])('round-trips %s byte for byte', (_name, md) => {
    expect(joinMarkdownSections(splitMarkdownSections(md))).toBe(md);
  });
});

describe('LEARNING_KEY_PATTERN', () => {
  it.each(['core/throttle', 'patterns/EventEmitter', 'arrays', 'linked-list/reverse/pointer'])(
    'accepts %s',
    (key) => expect(LEARNING_KEY_PATTERN.test(key)).toBe(true)
  );

  it.each(['', '/core', 'core/', 'core//x', '../etc', 'a b', '-x'])('rejects %s', (key) =>
    expect(LEARNING_KEY_PATTERN.test(key)).toBe(false)
  );
});
