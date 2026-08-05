import * as Fs from 'fs';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext, EntityConfig } from './types.js';
import { ensureBundleExists, findBundleHid, findEntity, createEntityFile } from './helpers.js';


/**
 * Note what this reports for an entity that exists: `unchanged`, whatever the operation carries.
 *
 * That is not an oversight but a faithful reading of {@link ensureEntity}, which skips an entity it
 * finds — so a shipped label or description never reaches one that is already there. Saying
 * "unchanged" is therefore correct about what *happens*, and the review is the place where a service
 * author will notice that it is not what they expected.
 */
export async function entityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle doesn't exist → neither does the entity
    }
    const existing = await findEntity(ctx, params.name, bundleHid);
    return existing ? 'unchanged' : 'create';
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


export async function ensureEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label, description } = params;
    const bundleHid = await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        consoleLog(`Entity "${name}" already exists in bundle "${bundle}", skipping`);
        return;
    }

    await createEntityFile(ctx, name, bundle, bundleHid, label || name, description, params._hid as string);
}


export async function createEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label, description } = params;
    const bundleHid = await ensureBundleExists(ctx, bundle);

    const existing = await findEntity(ctx, name, bundleHid);
    if (existing) {
        throw new Error(`Entity "${name}" already exists in bundle "${bundle}"`);
    }

    await createEntityFile(ctx, name, bundle, bundleHid, label || name, description, params._hid as string);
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
    if (label) entity.label = label;

    await ctx.fileAdapter.writeFile(
        entity,
        entityFile.path,
        entityFile.filename,
        entityFile.fileFormat,
        ['_hid', 'type'],
    );
    consoleLog(`Renamed entity "${entityName}" to "${to}" in bundle "${bundle}"`);
}
