#!/usr/bin/env node
// Smoke test for a deployed apps/web site: `node scripts/smoke-web.mjs <base-url>`.
// CI runs it after every deploy (web-cloudflare.yml); `pnpm --filter web smoke <url>` runs it by hand.
const base = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? '').replace(/\/$/, '');
if (!base) {
  console.error('usage: smoke-web.mjs <base-url>');
  process.exit(2);
}

const ATTEMPTS = 3;
const failures = [];
const flaky = [];

async function attempt(path, { status, type, headers, minBytes }) {
  const res = await fetch(`${base}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    headers: { 'user-agent': 'rohan-web-smoke' },
  });
  const body = Buffer.from(await res.arrayBuffer());
  const problems = [];
  if (res.status !== status) problems.push(`status ${res.status} (want ${status})`);
  const contentType = res.headers.get('content-type') ?? '';
  if (type && !contentType.includes(type)) problems.push(`content-type "${contentType}"`);
  for (const [name, pattern] of Object.entries(headers)) {
    const value = res.headers.get(name);
    if (!value || !pattern.test(value)) problems.push(`${name}: ${value ?? 'missing'}`);
  }
  if (status === 200 && body.length < minBytes) problems.push(`body ${body.length} bytes`);
  return { problems, body: body.toString('utf8') };
}

// Each check is retried; one that passes only on a retry is reported as flaky (CI warning).
async function check(path, { status = 200, type, headers = {}, minBytes = 1 } = {}) {
  const errors = [];
  for (let n = 1; n <= ATTEMPTS; n++) {
    try {
      const { problems, body } = await attempt(path, { status, type, headers, minBytes });
      if (!problems.length) {
        if (n > 1) {
          flaky.push(path);
          console.log(`ok   ${path} (flaky: attempt ${n}; earlier: ${errors.join(' | ')})`);
          if (process.env.GITHUB_ACTIONS)
            console.log(`::warning::Smoke flaky: ${path} (${errors.join(' | ')})`);
        } else {
          console.log(`ok   ${path}`);
        }
        return body;
      }
      errors.push(problems.join(', '));
    } catch (error) {
      errors.push(error.message);
    }
    if (n < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, n * 2000));
  }
  console.log(`FAIL ${path} → ${errors.join(' | ')}`);
  failures.push(path);
  return '';
}

const html = { type: 'text/html', headers: { 'content-security-policy': /default-src/ } };

const home = await check('/', { ...html, minBytes: 1000 });
await check('/about', html);
await check('/contact', html);
const blog = await check('/blog', html);
const projects = await check('/project', html);
await check('/rss.xml', { type: 'application/rss+xml' });
await check('/sitemap.xml', { type: 'xml' });
await check('/llms.txt', { type: 'text/plain' });
await check('/robots.txt', { type: 'text/plain' });
await check('/smoke-test-route-that-does-not-exist', { status: 404 });

const blogPath = blog.match(/href="(\/blog\/[^"/?#]+)"/)?.[1];
if (blogPath) {
  await check(blogPath, html);
  await check(`${blogPath}/opengraph-image`, { type: 'image/png', minBytes: 1000 });
} else {
  console.log('FAIL no blog post linked from /blog');
  failures.push('/blog/[slug]');
}
const projectPath = projects.match(/href="(\/project\/[^"/?#]+)"/)?.[1];
if (projectPath) {
  await check(projectPath, html);
} else {
  console.log('FAIL no project linked from /project');
  failures.push('/project/[id]');
}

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
console.log(`\nSmoke passed for ${base}${flaky.length ? ` (flaky: ${flaky.join(', ')})` : ''}`);
