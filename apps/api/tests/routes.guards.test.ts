/**
 * Route-table guardrail: every mutating route (POST, PUT, PATCH, DELETE) in src/routes/*.ts must
 * carry a guard (requirePermission, requireAuth, requireCaptcha or requireGithubOidc) or be listed
 * below with a reason.
 * New route files are picked up automatically. No database needed: it only reads the router stacks.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Layer = {
  name?: string;
  route?: { path: string; methods: Record<string, boolean>; stack: Layer[] };
};
type Mutation = { key: string; guards: string[] };

const ROUTES_DIR = join(__dirname, '../src/routes');
const MUTATING = new Set(['post', 'put', 'patch', 'delete']);
const isGuard = (name = '') =>
  name === 'requireAuth' ||
  name === 'requireCaptcha' ||
  name === 'requireGithubOidc' ||
  name.startsWith('requirePermission(');

// Public on purpose. Key: `<routes file> <METHOD> <path>`.
const PUBLIC_MUTATIONS: Record<string, string> = {
  'authRoutes POST /login': 'sign-in; rate limited per IP and per account',
  'authRoutes POST /google/nonce': 'sign-in; rate limited',
  'authRoutes POST /google': 'sign-in; rate limited, verifies the Google ID token and nonce',
  'authRoutes POST /refresh': 'authenticated by the refresh token in the body',
  'authRoutes POST /logout': 'authenticated by the refresh token in the body',
};

// Unguarded today and tracked in docs/agents/HANDOFF.md. Remove entries when fixed; never add one.
const KNOWN_UNGUARDED: Record<string, string> = {
  'todoRoutes POST /': 'demo resource, no consumer; decide: guard or delete',
  'todoRoutes PUT /:id': 'demo resource, no consumer; decide: guard or delete',
  'todoRoutes DELETE /:id': 'demo resource, no consumer; decide: guard or delete',
};

async function collectMutations(): Promise<Mutation[]> {
  const out: Mutation[] = [];
  const files = readdirSync(ROUTES_DIR).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
  for (const file of files) {
    const mod = (await import(join(ROUTES_DIR, file))) as { default?: { stack?: Layer[] } };
    const stack = mod.default?.stack;
    if (!stack) continue;
    const routerGuards: string[] = [];
    for (const layer of stack) {
      if (!layer.route) {
        if (isGuard(layer.name)) routerGuards.push(layer.name!);
        continue;
      }
      const routeGuards = layer.route.stack.map((l) => l.name ?? '').filter(isGuard);
      for (const [method, on] of Object.entries(layer.route.methods)) {
        if (!on || !MUTATING.has(method)) continue;
        out.push({
          key: `${file.replace(/\.ts$/, '')} ${method.toUpperCase()} ${layer.route.path}`,
          guards: [...routerGuards, ...routeGuards],
        });
      }
    }
  }
  return out;
}

describe('route guards', () => {
  it('guards every mutating route or lists it as public with a reason', async () => {
    const mutations = await collectMutations();
    // Not vacuous: the scan sees the permission-guarded admin routes.
    expect(mutations.some((m) => m.guards.some((g) => g.startsWith('requirePermission(')))).toBe(
      true
    );

    const unguarded = mutations
      .filter((m) => m.guards.length === 0)
      .map((m) => m.key)
      .filter((key) => !(key in PUBLIC_MUTATIONS) && !(key in KNOWN_UNGUARDED));
    expect(unguarded, 'add requirePermission(...) to these routes').toEqual([]);
  });

  it('maps each guarded route to at most one permission', async () => {
    const multi = (await collectMutations())
      .filter((m) => m.guards.filter((g) => g.startsWith('requirePermission(')).length > 1)
      .map((m) => m.key);
    expect(multi).toEqual([]);
  });

  it('keeps the exception lists current', async () => {
    const byKey = new Map((await collectMutations()).map((m) => [m.key, m]));
    const stale = [...Object.keys(PUBLIC_MUTATIONS), ...Object.keys(KNOWN_UNGUARDED)].filter(
      (key) => !byKey.has(key) || byKey.get(key)!.guards.length > 0
    );
    expect(stale, 'route is gone or now guarded: remove it from the list').toEqual([]);
  });
});
