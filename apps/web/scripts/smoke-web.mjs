#!/usr/bin/env node
// Smoke test for a deployed apps/web site: `node scripts/smoke-web.mjs <base-url>`.
// CI runs it after every deploy (web-cloudflare.yml); `pnpm --filter web smoke <url>` runs it by hand.
// SMOKE_EXPECT_BUILD_ID=<id> (apps/web/.next/BUILD_ID) also requires `/` to be that exact build, so a
// domain still serving an older deployment fails instead of passing on stale content.
// SMOKE_EXPECT_NOINDEX=1|0 checks that stage is noindex and production is indexable.
const base = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? '').replace(/\/$/, '');
if (!base) {
  console.error('usage: smoke-web.mjs <base-url>');
  process.exit(2);
}

const expectBuildId = process.env.SMOKE_EXPECT_BUILD_ID?.trim();
// Right after a deploy, the edge can still 404 a brand-new page (e.g. a new blog post) for a few
// seconds after `/` already serves the new build; a post-deploy smoke waits ~30 s per path, not ~6 s.
const ATTEMPTS = expectBuildId ? 6 : 3;
const failures = [];
const flaky = [];

async function attempt(path, { status, type, headers, minBytes, includes }) {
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
  const text = body.toString('utf8');
  if (includes && !text.includes(includes)) problems.push(`body does not contain "${includes}"`);
  return { problems, body: text };
}

// Each check is retried; one that passes only on a retry is reported as flaky (CI warning).
async function check(
  path,
  { status = 200, type, headers = {}, minBytes = 1, includes, attempts = ATTEMPTS } = {}
) {
  const errors = [];
  for (let n = 1; n <= attempts; n++) {
    try {
      const { problems, body } = await attempt(path, { status, type, headers, minBytes, includes });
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
    if (n < attempts) await new Promise((resolve) => setTimeout(resolve, n * 2000));
  }
  console.log(`FAIL ${path} → ${errors.join(' | ')}`);
  failures.push(path);
  return '';
}

const html = { type: 'text/html', headers: { 'content-security-policy': /default-src/ } };

// SMOKE_EXPECT_NOINDEX=1 (stage) requires `/` to be noindex; =0 (production) forbids it; unset skips.
const expectNoindex = process.env.SMOKE_EXPECT_NOINDEX;
const noindexPattern = /noindex/i;

// A custom domain can lag behind (or point at another deployment): wait up to ~1 minute for the build.
const home = await check('/', {
  ...html,
  minBytes: 1000,
  ...(expectBuildId ? { includes: expectBuildId, attempts: 8 } : {}),
});
if (expectNoindex === '1') await check('/', { headers: { 'x-robots-tag': noindexPattern } });
if (expectNoindex === '0') {
  const res = await fetch(`${base}/`, { headers: { 'user-agent': 'rohan-web-smoke' } }).catch(
    () => null
  );
  const robotsMeta = (await res?.text())?.match(/<meta name="robots" content="([^"]*)"/)?.[1] ?? '';
  if (
    !res ||
    noindexPattern.test(res.headers.get('x-robots-tag') ?? '') ||
    noindexPattern.test(robotsMeta)
  ) {
    console.log('FAIL / → production must not be noindex');
    failures.push('/ (noindex)');
  } else {
    console.log('ok   / is indexable');
  }
}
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
