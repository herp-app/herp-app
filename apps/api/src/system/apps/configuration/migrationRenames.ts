import _ from 'lodash';
import type { IAppMigration } from 'herp-types';
import Semver from 'semver';
import { migrationsOfUnits } from '../../features/deliverySelection.js';
import { selectMigrations, type IMigrationRange } from './applyAppMigrations.js';

/**
 * @file The renames an update runs before its configuration: the renameEntity and renameField
 * operations of the migrations a run executes (renamesOfRun: the range and the features of the run,
 * the selection applyAppMigrations makes), and the name each document of this instance has once
 * they ran (namesAfterRenames). The validation lets these renames free what they free: a document
 * the package renames through its own migration keeps its hid and passes, and a name a rename moves
 * away is no longer held. Every other rename stays refused.
 */

/** A rename an operation of a migration executes, as its params name it. */
export interface IConfigurationRename {
    action: 'renameEntity' | 'renameField';
    /** The name of the bundle the operation works in. */
    bundle: string;
    /** renameField: the name of the entity whose key moves. */
    entity?: string;
    /** The name before: of the entity, or the key of the field on the entity. */
    from: string;
    /** The name after. */
    to: string;
}

/** The rename an operation executes, or nothing for any other operation. */
function renameOf(operation: IAppMigration['operations'][number]): IConfigurationRename | undefined {
    const params: Record<string, unknown> = _.isPlainObject(operation.params) ? operation.params as Record<string, unknown> : {};
    const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
    const bundle = text(params.bundle);
    const to = text(params.to);
    if (operation.action === 'renameEntity') {
        // The operation takes `name` when `from` is missing.
        const from = text(params.from) ?? text(params.name);
        return bundle && from && to ? { action: 'renameEntity', bundle, from, to } : undefined;
    }
    if (operation.action === 'renameField') {
        const entity = text(params.entity);
        const from = text(params.from);
        return bundle && entity && from && to ? { action: 'renameField', bundle, entity, from, to } : undefined;
    }
    return undefined;
}

/**
 * The renames the migrations of a run execute, in the order they run: the migrations of a usable
 * version in the range, of the core and of `runFeatures`, as applyAppMigrations selects them. A
 * fresh install runs none. A rename an earlier attempt already ran is listed too: the instance then
 * holds its new name already.
 */
export function renamesOfRun(
    migrations: Array<IAppMigration> | undefined,
    range: IMigrationRange,
    runFeatures: ReadonlySet<string>,
): Array<IConfigurationRename> {
    const usable = (migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version)));
    return migrationsOfUnits(selectMigrations(usable, range), runFeatures)
        .flatMap((migration) => migration.operations.map(renameOf))
        .filter((rename): rename is IConfigurationRename => rename !== undefined);
}

/** An entity of the instance that holds a field, by the names the renames address it with. */
interface IFieldHolder {
    bundle: string;
    entity: string;
    key: string;
}

/**
 * The name each live document of this instance has after the renames, in their order. Only the
 * documents whose name changes are in the answer. A renameEntity renames the entity of that name in
 * that bundle. A renameField moves the key `from` on the entity of that name in that bundle, and
 * names the field it holds there `to`. A bundle is named by the bundle documents of the instance.
 */
export function namesAfterRenames(
    renames: ReadonlyArray<IConfigurationRename>,
    instance: ReadonlyArray<Readonly<Record<string, unknown>>>,
): Map<Readonly<Record<string, unknown>>, string> {
    const changed = new Map<Readonly<Record<string, unknown>>, string>();
    if (!renames.length) {
        return changed;
    }
    const live = instance.filter((document) => document.deleted !== true);
    const bundleNames = new Map(live.filter((document) => document.type === 'bundle').map((bundle) => [String(bundle._hid), String(bundle.name)]));
    const bundleOf = (document: Readonly<Record<string, unknown>>): string | undefined => bundleNames.get(String(document.bundle));

    for (const entity of live.filter((document) => document.type === 'entity')) {
        const bundle = bundleOf(entity);
        let name = String(entity.name);
        for (const rename of renames) {
            if (rename.action === 'renameEntity' && rename.bundle === bundle && rename.from === name) {
                name = rename.to;
            }
        }
        if (name !== String(entity.name)) {
            changed.set(entity, name);
        }
    }

    const entities = live.filter((document) => document.type === 'entity' && _.isPlainObject(document.fields));
    for (const field of live.filter((document) => document.type === 'field')) {
        const holders: Array<IFieldHolder> = entities.flatMap((entity) => Object.entries(entity.fields as Record<string, unknown>)
            .filter(([, hid]) => String(hid) === String(field._hid))
            .map(([key]) => ({ bundle: bundleOf(entity) ?? '', entity: String(entity.name), key })));
        let name = String(field.name);
        for (const rename of renames) {
            for (const holder of holders.filter((candidate) => candidate.bundle === rename.bundle)) {
                if (rename.action === 'renameEntity' && holder.entity === rename.from) {
                    holder.entity = rename.to;
                } else if (rename.action === 'renameField' && holder.entity === rename.entity && holder.key === rename.from) {
                    holder.key = rename.to;
                    name = rename.to;
                }
            }
        }
        if (name !== String(field.name)) {
            changed.set(field, name);
        }
    }
    return changed;
}
