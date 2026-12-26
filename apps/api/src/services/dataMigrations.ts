import { PERMISSION_GRANT_MIGRATIONS } from '@fullstack-lab/constants';
import DataMigration from '../models/DataMigration';
import Role from '../models/Role';
import logger from '../utils/logger';

type PermissionGrant = (typeof PERMISSION_GRANT_MIGRATIONS)[number];

/**
 * Grants each batch of new Permissions to its existing Roles exactly once. Boot never
 * rewrites a Role's Permissions (administrators own them), so without this an existing
 * `admin` would never get a Permission added after it was created. A grant that has run is
 * recorded and never repeated, so an administrator who later removes the Permission keeps
 * it removed. Safe to run on every boot and from two instances at once ($addToSet).
 * Run after `bootstrapAccessControl`, which creates the Roles.
 */
export async function runDataMigrations(
  grants: readonly PermissionGrant[] = PERMISSION_GRANT_MIGRATIONS
): Promise<string[]> {
  const applied: string[] = [];
  for (const grant of grants) {
    if (await DataMigration.exists({ _id: grant.id })) continue;

    const result = await Role.updateMany(
      { name: { $in: [...grant.roles] } },
      { $addToSet: { permissions: { $each: [...grant.permissions] } } }
    );
    const summary = `granted ${grant.permissions.join(', ')} to ${grant.roles.join(', ')} (${result.modifiedCount} changed)`;
    await DataMigration.updateOne(
      { _id: grant.id },
      { $setOnInsert: { appliedAt: new Date(), summary } },
      { upsert: true }
    );
    logger.info({ migration: grant.id }, `Data migration applied: ${summary}`);
    applied.push(grant.id);
  }
  return applied;
}
