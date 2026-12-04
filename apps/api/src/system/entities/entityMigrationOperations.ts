import * as Fs from 'fs';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { consoleLog } from '../utils/helper.js';
import type { ConfigOperationContext, EntityConfig } from '../migrations/configOperations/types.js';
import { ensureBundleExists, findBundleHid, skipsMissingTarget, storedChangeKind } from '../migrations/configOperations/helpers.js';
import { findEntity, createEntityFile, writeEntityBack } from './entityFiles.js';
import { applyFeatureKey, deliveredParams, deliveryModeOf, featureKeyChanges, featureOfNew, missingDockTarget } from '../configTypes/keyRules.js';
import type { DeliveryMode } from '../configTypes/configurationListMerge.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';

/**
 * @file The entity migration operations on the entity ymls: ensureEntity, createEntity,
 * removeEntity and renameEntity, and their change detectors. ENTITY_KEYS lists the keys that
 * ensureEntity and createEntity write. An ensureEntity of a delivery (`delivery` param) merges the
 * lists of the entity instead of writing them, and as a dock writes nothing but those and never
 * creates the entity. Which keys are lists is said by the entity in its key rules
 * (entity.configType), read here through the registry.
 *
 * The key `feature` names the feature an entity belongs to. It is no entry of ENTITY_KEYS: every
 * writer handles it by the one rule of keyRules (applyFeatureKey). ensureEntity sets or deletes it
 * in place, and ensureEntity and createEntity file a new entity of a feature under the folder of
 * that feature. Such an entity never creates its bundle: its feature belongs to a bundle that is
 * there.
 *
 * renameEntity throws when neither the old nor the new name is there, unless the run skips missing
 * targets (helpers.skipsMissingTarget: a migration of a feature whose objects did not all arrive).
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


/**
 * The params a delivery amounts to over the stored entity, for the writer and the change detection
 * alike (keyRules.deliveredParams over the key rules of the entity): each list key holds the stored
 * list with the delivered entries merged in. A dock sends nothing else, so the label and every
 * other key of the entity are neither written nor compared.
 */
function deliveredEntityParams(stored: Readonly<Record<string, unknown>>, params: IMigrationOperationParams, delivery: DeliveryMode): IMigrationOperationParams {
    const persistence = ConfigTypeRegistry.getInstance().get('entity')?.persistence;
    return deliveredParams(persistence?.kind === 'migration' ? persistence.keys : [], stored, params, delivery);
}

export async function entityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    const delivery = deliveryModeOf(params);
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found → nothing of this exists yet
    }
    const existing = await findEntity(ctx, params.name, bundleHid);
    // A missing dock target counts as work, so the ensure runs and its error says what is missing.
    if (!existing) { return 'create'; }
    // The feature the entity belongs to is no entry of ENTITY_KEYS. A dock never changes it.
    if (featureKeyChanges(existing.data, params, delivery)) { return 'update'; }
    // A delivery is compared by what it would write (deliveredEntityParams).
    const sent = delivery ? deliveredEntityParams(existing.data, params, delivery) : params;
    return storedChangeKind(existing.data, sent, ENTITY_KEYS);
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
    const delivery = deliveryModeOf(params);
    // The feature a new entity would belong to. Read first: a value that names no feature is
    // refused before anything is written.
    const feature = featureOfNew(params, delivery);
    // A dock never creates anything, the bundle of another party included. Nor does an entity of a
    // feature create its bundle: the feature belongs to a bundle that is there.
    const bundleHid = delivery === 'dock' || feature ? await findBundleHid(ctx, bundle) : await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        const data = existing.data;
        // A delivery merges the entity's lists (its search fields); a dock writes nothing else.
        const sent = delivery ? deliveredEntityParams(data, params, delivery) : params;
        // A label is the one key that is never dropped — an entity without one has nothing to be
        // called. Everything else: an empty value means the field was cleared, so the yml key goes
        // away rather than being stored empty, which is what the change detection expects to find.
        if (sent.label !== undefined && !isCleared('label', sent.label)) { data.label = sent.label; }
        for (const key of ENTITY_KEYS) {
            if (key === 'label' || sent[key] === undefined) { continue; }
            if (isCleared(key, sent[key])) { delete data[key]; } else { data[key] = sent[key]; }
        }
        // In place: the file stays where it lies, whatever feature the entity belongs to now.
        applyFeatureKey(data, sent, delivery);
        await writeEntityBack(ctx, existing);
        consoleLog(`Updated entity "${name}" in bundle "${bundle}"`);
        return;
    }
    if (delivery === 'dock') {
        throw new Error(missingDockTarget('Entity', String(name), String(bundle)));
    }

    await createEntityFile(ctx, {
        name, bundleName: bundle, bundleHid, label: label || name, description, hid: params._hid as string, feature, values: entityValues(params),
    });
}


export async function createEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label, description } = params;
    // As in ensureEntity: a value that names no feature is refused first, and an entity of a
    // feature does not create its bundle.
    const feature = featureOfNew(params);
    const bundleHid = feature ? await findBundleHid(ctx, bundle) : await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        throw new Error(`Entity "${name}" already exists in bundle "${bundle}"`);
    }

    await createEntityFile(ctx, {
        name, bundleName: bundle, bundleHid, label: label || name, description, hid: params._hid as string, feature, values: entityValues(params),
    });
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
        const problem = `Entity "${entityName}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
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
