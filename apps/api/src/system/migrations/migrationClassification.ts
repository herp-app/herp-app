import type { IMigration } from 'herp-types';

/**
 * A migration is "config-only" (squashable) when every operation is an idempotent `ensure*` op.
 *
 * This is the boundary of the two-layer model: config-only migrations only ensure declarative
 * structure and can be safely re-applied, so a version bump may squash them (delete the file and
 * forget the tracker entry). Any other action — `remove*`, `rename*`, `createEntity`, `addField`,
 * `changeFieldType`, `setDefault`, `script`, `databaseScript` — is mutative/data-bearing (it has a
 * real data-side implementation in `MongoMigrationAdapter`) and must stay run-once, so it is kept.
 *
 * Keying off the `ensure` prefix (not an allow-list) keeps any future `ensure*` op squashable and
 * any future mutative op run-once by default. Empty ops ⇒ true (a no-op migration is squashable).
 */
export function isConfigOnlyMigration(migration: IMigration): boolean {
    if (!Array.isArray(migration.operations)) {
        return false;
    }
    return migration.operations.every((operation) => typeof operation?.action === 'string' && operation.action.startsWith('ensure'));
}
