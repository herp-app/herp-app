import * as Fs from 'fs';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext, EntityConfig } from './types.js';
import { ensureBundleExists, findBundleHid, findEntity, createEntityFile, writeEntityBack, configChangeKind } from './helpers.js';

/**
 * @file The entity migration operations on the entity ymls: ensureEntity, createEntity,
 * removeEntity and renameEntity, and their change detectors. ENTITY_KEYS lists the keys that
 * ensureEntity and createEntity write.
 */


/**
 * Every persisted Entity key must be listed here AND handled in {@link ensureEntity}. Otherwise the
 * field silently never reaches the yml. configKeys.conformance.spec.ts checks this list.
 *
 * `fields` is deliberately absent, and the only key of an entity this operation never writes: the
 * map is rebuilt additively by `ensureField`/`ensureFieldInEntity`, one dock at a time, so a field
 * added by an operator or by another app survives a delivery that knows nothing about it.
 */
export const ENTITY_KEYS = ['label', 'description', 'disableTenantScope', 'disableVersionSnapshot', 'disableVersion', 'versionSquashWindowMinutes', 'defaultMenu', 'defaultDisplay', 'defaultReferenceLabel', 'search'];

/** Flags whose `false` is a value, not a cleared field — writing them keeps the change detection stable. */
const ENTITY_FLAG_KEYS = new Set(['disableTenantScope', 'disableVersionSnapshot', 'disableVersion']);


export async function entityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'entity', params, ENTITY_KEYS);
}


/**
 * Instruction detectors. Unlike the ensure ones these describe an *instruction's* remaining work:
 * `unchanged` means the end state is already reached — which is what makes a retried migration
 * skippable instead of a re-execution that throws over its own success.
 */
export async function removeEntityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    try {
        const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
        return await findEntity(ctx, params.name, bundleHid) ? 'update' : 'unchanged';
    } catch {
        return 'unchanged'; // the bundle is gone, so the entity is too
    }
}


export async function renameEntityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    try {
        const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
        if (await findEntity(ctx, String(params.from || params.name), bundleHid)) {
            return 'update';
        }
        // Source gone: either already renamed (nothing left to do) or a genuine mistake — the
        // latter classifies as work so the run surfaces the real error.
        return await findEntity(ctx, String(params.to), bundleHid) ? 'unchanged' : 'update';
    } catch {
        return 'update';
    }
}


/**
 * The entity's own configuration as it goes into a yml — every {@link ENTITY_KEYS} entry the
 * operation carries, minus the two the file layout owns (`label` is written by the caller, and a
 * cleared optional value means the key goes away rather than being stored empty).
 */
function entityValues(params: IMigrationOperationParams): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const key of ENTITY_KEYS) {
        if (key === 'label' || key === 'description' || params[key] === undefined) { continue; }
        if (!isCleared(key, params[key])) { values[key] = params[key]; }
    }
    return values;
}

/**
 * Empty in every shape a payload clears to — mirrors the writers' delete-the-key rule.
 *
 * A flag is the exception: `false` is what it means, not the absence of an answer, so only a
 * genuinely absent value clears one. Reading `false` as empty would delete the key the operation
 * just asked for and make every following save report a change again.
 */
function isCleared(key: string, value: unknown): boolean {
    if (value === null || value === undefined) { return true; }
    if (ENTITY_FLAG_KEYS.has(key)) { return false; }
    return value === ''
        || (Array.isArray(value) && value.length === 0)
        || (typeof value === 'object' && Object.keys(value as object).length === 0);
}


/**
 * Create-or-update, like every other `ensureX`: an entity that is already there has its own
 * configuration brought in line with the operation.
 *
 * That includes a delivered one — an app shipping its bundle a second time writes its label and
 * flags over whatever the target instance holds, which is the same deal every other config type
 * already offers. What it never touches is the `fields` map (see {@link ENTITY_KEYS}), so locally
 * added fields are never lost to a delivery.
 */
export async function ensureEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label, description } = params;
    const bundleHid = await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        const data = existing.data;
        // A label is the one key that is never dropped — an entity without one has nothing to be
        // called. Everything else: an empty value means the field was cleared, so the yml key goes
        // away rather than being stored empty, which is what the change detection expects to find.
        if (label !== undefined && !isCleared('label', label)) { data.label = label; }
        for (const key of ENTITY_KEYS) {
            if (key === 'label' || params[key] === undefined) { continue; }
            if (isCleared(key, params[key])) { delete data[key]; } else { data[key] = params[key]; }
        }
        await writeEntityBack(ctx, existing);
        consoleLog(`Updated entity "${name}" in bundle "${bundle}"`);
        return;
    }

    await createEntityFile(ctx, name, bundle, bundleHid, label || name, description, params._hid as string, entityValues(params));
}


export async function createEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label, description } = params;
    const bundleHid = await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        throw new Error(`Entity "${name}" already exists in bundle "${bundle}"`);
    }

    await createEntityFile(ctx, name, bundle, bundleHid, label || name, description, params._hid as string, entityValues(params));
}


export async function removeEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, name, bundleHid);
    if (!entityFile) {
        // The end state — entity gone — is already reached. A retried migration (the config half
        // succeeded, a later step failed) must find a no-op here, not an error that wedges it.
        consoleLog(`Entity "${name}" already absent from bundle "${bundle}", skipping removal`);
        return;
    }

    await Fs.promises.unlink(entityFile.fullPath);
    consoleLog(`Removed entity "${name}" from bundle "${bundle}"`);
}


export async function renameEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { from, to, bundle, label } = params;
    const entityName = from || params.name;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entityName, bundleHid);
    if (!entityFile) {
        // Already renamed — a retried migration lands here after its first run moved the yml. Only
        // when the target does not exist either is there genuinely nothing this could have meant.
        if (await findEntity(ctx, to, bundleHid)) {
            consoleLog(`Entity "${entityName}" already renamed to "${to}" in bundle "${bundle}", skipping`);
            return;
        }
        throw new Error(`Entity "${entityName}" not found in bundle "${bundle}"`);
    }

    const entity = entityFile.data as EntityConfig;
    entity.name = to;
    if (label) { entity.label = label; }

    await ctx.fileAdapter.writeFile(
        entity,
        entityFile.path,
        entityFile.filename,
        entityFile.fileFormat,
        ['_hid', 'type'],
    );
    consoleLog(`Renamed entity "${entityName}" to "${to}" in bundle "${bundle}"`);
}
