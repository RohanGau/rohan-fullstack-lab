// Repo-specific agent-docs checks for rohan-fullstack-lab. Loaded by check-agents.mjs.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const required = ['GLOSSARY-MAP.md', 'docs/SECRETS.md', 'scripts/check-guardrails.mjs'];

const STATUSES = new Set(['active', 'retired']);

/** Rows of the TRACKER "## Apps" table: { app: 'web', status: 'active' }. */
export function trackerApps(trackerText) {
  const section = trackerText.split(/^## Apps\b/m)[1]?.split(/^## /m)[0] ?? '';
  const rows = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    const app = cells[1]?.match(/^`apps\/([^`]+)`$/)?.[1];
    if (app) rows.push({ app, status: cells[3] ?? '' });
  }
  return rows;
}

// Every app folder is documented: a TRACKER row with a valid status and a line in the AGENTS.md
// layout. A new app without docs fails here, so the next agent can find it.
export function check({ root, fail, trackerText }) {
  const agentsMd = readFileSync(join(root, 'AGENTS.md'), 'utf8');
  const layout = agentsMd.split(/^## Layout\b/m)[1]?.split(/^## /m)[0] ?? '';
  const rows = new Map(trackerApps(trackerText).map((r) => [r.app, r.status]));
  const apps = readdirSync(join(root, 'apps'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, 'apps', d.name, 'package.json')))
    .map((d) => d.name);

  for (const app of apps) {
    if (!rows.has(app)) fail('docs/TRACKER.md', `apps/${app} has no row in "## Apps"`);
    else if (!STATUSES.has(rows.get(app)))
      fail('docs/TRACKER.md', `apps/${app} status "${rows.get(app)}" must be active or retired`);
    if (!new RegExp(`^\\s+${app}/\\s`, 'm').test(layout))
      fail('AGENTS.md', `apps/${app} is missing from the "## Layout" block`);
  }
  for (const app of rows.keys())
    if (!apps.includes(app)) fail('docs/TRACKER.md', `row for apps/${app}, which does not exist`);
}
