// Verifies the static export in `out/` before it can be deployed to Cloudflare Pages.
// Fails on: missing core files, sitemap URLs without a page, no blog/project pages, an empty RSS feed,
// missing security headers, noindex in the wrong environment, or Pages platform limits (file count, file size, redirect rules).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../out');
const SITE_ORIGIN_PATTERN = /^https?:\/\/[^/]+/;
const PAGES_MAX_FILES = 20_000;
const PAGES_MAX_FILE_BYTES = 25 * 1024 * 1024;
const PAGES_MAX_REDIRECTS = 2_000;

const errors = [];
const fail = (msg) => errors.push(msg);
const read = (rel) => fs.readFileSync(path.join(outDir, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(outDir, rel));

if (!fs.existsSync(outDir)) {
  console.error('verify-static-export: out/ not found. Run `next build` first.');
  process.exit(1);
}

const required = [
  'index.html',
  'about.html',
  'blog.html',
  'project.html',
  'contact.html',
  '404.html',
  'rss.xml',
  'sitemap.xml',
  'llms.txt',
  'robots.txt',
  '_headers',
  '_redirects',
];
for (const rel of required) {
  if (!exists(rel)) fail(`missing ${rel}`);
}

function pageFileFor(urlPath) {
  const clean = urlPath.replace(/\/+$/, '');
  return clean === '' ? 'index.html' : `${clean.slice(1)}.html`;
}

let blogPages = 0;
let projectPages = 0;
if (exists('sitemap.xml')) {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const loc of locs) {
    const urlPath = loc.replace(SITE_ORIGIN_PATTERN, '') || '/';
    if (!exists(pageFileFor(urlPath))) fail(`sitemap URL has no page: ${urlPath}`);
    if (/^\/blog\/[^/]+$/.test(urlPath)) blogPages += 1;
    if (/^\/project\/[^/]+$/.test(urlPath)) projectPages += 1;
  }
}
if (blogPages === 0) fail('no blog detail pages in the sitemap');
if (projectPages === 0) fail('no project detail pages in the sitemap');
if (exists('rss.xml') && !read('rss.xml').includes('<item>')) fail('rss.xml has no items');

if (exists('_headers')) {
  const headers = read('_headers');
  for (const name of ['Content-Security-Policy', 'Strict-Transport-Security', 'X-Frame-Options']) {
    if (!headers.includes(`${name}:`)) fail(`_headers is missing ${name}`);
  }
}

// Stage must never be indexed; production must never ship noindex (it would drop the site from search).
const isStage = process.env.NEXT_PUBLIC_DEPLOY_ENV === 'stage';
const headerNoindex = exists('_headers') && /X-Robots-Tag:[^\n]*noindex/i.test(read('_headers'));
const metaNoindex =
  exists('index.html') && /<meta name="robots" content="[^"]*noindex/i.test(read('index.html'));
if (isStage && !headerNoindex) fail('stage build: _headers is missing X-Robots-Tag noindex');
if (isStage && !metaNoindex)
  fail('stage build: index.html is missing <meta name="robots" noindex>');
if (!isStage && (headerNoindex || metaNoindex)) fail('non-stage build is noindex');

const redirectRules = exists('_redirects')
  ? read('_redirects')
      .split('\n')
      .filter((line) => line.trim() && !line.startsWith('#')).length
  : 0;
if (redirectRules > PAGES_MAX_REDIRECTS) {
  fail(`_redirects has ${redirectRules} rules (Pages limit ${PAGES_MAX_REDIRECTS})`);
}

let fileCount = 0;
let totalBytes = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    fileCount += 1;
    const { size } = fs.statSync(full);
    totalBytes += size;
    if (size > PAGES_MAX_FILE_BYTES) {
      fail(`${path.relative(outDir, full)} is over 25 MiB (Pages limit)`);
    }
  }
};
walk(outDir);
if (fileCount > PAGES_MAX_FILES) fail(`${fileCount} files (Pages limit ${PAGES_MAX_FILES})`);

if (errors.length) {
  console.error(`verify-static-export: ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `verify-static-export: OK — ${fileCount} files, ${(totalBytes / 1024 / 1024).toFixed(1)} MiB, ` +
    `${blogPages} blog + ${projectPages} project pages, ${redirectRules} redirects`
);
