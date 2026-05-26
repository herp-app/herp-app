import * as Fs from 'fs';
import type { IMigrationOperationParams } from 'herp-types';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext, EntityConfig } from './types.js';
import { ensureBundleExists, findBundleHid, findEntity, createEntityFile } from './helpers.js';


export async function hasEntityChanges(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<boolean> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return true; // Bundle doesn't exist → would create
    }
    const existing = await findEntity(ctx, params.name, bundleHid);
    return !existing; // ensureEntity only creates, never updates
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
        throw new Error(`Entity "${name}" not found in bundle "${bundle}"`);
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
