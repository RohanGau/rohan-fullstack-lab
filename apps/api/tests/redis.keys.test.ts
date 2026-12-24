/**
 * Redis-key guardrail: production and stage share one Upstash database, so every key must carry the
 * environment (`redisKey`). Unscoped keys let stage serve its content to production (and vice versa),
 * invalidate the other's cache, replay its idempotent responses and accept its agent confirmations.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cache } from '../src/lib/cache';
import { redisKey } from '../src/lib/redis-rest';

const SRC_DIR = join(__dirname, '../src');
const KEYED_COMMAND = /redisRest\.(?!ping\b)\w+\(/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [full] : [];
  });
}

describe('redis keys are scoped by environment', () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('prefixes keys with NODE_ENV', () => {
    expect(redisKey('blogs:version', 'stage')).toBe('stage:blogs:version');
    expect(redisKey('blogs:version', 'production')).toBe('production:blogs:version');
  });

  it('gives stage and production different content-cache keys for the same query', () => {
    const query = {
      filter: { status: 'published' },
      range: [0, 49],
      sort: ['publishedAt', 'DESC'],
    };
    process.env.NODE_ENV = 'stage';
    const stage = [cache.keyForListNS('blogs', 1, query), cache.keyForIdNS('blogs', 1, 'abc')];
    process.env.NODE_ENV = 'production';
    const production = [cache.keyForListNS('blogs', 1, query), cache.keyForIdNS('blogs', 1, 'abc')];

    expect(stage.every((key) => key.startsWith('stage:'))).toBe(true);
    expect(production.every((key) => key.startsWith('production:'))).toBe(true);
    expect(stage).not.toEqual(production);
  });

  it('every source file that reads or writes Redis keys builds them with redisKey', () => {
    const unscoped = sourceFiles(SRC_DIR)
      .filter((file) => {
        const text = readFileSync(file, 'utf8');
        return KEYED_COMMAND.test(text) && !text.includes('redisKey(');
      })
      .map((file) => relative(SRC_DIR, file));

    expect(unscoped).toEqual([]);
  });
});
