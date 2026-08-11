import type { IFieldMigrationDecision, IMigrationOperation } from 'herp-types';

export interface FieldMigrationContext {
    /** The bundle NAME (migration ops + folder layout use the name). */
    bundleName: string;
    /** The bundle hid (passed through for the config writers). */
    bundleHid: string;
    /** The owning entity's hid, so the announcement for it can be keyed by something. */
    entityHid?: string;
}

/**
 * Map one field data-migration decision to the migration operation(s) that carry it out.
 *
 * Config-only strategies emit nothing here (their effect is persisted by the caller's full-field
 * `ensureField`, keeping the migration squashable under the two-layer version-bump rule); data
 * strategies emit the mutative op that both rewrites config and transforms stored values.
 *
 * `setDefault` with `backfill:false` returns no op — the new default reaches the config through the
 * caller's `ensureField`, and no existing record is touched.
 */
export function buildFieldMigrationOps(decision: IFieldMigrationDecision, ctx: FieldMigrationContext): Array<IMigrationOperation> {
    const bundle = ctx.bundleName;
    const entityHid = ctx.entityHid ? { entityHid: ctx.entityHid } : {};

    switch (decision.kind) {
        case 'rename':
            return [{
                action: 'renameField',
                params: {
                    entity: decision.entity, bundle, ...entityHid,
                    from: decision.from, to: decision.to,
                    ...(decision.strategy === 'drop' ? { strategy: 'drop' } : {}),
                },
            }];

        case 'changeType':
            return [{
                action: 'changeFieldType',
                params: {
                    entity: decision.entity, bundle, ...entityHid,
                    name: decision.field,
                    from: decision.fromType, to: decision.toType,
                    // 'keep' ⇒ no transform (config only); a cast or 'drop' ⇒ that transform.
                    ...(decision.convert !== 'keep' ? { transform: decision.convert } : {}),
                },
            }];

        case 'setDefault':
            if (!decision.backfill) {
                return [];
            }
            return [{
                action: 'setDefault',
                params: {
                    entity: decision.entity, bundle, ...entityHid,
                    name: decision.field,
                    default: decision.value,
                    ...(decision.branches && decision.branches.length > 0 ? { branches: decision.branches } : {}),
                },
            }];

        case 'remove':
            return [{
                action: 'removeField',
                params: {
                    entity: decision.entity, bundle, ...entityHid,
                    name: decision.field,
                    ...(decision.strategy === 'keep' ? { strategy: 'keep' } : {}),
                },
            }];
    }
}
