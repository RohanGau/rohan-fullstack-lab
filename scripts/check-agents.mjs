#!/usr/bin/env node
// Validates the agent context: skills against the Agent Skills spec (agentskills.io),
// required memory files, the .claude/skills symlink, and relative Markdown links.
// Also: every ADR is indexed in TRACKER, and TRACKER's "Decisions" section links the sibling repos' ADRs.
// Zero dependencies. Exit code 1 on any error.
// This file is byte-identical in js-fundamentals, data-structure-and-algorithm and frontend-architecture-lab
// (enforced by frontend-architecture-lab/scripts/check-consistency.mjs). Repo-specific checks go in
// scripts/check-agents.local.mjs, never here.
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const fail = (file, msg) => errors.push(`${relative(root, file) || file}: ${msg}`);

// Repo-specific additions: { required: string[], check(ctx): void | Promise<void> }.
const localFile = join(root, 'scripts/check-agents.local.mjs');
const local = existsSync(localFile) ? await import(pathToFileURL(localFile).href) : {};

const REQUIRED = [
  'AGENTS.md',
  'CLAUDE.md',
  'docs/TRACKER.md',
  'docs/agents/HANDOFF.md',
  'docs/agents/PREFERENCES.md',
  'docs/agents/GLOSSARY.md',
  ...(local.required ?? []),
];
for (const f of REQUIRED) if (!existsSync(join(root, f))) fail(f, 'required file missing');

if (!readFileSync(join(root, 'CLAUDE.md'), 'utf8').includes('@AGENTS.md'))
  fail('CLAUDE.md', 'must import @AGENTS.md');

const handoffLines = readFileSync(join(root, 'docs/agents/HANDOFF.md'), 'utf8').split('\n').length;
if (handoffLines > 60) fail('docs/agents/HANDOFF.md', `${handoffLines} lines; keep it under 60`);

const claudeSkills = join(root, '.claude/skills');
if (!existsSync(claudeSkills) || !lstatSync(claudeSkills).isSymbolicLink())
  fail(claudeSkills, 'must be a symlink to ../.agents/skills');
else if (readlinkSync(claudeSkills) !== '../.agents/skills')
  fail(claudeSkills, `points to ${readlinkSync(claudeSkills)}, expected ../.agents/skills`);

// Minimal YAML frontmatter reader: top-level `key: value` pairs only (enough for the spec fields).
function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const data = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z][a-z0-9-]*):\s*(.*)$/);
    if (kv) data[kv[1]] = kv[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return { data, body: text.slice(m[0].length) };
}

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const skillsDir = join(root, '.agents/skills');
const skillNames = [];
for (const dir of readdirSync(skillsDir)) {
  const skillPath = join(skillsDir, dir);
  if (!statSync(skillPath).isDirectory()) continue;
  const file = join(skillPath, 'SKILL.md');
  if (!existsSync(file)) {
    fail(skillPath, 'missing SKILL.md');
    continue;
  }
  const fm = frontmatter(readFileSync(file, 'utf8'));
  if (!fm) {
    fail(file, 'missing YAML frontmatter');
    continue;
  }
  const { name, description } = fm.data;
  if (!name) fail(file, 'frontmatter `name` is required');
  else {
    if (name.length > 64 || !NAME.test(name))
      fail(file, `name "${name}" must be 1-64 chars of a-z, 0-9 and single hyphens`);
    if (name !== dir) fail(file, `name "${name}" must match its directory "${dir}"`);
  }
  if (!description) fail(file, 'frontmatter `description` is required');
  else if (description.length > 1024) fail(file, 'description must be at most 1024 characters');
  const bodyLines = fm.body.split('\n').length;
  if (bodyLines > 500) fail(file, `body is ${bodyLines} lines; keep it under 500`);
  skillNames.push(dir);
}

const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
for (const s of skillNames)
  if (!agentsMd.includes(`.agents/skills/${s}/SKILL.md`))
    fail('AGENTS.md', `skill "${s}" not listed`);

// Relative links in Markdown files must resolve (http(s), mailto and #anchors are skipped).
function* markdownFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.claude', 'dist'].includes(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(p);
    else if (entry.name.endsWith('.md')) yield p;
  }
}
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;
for (const file of markdownFiles(root)) {
  // Code blocks and inline code hold examples, not links.
  const text = readFileSync(file, 'utf8')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
  for (const [, href] of text.matchAll(LINK)) {
    if (/^(https?:|mailto:|#)/.test(href) || href.includes('<')) continue;
    const target = resolve(dirname(file), decodeURI(href.split('#')[0]));
    if (!existsSync(target)) fail(file, `broken link ${href}`);
  }
}

// Every ADR must be indexed in TRACKER (link or `docs/adr/NNNN` reference).
const trackerText = readFileSync(join(root, 'docs/TRACKER.md'), 'utf8');
const ownIndex = trackerText.replace(/https:\/\/github\.com\/\S+/g, '');
for (const f of readdirSync(join(root, 'docs/adr')).filter((f) => /^\d{4}-.*\.md$/.test(f)))
  if (!new RegExp(`adr/${f.slice(0, 4)}\\b`).test(ownIndex))
    fail('docs/TRACKER.md', `ADR ${f} is not indexed in TRACKER`);

// TRACKER's "Decisions" section links each sibling repo's ADRs (GitHub URLs, so they survive a
// single-repo CI checkout). When the sibling is checked out next to this repo, the file must exist.
const REPOS = ['js-fundamentals', 'data-structure-and-algorithm', 'frontend-architecture-lab'];
const self = basename(root);
if (!/^## Decisions\b/m.test(trackerText))
  fail('docs/TRACKER.md', 'missing a "## Decisions" section (shared ADR index)');
const SIBLING_ADR =
  /https:\/\/github\.com\/RohanGau\/([a-z-]+)\/blob\/[^/]+\/(docs\/adr\/[^)\s#]+)/g;
const linked = new Set();
for (const [, repo, path] of trackerText.matchAll(SIBLING_ADR)) {
  linked.add(repo);
  const sibling = resolve(root, '..', repo);
  if (REPOS.includes(repo) && existsSync(sibling) && !existsSync(join(sibling, path)))
    fail('docs/TRACKER.md', `sibling ADR link points at a missing file: ${repo}/${path}`);
}
if (REPOS.includes(self))
  for (const repo of REPOS.filter((r) => r !== self))
    if (!linked.has(repo)) fail('docs/TRACKER.md', `"## Decisions" links no ADR of ${repo}`);

if (local.check) await local.check({ root, fail, trackerText, LINK });

if (errors.length) {
  console.error(`check-agents: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-agents: ok (${skillNames.length} skills)`);
