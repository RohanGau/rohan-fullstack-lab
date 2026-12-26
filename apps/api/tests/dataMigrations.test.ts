/**
 * Permissions added after Roles exist reach existing Roles once, through a recorded data
 * migration, and an administrator's later removal is respected.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS, PERMISSION_GRANT_MIGRATIONS } from '@fullstack-lab/constants';
import { clearTestDb, startTestDb, stopTestDb } from './helpers/db';
import DataMigration from '../src/models/DataMigration';
import Role from '../src/models/Role';
import { bootstrapAccessControl } from '../src/services/accessControlBootstrap';
import { runDataMigrations } from '../src/services/dataMigrations';

const LEARNING = [
  PERMISSIONS.LEARNING_READ,
  PERMISSIONS.LEARNING_CREATE,
  PERMISSIONS.LEARNING_UPDATE,
  PERMISSIONS.LEARNING_DELETE,
  PERMISSIONS.LEARNING_RELEASE,
];

const permissionsOf = async (name: string) =>
  (await Role.findOne({ name }).lean())!.permissions.slice().sort();

beforeAll(startTestDb, 60000);
afterAll(stopTestDb);
beforeEach(clearTestDb);

describe('runDataMigrations', () => {
  it('grants the learning permissions to Roles created before they existed', async () => {
    // Roles as an older release created them: no learning permissions.
    await Role.create({ name: 'admin', isProtected: true, permissions: [PERMISSIONS.BLOG_CREATE] });
    await Role.create({ name: 'content_manager', permissions: [PERMISSIONS.BLOG_UPDATE] });
    await Role.create({ name: 'viewer', permissions: [PERMISSIONS.CONTACT_READ] });
    await bootstrapAccessControl();

    expect(await runDataMigrations()).toEqual(PERMISSION_GRANT_MIGRATIONS.map((m) => m.id));

    expect(await permissionsOf('admin')).toEqual([PERMISSIONS.BLOG_CREATE, ...LEARNING].sort());
    expect(await permissionsOf('content_manager')).toEqual(
      [PERMISSIONS.BLOG_UPDATE, ...LEARNING].sort()
    );
    expect(await permissionsOf('viewer')).toEqual([PERMISSIONS.CONTACT_READ]);
    expect(await DataMigration.countDocuments()).toBe(PERMISSION_GRANT_MIGRATIONS.length);
  });

  it('runs once: a permission an administrator removes afterwards stays removed', async () => {
    await bootstrapAccessControl();
    await runDataMigrations();
    await Role.updateOne(
      { name: 'content_manager' },
      { $pull: { permissions: PERMISSIONS.LEARNING_RELEASE } }
    );

    expect(await runDataMigrations()).toEqual([]);
    expect(await permissionsOf('content_manager')).not.toContain(PERMISSIONS.LEARNING_RELEASE);
  });

  it('gives a fresh database the learning permissions from the seed alone', async () => {
    await bootstrapAccessControl();
    expect(await permissionsOf('content_manager')).toEqual(expect.arrayContaining(LEARNING));
    expect(await permissionsOf('admin')).toEqual(expect.arrayContaining(LEARNING));
  });
});
