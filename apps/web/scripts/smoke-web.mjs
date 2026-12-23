#!/usr/bin/env node
// Smoke test for a running apps/web Worker: `node scripts/smoke-web.mjs <base-url>`.
// Used by CI against the local workerd preview and after every deploy (failure triggers rollback).
const base = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? '').replace(/\/$/, '');
if (!base) {
  console.error('usage: smoke-web.mjs <base-url>');
  process.exit(2);
}

const ATTEMPTS = 3;
const failures = [];

async function get(path) {
  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${base}${path}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
        headers: { 'user-agent': 'rohan-web-smoke' },
      });
      const body = Buffer.from(await res.arrayBuffer());
      if (res.status < 500 || attempt === ATTEMPTS) return { res, body };
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
  throw lastError;
}

async function check(path, { status = 200, type, headers = {}, minBytes = 1 } = {}) {
  try {
    const { res, body } = await get(path);
    const problems = [];
    if (res.status !== status) problems.push(`status ${res.status} (want ${status})`);
    const contentType = res.headers.get('content-type') ?? '';
    if (type && !contentType.includes(type)) problems.push(`content-type "${contentType}"`);
    for (const [name, pattern] of Object.entries(headers)) {
      const value = res.headers.get(name);
      if (!value || !pattern.test(value)) problems.push(`${name}: ${value ?? 'missing'}`);
    }
    if (status === 200 && body.length < minBytes) problems.push(`body ${body.length} bytes`);
    console.log(
      `${problems.length ? 'FAIL' : 'ok  '} ${path}${problems.length ? ` → ${problems.join(', ')}` : ''}`
    );
    if (problems.length) failures.push(path);
    return body.toString('utf8');
  } catch (error) {
    console.log(`FAIL ${path} → ${error.message}`);
    failures.push(path);
    return '';
  }
}

const html = { type: 'text/html', headers: { 'content-security-policy': /default-src/ } };

const home = await check('/', { ...html, minBytes: 1000 });
await check('/about', html);
await check('/contact', html);
const blog = await check('/blog', html);
const projects = await check('/project', html);
await check('/rss.xml', { type: 'xml' });
await check('/sitemap.xml', { type: 'xml' });
await check('/llms.txt', { type: 'text/plain' });
await check('/robots.txt', { type: 'text/plain' });
await check('/smoke-test-route-that-does-not-exist', { status: 404 });

const blogPath = blog.match(/href="(\/blog\/[^"/?#]+)"/)?.[1];
if (blogPath) {
  await check(blogPath, html);
  await check(`${blogPath}/opengraph-image`, { type: 'image/png', minBytes: 1000 });
} else {
  console.log('skip blog detail (no posts listed)');
}
const projectPath = projects.match(/href="(\/project\/[^"/?#]+)"/)?.[1];
if (projectPath) await check(projectPath, html);
else console.log('skip project detail (no projects listed)');

const asset = home.match(/\/_next\/static\/[^"'\s]+\.js/)?.[0];
if (asset) {
  await check(asset, {
    type: 'javascript',
    headers: { 'cache-control': /immutable/, 'content-security-policy': /default-src/ },
  });
} else {
  console.log('FAIL no /_next/static script found on /');
  failures.push('/_next/static');
}

if (failures.length) {
  console.error(`\nSmoke failed for ${base}: ${failures.join(', ')}`);
  process.exit(1);
}
console.log(`\nSmoke passed for ${base}`);
