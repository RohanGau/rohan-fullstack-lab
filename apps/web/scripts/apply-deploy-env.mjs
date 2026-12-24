// Post-build step for the static export. Stage builds (NEXT_PUBLIC_DEPLOY_ENV=stage) get
// `X-Robots-Tag: noindex, nofollow` in the catch-all `/*` rule of out/_headers, so no stage file
// (HTML, feeds, OG images) is indexed. Other builds are untouched; verify-static-export.mjs enforces both.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NEXT_PUBLIC_DEPLOY_ENV === 'stage') {
  const headersPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../out/_headers');
  const lines = fs.readFileSync(headersPath, 'utf8').split('\n');
  if (!lines.some((line) => line.trim().startsWith('X-Robots-Tag:'))) {
    const catchAll = lines.indexOf('/*');
    if (catchAll === -1) {
      console.error('apply-deploy-env: out/_headers has no `/*` rule');
      process.exit(1);
    }
    lines.splice(catchAll + 1, 0, '  X-Robots-Tag: noindex, nofollow');
    fs.writeFileSync(headersPath, lines.join('\n'));
  }
  console.log('apply-deploy-env: stage build, X-Robots-Tag noindex added to out/_headers');
}
